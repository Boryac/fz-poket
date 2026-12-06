package store

// 主程序与副玩法共用一套经济事实源：
//   - 坊巷尘仍按 POI 分账，总和是主钱包；
//   - 碎片使用单一钱包（fragments），菜总存档里的 fragments 只是镜像；
//   - 每一笔变动写入 economy_ledger，带来源、业务引用与幂等键。
// 客户端本地预测的尘/碎片变更，在存档 PUT 时按差分落库并被服务端余额覆盖。

import (
	"context"
	"database/sql"
	"encoding/json"
	"errors"
	"fmt"
	"time"
)

const (
	CurrencyDust     = "dust"
	CurrencyFragment = "fragment"
)

// ErrNotEnoughFragments means the shared fragment wallet cannot fund a spend.
var ErrNotEnoughFragments = errors.New("not enough fragments")

// LedgerEntry is one traceable currency movement.
type LedgerEntry struct {
	ID           int64  `json:"id"`
	PlayerID     string `json:"playerId"`
	Currency     string `json:"currency"`
	Delta        int    `json:"delta"`
	BalanceAfter int    `json:"balanceAfter"`
	Source       string `json:"source"`
	RefType      string `json:"refType,omitempty"`
	RefID        string `json:"refId,omitempty"`
	CreatedAt    int64  `json:"createdAt"`
}

func fragmentBalanceQuery(ctx context.Context, q interface {
	QueryRowContext(context.Context, string, ...any) *sql.Row
}, playerID string) (int, error) {
	var amount int
	err := q.QueryRowContext(ctx,
		`SELECT COALESCE(amount, 0) FROM fragments WHERE player_id = ?`, playerID).Scan(&amount)
	if errors.Is(err, sql.ErrNoRows) {
		return 0, nil
	}
	return amount, err
}

// FragmentBalance returns the shared fragment wallet.
func (s *Store) FragmentBalance(ctx context.Context, playerID string) (int, error) {
	return fragmentBalanceQuery(ctx, s.DB, playerID)
}

func (s *Store) fragmentBalanceTx(ctx context.Context, tx *sql.Tx, playerID string) (int, error) {
	return fragmentBalanceQuery(ctx, tx, playerID)
}

// AddFragmentsTx credits the shared fragment wallet inside a transaction.
func (s *Store) AddFragmentsTx(ctx context.Context, tx *sql.Tx, playerID string, amount int) error {
	if amount <= 0 {
		return nil
	}
	_, err := tx.ExecContext(ctx,
		`INSERT INTO fragments (player_id, amount) VALUES (?, ?)
		 ON CONFLICT(player_id) DO UPDATE SET amount = amount + ?`,
		playerID, amount, amount)
	if err != nil {
		return fmt.Errorf("add fragments: %w", err)
	}
	return nil
}

// SpendFragmentsTx deducts the shared fragment wallet atomically.
func (s *Store) SpendFragmentsTx(ctx context.Context, tx *sql.Tx, playerID string, amount int) error {
	if amount < 0 {
		return fmt.Errorf("invalid fragment amount")
	}
	if amount == 0 {
		return nil
	}
	res, err := tx.ExecContext(ctx,
		`UPDATE fragments SET amount = amount - ? WHERE player_id = ? AND amount >= ?`,
		amount, playerID, amount)
	if err != nil {
		return fmt.Errorf("spend fragments: %w", err)
	}
	if n, _ := res.RowsAffected(); n == 0 {
		return ErrNotEnoughFragments
	}
	return nil
}

// LedgerSeenTx reports whether an idempotency key was already applied.
func (s *Store) LedgerSeenTx(ctx context.Context, tx *sql.Tx, idemKey string) (bool, error) {
	if idemKey == "" {
		return false, nil
	}
	var one int
	err := tx.QueryRowContext(ctx,
		`SELECT 1 FROM economy_ledger WHERE idem_key = ?`, idemKey).Scan(&one)
	if errors.Is(err, sql.ErrNoRows) {
		return false, nil
	}
	return err == nil, err
}

