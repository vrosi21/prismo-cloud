package store

import (
	"context"
	"errors"
	"time"

	"github.com/jackc/pgx/v5"
)

// Push notifications (migration 0014): the devices that get them, the
// owner's time zone and morning brief, what was sent, and what is snoozed.

type PushSubscription struct {
	ID        string    `json:"id"`
	Endpoint  string    `json:"-"`
	P256dh    string    `json:"-"`
	Auth      string    `json:"-"`
	Label     string    `json:"label"`
	CreatedAt time.Time `json:"created_at"`
}

type PushSettings struct {
	TimeZone string  `json:"time_zone"`
	BriefAt  *string `json:"brief_at"` // "07:00", or null for no brief
}

// PushOwner is someone with at least one device to notify.
type PushOwner struct {
	OwnerID   string
	TimeZone  string
	BriefAt   *string
	BriefLast *string
}

type QueuedPush struct {
	OwnerID string
	ItemID  *string
	Title   string
	Body    string
}

// AppSecret reads a secret the server keeps for itself; make is called the
// first time, and what it returns is kept (two servers starting at once
// agree on the first one written).
func (s *Store) AppSecret(ctx context.Context, name string, make func() (string, error)) (string, error) {
	var v string
	err := s.Pool.QueryRow(ctx, `select value from app_secrets where name = $1`, name).Scan(&v)
	if err == nil {
		return v, nil
	}
	if !errors.Is(err, pgx.ErrNoRows) {
		return "", err
	}
	fresh, err := make()
	if err != nil {
		return "", err
	}
	if _, err := s.Pool.Exec(ctx, `insert into app_secrets (name, value) values ($1, $2) on conflict (name) do nothing`, name, fresh); err != nil {
		return "", err
	}
	err = s.Pool.QueryRow(ctx, `select value from app_secrets where name = $1`, name).Scan(&v)
	return v, err
}

// AddPushSubscription keeps a device; the same endpoint again replaces it.
func (s *Store) AddPushSubscription(ctx context.Context, ownerID string, sub PushSubscription, timeZone string) (PushSubscription, error) {
	err := pgx.BeginFunc(ctx, s.Pool, func(tx pgx.Tx) error {
		err := tx.QueryRow(ctx,
			`insert into push_subscriptions (owner_id, endpoint, p256dh, auth, label)
			 values ($1, $2, $3, $4, $5)
			 on conflict (endpoint) do update
			   set owner_id = excluded.owner_id, p256dh = excluded.p256dh, auth = excluded.auth,
			       label = excluded.label, failures = 0
			 returning id::text, created_at`,
			ownerID, sub.Endpoint, sub.P256dh, sub.Auth, sub.Label).Scan(&sub.ID, &sub.CreatedAt)
		if err != nil {
			return err
		}
		_, err = tx.Exec(ctx,
			`insert into push_settings (owner_id, time_zone) values ($1, $2)
			 on conflict (owner_id) do update set time_zone = excluded.time_zone`, ownerID, timeZone)
		return err
	})
	return sub, err
}

func (s *Store) ListPushSubscriptions(ctx context.Context, ownerID string) ([]PushSubscription, error) {
	rows, err := s.Pool.Query(ctx,
		`select id::text, endpoint, p256dh, auth, label, created_at
		 from push_subscriptions where owner_id = $1 order by created_at`, ownerID)
	if err != nil {
		return nil, err
	}
	return pgx.CollectRows(rows, func(r pgx.CollectableRow) (PushSubscription, error) {
		var p PushSubscription
		err := r.Scan(&p.ID, &p.Endpoint, &p.P256dh, &p.Auth, &p.Label, &p.CreatedAt)
		return p, err
	})
}

func (s *Store) DeletePushSubscription(ctx context.Context, ownerID, id string) error {
	tag, err := s.Pool.Exec(ctx, `delete from push_subscriptions where owner_id = $1 and id = $2`, ownerID, id)
	if err == nil && tag.RowsAffected() == 0 {
		return ErrNotFound
	}
	return err
}

// PushFailed counts a failed delivery; gone (the push service said the
// device unsubscribed) or too many in a row removes the device.
func (s *Store) PushFailed(ctx context.Context, id string, gone bool) error {
	if gone {
		_, err := s.Pool.Exec(ctx, `delete from push_subscriptions where id = $1`, id)
		return err
	}
	_, err := s.Pool.Exec(ctx, `update push_subscriptions set failures = failures + 1 where id = $1`, id)
	if err == nil {
		_, err = s.Pool.Exec(ctx, `delete from push_subscriptions where id = $1 and failures > 50`, id)
	}
	return err
}

