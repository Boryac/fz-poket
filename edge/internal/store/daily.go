package store

import (
	"context"
	"database/sql"
	"fmt"
	"time"
)

// DailyUsed returns today's used count for a level (0 when not used yet).
func (s *Store) DailyUsed(ctx context.Context, playerID, level string) (int, error) {
	day := today()
	var used int
	err := s.DB.QueryRowContext(ctx,
		`SELECT used FROM daily_counters WHERE player_id = ? AND day = ? AND level = ?`,
		playerID, day, level).Scan(&used)
	if err != nil {
		if isNoRows(err) {
			return 0, nil
		}
		return 0, err
	}
	return used, nil
}

// IncrDailyUsed atomically increments today's counter for a level.
func (s *Store) IncrDailyUsed(ctx context.Context, tx *sql.Tx, playerID, level string) error {
	day := today()
	if _, err := tx.ExecContext(ctx,
		`INSERT INTO daily_counters (player_id, day, level, used) VALUES (?, ?, ?, 1)
		 ON CONFLICT(player_id, day, level) DO UPDATE SET used = used + 1`,
		playerID, day, level); err != nil {
		return fmt.Errorf("incr daily used: %w", err)
	}
	return nil
}

func today() string { return time.Now().Format("2006-01-02") }

func isNoRows(err error) bool { return err == sql.ErrNoRows }
