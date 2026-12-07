package store

import (
	"context"
	"database/sql"
	"encoding/json"
	"errors"
	"fmt"
	"time"
)

// CreatePackTx inserts a pack inside a transaction.
func (s *Store) CreatePackTx(ctx context.Context, tx *sql.Tx, p *Pack) (*Pack, error) {
	cardIDs, err := json.Marshal(p.CardIDs)
	if err != nil {
		return nil, fmt.Errorf("marshal card ids: %w", err)
	}
	now := time.Now().Unix()
	_, err = tx.ExecContext(ctx,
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

// GetPityTx loads pity state inside a transaction.
func (s *Store) GetPityTx(ctx context.Context, tx *sql.Tx, playerID, packType string) (int, error) {
	var n int
	err := tx.QueryRowContext(ctx,
		`SELECT ssr_count FROM pity WHERE player_id = ? AND pack_type = ?`,
		playerID, packType).Scan(&n)
	if err != nil {
		if errors.Is(err, sql.ErrNoRows) {
			return 0, nil
		}
		return 0, err
	}
	return n, nil
}

// UpsertPityTx inserts or updates pity state inside a transaction.
func (s *Store) UpsertPityTx(ctx context.Context, tx *sql.Tx, playerID, packType string, packsSinceSsr int) error {
	_, err := tx.ExecContext(ctx,
		`INSERT INTO pity (player_id, pack_type, packs_since_ssr, ssr_count) VALUES (?, ?, ?, ?)
		 ON CONFLICT(player_id, pack_type) DO UPDATE SET packs_since_ssr = ?, ssr_count = ?`,
		playerID, packType, packsSinceSsr, packsSinceSsr, packsSinceSsr, packsSinceSsr)
	return err
}

// IncrDailyUsedTx increments today's counter inside a transaction.
func (s *Store) IncrDailyUsedTx(ctx context.Context, tx *sql.Tx, playerID, level string) error {
	day := today()
	_, err := tx.ExecContext(ctx,
		`INSERT INTO daily_counters (player_id, day, level, used) VALUES (?, ?, ?, 1)
		 ON CONFLICT(player_id, day, level) DO UPDATE SET used = used + 1`,
		playerID, day, level)
	if err != nil {
		return fmt.Errorf("incr daily used: %w", err)
	}
	return nil
}

// ListCheckins returns the player's check-in history (newest first).
func (s *Store) ListCheckins(ctx context.Context, playerID string) ([]Checkin, error) {
	rows, err := s.DB.QueryContext(ctx,
		`SELECT id, poi_id, started_at, completed_at, result, fail_reason
		 FROM checkins WHERE player_id = ? ORDER BY started_at DESC`, playerID)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	var out []Checkin
	for rows.Next() {
		var c Checkin
		var completedAt sql.NullInt64
		var failReason sql.NullString
		if err := rows.Scan(&c.ID, &c.PoiID, &c.StartedAt, &completedAt, &c.Result, &failReason); err != nil {
			return nil, err
		}
		if completedAt.Valid {
			c.CompletedAt = &completedAt.Int64
		}
		c.FailReason = failReason.String
		out = append(out, c)
	}
	return out, rows.Err()
}
