package store

import (
	"context"
	"database/sql"
	"errors"
	"fmt"
	"time"

	"fzd/internal/auth"
)

// SettleResult is the summary returned by settle.
type SettleResult struct {
	Settled    bool          `json:"settled"`
	DustEarned int           `json:"dust_earned"`
	NewCards   []SettledCard `json:"new_cards"`
	Duplicates []SettledCard `json:"duplicates"`
}

// SettledCard is a card row with the dust value applied.
type SettledCard struct {
	CardDefID string `json:"card_def_id"`
	Name      string `json:"name"`
	Rarity    string `json:"rarity"`
	IsNew     bool   `json:"is_new"`
	Dust      int    `json:"dust"`
}

// SettlePackTx writes user_cards + dust in one transaction. Idempotent via settled flag.
func (s *Store) SettlePackTx(ctx context.Context, playerID string, pack *Pack) (*SettleResult, error) {
	tx, err := s.DB.BeginTx(ctx, nil)
	if err != nil {
		return nil, err
	}
	defer tx.Rollback()

	result, err := s.settlePackTx(ctx, tx, playerID, pack)
	if err != nil {
		return nil, err
	}
	return result, tx.Commit()
}

func (s *Store) settlePackTx(ctx context.Context, tx *sql.Tx, playerID string, pack *Pack) (*SettleResult, error) {
	// idempotency: skip when already settled (any card of this pack is settled)
	var settled int
	if err := tx.QueryRowContext(ctx,
		`SELECT COUNT(*) FROM user_cards WHERE player_id = ? AND pack_id = ? AND settled = 1`,
		playerID, pack.ID).Scan(&settled); err != nil && !errors.Is(err, sql.ErrNoRows) {
		return nil, err
	}
	if settled > 0 {
		return nil, ErrAlreadySettled
	}

	res := &SettleResult{Settled: true}

	// track card defs already inserted in this pack (UNIQUE(pack_id, card_def_id))
	inserted := make(map[string]bool)
	for _, cardDefID := range pack.CardIDs {
		if inserted[cardDefID] {
			// duplicate card face within one pack: not stored as a separate row;
			// counted as a duplicate for the settle summary only.
			res.Duplicates = append(res.Duplicates, SettledCard{CardDefID: cardDefID, IsNew: false, Dust: 0})
			continue
		}
		c := &UserCard{
			ID:         newUserCardID(),
			PlayerID:   playerID,
			PackID:     pack.ID,
			CardDefID:  cardDefID,
			PoiID:      pack.PoiID,
			ObtainedAt: time.Now().Unix(),
			Source:     "pack",
		}
		isNew, err := s.InsertUserCard(ctx, tx, c)
		if err != nil {
			return nil, err
		}
		entry := SettledCard{CardDefID: cardDefID, IsNew: isNew, Dust: 0}
		if isNew {
			res.NewCards = append(res.NewCards, entry)
		} else {
			res.Duplicates = append(res.Duplicates, entry)
		}
	}

	if _, err := tx.ExecContext(ctx,
		`UPDATE user_cards SET settled = 1 WHERE player_id = ? AND pack_id = ?`,
		playerID, pack.ID); err != nil {
		return nil, fmt.Errorf("mark settled: %w", err)
	}
	return res, nil
}

// SettlePackSummary recomputes the summary for an already-settled pack (idempotent read).
func (s *Store) SettlePackSummary(ctx context.Context, playerID string, pack *Pack) (bool, int, []SettledCard, []SettledCard, error) {
	_, bonusPct, bonusErr := s.GetPackBonus(ctx, playerID, pack.ID)
	if bonusErr != nil {
		return false, 0, nil, nil, bonusErr
	}
	rows, err := s.DB.QueryContext(ctx,
		`SELECT card_def_id, is_new FROM user_cards WHERE player_id = ? AND pack_id = ?`,
		playerID, pack.ID)
	if err != nil {
		return false, 0, nil, nil, err
	}
	defer rows.Close()
	var newCards, dups []SettledCard
	dust := 0
	for rows.Next() {
		var cardDefID string
		var isNew int
		if err := rows.Scan(&cardDefID, &isNew); err != nil {
			return false, 0, nil, nil, err
		}
		entry := SettledCard{CardDefID: cardDefID, IsNew: isNew == 1, Dust: 0}
		if entry.IsNew {
			newCards = append(newCards, entry)
		} else {
			d := dustForRarity(cardDefID) * (100 + bonusPct) / 100
			entry.Dust = d
			dust += d
			dups = append(dups, entry)
		}
	}
	return true, dust, newCards, dups, rows.Err()
}

// DecomposeCardTx marks a single card settled and awards dust (daily-capped).
func (s *Store) DecomposeCardTx(ctx context.Context, playerID string, card *UserCard, reward int) error {
	tx, err := s.DB.BeginTx(ctx, nil)
	if err != nil {
		return err
	}
	defer tx.Rollback()

	earnedToday, err := s.decomposeEarnedToday(ctx, tx, playerID)
	if err != nil {
		return err
	}
	if earnedToday+reward > 300 {
		return ErrDailyExhausted
	}
	if _, err := tx.ExecContext(ctx,
		`UPDATE user_cards SET settled = 1 WHERE id = ?`, card.ID); err != nil {
		return err
	}
	if err := s.AddDust(ctx, tx, playerID, card.PoiID, reward); err != nil {
		return err
	}
	return tx.Commit()
}

func (s *Store) decomposeEarnedToday(ctx context.Context, tx *sql.Tx, playerID string) (int, error) {
	dayStart := time.Date(time.Now().Year(), time.Now().Month(), time.Now().Day(), 0, 0, 0, 0, time.Local).Unix()
	var n int
	err := tx.QueryRowContext(ctx,
		`SELECT COALESCE(SUM(amount), 0) FROM dust WHERE player_id = ? AND poi_id IN
		 (SELECT poi_id FROM user_cards WHERE player_id = ? AND settled = 1
		  AND obtained_at >= ?)`,
		playerID, playerID, dayStart).Scan(&n)
	if err != nil {
		return 0, err
	}
	return n, nil
}

func dustForRarity(cardDefID string) int {
	// resolved via api package content; keep a local mirror of odds.json economy
	return dustValue(cardDefID)
}

// DustValueFn resolves dust per duplicate for a card id (set by the api package).
var DustValueFn func(cardDefID string) int

func dustValue(cardDefID string) int {
	if DustValueFn != nil {
		return DustValueFn(cardDefID)
	}
	return 0
}

func newUserCardID() string {
	id, err := auth.NewPlayerID()
	if err != nil {
		return fmt.Sprintf("uc-%d", time.Now().UnixNano())
	}
	return "uc-" + id
}
