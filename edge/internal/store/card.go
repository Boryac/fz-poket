package store

import (
	"context"
	"database/sql"
	"errors"
	"fmt"
)

// UserCard is a card instance owned by a player.
type UserCard struct {
	ID           string `json:"id"`
	PlayerID     string `json:"-"`
	PackID       string `json:"pack_id"`
	CardDefID    string `json:"card_def_id"`
	PoiID        string `json:"poi_id"`
	ObtainedAt   int64  `json:"obtained_at"`
	Source       string `json:"source"`
	IsNew        bool   `json:"is_new"`
	Settled      bool   `json:"settled"`
	Decomposed   bool   `json:"decomposed"`
	DecomposedAt int64  `json:"decomposed_at,omitempty"`
}

// OwnedCardDef records whether a player owns a card definition.
type OwnedCardDef struct {
	CardDefID string
	Count     int
}

// OwnedCardDefs returns card definition ids the player owns.
func (s *Store) OwnedCardDefs(ctx context.Context, playerID string) (map[string]int, error) {
	rows, err := s.DB.QueryContext(ctx,
		`SELECT card_def_id, COUNT(*) FROM user_cards WHERE player_id = ? AND decomposed = 0 GROUP BY card_def_id`, playerID)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	out := map[string]int{}
	for rows.Next() {
		var id string
		var n int
		if err := rows.Scan(&id, &n); err != nil {
			return nil, err
		}
		out[id] = n
	}
	return out, rows.Err()
}

// InsertUserCard inserts a card row; is_new computed against existing ownership.
func (s *Store) InsertUserCard(ctx context.Context, tx *sql.Tx, c *UserCard) (bool, error) {
	var existing int
	err := tx.QueryRowContext(ctx,
		`SELECT COUNT(*) FROM user_cards WHERE player_id = ? AND card_def_id = ? AND decomposed = 0`,
		c.PlayerID, c.CardDefID).Scan(&existing)
	if err != nil {
		return false, err
	}
	c.IsNew = existing == 0
	var packID any
	if c.PackID != "" {
		packID = c.PackID
	}
	if _, err := tx.ExecContext(ctx,
		`INSERT INTO user_cards (id, player_id, pack_id, card_def_id, poi_id, obtained_at, source, is_new, settled)
		 VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
		c.ID, c.PlayerID, packID, c.CardDefID, c.PoiID, c.ObtainedAt, c.Source, boolToInt(c.IsNew), 0); err != nil {
		return c.IsNew, fmt.Errorf("insert user card: %w", err)
	}
	return c.IsNew, nil
}

// ListUserCards returns the player's settled cards.
// pack_id is NULL for exchange-sourced cards; scan it as a nullable value.
func (s *Store) ListUserCards(ctx context.Context, playerID string) ([]*UserCard, error) {
	rows, err := s.DB.QueryContext(ctx,
		`SELECT id, player_id, pack_id, card_def_id, poi_id, obtained_at, source, is_new, settled, decomposed, decomposed_at
		 FROM user_cards WHERE player_id = ? AND decomposed = 0 ORDER BY obtained_at ASC`, playerID)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	var out []*UserCard
	for rows.Next() {
		var c UserCard
		var isNew, settled, decomposed int
		var packID sql.NullString
		var decomposedAt sql.NullInt64
		if err := rows.Scan(&c.ID, &c.PlayerID, &packID, &c.CardDefID, &c.PoiID, &c.ObtainedAt, &c.Source, &isNew, &settled, &decomposed, &decomposedAt); err != nil {
			return nil, err
		}
		c.PackID = packID.String
		c.IsNew = isNew == 1
		c.Settled = settled == 1
		c.Decomposed = decomposed == 1
		c.DecomposedAt = decomposedAt.Int64
		out = append(out, &c)
	}
	return out, rows.Err()
}

// UserCardByID loads a card row by its user card id.
func (s *Store) UserCardByID(ctx context.Context, playerID, id string) (*UserCard, error) {
	row := s.DB.QueryRowContext(ctx,
		`SELECT id, player_id, pack_id, card_def_id, poi_id, obtained_at, source, is_new, settled, decomposed, decomposed_at
		 FROM user_cards WHERE player_id = ? AND id = ?`,
		playerID, id)
	var c UserCard
	var isNew, settled, decomposed int
	var packID sql.NullString
	var decomposedAt sql.NullInt64
	if err := row.Scan(&c.ID, &c.PlayerID, &packID, &c.CardDefID, &c.PoiID, &c.ObtainedAt, &c.Source, &isNew, &settled, &decomposed, &decomposedAt); err != nil {
		if errors.Is(err, sql.ErrNoRows) {
			return nil, ErrNotFound
		}
		return nil, err
	}
	c.PackID = packID.String
	c.IsNew = isNew == 1
	c.Settled = settled == 1
	c.Decomposed = decomposed == 1
	c.DecomposedAt = decomposedAt.Int64
	return &c, nil
}

// CardRowForSettle returns one card row belonging to a pack (for settle/decompose).
func (s *Store) CardRowForSettle(ctx context.Context, playerID, packID, cardDefID string) (*UserCard, error) {
	row := s.DB.QueryRowContext(ctx,
		`SELECT id, player_id, pack_id, card_def_id, poi_id, obtained_at, source, is_new, settled, decomposed, decomposed_at
		 FROM user_cards WHERE player_id = ? AND pack_id = ? AND card_def_id = ?`,
		playerID, packID, cardDefID)
	var c UserCard
	var isNew, settled, decomposed int
	var decomposedAt sql.NullInt64
	if err := row.Scan(&c.ID, &c.PlayerID, &c.PackID, &c.CardDefID, &c.PoiID, &c.ObtainedAt, &c.Source, &isNew, &settled, &decomposed, &decomposedAt); err != nil {
		if errors.Is(err, sql.ErrNoRows) {
			return nil, ErrNotFound
		}
		return nil, err
	}
	c.IsNew = isNew == 1
	c.Settled = settled == 1
	c.Decomposed = decomposed == 1
	c.DecomposedAt = decomposedAt.Int64
	return &c, nil
}

// MarkSettled marks all cards of a pack settled.
func (s *Store) MarkSettled(ctx context.Context, playerID, packID string) error {
	res, err := s.DB.ExecContext(ctx,
		`UPDATE user_cards SET settled = 1 WHERE player_id = ? AND pack_id = ? AND settled = 0`,
		playerID, packID)
	if err != nil {
		return fmt.Errorf("mark settled: %w", err)
	}
	if n, _ := res.RowsAffected(); n == 0 {
		return ErrAlreadySettled
	}
	return nil
}

func boolToInt(b bool) int {
	if b {
		return 1
	}
	return 0
}