// AppendLedgerTx records a currency move. Call it after the wallet mutation so
// balance_after reflects the authoritative post-change balance.
func (s *Store) AppendLedgerTx(ctx context.Context, tx *sql.Tx, playerID, currency string, delta int, source, refType, refID, idemKey string) (bool, error) {
	if delta == 0 {
		return false, nil
	}
	if idemKey == "" {
		idemKey = fmt.Sprintf("%s:%d", source, time.Now().UnixNano())
	}
	balance, err := s.currencyBalanceTx(ctx, tx, playerID, currency)
	if err != nil {
		return false, err
	}
	res, err := tx.ExecContext(ctx,
		`INSERT INTO economy_ledger
		 (player_id, currency, delta, balance_after, source, ref_type, ref_id, idem_key, created_at)
		 VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
		 ON CONFLICT(idem_key) DO NOTHING`,
		playerID, currency, delta, balance, source, refType, refID, idemKey, time.Now().Unix())
	if err != nil {
		return false, fmt.Errorf("append economy ledger: %w", err)
	}
	n, err := res.RowsAffected()
	if err != nil {
		return false, err
	}
	return n > 0, nil
}

func (s *Store) currencyBalanceTx(ctx context.Context, tx *sql.Tx, playerID, currency string) (int, error) {
	switch currency {
	case CurrencyFragment:
		return s.fragmentBalanceTx(ctx, tx, playerID)
	case CurrencyDust:
		return totalDustTx(ctx, tx, playerID)
	default:
		return 0, fmt.Errorf("unknown currency %q", currency)
	}
}

// CardStats returns unique card definitions and total owned copies.
func (s *Store) CardStats(ctx context.Context, playerID string) (unique, total int, err error) {
	err = s.DB.QueryRowContext(ctx, `
		SELECT COUNT(DISTINCT card_def_id), COUNT(*)
		FROM user_cards WHERE player_id = ? AND decomposed = 0`, playerID).Scan(&unique, &total)
	return unique, total, err
}

// BattleStats returns finished matches and wins for one player.
func (s *Store) BattleStats(ctx context.Context, playerID string) (matches, wins int, err error) {
	err = s.DB.QueryRowContext(ctx, `
		SELECT COUNT(*), COALESCE(SUM(CASE WHEN winner = ? THEN 1 ELSE 0 END), 0)
		FROM battle_matches
		WHERE status IN ('settled', 'draw') AND (player_a = ? OR player_b = ?)`,
		playerID, playerID, playerID).Scan(&matches, &wins)
	return matches, wins, err
}

// ListLedger returns newest movements first. currency="" means all currencies.
func (s *Store) ListLedger(ctx context.Context, playerID, currency string, limit int) ([]LedgerEntry, error) {
	if limit <= 0 || limit > 200 {
		limit = 50
	}
	query := `SELECT id, player_id, currency, delta, balance_after, source, ref_type, ref_id, created_at
		FROM economy_ledger WHERE player_id = ?`
	args := []any{playerID}
	if currency != "" {
		query += ` AND currency = ?`
		args = append(args, currency)
	}
	query += ` ORDER BY id DESC LIMIT ?`
	args = append(args, limit)
	rows, err := s.DB.QueryContext(ctx, query, args...)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	var out []LedgerEntry
	for rows.Next() {
		var e LedgerEntry
		if err := rows.Scan(&e.ID, &e.PlayerID, &e.Currency, &e.Delta, &e.BalanceAfter,
			&e.Source, &e.RefType, &e.RefID, &e.CreatedAt); err != nil {
			return nil, err
		}
		out = append(out, e)
	}
	return out, rows.Err()
}

