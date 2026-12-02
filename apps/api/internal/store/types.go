package store

import (
	"context"

	"github.com/jackc/pgx/v5"
)

// ItemType is a kind of ticket the owner made (migration 0015): items carry
// it as the tag "type:<key>".
type ItemType struct {
	Key     string `json:"key"`
	Name    string `json:"name"`
	Color   *int   `json:"color"`
	Style   string `json:"style"`
	Chapter string `json:"chapter"`
	Sort    int    `json:"sort"`
	// Its items show a progress bar even before one is given (projects).
	Progress bool `json:"progress"`
}

func (s *Store) ListTypes(ctx context.Context, ownerID string) ([]ItemType, error) {
	rows, err := s.Pool.Query(ctx,
		`select key, name, color, style, chapter, sort, progress from item_types
		 where owner_id = $1 order by sort, name`, ownerID)
	if err != nil {
		return nil, err
	}
	return pgx.CollectRows(rows, func(r pgx.CollectableRow) (ItemType, error) {
		var t ItemType
		var color *int16
		err := r.Scan(&t.Key, &t.Name, &color, &t.Style, &t.Chapter, &t.Sort, &t.Progress)
		if color != nil {
			c := int(*color)
			t.Color = &c
		}
		return t, err
	})
}

// SeedTypes adds these types where the owner has none yet with that key.
func (s *Store) SeedTypes(ctx context.Context, ownerID string, types []ItemType) error {
	batch := &pgx.Batch{}
	for _, t := range types {
		batch.Queue(`insert into item_types (owner_id, key, name, color, style, chapter, sort, progress)
		             values ($1, $2, $3, $4, $5, $6, $7, $8) on conflict do nothing`,
			ownerID, t.Key, t.Name, t.Color, t.Style, t.Chapter, t.Sort, t.Progress)
	}
	return s.Pool.SendBatch(ctx, batch).Close()
}

func (s *Store) PutType(ctx context.Context, ownerID string, t ItemType) error {
	_, err := s.Pool.Exec(ctx,
		`insert into item_types (owner_id, key, name, color, style, chapter, sort, progress)
		 values ($1, $2, $3, $4, $5, $6, $7, $8)
		 on conflict (owner_id, key) do update
		   set name = excluded.name, color = excluded.color, style = excluded.style,
		       chapter = excluded.chapter, sort = excluded.sort, progress = excluded.progress`,
		ownerID, t.Key, t.Name, t.Color, t.Style, t.Chapter, t.Sort, t.Progress)
	return err
}

func (s *Store) DeleteType(ctx context.Context, ownerID, key string) error {
	_, err := s.Pool.Exec(ctx, `delete from item_types where owner_id = $1 and key = $2`, ownerID, key)
	return err
}

// TypesUsed lists the "type:" keys the owner's items carry.
func (s *Store) TypesUsed(ctx context.Context, ownerID string) ([]string, error) {
	rows, err := s.Pool.Query(ctx,
		`select distinct substr(t, 6) from items, unnest(tags) as t
		 where owner_id = $1 and t like 'type:%' order by 1`, ownerID)
	if err != nil {
		return nil, err
	}
	return pgx.CollectRows(rows, pgx.RowTo[string])
}
