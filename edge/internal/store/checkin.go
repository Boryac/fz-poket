package store

import (
	"context"
	"database/sql"
	"errors"
	"fmt"
	"time"

	"fzd/internal/auth"
)

type Checkin struct {
	ID          string `json:"id"`
	PlayerID    string `json:"-"`
	PoiID       string `json:"poi_id"`
	StartedAt   int64  `json:"started_at"`
	CompletedAt *int64 `json:"completed_at,omitempty"`
	Result      string `json:"result"`
	FailReason  string `json:"fail_reason,omitempty"`
}

// CreateCheckin starts a pending check-in.
func (s *Store) CreateCheckin(ctx context.Context, playerID, poiID string) (*Checkin, error) {
	id, err := auth.NewPlayerID()
	if err != nil {
		return nil, err
	}
	now := time.Now().Unix()
	if _, err := s.DB.ExecContext(ctx,
		`INSERT INTO checkins (id, player_id, poi_id, started_at, result) VALUES (?, ?, ?, ?, 'pending')`,
		id, playerID, poiID, now); err != nil {
		return nil, fmt.Errorf("insert checkin: %w", err)
	}
	return &Checkin{ID: id, PlayerID: playerID, PoiID: poiID, StartedAt: now, Result: "pending"}, nil
}

// GetCheckin loads a check-in, scoped to the player.
func (s *Store) GetCheckin(ctx context.Context, playerID, id string) (*Checkin, error) {
	row := s.DB.QueryRowContext(ctx,
		`SELECT id, player_id, poi_id, started_at, completed_at, result, fail_reason
		 FROM checkins WHERE id = ? AND player_id = ?`, id, playerID)
	var c Checkin
	var completedAt sql.NullInt64
	var failReason sql.NullString
	if err := row.Scan(&c.ID, &c.PlayerID, &c.PoiID, &c.StartedAt, &completedAt, &c.Result, &failReason); err != nil {
		if errors.Is(err, sql.ErrNoRows) {
			return nil, ErrNotFound
		}
		return nil, err
	}
	if completedAt.Valid {
		c.CompletedAt = &completedAt.Int64
	}
	c.FailReason = failReason.String
	return &c, nil
}

// CompleteCheckin marks a check-in failed.
func (s *Store) CompleteCheckinFailed(ctx context.Context, playerID, id, reason string) error {
	res, err := s.DB.ExecContext(ctx,
		`UPDATE checkins SET result = 'failed', fail_reason = ? WHERE id = ? AND player_id = ? AND result = 'pending'`,
		reason, id, playerID)
	if err != nil {
		return fmt.Errorf("fail checkin: %w", err)
	}
	n, _ := res.RowsAffected()
	if n == 0 {
		return ErrNotFound
	}
	return nil
}
