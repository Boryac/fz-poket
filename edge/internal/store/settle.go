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

// OpenAndSettlePack commits the open marker and all card copies together.
// A replay only reads the receipt, even if cards were spent in a later battle.
func (s *Store) OpenAndSettlePack(ctx context.Context, playerID string, pack *Pack) (*SettleResult, error) {
	result, err := s.writeSettlement(ctx, playerID, pack, true)
	if !errors.Is(err, ErrAlreadySettled) {
		return result, err
	}
	_, _, fresh, duplicates, err := s.SettlePackSummary(ctx, playerID, pack)
	if err != nil {
		return nil, err
	}
	return &SettleResult{Settled: true, NewCards: fresh, Duplicates: duplicates}, nil
}

// SettlePackTx supports older clients that opened a pack before automatic settlement.
func (s *Store) SettlePackTx(ctx context.Context, playerID string, pack *Pack) (*SettleResult, error) {
	return s.writeSettlement(ctx, playerID, pack, false)
}

func (s *Store) writeSettlement(ctx context.Context, playerID string, pack *Pack, open bool) (*SettleResult, error) {
	// Read the bonus before opening the transaction: SQLite is configured with
	// a single connection, so a nested query inside a tx would deadlock.
	_, bonusPct, err := s.GetPackBonus(ctx, playerID, pack.ID)
	if err != nil {
		return nil, err
	}
	tx, err := s.DB.BeginTx(ctx, nil)
	if err != nil {
		return nil, err
	}
	defer tx.Rollback()

	if open {
		changed, err := tx.ExecContext(ctx, "UPDATE packs SET status='opened', opened_at=? WHERE id=? AND player_id=? AND opened_at IS NULL", time.Now().Unix(), pack.ID, playerID)
		if err != nil {
			return nil, err
		}
		n, err := changed.RowsAffected()
		if err != nil {
			return nil, err
		}
		if n == 0 {
			return nil, ErrAlreadySettled
		}
	}
	result, err := s.settlePackTx(ctx, tx, playerID, pack, bonusPct)
	if err != nil {
		return nil, err
	}
	return result, tx.Commit()
}

