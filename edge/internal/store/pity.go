package store

import (
	"context"
	"database/sql"
	"encoding/json"
	"errors"
	"fmt"
	"time"
)

// PityState is the per pack-type 4D pity counter.
type PityState struct {
	PackType      string `json:"pack_type"`
	PacksSinceSsr int    `json:"packs_since_ssr"`
	RCount        int    `json:"r_count"`
	SRCount       int    `json:"sr_count"`
	SSRCount      int    `json:"ssr_count"`
	URCount       int    `json:"ur_count"`
	TotalDraws    int    `json:"total_draws"`
}

// GachaLogEntry records each pack draw for audit and support inspection.
type GachaLogEntry struct {
	ID            string   `json:"id"`
	PlayerID      string   `json:"player_id"`
	PackID        string   `json:"pack_id"`
	PackType      string   `json:"pack_type"`
	DrawIndex     int      `json:"draw_index"`
	TopRarity     string   `json:"top_rarity"`
	CardIDs       []string `json:"card_ids"`
	TriggeredPity string   `json:"triggered_pity"`
	Seed          string   `json:"seed"`
	CreatedAt     int64    `json:"created_at"`
}

// GetPity loads legacy ssr_count for a pack type (0 when absent).
func (s *Store) GetPity(ctx context.Context, playerID, packType string) (int, error) {
	st, err := s.GetPity4D(ctx, playerID, packType)
	if err != nil {
		return 0, err
	}
	return st.SSRCount, nil
}

// GetPity4D loads the 4D pity state for a pack type (zeroed when absent).
func (s *Store) GetPity4D(ctx context.Context, playerID, packType string) (PityState, error) {
	var st PityState
	st.PackType = packType
	err := s.DB.QueryRowContext(ctx,
		`SELECT packs_since_ssr, r_count, sr_count, ssr_count, ur_count, total_draws
		 FROM pity WHERE player_id = ? AND pack_type = ?`,
		playerID, packType).Scan(&st.PacksSinceSsr, &st.RCount, &st.SRCount, &st.SSRCount, &st.URCount, &st.TotalDraws)
	if err != nil {
		if isNoRows(err) {
			return st, nil
		}
		return st, err
	}
	return st, nil
}

// GetPity4DTx loads the 4D pity state inside a transaction.
func (s *Store) GetPity4DTx(ctx context.Context, tx *sql.Tx, playerID, packType string) (PityState, error) {
	var st PityState
	st.PackType = packType
	err := tx.QueryRowContext(ctx,
		`SELECT packs_since_ssr, r_count, sr_count, ssr_count, ur_count, total_draws
		 FROM pity WHERE player_id = ? AND pack_type = ?`,
		playerID, packType).Scan(&st.PacksSinceSsr, &st.RCount, &st.SRCount, &st.SSRCount, &st.URCount, &st.TotalDraws)
	if err != nil {
		if isNoRows(err) {
			return st, nil
		}
		return st, err
	}
	return st, nil
}

// UpsertPity inserts or updates legacy ssr pity state inside a transaction.
func (s *Store) UpsertPity(ctx context.Context, tx *sql.Tx, playerID, packType string, packsSinceSsr int) error {
	if _, err := tx.ExecContext(ctx,
		`INSERT INTO pity (player_id, pack_type, packs_since_ssr, ssr_count) VALUES (?, ?, ?, ?)
		 ON CONFLICT(player_id, pack_type) DO UPDATE SET packs_since_ssr = ?, ssr_count = ?`,
		playerID, packType, packsSinceSsr, packsSinceSsr, packsSinceSsr, packsSinceSsr); err != nil {
		return err
	}
	return nil
}

// UpsertPity4DTx inserts or updates the full 4D pity state inside a transaction.
func (s *Store) UpsertPity4DTx(ctx context.Context, tx *sql.Tx, playerID string, st PityState) error {
	_, err := tx.ExecContext(ctx,
		`INSERT INTO pity (player_id, pack_type, packs_since_ssr, r_count, sr_count, ssr_count, ur_count, total_draws)
		 VALUES (?, ?, ?, ?, ?, ?, ?, ?)
		 ON CONFLICT(player_id, pack_type) DO UPDATE SET
			packs_since_ssr = excluded.packs_since_ssr,
			r_count = excluded.r_count,
			sr_count = excluded.sr_count,
			ssr_count = excluded.ssr_count,
			ur_count = excluded.ur_count,
			total_draws = excluded.total_draws`,
		playerID, st.PackType, st.SSRCount, st.RCount, st.SRCount, st.SSRCount, st.URCount, st.TotalDraws)
	return err
}

// ListPity returns pity state for all pack types the player has opened.
func (s *Store) ListPity(ctx context.Context, playerID string) ([]PityState, error) {
	rows, err := s.DB.QueryContext(ctx,
		`SELECT pack_type, packs_since_ssr, r_count, sr_count, ssr_count, ur_count, total_draws
		 FROM pity WHERE player_id = ?`, playerID)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	var out []PityState
	for rows.Next() {
		var p PityState
		if err := rows.Scan(&p.PackType, &p.PacksSinceSsr, &p.RCount, &p.SRCount, &p.SSRCount, &p.URCount, &p.TotalDraws); err != nil {
			return nil, err
		}
		out = append(out, p)
	}
	return out, rows.Err()
}

