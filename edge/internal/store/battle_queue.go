// 对战入队日志：剧情「砚上对弈」步骤的 battle_queued 核验依据。
// 对战队列本身是内存态（battleHub.queue），入队不留痕会导致该步骤无法服务端核验。
package store

import (
	"context"
	"fmt"
	"time"
)

// migrateBattleQueueLogV1 建入队日志表。建表与索引均为 IF NOT EXISTS，天然幂等，
// 无需 schema_meta 标记；纯新增，不影响既有对战流程。
func (s *Store) migrateBattleQueueLogV1() error {
	stmts := []string{
		`CREATE TABLE IF NOT EXISTS battle_queue_log (
			player_id TEXT NOT NULL REFERENCES players(id),
			joined_at INTEGER NOT NULL
		)`,
		`CREATE INDEX IF NOT EXISTS idx_battle_queue_log_player ON battle_queue_log(player_id)`,
	}
	for _, q := range stmts {
		if _, err := s.DB.Exec(q); err != nil {
			return fmt.Errorf("migrate battle_queue_log: %w", err)
		}
	}
	return nil
}

// LogBattleQueueJoin 记录一次成功的入队（等待匹配或已配对都算）。
func (s *Store) LogBattleQueueJoin(ctx context.Context, playerID string) error {
	if _, err := s.DB.ExecContext(ctx,
		`INSERT INTO battle_queue_log (player_id, joined_at) VALUES (?, ?)`,
		playerID, time.Now().Unix()); err != nil {
		return fmt.Errorf("battle queue log: %w", err)
	}
	return nil
}

// HasBattleQueued 判断玩家是否至少入队过一次。
func (s *Store) HasBattleQueued(ctx context.Context, playerID string) (bool, error) {
	var n int
	if err := s.DB.QueryRowContext(ctx,
		`SELECT COUNT(1) FROM battle_queue_log WHERE player_id = ?`, playerID).Scan(&n); err != nil {
		return false, fmt.Errorf("battle queued check: %w", err)
	}
	return n > 0, nil
}
