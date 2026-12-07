package store

import (
	"context"
	"database/sql"
	"errors"
	"fmt"
	"strings"
	"time"
)

// StoryState 是玩家在故事模式里的阅读位置与跳过标记。
// 无行代表从未进入过剧情（新账号），由 handler 按「fresh」处理。
type StoryState struct {
	ActID    string `json:"actId"`
	MaxActID string `json:"maxActId"`
	Beat     int    `json:"beat"`
	Skipped  bool   `json:"skipped"`
}

func actOrder(actID string) int {
	switch actID {
	case "act1":
		return 1
	case "act2":
		return 2
	case "act3":
		return 3
	case "act4":
		return 4
	case "act5":
		return 5
	default:
		return 0
	}
}

// StoryState 读取玩家的剧情进度；没有记录时返回 ErrNotFound。
func (s *Store) StoryState(ctx context.Context, playerID string) (StoryState, error) {
	var st StoryState
	var skipped int
	err := s.DB.QueryRowContext(ctx,
		`SELECT act_id, COALESCE(NULLIF(max_act_id, ''), act_id), beat, skipped FROM story_state WHERE player_id = ?`, playerID).
		Scan(&st.ActID, &st.MaxActID, &st.Beat, &skipped)
	if errors.Is(err, sql.ErrNoRows) {
		return StoryState{}, ErrNotFound
	}
	if err != nil {
		return StoryState{}, fmt.Errorf("story state: %w", err)
	}
	st.Skipped = skipped != 0
	return st, nil
}

// StoryCompletedSteps 返回玩家已完成（含可选步）的 step id 列表。
func (s *Store) StoryCompletedSteps(ctx context.Context, playerID string) ([]string, error) {
	rows, err := s.DB.QueryContext(ctx,
		`SELECT step_id FROM story_steps WHERE player_id = ? ORDER BY completed_at`, playerID)
	if err != nil {
		return nil, fmt.Errorf("story steps: %w", err)
	}
	defer rows.Close()
	out := []string{}
	for rows.Next() {
		var id string
		if err := rows.Scan(&id); err != nil {
			return nil, err
		}
		out = append(out, id)
	}
	return out, rows.Err()
}

// StoryPutPointer 记录阅读位置（幕 + 句号）；不改动跳过标记与已完成步骤，
// 且 max_act_id 单调递增，回看前序章节不会撤销已获得的系统解锁。
func (s *Store) StoryPutPointer(ctx context.Context, playerID, actID string, beat int) error {
	var curMax string
	_ = s.DB.QueryRowContext(ctx, `SELECT max_act_id FROM story_state WHERE player_id = ?`, playerID).Scan(&curMax)
	nextMax := actID
	if actOrder(curMax) > actOrder(nextMax) {
		nextMax = curMax
	}
	_, err := s.DB.ExecContext(ctx,
		`INSERT INTO story_state (player_id, act_id, max_act_id, beat, skipped, updated_at) VALUES (?, ?, ?, ?, 0, ?)
		 ON CONFLICT(player_id) DO UPDATE SET act_id = excluded.act_id, max_act_id = excluded.max_act_id, beat = excluded.beat, updated_at = excluded.updated_at`,
		playerID, actID, nextMax, beat, time.Now().Unix())
	if err != nil {
		return fmt.Errorf("story pointer: %w", err)
	}
	return nil
}

// StoryCompleteStep 幂等地完成一个 step：先 INSERT OR IGNORE，只有真正插入成功
// 才在同一事务里执行 grant 闭包（发奖）。重复请求返回 (false, nil)，不重复发放。
func (s *Store) StoryCompleteStep(ctx context.Context, playerID, stepID string, grant func(tx *sql.Tx) error) (bool, error) {
	tx, err := s.DB.BeginTx(ctx, nil)
	if err != nil {
		return false, err
	}
	defer tx.Rollback()
	res, err := tx.ExecContext(ctx,
		`INSERT OR IGNORE INTO story_steps (player_id, step_id, completed_at) VALUES (?, ?, ?)`,
		playerID, stepID, time.Now().Unix())
	if err != nil {
		return false, fmt.Errorf("story step: %w", err)
	}
	affected, err := res.RowsAffected()
	if err != nil {
		return false, err
	}
	if affected == 0 {
		return false, nil
	}
	if grant != nil {
		if err := grant(tx); err != nil {
			return false, err
		}
	}
	if err := tx.Commit(); err != nil {
		return false, err
	}
	return true, nil
}

// StoryAllStepsDoneTx 报告玩家是否已完成给定的全部步骤。读取在同一事务内进行，
// 能看到刚插入的当前步骤，供幕通关判定使用。
func (s *Store) StoryAllStepsDoneTx(ctx context.Context, tx *sql.Tx, playerID string, stepIDs []string) (bool, error) {
	if len(stepIDs) == 0 {
		return false, nil
	}
	placeholders := strings.TrimSuffix(strings.Repeat("?,", len(stepIDs)), ",")
	args := make([]any, 0, len(stepIDs)+1)
	args = append(args, playerID)
	for _, id := range stepIDs {
		args = append(args, id)
	}
	var done int
	err := tx.QueryRowContext(ctx,
		`SELECT COUNT(1) FROM story_steps WHERE player_id = ? AND step_id IN (`+placeholders+`)`,
		args...).Scan(&done)
	if err != nil {
		return false, fmt.Errorf("story steps done: %w", err)
	}
	return done == len(stepIDs), nil
}