// InsertGachaLogTx writes an immutable audit log entry for a pack draw.
func (s *Store) InsertGachaLogTx(ctx context.Context, tx *sql.Tx, entry GachaLogEntry) error {
	rawIDs, err := json.Marshal(entry.CardIDs)
	if err != nil {
		return fmt.Errorf("marshal gacha card ids: %w", err)
	}
	createdAt := entry.CreatedAt
	if createdAt == 0 {
		createdAt = time.Now().Unix()
	}
	_, err = tx.ExecContext(ctx,
		`INSERT INTO gacha_logs (id, player_id, pack_id, pack_type, draw_index, top_rarity, card_ids_json, triggered_pity, seed, created_at)
		 VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
		entry.ID, entry.PlayerID, entry.PackID, entry.PackType, entry.DrawIndex, entry.TopRarity, string(rawIDs), entry.TriggeredPity, entry.Seed, createdAt)
	return err
}

// ListGachaLogs returns the player's recent gacha draw logs.
func (s *Store) ListGachaLogs(ctx context.Context, playerID string, limit int) ([]GachaLogEntry, error) {
	if limit <= 0 || limit > 200 {
		limit = 50
	}
	rows, err := s.DB.QueryContext(ctx,
		`SELECT id, player_id, pack_id, pack_type, draw_index, top_rarity, card_ids_json, triggered_pity, seed, created_at
		 FROM gacha_logs WHERE player_id = ? ORDER BY created_at DESC, rowid DESC LIMIT ?`,
		playerID, limit)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	out := make([]GachaLogEntry, 0)
	for rows.Next() {
		var e GachaLogEntry
		var rawIDs string
		if err := rows.Scan(&e.ID, &e.PlayerID, &e.PackID, &e.PackType, &e.DrawIndex, &e.TopRarity, &rawIDs, &e.TriggeredPity, &e.Seed, &e.CreatedAt); err != nil {
			return nil, err
		}
		_ = json.Unmarshal([]byte(rawIDs), &e.CardIDs)
		out = append(out, e)
	}
	return out, rows.Err()
}

// migratePityAndStoryV2 upgrades legacy pity counters to 4D, adds story_state.max_act_id,
// and backfills the 500 dust reward for players who already completed act1.
func (s *Store) migratePityAndStoryV2() error {
	if err := s.ensureColumn("story_state", "max_act_id", "TEXT NOT NULL DEFAULT 'act1'"); err != nil {
		return fmt.Errorf("ensure story_state.max_act_id: %w", err)
	}
	var marker string
	err := s.DB.QueryRow(`SELECT value FROM schema_meta WHERE key = 'pity_4d_story_v2'`).Scan(&marker)
	if err == nil {
		return nil
	}
	if !errors.Is(err, sql.ErrNoRows) {
		return err
	}
	tx, err := s.DB.Begin()
	if err != nil {
		return fmt.Errorf("begin: %w", err)
	}
	defer tx.Rollback()

	if _, err := tx.Exec(`UPDATE pity SET ssr_count = packs_since_ssr WHERE ssr_count = 0 AND packs_since_ssr > 0`); err != nil {
		return fmt.Errorf("backfill pity ssr_count: %w", err)
	}
	if _, err := tx.Exec(`UPDATE story_state SET max_act_id = act_id WHERE act_id != ''`); err != nil {
		return fmt.Errorf("backfill story max_act_id: %w", err)
	}
	// Legacy players who already completed all 3 steps of act1 (s1-1, s1-2, s1-3)
	// receive the 500 dust act1 completion reward idempotently.
	rows, err := tx.Query(`
		SELECT player_id FROM story_steps
		WHERE step_id IN ('s1-1', 's1-2', 's1-3')
		GROUP BY player_id
		HAVING COUNT(DISTINCT step_id) = 3`)
	if err != nil {
		return fmt.Errorf("query legacy act1 completers: %w", err)
	}
	var completers []string
	for rows.Next() {
		var pid string
		if scanErr := rows.Scan(&pid); scanErr != nil {
			rows.Close()
			return scanErr
		}
		completers = append(completers, pid)
	}
	if err := rows.Err(); err != nil {
		rows.Close()
		return err
	}
	rows.Close()

	ctx := context.Background()
	now := time.Now().Unix()
	for _, pid := range completers {
		if _, err := tx.Exec(
			`INSERT OR IGNORE INTO story_grants (player_id, reward_id, granted_at) VALUES (?, 'act1-complete-dust', ?)`,
			pid, now); err != nil {
			return fmt.Errorf("legacy act1 story_grants %s: %w", pid, err)
		}
		idemKey := "story-reward:act1-complete-dust:" + pid
		var existing int
		if err := tx.QueryRow(`SELECT 1 FROM economy_ledger WHERE idem_key = ?`, idemKey).Scan(&existing); err == nil {
			continue
		}
		if err := s.AddDust(ctx, tx, pid, "poi-sanfang", 500); err != nil {
			return fmt.Errorf("legacy act1 dust %s: %w", pid, err)
		}
		if _, err := s.AppendLedgerTx(ctx, tx, pid, CurrencyDust, 500, "story_reward", "story", "act1-complete-dust", idemKey); err != nil {
			return fmt.Errorf("legacy act1 ledger %s: %w", pid, err)
		}
	}

	if _, err := tx.Exec(`INSERT OR REPLACE INTO schema_meta (key, value) VALUES ('pity_4d_story_v2', '1')`); err != nil {
		return err
	}
	return tx.Commit()
}
