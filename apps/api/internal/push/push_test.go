package push

import (
	"crypto/aes"
	"crypto/cipher"
	"crypto/ecdh"
	"crypto/ecdsa"
	"crypto/elliptic"
	"crypto/hkdf"
	"crypto/rand"
	"crypto/sha256"
	"encoding/binary"
	"encoding/json"
	"math/big"
	"strings"
	"testing"
	"time"

	"prismocloud/internal/store"
)

// decrypt does what the browser does with a message (RFC 8291), so the
// test checks Encrypt against the other side, not against itself.
func decrypt(t *testing.T, body []byte, ua *ecdh.PrivateKey, authSecret []byte) []byte {
	t.Helper()
	salt := body[:16]
	rs := binary.BigEndian.Uint32(body[16:20])
	idlen := int(body[20])
	asPub := body[21 : 21+idlen]
	ct := body[21+idlen:]
	if rs != 4096 || idlen != 65 {
		t.Fatalf("header: rs %d idlen %d", rs, idlen)
	}
	as, err := ecdh.P256().NewPublicKey(asPub)
	if err != nil {
		t.Fatal(err)
	}
	shared, err := ua.ECDH(as)
	if err != nil {
		t.Fatal(err)
	}
	info := append(append([]byte("WebPush: info\x00"), ua.PublicKey().Bytes()...), asPub...)
	ikm, _ := hkdf.Key(sha256.New, shared, authSecret, string(info), 32)
	cek, _ := hkdf.Key(sha256.New, ikm, salt, "Content-Encoding: aes128gcm\x00", 16)
	nonce, _ := hkdf.Key(sha256.New, ikm, salt, "Content-Encoding: nonce\x00", 12)
	block, _ := aes.NewCipher(cek)
	gcm, _ := cipher.NewGCM(block)
	plain, err := gcm.Open(nil, nonce, ct, nil)
	if err != nil {
		t.Fatal("does not open:", err)
	}
	if plain[len(plain)-1] != 0x02 {
		t.Fatal("no last-record delimiter")
	}
	return plain[:len(plain)-1]
}

func TestEncryptOpensOnTheOtherSide(t *testing.T) {
	ua, _ := ecdh.P256().GenerateKey(rand.Reader)
	authSecret := make([]byte, 16)
	_, _ = rand.Read(authSecret)
	sub := Subscription{Endpoint: "https://push.example/x", P256dh: b64.EncodeToString(ua.PublicKey().Bytes()), Auth: b64.EncodeToString(authSecret)}
	msg := []byte(`{"title":"rf lab","body":"14:00–16:00 · in 10 min"}`)
	body, err := Encrypt(msg, sub)
	if err != nil {
		t.Fatal(err)
	}
	if got := decrypt(t, body, ua, authSecret); string(got) != string(msg) {
		t.Fatalf("got %q", got)
	}
	// Browsers sometimes pad their base64.
	sub.Auth += "=="
	if _, err := Encrypt(msg, sub); err != nil {
		t.Fatal("padded key refused:", err)
	}
}

func TestVapidTokenVerifies(t *testing.T) {
	private, err := NewPrivateKey()
	if err != nil {
		t.Fatal(err)
	}
	k, err := ParseKeys(private)
	if err != nil {
		t.Fatal(err)
	}
	h, err := k.vapid("https://fcm.googleapis.com/fcm/send/abc", "https://prismo.example", time.Unix(1_800_000_000, 0))
	if err != nil {
		t.Fatal(err)
	}
	parts := strings.SplitN(strings.TrimPrefix(h, "vapid t="), ", k=", 2)
	if len(parts) != 2 || parts[1] != k.Public {
		t.Fatalf("header %q", h)
	}
	jwt := strings.Split(parts[0], ".")
	claims, _ := b64.DecodeString(jwt[1])
	var c map[string]any
	_ = json.Unmarshal(claims, &c)
	if c["aud"] != "https://fcm.googleapis.com" || c["sub"] != "https://prismo.example" {
		t.Fatalf("claims %s", claims)
	}
	sig, _ := b64.DecodeString(jwt[2])
	digest := sha256.Sum256([]byte(jwt[0] + "." + jwt[1]))
	pub, _ := b64.DecodeString(k.Public)
	pk, err := ecdsa.ParseUncompressedPublicKey(elliptic.P256(), pub)
	if err != nil {
		t.Fatal(err)
	}
	if !ecdsa.Verify(pk, digest[:], new(big.Int).SetBytes(sig[:32]), new(big.Int).SetBytes(sig[32:])) {
		t.Fatal("signature does not verify")
	}
	// The same key comes back from its text.
	again, _ := ParseKeys(private)
	if again.Public != k.Public {
		t.Fatal("key changed on reading it again")
	}
}