// StoryGrantTx 是幕入场奖励的幂等标记：INSERT OR IGNORE 成功（inserted=true）
// 才在同一事务里发放奖励，重复进入同一幕不会重复发奖。
func (s *Store) StoryGrantTx(ctx context.Context, tx *sql.Tx, playerID, rewardID string) (bool, error) {
	res, err := tx.ExecContext(ctx,
		`INSERT OR IGNORE INTO story_grants (player_id, reward_id, granted_at) VALUES (?, ?, ?)`,
		playerID, rewardID, time.Now().Unix())
	if err != nil {
		return false, fmt.Errorf("story grant: %w", err)
	}
	affected, err := res.RowsAffected()
	if err != nil {
		return false, err
	}
	return affected > 0, nil
}

// StorySkip 标记玩家已跳过剧情：不再强制入场，也不再补发奖励。
func (s *Store) StorySkip(ctx context.Context, playerID string) error {
	_, err := s.DB.ExecContext(ctx,
		`INSERT INTO story_state (player_id, act_id, beat, skipped, updated_at) VALUES (?, '', 0, 1, ?)
		 ON CONFLICT(player_id) DO UPDATE SET skipped = 1, updated_at = excluded.updated_at`,
		playerID, time.Now().Unix())
	if err != nil {
		return fmt.Errorf("story skip: %w", err)
	}
	return nil
}

// migrateStoryV1 建剧情表，并给「已有活动」的老玩家标记 skipped=1：
// 他们早已在玩，不该被强制拉进开场剧情。全新账号不写行，正常走第一幕。
func (s *Store) migrateStoryV1() error {
	stmts := []string{
		`CREATE TABLE IF NOT EXISTS story_state (
			player_id TEXT PRIMARY KEY REFERENCES players(id),
			act_id TEXT NOT NULL DEFAULT '',
			beat INTEGER NOT NULL DEFAULT 0,
			skipped INTEGER NOT NULL DEFAULT 0,
			updated_at INTEGER NOT NULL
		)`,
		`CREATE TABLE IF NOT EXISTS story_steps (
			player_id TEXT NOT NULL REFERENCES players(id),
			step_id TEXT NOT NULL,
			completed_at INTEGER NOT NULL,
			PRIMARY KEY (player_id, step_id)
		)`,
		// 幕入场奖励的幂等标记：与 story_steps 同语义，插入成功才发放。
		`CREATE TABLE IF NOT EXISTS story_grants (
			player_id TEXT NOT NULL REFERENCES players(id),
			reward_id TEXT NOT NULL,
			granted_at INTEGER NOT NULL,
			PRIMARY KEY (player_id, reward_id)
		)`,
	}
	for _, q := range stmts {
		if _, err := s.DB.Exec(q); err != nil {
			return fmt.Errorf("migrate story: %w", err)
		}
	}
	var marker string
	err := s.DB.QueryRow(`SELECT value FROM schema_meta WHERE key = 'story_v1'`).Scan(&marker)
	if errors.Is(err, sql.ErrNoRows) {
		rows, err := s.DB.Query(`SELECT id FROM players WHERE id IN (
			SELECT player_id FROM user_cards
			UNION SELECT player_id FROM checkins
			UNION SELECT player_a FROM battle_matches
			UNION SELECT player_b FROM battle_matches
			UNION SELECT player_id FROM cz_saves
		)`)
		if err != nil {
			return fmt.Errorf("migrate story players: %w", err)
		}
		var ids []string
		for rows.Next() {
			var id string
			if err := rows.Scan(&id); err != nil {
				rows.Close()
				return err
			}
			ids = append(ids, id)
		}
		rows.Close()
		if err := rows.Err(); err != nil {
			return err
		}
		tx, err := s.DB.Begin()
		if err != nil {
			return err
		}
		defer tx.Rollback()
		now := time.Now().Unix()
		for _, id := range ids {
			if _, err := tx.Exec(
				`INSERT OR IGNORE INTO story_state (player_id, act_id, beat, skipped, updated_at) VALUES (?, '', 0, 1, ?)`,
				id, now); err != nil {
				return fmt.Errorf("migrate story skip: %w", err)
			}
		}
		if _, err := tx.Exec(`INSERT OR REPLACE INTO schema_meta (key, value) VALUES ('story_v1', '1')`); err != nil {
			return fmt.Errorf("migrate story marker: %w", err)
		}
		return tx.Commit()
	}
	if err != nil {
		return fmt.Errorf("migrate story marker: %w", err)
	}
	return nil
}