func (s *Store) settlePackTx(ctx context.Context, tx *sql.Tx, playerID string, pack *Pack, bonusPct int) (*SettleResult, error) {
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
	dupDust := func(cardDefID string) int {
		base := dustForRarity(cardDefID)
		if base <= 0 {
			return 0
		}
		return base * (100 + bonusPct) / 100
	}

	// track card defs already inserted in this pack (UNIQUE(pack_id, card_def_id))
	inserted := make(map[string]bool)
	for _, cardDefID := range pack.CardIDs {
		if inserted[cardDefID] {
			// Duplicate card face within one pack: the UNIQUE(pack_id, card_def_id)
			// index cannot hold a second row under the same pack. Store the extra
			// copy with pack_id NULL and a source marker so decomposition and the
			// idempotent summary can both see it.
			extra := &UserCard{
				ID: newUserCardID(), PlayerID: playerID, PackID: "",
				CardDefID: cardDefID, PoiID: pack.PoiID,
				ObtainedAt: time.Now().Unix(), Source: "pack-dup:" + pack.ID,
			}
			if _, err := s.InsertUserCard(ctx, tx, extra); err != nil {
				return nil, err
			}
			res.Duplicates = append(res.Duplicates, SettledCard{CardDefID: cardDefID, IsNew: false, Dust: dupDust(cardDefID)})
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
		inserted[cardDefID] = true
		entry := SettledCard{CardDefID: cardDefID, IsNew: isNew, Dust: 0}
		if isNew {
			res.NewCards = append(res.NewCards, entry)
		} else {
			entry.Dust = dupDust(cardDefID)
			res.Duplicates = append(res.Duplicates, entry)
		}
	}

	if _, err := tx.ExecContext(ctx,
		`UPDATE user_cards SET settled = 1 WHERE player_id = ? AND (pack_id = ? OR source = ?)`,
		playerID, pack.ID, "pack-dup:"+pack.ID); err != nil {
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
		`SELECT card_def_id, is_new FROM user_cards
		 WHERE player_id = ? AND (pack_id = ? OR source = ?)`,
		playerID, pack.ID, "pack-dup:"+pack.ID)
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

// DecomposeResult summarises one manual decompose request.
type DecomposeResult struct {
	CardDefID       string `json:"card_def_id"`
	Currency        string `json:"currency"`
	Decomposed      int    `json:"decomposed"`
	Remaining       int    `json:"remaining"`
	DustEarned      int    `json:"dust_earned"`
	FragmentsEarned int    `json:"fragments_earned"`
}

// DailyDecomposeLimit mirrors odds.economy.dailyDecomposeLimit (set by the api package).
var DailyDecomposeLimit = 300

// DecomposeCardTx decomposes one explicit user card row. Kept for the legacy
// row-id endpoint and store tests; new clients decompose by card definition.
func (s *Store) DecomposeCardTx(ctx context.Context, playerID string, card *UserCard, reward int) error {
	if card.Decomposed {
		return ErrNotFound
	}
	tx, err := s.DB.BeginTx(ctx, nil)
	if err != nil {
		return err
	}
	defer tx.Rollback()

	// Legacy callers only pass the row id; read the authoritative definition
	// and POI so the last-copy check and dust wallet are always correct.
	var cardDefID, poiID string
	if err := tx.QueryRowContext(ctx,
		`SELECT card_def_id, poi_id FROM user_cards
		 WHERE id = ? AND player_id = ? AND decomposed = 0`,
		card.ID, playerID).Scan(&cardDefID, &poiID); err != nil {
		if errors.Is(err, sql.ErrNoRows) {
			return ErrNotFound
		}
		return err
	}

	earnedToday, err := s.decomposeEarnedToday(ctx, tx, playerID)
	if err != nil {
		return err
	}
	if reward <= 0 {
		return ErrNoDuplicate
	}
	if earnedToday+reward > DailyDecomposeLimit {
		return ErrDailyExhausted
	}
	res, err := tx.ExecContext(ctx,
		`UPDATE user_cards SET decomposed = 1, decomposed_at = ?
		 WHERE id = ? AND player_id = ? AND decomposed = 0
		   AND NOT EXISTS (SELECT 1 FROM battle_stakes bs WHERE bs.user_card_id = user_cards.id)`,
		time.Now().Unix(), card.ID, playerID)
	if err != nil {
		return err
	}
	if n, _ := res.RowsAffected(); n == 0 {
		// 事务内守卫：与 ReserveBattleStakes 并发时，谁先写入谁生效。
		// 行被对战锁定 → ErrCardLocked；仅被并发分解 → ErrNotFound。
		var locked int
		_ = tx.QueryRowContext(ctx,
			`SELECT COUNT(*) FROM battle_stakes WHERE user_card_id = ?`, card.ID).Scan(&locked)
		if locked > 0 {
			return ErrCardLocked
		}
		return ErrNotFound
	}
	// Never leave the collection empty: the row must not be the last copy.
	var active int
	if err := tx.QueryRowContext(ctx,
		`SELECT COUNT(*) FROM user_cards WHERE player_id = ? AND card_def_id = ? AND decomposed = 0`,
		playerID, cardDefID).Scan(&active); err != nil {
		return err
	}
	if active == 0 {
		return ErrLastCopy
	}
	if err := s.recordDecomposeTx(ctx, tx, playerID, cardDefID, reward); err != nil {
		return err
	}
	if err := s.AddDust(ctx, tx, playerID, poiID, reward); err != nil {
		return err
	}
	if _, err := s.AppendLedgerTx(ctx, tx, playerID, CurrencyDust, reward,
		"decompose", "user_card", card.ID, "decompose:"+card.ID); err != nil {
		return err
	}
	return tx.Commit()
}

// DecomposeDuplicatesTx is the dust-reward entry point kept for old callers.
func (s *Store) DecomposeDuplicatesTx(ctx context.Context, playerID, cardDefID string, count int) (*DecomposeResult, error) {
	return s.DecomposeDuplicatesCurrencyTx(ctx, playerID, cardDefID, count, CurrencyDust)
}

// DecomposeDuplicatesCurrencyTx decomposes up to `count` duplicate copies of a
// card definition, always keeping one copy. `count<=0` means one; a large count
// consumes every duplicate that fits the daily cap. currency is dust|fragment:
// fragments are the shared currency spent by the caizong side-game.
func (s *Store) DecomposeDuplicatesCurrencyTx(ctx context.Context, playerID, cardDefID string, count int, currency string) (*DecomposeResult, error) {
	if currency != CurrencyDust && currency != CurrencyFragment {
		return nil, fmt.Errorf("unknown decompose currency %q", currency)
	}
	if count <= 0 {
		count = 1
	}
	tx, err := s.DB.BeginTx(ctx, nil)
	if err != nil {
		return nil, err
	}
	defer tx.Rollback()

	type candidate struct {
		id       string
		poiID    string
		isNew    int
		bonusPct int
		obtained int64
	}
	rows, err := tx.QueryContext(ctx,
		`SELECT uc.id, uc.poi_id, uc.is_new, COALESCE(pb.dust_bonus_pct, 0), uc.obtained_at
		 FROM user_cards uc
		 LEFT JOIN pack_bonuses pb ON pb.pack_id = CASE
		   WHEN uc.pack_id IS NOT NULL THEN uc.pack_id
		   WHEN uc.source LIKE 'pack-dup:%' THEN substr(uc.source, 10)
		 END
		 WHERE uc.player_id = ? AND uc.card_def_id = ? AND uc.decomposed = 0
		   AND NOT EXISTS (SELECT 1 FROM battle_stakes bs WHERE bs.user_card_id = uc.id)
		 ORDER BY uc.is_new ASC, uc.obtained_at ASC`,
		playerID, cardDefID)
	if err != nil {
		return nil, err
	}
	var list []candidate
	for rows.Next() {
		var c candidate
		if err := rows.Scan(&c.id, &c.poiID, &c.isNew, &c.bonusPct, &c.obtained); err != nil {
			rows.Close()
			return nil, err
		}
		list = append(list, c)
	}
	if err := rows.Err(); err != nil {
		rows.Close()
		return nil, err
	}
	rows.Close()

	// active 计入被对战锁定的副本：锁定的副本仍属于玩家持有，
	// Remaining 必须与图鉴数量一致；可分解的仅限 list 中未锁定的副本。
	var active int
	if err := tx.QueryRowContext(ctx,
		`SELECT COUNT(*) FROM user_cards
		 WHERE player_id = ? AND card_def_id = ? AND decomposed = 0`,
		playerID, cardDefID).Scan(&active); err != nil {
		return nil, err
	}
	available := len(list)
	if active <= 1 {
		return nil, ErrLastCopy
	}
	duplicates := active - 1
	if count > duplicates {
		count = duplicates
	}
	if count > available {
		count = available
	}

	earnedToday, err := s.decomposeEarnedToday(ctx, tx, playerID)
	if err != nil {
		return nil, err
	}
	remainingBudget := DailyDecomposeLimit - earnedToday
	if remainingBudget <= 0 {
		return nil, ErrDailyExhausted
	}

	result := &DecomposeResult{CardDefID: cardDefID, Currency: currency}
	now := time.Now().Unix()
	for _, c := range list {
		if result.Decomposed >= count {
			break
		}
		if c.isNew == 1 && active-result.Decomposed > 1 {
			// Prefer real duplicates; a first-owned copy only falls through when
			// there are no is_new=0 rows left (should not happen in normal play).
			continue
		}
		base := dustForRarity(cardDefID)
		fragReward := fragmentForRarity(cardDefID)
		if currency == CurrencyFragment {
			if fragReward <= 0 {
				break
			}
			// 每日上限按“尘等值”计，碎片转换不能绕过分解预算。
			if base <= 0 {
				base = fragReward * FragmentDustRate
			}
		} else if base <= 0 {
			break
		}
		reward := base * (100 + c.bonusPct) / 100
		if reward > remainingBudget {
			if result.Decomposed == 0 {
				return nil, ErrDailyExhausted
			}
			break
		}
		res, err := tx.ExecContext(ctx,
			`UPDATE user_cards SET decomposed = 1, decomposed_at = ?
			 WHERE id = ? AND player_id = ? AND decomposed = 0
			   AND NOT EXISTS (SELECT 1 FROM battle_stakes bs WHERE bs.user_card_id = user_cards.id)`,
			now, c.id, playerID)
		if err != nil {
			return nil, err
		}
		if n, _ := res.RowsAffected(); n == 0 {
			// 候选被并发下注锁定（或已被并发分解）：跳过，继续下一个候选。
			continue
		}
		if err := s.recordDecomposeTx(ctx, tx, playerID, cardDefID, reward); err != nil {
			return nil, err
		}
		if currency == CurrencyFragment {
			if err := s.AddFragmentsTx(ctx, tx, playerID, fragReward); err != nil {
				return nil, err
			}
			if _, err := s.AppendLedgerTx(ctx, tx, playerID, CurrencyFragment, fragReward,
				"decompose", "user_card", c.id, "decompose-fragment:"+c.id); err != nil {
				return nil, err
			}
			result.FragmentsEarned += fragReward
		} else {
			if err := s.AddDust(ctx, tx, playerID, c.poiID, reward); err != nil {
				return nil, err
			}
			if _, err := s.AppendLedgerTx(ctx, tx, playerID, CurrencyDust, reward,
				"decompose", "user_card", c.id, "decompose:"+c.id); err != nil {
				return nil, err
			}
			result.DustEarned += reward
		}
		result.Decomposed++
		remainingBudget -= reward
	}
	if result.Decomposed == 0 {
		return nil, ErrNoDuplicate
	}
	result.Remaining = active - result.Decomposed
	if err := tx.Commit(); err != nil {
		return nil, err
	}
	return result, nil
}

func (s *Store) recordDecomposeTx(ctx context.Context, tx *sql.Tx, playerID, cardDefID string, dust int) error {
	_, err := tx.ExecContext(ctx,
		`INSERT INTO card_decompose_log (id, player_id, card_def_id, dust, created_at)
		 VALUES (?, ?, ?, ?, ?)`,
		newUserCardID(), playerID, cardDefID, dust, time.Now().Unix())
	return err
}

func (s *Store) decomposeEarnedToday(ctx context.Context, tx *sql.Tx, playerID string) (int, error) {
	dayStart := time.Date(time.Now().Year(), time.Now().Month(), time.Now().Day(), 0, 0, 0, 0, time.Local).Unix()
	var n int
	err := tx.QueryRowContext(ctx,
		`SELECT COALESCE(SUM(dust), 0) FROM card_decompose_log
		 WHERE player_id = ? AND created_at >= ?`,
		playerID, dayStart).Scan(&n)
	if err != nil {
		return 0, err
	}
	return n, nil
}

func dustForRarity(cardDefID string) int {
	// resolved via api package content; keep a local mirror of odds.json economy
	return dustValue(cardDefID)
}

func fragmentForRarity(cardDefID string) int {
	if FragmentValueFn != nil {
		return FragmentValueFn(cardDefID)
	}
	return 0
}

// DustValueFn resolves dust per duplicate for a card id (set by the api package).
var DustValueFn func(cardDefID string) int

// FragmentValueFn resolves fragments per duplicate for a card id (api package).
var FragmentValueFn func(cardDefID string) int

// FragmentDustRate is the fixed 1 fragment = N dust conversion rate.
var FragmentDustRate = 10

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
