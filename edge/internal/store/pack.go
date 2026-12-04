package store

import (
	"context"
	"database/sql"
	"encoding/json"
	"errors"
	"fmt"
	"time"

	"fzd/internal/auth"
)

type Pack struct {
	ID             string   `json:"id"`
	PlayerID       string   `json:"-"`
	PackType       string   `json:"pack_type"`
	PoiID          string   `json:"poi_id"`
	Seed           string   `json:"seed"`
	CardIDs        []string `json:"card_ids"`
	Status         string   `json:"status"`
	GrantedAt      int64    `json:"granted_at"`
	OpenedAt       *int64   `json:"opened_at,omitempty"`
	IdempotencyKey string   `json:"-"`
}

type PackGrant struct {
	Pack         *Pack
	PitySnapshot int
}

// CreatePack inserts a pack with a unique idempotency key.
func (s *Store) CreatePack(ctx context.Context, p *Pack) (*Pack, error) {
	cardIDs, err := json.Marshal(p.CardIDs)
	if err != nil {
		return nil, fmt.Errorf("marshal card ids: %w", err)
	}
	now := time.Now().Unix()
	_, err = s.DB.ExecContext(ctx,
		`INSERT INTO packs (id, player_id, pack_type, poi_id, seed, card_ids, status, granted_at, idempotency_key)
		 VALUES (?, ?, ?, ?, ?, ?, 'unopened', ?, ?)`,
		p.ID, p.PlayerID, p.PackType, p.PoiID, p.Seed, string(cardIDs), now, p.IdempotencyKey)
	if err != nil {
		return nil, fmt.Errorf("insert pack: %w", err)
	}
	p.Status = "unopened"
	p.GrantedAt = now
	return p, nil
}

// NewPackID returns a pack instance id.
func NewPackID() (string, error) {
	id, err := auth.NewPlayerID()
	if err != nil {
		return "", err
	}
	return "pack-" + id, nil
}

// GetPack loads a pack scoped to a player.
func (s *Store) GetPack(ctx context.Context, playerID, id string) (*Pack, error) {
	row := s.DB.QueryRowContext(ctx,
		`SELECT id, player_id, pack_type, poi_id, seed, card_ids, status, granted_at, opened_at, idempotency_key
		 FROM packs WHERE id = ? AND player_id = ?`, id, playerID)
	var p Pack
	var cardIDs string
	var openedAt sql.NullInt64
	if err := row.Scan(&p.ID, &p.PlayerID, &p.PackType, &p.PoiID, &p.Seed, &cardIDs, &p.Status, &p.GrantedAt, &openedAt, &p.IdempotencyKey); err != nil {
		if errors.Is(err, sql.ErrNoRows) {
			return nil, ErrNotFound
		}
		return nil, err
	}
	if err := json.Unmarshal([]byte(cardIDs), &p.CardIDs); err != nil {
		return nil, fmt.Errorf("unmarshal card ids: %w", err)
	}
	if openedAt.Valid {
		p.OpenedAt = &openedAt.Int64
	}
	return &p, nil
}

// OpenPack marks a pack opened, only if not yet opened. Returns false when already opened.
func (s *Store) OpenPack(ctx context.Context, playerID, id string) (bool, error) {
	res, err := s.DB.ExecContext(ctx,
		`UPDATE packs SET status = 'opened', opened_at = ? WHERE id = ? AND player_id = ? AND opened_at IS NULL`,
		time.Now().Unix(), id, playerID)
	if err != nil {
		return false, fmt.Errorf("open pack: %w", err)
	}
	n, _ := res.RowsAffected()
	return n > 0, nil
}

// ListPacks returns the player's packs (unopened first, then by grant time desc).
func (s *Store) ListPacks(ctx context.Context, playerID string) ([]*Pack, error) {
	rows, err := s.DB.QueryContext(ctx,
		`SELECT id, player_id, pack_type, poi_id, seed, card_ids, status, granted_at, opened_at, idempotency_key
		 FROM packs WHERE player_id = ? ORDER BY (opened_at IS NULL) DESC, granted_at DESC`, playerID)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	var out []*Pack
	for rows.Next() {
		var p Pack
		var cardIDs string
		var openedAt sql.NullInt64
		if err := rows.Scan(&p.ID, &p.PlayerID, &p.PackType, &p.PoiID, &p.Seed, &cardIDs, &p.Status, &p.GrantedAt, &openedAt, &p.IdempotencyKey); err != nil {
			return nil, err
		}
		if err := json.Unmarshal([]byte(cardIDs), &p.CardIDs); err != nil {
			return nil, err
		}
		if openedAt.Valid {
			p.OpenedAt = &openedAt.Int64
		}
		out = append(out, &p)
	}
	return out, rows.Err()
}