func (s *Store) PushDelivered(ctx context.Context, id string) error {
	_, err := s.Pool.Exec(ctx, `update push_subscriptions set failures = 0 where id = $1 and failures > 0`, id)
	return err
}

func (s *Store) GetPushSettings(ctx context.Context, ownerID string) (PushSettings, error) {
	p := PushSettings{TimeZone: "UTC"}
	brief := "07:00"
	p.BriefAt = &brief
	err := s.Pool.QueryRow(ctx,
		`select time_zone, to_char(brief_at, 'HH24:MI') from push_settings where owner_id = $1`, ownerID).
		Scan(&p.TimeZone, &p.BriefAt)
	if errors.Is(err, pgx.ErrNoRows) {
		return p, nil
	}
	return p, err
}

func (s *Store) PutPushSettings(ctx context.Context, ownerID string, p PushSettings) error {
	_, err := s.Pool.Exec(ctx,
		`insert into push_settings (owner_id, time_zone, brief_at) values ($1, $2, $3::time)
		 on conflict (owner_id) do update set time_zone = excluded.time_zone, brief_at = excluded.brief_at`,
		ownerID, p.TimeZone, p.BriefAt)
	return err
}

// PushOwners lists everyone who has a device to notify.
func (s *Store) PushOwners(ctx context.Context) ([]PushOwner, error) {
	rows, err := s.Pool.Query(ctx,
		`select distinct s.owner_id::text, coalesce(p.time_zone, 'UTC'), to_char(p.brief_at, 'HH24:MI'), to_char(p.brief_last, 'YYYY-MM-DD')
		 from push_subscriptions s left join push_settings p on p.owner_id = s.owner_id`)
	if err != nil {
		return nil, err
	}
	return pgx.CollectRows(rows, func(r pgx.CollectableRow) (PushOwner, error) {
		var o PushOwner
		err := r.Scan(&o.OwnerID, &o.TimeZone, &o.BriefAt, &o.BriefLast)
		return o, err
	})
}

// MarkPushSent notes a reminder as sent; false when it already was.
func (s *Store) MarkPushSent(ctx context.Context, ownerID, itemID string, occursAt time.Time, offset int) (bool, error) {
	tag, err := s.Pool.Exec(ctx,
		`insert into push_sent (owner_id, item_id, occurs_at, offset_min) values ($1, $2, $3, $4)
		 on conflict do nothing`, ownerID, itemID, occursAt, offset)
	return err == nil && tag.RowsAffected() == 1, err
}

// MarkBriefSent notes that day's brief as sent; false when it already was.
func (s *Store) MarkBriefSent(ctx context.Context, ownerID, day string) (bool, error) {
	tag, err := s.Pool.Exec(ctx,
		`update push_settings set brief_last = $2::date
		 where owner_id = $1 and (brief_last is null or brief_last < $2::date)`, ownerID, day)
	return err == nil && tag.RowsAffected() == 1, err
}

func (s *Store) QueuePush(ctx context.Context, ownerID string, itemID *string, due time.Time, title, body string) error {
	_, err := s.Pool.Exec(ctx,
		`insert into push_queue (owner_id, item_id, due_at, title, body) values ($1, $2, $3, $4, $5)`,
		ownerID, itemID, due, title, body)
	return err
}

// TakeDuePushes removes and returns what is due by now.
func (s *Store) TakeDuePushes(ctx context.Context, now time.Time) ([]QueuedPush, error) {
	rows, err := s.Pool.Query(ctx,
		`delete from push_queue where due_at <= $1
		 returning owner_id::text, item_id::text, title, body`, now)
	if err != nil {
		return nil, err
	}
	return pgx.CollectRows(rows, func(r pgx.CollectableRow) (QueuedPush, error) {
		var q QueuedPush
		err := r.Scan(&q.OwnerID, &q.ItemID, &q.Title, &q.Body)
		return q, err
	})
}

// PrunePushSent forgets what was sent before then.
func (s *Store) PrunePushSent(ctx context.Context, before time.Time) error {
	_, err := s.Pool.Exec(ctx, `delete from push_sent where sent_at < $1`, before)
	return err
}
