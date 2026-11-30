package push

import (
	"context"
	"encoding/json"
	"log/slog"
	"net/http"
	"strings"
	"time"
	_ "time/tzdata" // the owner's time zone, also in a container without zoneinfo

	"prismocloud/internal/store"
)

// Runner checks twice a minute what is due and sends it: reminders, the
// morning brief, snoozed ones. It runs inside the API server; one server.
type Runner struct {
	st      *store.Store
	keys    *Keys
	contact string // VAPID "sub": who the push services can reach about us
	client  *http.Client
	pruned  time.Time
}

// LoadKeys reads the server's push key, making one the first time.
func LoadKeys(ctx context.Context, st *store.Store) (*Keys, error) {
	private, err := st.AppSecret(ctx, "vapid_private", NewPrivateKey)
	if err != nil {
		return nil, err
	}
	return ParseKeys(private)
}

func NewRunner(st *store.Store, keys *Keys, contact string) *Runner {
	return &Runner{st: st, keys: keys, contact: contact, client: &http.Client{Timeout: 15 * time.Second}}
}

func (r *Runner) Run(ctx context.Context) {
	t := time.NewTicker(30 * time.Second)
	defer t.Stop()
	for {
		r.tick(ctx, time.Now())
		select {
		case <-ctx.Done():
			return
		case <-t.C:
		}
	}
}

// How far back a reminder still goes out (a restart, a slow tick).
const window = 10 * time.Minute

func (r *Runner) tick(ctx context.Context, now time.Time) {
	owners, err := r.st.PushOwners(ctx)
	if err != nil {
		slog.Warn("push: owners", "err", err)
		return
	}
	for _, o := range owners {
		if err := r.owner(ctx, o, now); err != nil {
			slog.Warn("push: reminders", "owner", o.OwnerID, "err", err)
		}
	}
	queued, err := r.st.TakeDuePushes(ctx, now)
	if err != nil {
		slog.Warn("push: queue", "err", err)
	}
	for _, q := range queued {
		m := Message{Title: q.Title, Body: q.Body, Tag: "snooze", URL: "/"}
		if q.ItemID != nil {
			m.Item, m.URL, m.Tag = *q.ItemID, "/?open="+*q.ItemID, *q.ItemID+"@snooze"
			m.Actions = []Action{{"snooze", "in 10 min"}}
		}
		r.SendAll(ctx, q.OwnerID, m, true)
	}
	if now.Sub(r.pruned) > time.Hour {
		r.pruned = now
		if err := r.st.PrunePushSent(ctx, now.AddDate(0, 0, -40)); err != nil {
			slog.Warn("push: prune", "err", err)
		}
	}
}

func location(name string) *time.Location {
	if loc, err := time.LoadLocation(name); err == nil {
		return loc
	}
	return time.UTC
}

func (r *Runner) owner(ctx context.Context, o store.PushOwner, now time.Time) error {
	loc := location(o.TimeZone)
	today := now.In(loc).Format(dayLayout)
	items, err := r.st.ListItems(ctx, store.ItemQuery{OwnerID: o.OwnerID, From: addDays(today, -1), To: addDays(today, 29), Kinds: []string{"task", "event"}})
	if err != nil {
		return err
	}
	list, err := r.st.ListCalendars(ctx, o.OwnerID)
	if err != nil {
		return err
	}
	calendars := map[string]store.Calendar{}
	for _, c := range list {
		calendars[c.Tag] = c
	}
	for _, f := range Due(items, calendars, loc, now, window) {
		fresh, err := r.st.MarkPushSent(ctx, o.OwnerID, f.Appearance.Item.ID, f.Starts, int(f.Offset))
		if err != nil {
			return err
		}
		if fresh {
			r.SendAll(ctx, o.OwnerID, Describe(f, loc, now), true)
		}
	}

	// The morning brief, once a day, from its time until two hours later.
	if o.BriefAt != nil && (o.BriefLast == nil || *o.BriefLast < today) {
		at, err := time.ParseInLocation(dayLayout+" 15:04", today+" "+*o.BriefAt, loc)
		if err == nil && !now.Before(at) && now.Sub(at) < 2*time.Hour {
			if fresh, err := r.st.MarkBriefSent(ctx, o.OwnerID, today); err == nil && fresh {
				late, err := r.st.ListItems(ctx, store.ItemQuery{OwnerID: o.OwnerID, From: addDays(today, -60), To: today, Kinds: []string{"task", "event"}})
				if err != nil {
					return err
				}
				r.SendAll(ctx, o.OwnerID, Brief(late, loc, now), false)
			}
		}
	}
	return nil
}

// SendAll sends one message to every device of an owner and says how many
// took it.
func (r *Runner) SendAll(ctx context.Context, ownerID string, m Message, urgent bool) int {
	subs, err := r.st.ListPushSubscriptions(ctx, ownerID)
	if err != nil {
		slog.Warn("push: devices", "err", err)
		return 0
	}
	msg, _ := json.Marshal(m)
	ok := 0
	for _, s := range subs {
		res, err := r.keys.Send(ctx, r.client, Subscription{Endpoint: s.Endpoint, P256dh: s.P256dh, Auth: s.Auth}, msg, r.contact, 12*time.Hour, urgent)
		switch {
		case res.Gone:
			_ = r.st.PushFailed(ctx, s.ID, true)
		case err != nil:
			slog.Warn("push: send", "device", s.Label, "host", host(s.Endpoint), "err", err)
			_ = r.st.PushFailed(ctx, s.ID, false)
		default:
			ok++
			_ = r.st.PushDelivered(ctx, s.ID)
		}
	}
	return ok
}

func host(endpoint string) string {
	endpoint = strings.TrimPrefix(endpoint, "https://")
	if i := strings.IndexByte(endpoint, '/'); i > 0 {
		return endpoint[:i]
	}
	return endpoint
}
