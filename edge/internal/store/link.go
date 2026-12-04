package store

import (
	"context"
	"database/sql"
	"errors"
	"fmt"
	"time"
)

// LinkExchange is one idempotent cross-game exchange record.
type LinkExchange struct {
	SubjectID    string
	RequestID    string
	Direction    string
	PackageID    string
	CZPlayerID   string
	MainPlayerID string
	Reward       string
	Cost         int
	CreatedAt    int64
}

// LinkGrantTx records a one-time milestone reward for a subject. The bool
// reports whether this call inserted the row (false = already granted).
func (s *Store) LinkGrantTx(ctx context.Context, tx *sql.Tx, subjectID, rewardID, mainPlayerID string, amount int) (bool, error) {
	res, err := tx.ExecContext(ctx,
		`INSERT OR IGNORE INTO link_grants (subject_id, reward_id, main_player_id, amount, created_at)
		 VALUES (?, ?, ?, ?, ?)`,
		subjectID, rewardID, mainPlayerID, amount, time.Now().Unix())
	if err != nil {
		return false, fmt.Errorf("insert link grant: %w", err)
	}
	n, err := res.RowsAffected()
	if err != nil {
		return false, err
	}
	return n > 0, nil
}

// LinkGranted reports whether a subject already received a reward.
func (s *Store) LinkGranted(ctx context.Context, subjectID, rewardID string) (bool, error) {
	var n int
	err := s.DB.QueryRowContext(ctx,
		`SELECT COUNT(*) FROM link_grants WHERE subject_id = ? AND reward_id = ?`,
		subjectID, rewardID).Scan(&n)
	return n > 0, err
}

// LinkExchangeByRequest returns a previous exchange for idempotent retries.
func (s *Store) LinkExchangeByRequest(ctx context.Context, subjectID, requestID string) (*LinkExchange, error) {
	row := s.DB.QueryRowContext(ctx,
		`SELECT subject_id, request_id, direction, package_id, cz_player_id, main_player_id, reward, cost, created_at
		 FROM link_exchanges WHERE subject_id = ? AND request_id = ?`, subjectID, requestID)
	var e LinkExchange
	if err := row.Scan(&e.SubjectID, &e.RequestID, &e.Direction, &e.PackageID, &e.CZPlayerID,
		&e.MainPlayerID, &e.Reward, &e.Cost, &e.CreatedAt); err != nil {
		if errors.Is(err, sql.ErrNoRows) {
			return nil, ErrNotFound
		}
		return nil, err
	}
	return &e, nil
}

// LinkExchangeInsertTx records a completed exchange.
func (s *Store) LinkExchangeInsertTx(ctx context.Context, tx *sql.Tx, e *LinkExchange) error {
	_, err := tx.ExecContext(ctx,
		`INSERT INTO link_exchanges (subject_id, request_id, direction, package_id, cz_player_id, main_player_id, reward, cost, created_at)
		 VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
		e.SubjectID, e.RequestID, e.Direction, e.PackageID, e.CZPlayerID, e.MainPlayerID,
		e.Reward, e.Cost, time.Now().Unix())
	if err != nil {
		return fmt.Errorf("insert link exchange: %w", err)
	}
	return nil
}

// LinkDailyValue returns today's usage for a daily metric.
func (s *Store) LinkDailyValue(ctx context.Context, subjectID string, day, metric string) (int, error) {
	var n int
	err := s.DB.QueryRowContext(ctx,
		`SELECT COALESCE(value, 0) FROM link_daily WHERE subject_id = ? AND day = ? AND metric = ?`,
		subjectID, day, metric).Scan(&n)
	if errors.Is(err, sql.ErrNoRows) {
		return 0, nil
	}
	return n, err
}

// LinkDailyAddTx increments a daily metric.
func (s *Store) LinkDailyAddTx(ctx context.Context, tx *sql.Tx, subjectID, day, metric string, delta int) error {
	if delta <= 0 {
		return nil
	}
	_, err := tx.ExecContext(ctx,
		`INSERT INTO link_daily (subject_id, day, metric, value) VALUES (?, ?, ?, ?)
		 ON CONFLICT(subject_id, day, metric) DO UPDATE SET value = value + ?`,
		subjectID, day, metric, delta, delta)
	if err != nil {
		return fmt.Errorf("add link daily: %w", err)
	}
	return nil
}

// CreditItemTx adds items without charging dust.
func (s *Store) CreditItemTx(ctx context.Context, tx *sql.Tx, playerID, itemID string, qty int) error {
	if qty <= 0 {
		return fmt.Errorf("invalid item quantity")
	}
	_, err := tx.ExecContext(ctx,
		`INSERT INTO player_items (player_id, item_id, qty, updated_at) VALUES (?, ?, ?, ?)
		 ON CONFLICT(player_id, item_id) DO UPDATE SET qty = qty + ?, updated_at = ?`,
		playerID, itemID, qty, time.Now().Unix(), qty, time.Now().Unix())
	if err != nil {
		return fmt.Errorf("credit item: %w", err)
	}
	return nil
}

// CountSuccessfulCheckins returns the player's successful check-in count.
func (s *Store) CountSuccessfulCheckins(ctx context.Context, playerID string) (int, error) {
	var n int
	err := s.DB.QueryRowContext(ctx,
		`SELECT COUNT(*) FROM checkins WHERE player_id = ? AND result = 'success'`, playerID).Scan(&n)
	return n, err
}

// CountSuccessfulCheckinsToday returns today's successful check-ins.
func (s *Store) CountSuccessfulCheckinsToday(ctx context.Context, playerID string) (int, error) {
	dayStart := time.Date(time.Now().Year(), time.Now().Month(), time.Now().Day(), 0, 0, 0, 0, time.Local).Unix()
	var n int
	err := s.DB.QueryRowContext(ctx,
		`SELECT COUNT(*) FROM checkins WHERE player_id = ? AND result = 'success' AND completed_at >= ?`,
		playerID, dayStart).Scan(&n)
	return n, err
}

// CountOpenedPacks returns how many packs the player opened.
func (s *Store) CountOpenedPacks(ctx context.Context, playerID string) (int, error) {
	var n int
	err := s.DB.QueryRowContext(ctx,
		`SELECT COUNT(*) FROM packs WHERE player_id = ? AND status = 'opened'`, playerID).Scan(&n)
	return n, err
}
