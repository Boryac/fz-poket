package store

import (
	"context"
	"fmt"
	"time"
)

// SpendDustAtomic deducts `amount` dust across a player's POI dust accounts and writes economy_ledger idempotently.
func (s *Store) SpendDustAtomic(ctx context.Context, playerID string, amount int, source, refID, idemKey string) error {
	if amount <= 0 {
		return nil
	}
	tx, err := s.DB.BeginTx(ctx, nil)
	if err != nil {
		return err
	}
	defer tx.Rollback()

	var existing int
	if err := tx.QueryRowContext(ctx, `SELECT COUNT(1) FROM economy_ledger WHERE idem_key = ?`, idemKey).Scan(&existing); err == nil && existing > 0 {
		return nil
	}

	var total int
	if err := tx.QueryRowContext(ctx, `SELECT COALESCE(SUM(amount), 0) FROM dust WHERE player_id = ?`, playerID).Scan(&total); err != nil {
		return err
	}
	if total < amount {
		return fmt.Errorf("坊巷尘不足（需要 %d，当前 %d）", amount, total)
	}

	rows, err := tx.QueryContext(ctx, `SELECT poi_id, amount FROM dust WHERE player_id = ? AND amount > 0 ORDER BY amount DESC`, playerID)
	if err != nil {
		return err
	}
	type rowItem struct {
		poi string
		amt int
	}
	var list []rowItem
	for rows.Next() {
		var r rowItem
		if rows.Scan(&r.poi, &r.amt) == nil {
			list = append(list, r)
		}
	}
	rows.Close()

	remain := amount
	for _, r := range list {
		if remain <= 0 {
			break
		}
		take := r.amt
		if take > remain {
			take = remain
		}
		if _, err := tx.ExecContext(ctx, `UPDATE dust SET amount = amount - ? WHERE player_id = ? AND poi_id = ?`, take, playerID, r.poi); err != nil {
			return err
		}
		remain -= take
	}

	balanceAfter := total - amount
	_, err = tx.ExecContext(ctx,
		`INSERT INTO economy_ledger (player_id, currency, delta, balance_after, source, ref_type, ref_id, idem_key, created_at)
		 VALUES (?, 'dust', ?, ?, ?, 'tft', ?, ?, ?)`,
		playerID, -amount, balanceAfter, source, refID, idemKey, time.Now().Unix())
	if err != nil {
		return err
	}
	return tx.Commit()
}

// CreditDustAtomic credits `amount` dust to poi-sanfang and records economy_ledger idempotently.
func (s *Store) CreditDustAtomic(ctx context.Context, playerID string, amount int, source, refID, idemKey string) error {
	if amount <= 0 {
		return nil
	}
	tx, err := s.DB.BeginTx(ctx, nil)
	if err != nil {
		return err
	}
	defer tx.Rollback()

	var existing int
	if err := tx.QueryRowContext(ctx, `SELECT COUNT(1) FROM economy_ledger WHERE idem_key = ?`, idemKey).Scan(&existing); err == nil && existing > 0 {
		return nil
	}
	if err := s.AddDust(ctx, tx, playerID, "poi-sanfang", amount); err != nil {
		return err
	}
	var total int
	_ = tx.QueryRowContext(ctx, `SELECT COALESCE(SUM(amount), 0) FROM dust WHERE player_id = ?`, playerID).Scan(&total)
	_, err = tx.ExecContext(ctx,
		`INSERT INTO economy_ledger (player_id, currency, delta, balance_after, source, ref_type, ref_id, idem_key, created_at)
		 VALUES (?, 'dust', ?, ?, ?, 'tft', ?, ?, ?)`,
		playerID, amount, total, source, refID, idemKey, time.Now().Unix())
	if err != nil {
		return err
	}
	return tx.Commit()
}

// AddTftMonthlyScore records Mindu Battle rank points into battle_monthly_scores.
func (s *Store) AddTftMonthlyScore(ctx context.Context, monthKey, playerID string, score int, win bool) error {
	w := 0
	if win {
		w = 1
	}
	now := time.Now().Unix()
	_, err := s.DB.ExecContext(ctx,
		`INSERT INTO battle_monthly_scores (month_key, player_id, total_score, wins, matches, best_match_score, updated_at)
		 VALUES (?, ?, ?, ?, 1, ?, ?)
		 ON CONFLICT(month_key, player_id) DO UPDATE SET
		   total_score = total_score + excluded.total_score,
		   wins = wins + excluded.wins,
		   matches = matches + 1,
		   best_match_score = MAX(best_match_score, excluded.best_match_score),
		   updated_at = excluded.updated_at`,
		monthKey, playerID, score, w, score, now)
	return err
}
