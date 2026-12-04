package store

import (
	"context"
	"database/sql"
	"fmt"
)

// DustBalance is dust held per POI (dust is split by POI account).
type DustBalance struct {
	PoiID  string `json:"poiId"`
	Amount int    `json:"amount"`
}

// AddDust credits dust to a POI account inside a transaction.
func (s *Store) AddDust(ctx context.Context, tx *sql.Tx, playerID, poiID string, amount int) error {
	if _, err := tx.ExecContext(ctx,
		`INSERT INTO dust (player_id, poi_id, amount) VALUES (?, ?, ?)
		 ON CONFLICT(player_id, poi_id) DO UPDATE SET amount = amount + ?`,
		playerID, poiID, amount, amount); err != nil {
		return fmt.Errorf("add dust: %w", err)
	}
	return nil
}

// ListDust returns per-POI dust balances for a player.
func (s *Store) ListDust(ctx context.Context, playerID string) ([]DustBalance, error) {
	rows, err := s.DB.QueryContext(ctx,
		`SELECT poi_id, amount FROM dust WHERE player_id = ? ORDER BY poi_id`, playerID)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	var out []DustBalance
	for rows.Next() {
		var d DustBalance
		if err := rows.Scan(&d.PoiID, &d.Amount); err != nil {
			return nil, err
		}
		out = append(out, d)
	}
	return out, rows.Err()
}

// TotalDust sums all POI dust accounts.
func (s *Store) TotalDust(ctx context.Context, playerID string) (int, error) {
	var total int
	err := s.DB.QueryRowContext(ctx,
		`SELECT COALESCE(SUM(amount), 0) FROM dust WHERE player_id = ?`, playerID).Scan(&total)
	return total, err
}
