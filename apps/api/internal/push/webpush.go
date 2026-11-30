// Package push sends notifications to browsers and installed apps (Web
// Push, the way Google Calendar reaches a phone), and decides when.
//
// Web Push in short: a browser that allows notifications gives a
// subscription (an address at its push service, Google's for Chrome, plus
// two keys). The server encrypts the message with those keys (RFC 8291),
// signs who it is with its own key (VAPID, RFC 8292) and posts it to the
// address. The push service wakes the phone; the app's service worker
// (apps/web/public/sw.js) shows it. Only the standard library is used.
package push

import (
	"bytes"
	"context"
	"crypto/aes"
	"crypto/cipher"
	"crypto/ecdh"
	"crypto/ecdsa"
	"crypto/elliptic"
	"crypto/hkdf"
	"crypto/rand"
	"crypto/sha256"
	"encoding/base64"
	"encoding/binary"
	"encoding/json"
	"fmt"
	"io"
	"net/http"
	"net/url"
	"strconv"
	"strings"
	"time"
)

var b64 = base64.RawURLEncoding

// decodeKey reads the base64url a browser gives (with or without padding).
func decodeKey(s string) ([]byte, error) {
	return b64.DecodeString(strings.TrimRight(s, "="))
}

// Keys is the server's own key pair: the public half goes to browsers when
// they subscribe, the private half signs every message.
type Keys struct {
	priv   *ecdsa.PrivateKey
	Public string // base64url of the uncompressed point, what PushManager.subscribe takes
}

// NewPrivateKey makes a key, as base64url of its 32 bytes.
func NewPrivateKey() (string, error) {
	k, err := ecdsa.GenerateKey(elliptic.P256(), rand.Reader)
	if err != nil {
		return "", err
	}
	raw, err := k.Bytes()
	if err != nil {
		return "", err
	}
	return b64.EncodeToString(raw), nil
}

// ParseKeys reads a key made by NewPrivateKey.
func ParseKeys(private string) (*Keys, error) {
	raw, err := decodeKey(private)
	if err != nil {
		return nil, err
	}
	k, err := ecdsa.ParseRawPrivateKey(elliptic.P256(), raw)
	if err != nil {
		return nil, err
	}
	pub, err := k.PublicKey.Bytes()
	if err != nil {
		return nil, err
	}
	return &Keys{priv: k, Public: b64.EncodeToString(pub)}, nil
}

// Subscription is where one device gets its messages.
type Subscription struct {
	Endpoint string
	P256dh   string // the browser's public key, base64url
	Auth     string // a secret shared with the browser, base64url
}

// Encrypt seals a message for one subscription (RFC 8291, aes128gcm): an
// ECDH secret with a fresh key of ours, mixed with the browser's auth
// secret, gives the content key and nonce; the header carries our
// public key and the salt, so the browser can do the same.
func Encrypt(plain []byte, sub Subscription) ([]byte, error) {
	uaPub, err := decodeKey(sub.P256dh)
	if err != nil {
		return nil, fmt.Errorf("p256dh: %w", err)
	}
	authSecret, err := decodeKey(sub.Auth)
	if err != nil {
		return nil, fmt.Errorf("auth: %w", err)
	}
	curve := ecdh.P256()
	ua, err := curve.NewPublicKey(uaPub)
	if err != nil {
		return nil, fmt.Errorf("p256dh: %w", err)
	}
	as, err := curve.GenerateKey(rand.Reader)
	if err != nil {
		return nil, err
	}
	shared, err := as.ECDH(ua)
	if err != nil {
		return nil, err
	}
	asPub := as.PublicKey().Bytes()

	keyInfo := append(append([]byte("WebPush: info\x00"), uaPub...), asPub...)
	ikm, err := hkdf.Key(sha256.New, shared, authSecret, string(keyInfo), 32)
	if err != nil {
		return nil, err
	}
	salt := make([]byte, 16)
	if _, err := rand.Read(salt); err != nil {
		return nil, err
	}
	cek, err := hkdf.Key(sha256.New, ikm, salt, "Content-Encoding: aes128gcm\x00", 16)
	if err != nil {
		return nil, err
	}
	nonce, err := hkdf.Key(sha256.New, ikm, salt, "Content-Encoding: nonce\x00", 12)
	if err != nil {
		return nil, err
	}
	block, err := aes.NewCipher(cek)
	if err != nil {
		return nil, err
	}
	gcm, err := cipher.NewGCM(block)
	if err != nil {
		return nil, err
	}
	// One record: the message, then the delimiter of the last record.
	sealed := gcm.Seal(nil, nonce, append(append([]byte{}, plain...), 0x02), nil)

	var out bytes.Buffer
	out.Write(salt)
	_ = binary.Write(&out, binary.BigEndian, uint32(4096))
	out.WriteByte(byte(len(asPub)))
	out.Write(asPub)
	out.Write(sealed)
	return out.Bytes(), nil
}