func sp(s string) *string { return &s }
func ip(n int) *int       { return &n }

func TestAppearancesFollowTheCalendar(t *testing.T) {
	lab := store.Item{ID: "a", Kind: "event", Title: "rf lab", Date: sp("2026-11-02"), Time: sp("14:00"), Minutes: ip(120), Repeat: sp("weekly"), RepeatUntil: sp("2026-12-21"),
		Exceptions: map[string]store.Exception{
			"2026-11-23": {Date: sp("2026-11-24"), Time: sp("10:00"), Title: sp("rf lab 4")},
			"2026-11-30": {Skip: true},
		}}
	var got []string
	for _, a := range Appearances(lab, "2026-11-20", "2026-12-31") {
		got = append(got, a.Date+" "+*a.Time+" "+a.Title)
	}
	want := []string{"2026-11-24 10:00 rf lab 4", "2026-12-07 14:00 rf lab", "2026-12-14 14:00 rf lab", "2026-12-21 14:00 rf lab"}
	if strings.Join(got, "|") != strings.Join(want, "|") {
		t.Fatalf("got %v", got)
	}
	// No 31st in November: that month is skipped, not moved.
	rent := store.Item{ID: "b", Kind: "task", Title: "rent", Date: sp("2026-10-31"), Repeat: sp("monthly")}
	if n := len(Appearances(rent, "2026-11-01", "2026-11-30")); n != 0 {
		t.Fatalf("31 november appeared %d times", n)
	}
}

func TestDueAndWhatItSays(t *testing.T) {
	vienna, _ := time.LoadLocation("Europe/Vienna")
	now := time.Date(2026, 11, 30, 13, 50, 30, 0, vienna)
	cal := map[string]store.Calendar{"dsai": {Tag: "dsai", Reminders: []int32{30}}}
	items := []store.Item{
		// a timed event: 10 minutes before (14:00 - 10 min = 13:50)
		{ID: "1", Kind: "event", Title: "standup", Date: sp("2026-11-30"), Time: sp("14:00"), Minutes: ip(15)},
		// a task at its time, done: no reminder
		{ID: "2", Kind: "task", Title: "done already", Date: sp("2026-11-30"), Time: sp("13:50"), Status: sp("done")},
		// its own reminder, an hour before 14:50
		{ID: "3", Kind: "task", Title: "report", Date: sp("2026-11-30"), Time: sp("14:50"), Status: sp("todo"), Reminders: []int32{60}},
		// the calendar's: 30 before 14:20
		{ID: "4", Kind: "event", Title: "mai3 test", Date: sp("2026-11-30"), Time: sp("14:20"), Tags: []string{"dsai", "type:exam"}},
		// no reminders at all
		{ID: "5", Kind: "event", Title: "quiet", Date: sp("2026-11-30"), Time: sp("14:00"), Reminders: []int32{}},
		// 09:00 today, long gone by 13:50
		{ID: "6", Kind: "task", Title: "all day", Date: sp("2026-11-30"), Status: sp("todo")},
	}
	var got []string
	for _, f := range Due(items, cal, vienna, now, 10*time.Minute) {
		m := Describe(f, vienna, now)
		got = append(got, m.Title+": "+m.Body)
	}
	// mai3 test has no length, so no end time either.
	want := []string{"standup: 14:00–14:15 · in 10 min", "report: due 14:50 · in 1 hour", "mai3 test: 14:20 · in 30 min"}
	if strings.Join(got, "|") != strings.Join(want, "|") {
		t.Fatalf("got %q", got)
	}
}

func TestBrief(t *testing.T) {
	vienna, _ := time.LoadLocation("Europe/Vienna")
	now := time.Date(2026, 11, 30, 7, 0, 0, 0, vienna)
	items := []store.Item{
		{ID: "1", Kind: "event", Title: "rf lab", Date: sp("2026-11-23"), Time: sp("14:00"), Repeat: sp("weekly")},
		{ID: "2", Kind: "task", Title: "pay rent", Date: sp("2026-11-30"), Status: sp("todo")},
		{ID: "3", Kind: "event", Title: "standup", Date: sp("2026-11-30"), Time: sp("10:00")},
		{ID: "4", Kind: "task", Title: "late one", Date: sp("2026-11-20"), Status: sp("todo")},
	}
	m := Brief(items, vienna, now)
	if m.Title != "today: 3 things" || m.Body != "pay rent · 10:00 standup · 14:00 rf lab · 1 late" {
		t.Fatalf("%q / %q", m.Title, m.Body)
	}
}
