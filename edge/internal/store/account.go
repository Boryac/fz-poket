package store

import (
	"context"
	"database/sql"
	"errors"
	"fmt"
	"strings"
	"time"
)

// Account links a player to a username/password credential pair.
type Account struct {
	PlayerID     string
	Username     string
	PasswordHash string
	CreatedAt    int64
	UpdatedAt    int64
}

// ErrAccountExists is returned when the username is already taken.
var ErrAccountExists = errors.New("username exists")

func (s *Store) CreateAccount(ctx context.Context, playerID, username, passwordHash string) (*Account, error) {
	now := time.Now().Unix()
	_, err := s.DB.ExecContext(ctx,
		`INSERT INTO accounts (player_id, username, password_hash, created_at, updated_at)
		 VALUES (?, ?, ?, ?, ?)`,
		playerID, username, passwordHash, now, now)
	if err != nil {
		if isUniqueViolation(err) {
			return nil, ErrAccountExists
		}
		return nil, fmt.Errorf("insert account: %w", err)
	}
	return &Account{PlayerID: playerID, Username: username, PasswordHash: passwordHash, CreatedAt: now, UpdatedAt: now}, nil
}

func (s *Store) AccountByUsername(ctx context.Context, username string) (*Account, error) {
	row := s.DB.QueryRowContext(ctx,
		`SELECT player_id, username, password_hash, created_at, updated_at
		 FROM accounts WHERE username = ? COLLATE NOCASE`, username)
	return scanAccount(row)
}

func (s *Store) AccountByPlayer(ctx context.Context, playerID string) (*Account, error) {
	row := s.DB.QueryRowContext(ctx,
		`SELECT player_id, username, password_hash, created_at, updated_at
		 FROM accounts WHERE player_id = ?`, playerID)
	return scanAccount(row)
}

func (s *Store) UpdatePassword(ctx context.Context, playerID, passwordHash string) error {
	res, err := s.DB.ExecContext(ctx,
		`UPDATE accounts SET password_hash = ?, updated_at = ? WHERE player_id = ?`,
		passwordHash, time.Now().Unix(), playerID)
	if err != nil {
		return fmt.Errorf("update password: %w", err)
	}
	n, _ := res.RowsAffected()
	if n == 0 {
		return ErrNotFound
	}
	return nil
}

func (s *Store) DeleteSession(ctx context.Context, tokenHash string) error {
	_, err := s.DB.ExecContext(ctx, `DELETE FROM sessions WHERE token_hash = ?`, tokenHash)
	return err
}

func (s *Store) DeletePlayerSessions(ctx context.Context, playerID string) error {
	_, err := s.DB.ExecContext(ctx, `DELETE FROM sessions WHERE player_id = ?`, playerID)
	return err
}

func (s *Store) CleanupExpiredSessions(ctx context.Context) error {
	_, err := s.DB.ExecContext(ctx, `DELETE FROM sessions WHERE expires_at <= ?`, time.Now().Unix())
	return err
}

func scanAccount(row *sql.Row) (*Account, error) {
	var a Account
	if err := row.Scan(&a.PlayerID, &a.Username, &a.PasswordHash, &a.CreatedAt, &a.UpdatedAt); err != nil {
		if errors.Is(err, sql.ErrNoRows) {
			return nil, ErrNotFound
		}
		return nil, err
	}
	return &a, nil
}

func isUniqueViolation(err error) bool {
	// modernc.org/sqlite exposes the constraint text; avoid importing driver internals.
	msg := err.Error()
	return strings.Contains(msg, "UNIQUE constraint failed") || strings.Contains(msg, "constraint failed")
}