// vapid is the Authorization header: a short-lived ES256 token naming the
// push service (aud) and who to contact about these messages (sub).
func (k *Keys) vapid(endpoint, contact string, now time.Time) (string, error) {
	u, err := url.Parse(endpoint)
	if err != nil {
		return "", err
	}
	claims, err := json.Marshal(map[string]any{"aud": u.Scheme + "://" + u.Host, "exp": now.Add(12 * time.Hour).Unix(), "sub": contact})
	if err != nil {
		return "", err
	}
	signing := b64.EncodeToString([]byte(`{"typ":"JWT","alg":"ES256"}`)) + "." + b64.EncodeToString(claims)
	digest := sha256.Sum256([]byte(signing))
	r, s, err := ecdsa.Sign(rand.Reader, k.priv, digest[:])
	if err != nil {
		return "", err
	}
	sig := make([]byte, 64)
	r.FillBytes(sig[:32])
	s.FillBytes(sig[32:])
	return "vapid t=" + signing + "." + b64.EncodeToString(sig) + ", k=" + k.Public, nil
}

// Result says how a delivery went.
type Result struct {
	Status int
	// Gone: the device unsubscribed (404 or 410); forget it.
	Gone bool
}

// Send delivers one message to one device. ttl: how long the push service
// keeps it for a phone that is off; urgent ones wake a sleeping phone.
func (k *Keys) Send(ctx context.Context, client *http.Client, sub Subscription, msg []byte, contact string, ttl time.Duration, urgent bool) (Result, error) {
	body, err := Encrypt(msg, sub)
	if err != nil {
		return Result{}, err
	}
	auth, err := k.vapid(sub.Endpoint, contact, time.Now())
	if err != nil {
		return Result{}, err
	}
	req, err := http.NewRequestWithContext(ctx, http.MethodPost, sub.Endpoint, bytes.NewReader(body))
	if err != nil {
		return Result{}, err
	}
	req.Header.Set("Content-Type", "application/octet-stream")
	req.Header.Set("Content-Encoding", "aes128gcm")
	req.Header.Set("TTL", strconv.Itoa(int(ttl.Seconds())))
	req.Header.Set("Authorization", auth)
	if urgent {
		req.Header.Set("Urgency", "high")
	} else {
		req.Header.Set("Urgency", "normal")
	}
	resp, err := client.Do(req)
	if err != nil {
		return Result{}, err
	}
	defer resp.Body.Close()
	text, _ := io.ReadAll(io.LimitReader(resp.Body, 512))
	res := Result{Status: resp.StatusCode, Gone: resp.StatusCode == http.StatusNotFound || resp.StatusCode == http.StatusGone}
	if resp.StatusCode >= 300 && !res.Gone {
		return res, fmt.Errorf("push service answered %d: %s", resp.StatusCode, strings.TrimSpace(string(text)))
	}
	return res, nil
}
