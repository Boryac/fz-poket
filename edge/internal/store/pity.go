package store

import (
	"context"
	"database/sql"
)

// PityState is the per pack-type pity counter (packs since last SSR).
type PityState struct {
	PackType      string `json:"pack_type"`
	PacksSinceSsr int    `json:"packs_since_ssr"`
}

// GetPity loads pity state for a pack type (0 when absent).
func (s *Store) GetPity(ctx context.Context, playerID, packType string) (int, error) {
	var n int
	err := s.DB.QueryRowContext(ctx,
		`SELECT packs_since_ssr FROM pity WHERE player_id = ? AND pack_type = ?`,
		playerID, packType).Scan(&n)
	if err != nil {
		if isNoRows(err) {
			return 0, nil
		}
		return 0, err
	}
	return n, nil
}

// UpsertPity inserts or updates pity state inside a transaction.
func (s *Store) UpsertPity(ctx context.Context, tx *sql.Tx, playerID, packType string, packsSinceSsr int) error {
	if _, err := tx.ExecContext(ctx,
		`INSERT INTO pity (player_id, pack_type, packs_since_ssr) VALUES (?, ?, ?)
		 ON CONFLICT(player_id, pack_type) DO UPDATE SET packs_since_ssr = ?`,
		playerID, packType, packsSinceSsr, packsSinceSsr); err != nil {
		return err
	}
	return nil
}

// ListPity returns pity state for all pack types the player has opened.
func (s *Store) ListPity(ctx context.Context, playerID string) ([]PityState, error) {
	rows, err := s.DB.QueryContext(ctx,
		`SELECT pack_type, packs_since_ssr FROM pity WHERE player_id = ?`, playerID)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	var out []PityState
	for rows.Next() {
		var p PityState
		if err := rows.Scan(&p.PackType, &p.PacksSinceSsr); err != nil {
			return nil, err
		}
		out = append(out, p)
	}
	return out, rows.Err()
}
