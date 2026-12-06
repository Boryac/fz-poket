package store

import (
	"context"
	"crypto/rand"
	"database/sql"
	"encoding/hex"
	"errors"
	"fmt"
	"time"

	"fzd/internal/auth"
)

type Player struct {
	ID            string
	CreatedAt     int64
	RecoveryToken string
	DisplayName   string
	Avatar        string
}

func (s *Store) CreatePlayer(ctx context.Context) (*Player, error) {
	id, err := auth.NewPlayerID()
	if err != nil {
		return nil, err
	}
	secret, err := auth.NewRecoverySecret()
	if err != nil {
		return nil, err
	}
	now := time.Now().Unix()
	if _, err := s.DB.ExecContext(ctx,
		`INSERT INTO players (id, created_at, recovery_secret) VALUES (?, ?, ?)`,
		id, now, secret); err != nil {
		return nil, fmt.Errorf("insert player: %w", err)
	}
	return &Player{ID: id, CreatedAt: now, RecoveryToken: secret}, nil
}

func (s *Store) GetPlayer(ctx context.Context, id string) (*Player, error) {
	row := s.DB.QueryRowContext(ctx,
		`SELECT id, created_at, recovery_secret, display_name, avatar FROM players WHERE id = ?`, id)
	var p Player
	if err := row.Scan(&p.ID, &p.CreatedAt, &p.RecoveryToken, &p.DisplayName, &p.Avatar); err != nil {
		if errors.Is(err, sql.ErrNoRows) {
			return nil, ErrNotFound
		}
		return nil, err
	}
	return &p, nil
}

// UpdateProfile stores the player-facing display name and avatar id.
func (s *Store) UpdateProfile(ctx context.Context, playerID, displayName, avatar string) error {
	res, err := s.DB.ExecContext(ctx,
		`UPDATE players SET display_name = ?, avatar = ? WHERE id = ?`,
		displayName, avatar, playerID)
	if err != nil {
		return fmt.Errorf("update profile: %w", err)
	}
	n, _ := res.RowsAffected()
	if n == 0 {
		return ErrNotFound
	}
	return nil
}

func (s *Store) CreateSession(ctx context.Context, playerID string) (string, error) {
	tok, err := auth.NewSessionToken()
	if err != nil {
		return "", err
	}
	hash := auth.HashToken(tok)
	now := time.Now().Unix()
	expires := now + 7*24*3600
	if _, err := s.DB.ExecContext(ctx,
		`INSERT INTO sessions (token_hash, player_id, created_at, expires_at) VALUES (?, ?, ?, ?)`,
		hash, playerID, now, expires); err != nil {
		return "", fmt.Errorf("insert session: %w", err)
	}
	return tok, nil
}

func (s *Store) PlayerFromSession(ctx context.Context, tok string) (*Player, error) {
	hash := auth.HashToken(tok)
	var playerID string
	err := s.DB.QueryRowContext(ctx,
		`SELECT player_id FROM sessions WHERE token_hash = ? AND expires_at > ?`,
		hash, time.Now().Unix()).Scan(&playerID)
	if err != nil {
		if errors.Is(err, sql.ErrNoRows) {
			return nil, ErrNotFound
		}
		return nil, err
	}
	return s.GetPlayer(ctx, playerID)
}

func (s *Store) RecoverPlayer(ctx context.Context, secret string) (*Player, error) {
	row := s.DB.QueryRowContext(ctx,
		`SELECT id FROM players WHERE recovery_secret = ?`, secret)
	var id string
	if err := row.Scan(&id); err != nil {
		if errors.Is(err, sql.ErrNoRows) {
			return nil, ErrNotFound
		}
		return nil, err
	}
	return s.GetPlayer(ctx, id)
}

func randHex(n int) (string, error) {
	b := make([]byte, n)
	if _, err := rand.Read(b); err != nil {
		return "", err
	}
	return hex.EncodeToString(b), nil
}
