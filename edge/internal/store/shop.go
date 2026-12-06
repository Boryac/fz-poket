package store

import (
	"context"
	"database/sql"
	"fmt"
	"time"
)

// GetInventory returns the player's item quantities keyed by item id.
func (s *Store) GetInventory(ctx context.Context, playerID string) (map[string]int, error) {
	rows, err := s.DB.QueryContext(ctx,
		`SELECT item_id, qty FROM player_items WHERE player_id = ?`, playerID)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	out := make(map[string]int)
	for rows.Next() {
		var itemID string
		var qty int
		if err := rows.Scan(&itemID, &qty); err != nil {
			return nil, err
		}
		out[itemID] = qty
	}
	return out, rows.Err()
}

// PurchaseItem buys one item and spends dust inside a single transaction.
func (s *Store) PurchaseItem(ctx context.Context, playerID, itemID string, price int) (map[string]int, error) {
	tx, err := s.DB.BeginTx(ctx, nil)
	if err != nil {
		return nil, fmt.Errorf("begin tx: %w", err)
	}
	defer tx.Rollback()

	if err := s.PurchaseItemTx(ctx, tx, playerID, itemID, price); err != nil {
		return nil, err
	}
	if err := tx.Commit(); err != nil {
		return nil, err
	}
	return s.GetInventory(ctx, playerID)
}

// PurchaseItemTx checks dust, deducts it and credits one item.
func (s *Store) PurchaseItemTx(ctx context.Context, tx *sql.Tx, playerID, itemID string, price int) error {
	if price < 0 {
		return fmt.Errorf("invalid item price")
	}
	if err := s.SpendDustTx(ctx, tx, playerID, price); err != nil {
		return err
	}
	if price > 0 {
		if _, err := s.AppendLedgerTx(ctx, tx, playerID, CurrencyDust, -price,
			"shop", "item", itemID, ""); err != nil {
			return err
		}
	}
	_, err := tx.ExecContext(ctx,
		`INSERT INTO player_items (player_id, item_id, qty, updated_at) VALUES (?, ?, 1, ?)
		 ON CONFLICT(player_id, item_id) DO UPDATE SET qty = qty + 1, updated_at = ?`,
		playerID, itemID, time.Now().Unix(), time.Now().Unix())
	if err != nil {
		return fmt.Errorf("credit item: %w", err)
	}
	return nil
}

// SpendDustTx deducts dust across the player's POI balances exactly once.
// Balances are consumed in stable POI id order so retries are deterministic.
func (s *Store) SpendDustTx(ctx context.Context, tx *sql.Tx, playerID string, amount int) error {
	if amount < 0 {
		return fmt.Errorf("invalid dust amount")
	}
	if amount == 0 {
		return nil
	}
	rows, err := tx.QueryContext(ctx,
		`SELECT poi_id, amount FROM dust WHERE player_id = ? AND amount > 0 ORDER BY poi_id`, playerID)
	if err != nil {
		return fmt.Errorf("read dust: %w", err)
	}
	type balance struct {
		poiID  string
		amount int
	}
	var balances []balance
	total := 0
	for rows.Next() {
		var b balance
		if err := rows.Scan(&b.poiID, &b.amount); err != nil {
			rows.Close()
			return err
		}
		balances = append(balances, b)
		total += b.amount
	}
	if err := rows.Close(); err != nil {
		return err
	}
	if err := rows.Err(); err != nil {
		return err
	}
	if total < amount {
		return ErrNotEnoughDust
	}
	remaining := amount
	for _, b := range balances {
		if remaining == 0 {
			break
		}
		deduct := b.amount
		if deduct > remaining {
			deduct = remaining
		}
		if _, err := tx.ExecContext(ctx,
			`UPDATE dust SET amount = amount - ? WHERE player_id = ? AND poi_id = ?`,
			deduct, playerID, b.poiID); err != nil {
			return fmt.Errorf("spend dust: %w", err)
		}
		remaining -= deduct
	}
	if remaining != 0 {
		// A concurrent writer changed the balances after the read. Roll back so
		// the caller never silently under-charges.
		return ErrNotEnoughDust
	}
	return nil
}

// ConsumeItemTx removes one item from inventory. It reports false when none exist.
func (s *Store) ConsumeItemTx(ctx context.Context, tx *sql.Tx, playerID, itemID string) (bool, error) {
	res, err := tx.ExecContext(ctx,
		`UPDATE player_items SET qty = qty - 1, updated_at = ? WHERE player_id = ? AND item_id = ? AND qty > 0`,
		time.Now().Unix(), playerID, itemID)
	if err != nil {
		return false, err
	}
	n, _ := res.RowsAffected()
	return n > 0, nil
}

// SetPackBonusTx records the modifiers applied when a pack was generated.
func (s *Store) SetPackBonusTx(ctx context.Context, tx *sql.Tx, packID string, luckBoost bool, dustBonusPct int) error {
	luck := 0
	if luckBoost {
		luck = 1
	}
	_, err := tx.ExecContext(ctx,
		`INSERT INTO pack_bonuses (pack_id, luck_boost, dust_bonus_pct) VALUES (?, ?, ?)
		 ON CONFLICT(pack_id) DO UPDATE SET luck_boost = excluded.luck_boost, dust_bonus_pct = excluded.dust_bonus_pct`,
		packID, luck, dustBonusPct)
	if err != nil {
		return fmt.Errorf("set pack bonus: %w", err)
	}
	return nil
}

// GetPackBonus reads pack modifiers. Missing rows mean no bonus.
func (s *Store) GetPackBonus(ctx context.Context, playerID, packID string) (bool, int, error) {
	var luck, dust int
	err := s.DB.QueryRowContext(ctx,
		`SELECT pb.luck_boost, pb.dust_bonus_pct
		 FROM pack_bonuses pb JOIN packs p ON p.id = pb.pack_id
		 WHERE p.id = ? AND p.player_id = ?`,
		packID, playerID).Scan(&luck, &dust)
	if err != nil {
		if err == sql.ErrNoRows {
			return false, 0, nil
		}
		return false, 0, err
	}
	return luck == 1, dust, nil
}