// migrateEconomyV1 creates the opening ledger entries and adopts legacy
// fragments already stored inside cz_saves. It runs once, guarded by
// schema_meta economy_v1, and is safe on an already-live database.
func (s *Store) migrateEconomyV1() error {
	var marker string
	err := s.DB.QueryRow(`SELECT value FROM schema_meta WHERE key = 'economy_v1'`).Scan(&marker)
	if err == nil {
		return nil
	}
	if !errors.Is(err, sql.ErrNoRows) {
		return err
	}

	tx, err := s.DB.Begin()
	if err != nil {
		return err
	}
	defer tx.Rollback()

	// Opening balances for existing dust wallets.
	rows, err := tx.Query(`SELECT player_id, COALESCE(SUM(amount), 0) FROM dust GROUP BY player_id`)
	if err != nil {
		return err
	}
	type opening struct {
		playerID string
		amount   int
	}
	var open []opening
	for rows.Next() {
		var o opening
		if err := rows.Scan(&o.playerID, &o.amount); err != nil {
			rows.Close()
			return err
		}
		open = append(open, o)
	}
	if err := rows.Err(); err != nil {
		rows.Close()
		return err
	}
	rows.Close()
	for _, o := range open {
		if o.amount <= 0 {
			continue
		}
		if _, err := tx.Exec(`
			INSERT INTO economy_ledger
			(player_id, currency, delta, balance_after, source, ref_type, ref_id, idem_key, created_at)
			VALUES (?, 'dust', ?, ?, 'migration', 'wallet', 'dust', ?, ?)
			ON CONFLICT(idem_key) DO NOTHING`,
			o.playerID, o.amount, o.amount, "migrate:dust:"+o.playerID, time.Now().Unix()); err != nil {
			return fmt.Errorf("seed dust ledger: %w", err)
		}
	}

	// Adopt fragments embedded in legacy caizong saves.
	saves, err := tx.Query(`SELECT player_id, version, json FROM cz_saves`)
	if err != nil {
		return err
	}
	type legacySave struct {
		playerID string
		version  int
		raw      string
	}
	var legacy []legacySave
	for saves.Next() {
		var l legacySave
		if err := saves.Scan(&l.playerID, &l.version, &l.raw); err != nil {
			saves.Close()
			return err
		}
		legacy = append(legacy, l)
	}
	if err := saves.Err(); err != nil {
		saves.Close()
		return err
	}
	saves.Close()

	for _, l := range legacy {
		data, err := czParse([]byte(l.raw))
		if err != nil {
			continue // 坏档不阻断启动；后续存档写入会覆盖它
		}
		merged, _ := data["fragmentsMerged"].(bool)
		var balance int
		if merged {
			balance, err = s.fragmentBalanceTx(context.Background(), tx, l.playerID)
			if err != nil {
				return err
			}
		} else {
			amount := czInt(data["fragments"])
			if amount < 0 {
				amount = 0
			}
			res, err := tx.ExecContext(context.Background(),
				`INSERT OR IGNORE INTO fragments (player_id, amount) VALUES (?, ?)`, l.playerID, amount)
			if err != nil {
				return fmt.Errorf("seed fragments: %w", err)
			}
			inserted, _ := res.RowsAffected()
			if inserted > 0 && amount > 0 {
				if _, err := tx.Exec(`
					INSERT INTO economy_ledger
					(player_id, currency, delta, balance_after, source, ref_type, ref_id, idem_key, created_at)
					VALUES (?, 'fragment', ?, ?, 'migration', 'cz_save', ?, ?, ?)
					ON CONFLICT(idem_key) DO NOTHING`,
					l.playerID, amount, amount, l.playerID, "migrate:fragment:"+l.playerID, time.Now().Unix()); err != nil {
					return fmt.Errorf("seed fragment ledger: %w", err)
				}
			}
			balance, err = s.fragmentBalanceTx(context.Background(), tx, l.playerID)
			if err != nil {
				return err
			}
		}
		data["fragments"] = balance
		data["fragmentsMerged"] = true
		next, err := json.Marshal(data)
		if err != nil {
			return err
		}
		if _, err := tx.Exec(
			`UPDATE cz_saves SET json = ?, version = ?, updated_at = ? WHERE player_id = ?`,
			string(next), l.version+1, time.Now().UnixMilli(), l.playerID); err != nil {
			return fmt.Errorf("mark legacy fragments merged: %w", err)
		}
	}

	if _, err := tx.Exec(`INSERT OR REPLACE INTO schema_meta (key, value) VALUES ('economy_v1', '1')`); err != nil {
		return err
	}
	return tx.Commit()
}
