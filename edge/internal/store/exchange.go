package store

import (
	"context"
	"database/sql"
	"encoding/json"
	"errors"
	"fmt"
	"time"

	"fzd/internal/auth"
)

// MonthlyExchangeCount returns the number of exchanges in the current month.
func (s *Store) MonthlyExchangeCount(ctx context.Context, playerID string) (int, error) {
	now := time.Now()
	monthStart := time.Date(now.Year(), now.Month(), 1, 0, 0, 0, 0, time.Local).Unix()
	var n int
	err := s.DB.QueryRowContext(ctx,
		`SELECT COUNT(*) FROM packs
		 WHERE player_id = ? AND id LIKE 'pack-exc-%' AND granted_at >= ?`,
		playerID, monthStart).Scan(&n)
	if err != nil {
		return 0, err
	}
	return n, nil
}

// ExchangeCost returns the dust cost for exchanging a pack of the given type.
// S/A/B tiered pricing; unknown types fall back to the B price.
func ExchangeCost(packType string) int {
	switch packType {
	case "S":
		return 300
	case "A":
		return 180
	default:
		return 120
	}
}

// ExchangePack grants an unopened pack via exchange, spending dust.
// cardIDs are pre-resolved by the caller (rarity → card id mapping lives in the api package).
// Returns ErrNotEnoughDust.
func (s *Store) ExchangePack(ctx context.Context, playerID, packType, poiID string, cardIDs []string) (*Pack, error) {
	tx, err := s.DB.BeginTx(ctx, nil)
	if err != nil {
		return nil, fmt.Errorf("begin tx: %w", err)
	}
	defer tx.Rollback()

	id := "pack-exc-" + newExchangePackID()
	if err := s.ExchangePackTx(ctx, tx, playerID, packType, poiID, cardIDs, id); err != nil {
		return nil, err
	}
	if err := tx.Commit(); err != nil {
		return nil, err
	}
	return s.GetPack(ctx, playerID, id)
}

// ExchangePackTx performs the exchange inside an existing transaction.
// id is the caller-generated pack id (deterministic retry key).
func (s *Store) ExchangePackTx(ctx context.Context, tx *sql.Tx, playerID, packType, poiID string, cardIDs []string, id string) error {
	cost := ExchangeCost(packType)
	// Check and spend the total across POI dust accounts exactly once.
	if err := s.SpendDustTx(ctx, tx, playerID, cost); err != nil {
		return err
	}
	if _, err := s.AppendLedgerTx(ctx, tx, playerID, CurrencyDust, -cost,
		"exchange_pack", "pack", id, "exchange-pack:"+id); err != nil {
		return err
	}
	cardIDsJSON, err := json.Marshal(cardIDs)
	if err != nil {
		return fmt.Errorf("marshal card ids: %w", err)
	}
	seed := "exc-" + id
	if _, err := tx.ExecContext(ctx,
		`INSERT INTO packs (id, player_id, pack_type, poi_id, seed, card_ids, status, granted_at, idempotency_key)
		 VALUES (?, ?, ?, ?, ?, ?, 'unopened', ?, ?)`,
		id, playerID, packType, poiID, seed, string(cardIDsJSON), time.Now().Unix(), id); err != nil {
		return fmt.Errorf("insert exchange pack: %w", err)
	}
	return nil
}

// ErrPackNotFound is returned when a pack lookup fails.
var ErrPackNotFound = errors.New("pack not found")

func newExchangePackID() string {
	id, err := auth.NewPlayerID()
	if err != nil {
		return fmt.Sprintf("exc-%d", time.Now().UnixNano())
	}
	return id
}
