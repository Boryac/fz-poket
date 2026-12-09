package store

import (
	"context"
	"database/sql"
	"errors"
	"fmt"
	"os"
	"path/filepath"

	_ "modernc.org/sqlite"
)

type Store struct {
	DB *sql.DB
}

func Open(path string) (*Store, error) {
	if dir := filepath.Dir(path); dir != "." && dir != "" {
		if err := os.MkdirAll(dir, 0o755); err != nil {
			return nil, fmt.Errorf("mkdir: %w", err)
		}
	}
	// temp_store=MEMORY avoids SQLite statement-journal temp files on Windows
	// (some Desktop/OneDrive paths return SQLITE_CANTOPEN); the DBs here are small.
	db, err := sql.Open("sqlite", path+"?_pragma=busy_timeout(5000)&_pragma=journal_mode(WAL)&_pragma=foreign_keys(1)&_pragma=temp_store(MEMORY)")
	if err != nil {
		return nil, fmt.Errorf("open sqlite: %w", err)
	}
	db.SetMaxOpenConns(1) // SQLite single writer
	db.SetMaxIdleConns(1)
	if err := db.Ping(); err != nil {
		return nil, fmt.Errorf("ping: %w", err)
	}
	s := &Store{DB: db}
	if err := s.migrate(); err != nil {
		return nil, err
	}
	if err := s.ResetBattleSessions(context.Background()); err != nil {
		return nil, fmt.Errorf("reset battle sessions: %w", err)
	}
	return s, nil
}

func (s *Store) Close() error { return s.DB.Close() }

func (s *Store) migrate() error {
	stmts := []string{
		`CREATE TABLE IF NOT EXISTS players (
			id TEXT PRIMARY KEY,
			created_at INTEGER NOT NULL,
			recovery_secret TEXT NOT NULL DEFAULT '',
			display_name TEXT NOT NULL DEFAULT '',
			avatar TEXT NOT NULL DEFAULT ''
		)`,
		`CREATE TABLE IF NOT EXISTS sessions (
			token_hash TEXT PRIMARY KEY,
			player_id TEXT NOT NULL REFERENCES players(id),
			created_at INTEGER NOT NULL,
			expires_at INTEGER NOT NULL
		)`,
		`CREATE TABLE IF NOT EXISTS accounts (
			player_id TEXT PRIMARY KEY REFERENCES players(id),
			username TEXT NOT NULL UNIQUE COLLATE NOCASE,
			password_hash TEXT NOT NULL,
			created_at INTEGER NOT NULL,
			updated_at INTEGER NOT NULL
		)`,
		`CREATE TABLE IF NOT EXISTS packs (
			id TEXT PRIMARY KEY,
			player_id TEXT NOT NULL REFERENCES players(id),
			pack_type TEXT NOT NULL,
			poi_id TEXT NOT NULL,
			seed TEXT NOT NULL,
			card_ids TEXT NOT NULL,
			status TEXT NOT NULL DEFAULT 'unopened',
			granted_at INTEGER NOT NULL,
			opened_at INTEGER,
			idempotency_key TEXT NOT NULL UNIQUE
		)`,
		`CREATE TABLE IF NOT EXISTS user_cards (
				id TEXT PRIMARY KEY,
				player_id TEXT NOT NULL REFERENCES players(id),
				pack_id TEXT REFERENCES packs(id),
				card_def_id TEXT NOT NULL,
			poi_id TEXT NOT NULL,
			obtained_at INTEGER NOT NULL,
			source TEXT NOT NULL DEFAULT 'pack',
			is_new INTEGER NOT NULL DEFAULT 1,
			settled INTEGER NOT NULL DEFAULT 0,
			decomposed INTEGER NOT NULL DEFAULT 0,
			decomposed_at INTEGER,
			UNIQUE(pack_id, card_def_id)
		)`,
		`CREATE TABLE IF NOT EXISTS card_decompose_log (
			id TEXT PRIMARY KEY,
			player_id TEXT NOT NULL REFERENCES players(id),
			card_def_id TEXT NOT NULL,
			dust INTEGER NOT NULL,
			created_at INTEGER NOT NULL
		)`,
		`CREATE INDEX IF NOT EXISTS idx_card_decompose_day ON card_decompose_log(player_id, created_at)`,
		`CREATE TABLE IF NOT EXISTS battle_matches (
			id TEXT PRIMARY KEY,
			status TEXT NOT NULL DEFAULT 'playing',
			player_a TEXT NOT NULL,
			player_b TEXT NOT NULL,
			name_a TEXT NOT NULL DEFAULT '',
			name_b TEXT NOT NULL DEFAULT '',
			character_a TEXT NOT NULL,
			character_b TEXT NOT NULL,
			stake_a_json TEXT NOT NULL DEFAULT '[]',
			stake_b_json TEXT NOT NULL DEFAULT '[]',
			score_a INTEGER NOT NULL DEFAULT 0,
			score_b INTEGER NOT NULL DEFAULT 0,
			winner TEXT,
			rounds_json TEXT NOT NULL DEFAULT '[]',
			rewards_json TEXT NOT NULL DEFAULT '[]',
			created_at INTEGER NOT NULL,
			finished_at INTEGER
		)`,
		`CREATE TABLE IF NOT EXISTS battle_stakes (
			match_id TEXT NOT NULL REFERENCES battle_matches(id) ON DELETE CASCADE,
			player_id TEXT NOT NULL,
			user_card_id TEXT NOT NULL REFERENCES user_cards(id) ON DELETE CASCADE,
			card_def_id TEXT NOT NULL,
			PRIMARY KEY (match_id, user_card_id)
		)`,
		`CREATE INDEX IF NOT EXISTS idx_battle_stakes_user_card ON battle_stakes(user_card_id)`,
		`CREATE TABLE IF NOT EXISTS player_battle_loadouts (
			player_id TEXT PRIMARY KEY REFERENCES players(id),
			card_ids_json TEXT NOT NULL DEFAULT '[]',
			updated_at INTEGER NOT NULL
		)`,
		`CREATE TABLE IF NOT EXISTS battle_monthly_scores (
			month_key TEXT NOT NULL,
			player_id TEXT NOT NULL,
			total_score INTEGER NOT NULL DEFAULT 0,
			wins INTEGER NOT NULL DEFAULT 0,
			matches INTEGER NOT NULL DEFAULT 0,
			best_match_score INTEGER NOT NULL DEFAULT 0,
			updated_at INTEGER NOT NULL,
			PRIMARY KEY (month_key, player_id)
		)`,
		`CREATE INDEX IF NOT EXISTS idx_battle_monthly_rank ON battle_monthly_scores(month_key, total_score DESC, wins DESC, updated_at ASC)`,
		`CREATE TABLE IF NOT EXISTS battle_monthly_settlements (
			month_key TEXT PRIMARY KEY,
			settled_at INTEGER NOT NULL,
			rewarded_count INTEGER NOT NULL DEFAULT 0
		)`,
		`CREATE TABLE IF NOT EXISTS battle_monthly_rewards (
			month_key TEXT NOT NULL,
			rank INTEGER NOT NULL,
			player_id TEXT NOT NULL REFERENCES players(id),
			total_score INTEGER NOT NULL,
			rewards_json TEXT NOT NULL,
			granted_at INTEGER NOT NULL,
			PRIMARY KEY (month_key, player_id)
		)`,
		`CREATE TABLE IF NOT EXISTS dust (
			player_id TEXT NOT NULL REFERENCES players(id),
			poi_id TEXT NOT NULL,
			amount INTEGER NOT NULL DEFAULT 0,
			PRIMARY KEY (player_id, poi_id)
		)`,
		// 主/副玩法共享的碎片钱包：菜总存档里的 fragments 只是服务端余额的镜像。
		`CREATE TABLE IF NOT EXISTS fragments (
			player_id TEXT PRIMARY KEY REFERENCES players(id),
			amount INTEGER NOT NULL DEFAULT 0
		)`,
		// 统一经济账本：每一笔尘/碎片变动都记录来源、去向与变动后余额。
		// idem_key 为幂等键（同一业务请求重复提交只落一行）。
		`CREATE TABLE IF NOT EXISTS economy_ledger (
			id INTEGER PRIMARY KEY AUTOINCREMENT,
			player_id TEXT NOT NULL REFERENCES players(id),
			currency TEXT NOT NULL,
			delta INTEGER NOT NULL,
			balance_after INTEGER NOT NULL,
			source TEXT NOT NULL,
			ref_type TEXT NOT NULL DEFAULT '',
			ref_id TEXT NOT NULL DEFAULT '',
			idem_key TEXT NOT NULL UNIQUE,
			created_at INTEGER NOT NULL
		)`,
		`CREATE INDEX IF NOT EXISTS idx_economy_ledger_player ON economy_ledger(player_id, id DESC)`,
		`CREATE TABLE IF NOT EXISTS daily_counters (
			player_id TEXT NOT NULL REFERENCES players(id),
			day TEXT NOT NULL,
			level TEXT NOT NULL,
			used INTEGER NOT NULL DEFAULT 0,
			PRIMARY KEY (player_id, day, level)
		)`,
		`CREATE TABLE IF NOT EXISTS pity (
			player_id TEXT NOT NULL REFERENCES players(id),
			pack_type TEXT NOT NULL,
			packs_since_ssr INTEGER NOT NULL DEFAULT 0,
			r_count INTEGER NOT NULL DEFAULT 0,
			sr_count INTEGER NOT NULL DEFAULT 0,
			ssr_count INTEGER NOT NULL DEFAULT 0,
			ur_count INTEGER NOT NULL DEFAULT 0,
			total_draws INTEGER NOT NULL DEFAULT 0,
			PRIMARY KEY (player_id, pack_type)
		)`,
		`CREATE TABLE IF NOT EXISTS gacha_logs (
			id TEXT PRIMARY KEY,
			player_id TEXT NOT NULL REFERENCES players(id),
			pack_id TEXT NOT NULL,
			pack_type TEXT NOT NULL,
			draw_index INTEGER NOT NULL,
			top_rarity TEXT NOT NULL,
			card_ids_json TEXT NOT NULL,
			triggered_pity TEXT NOT NULL DEFAULT '',
			seed TEXT NOT NULL DEFAULT '',
			created_at INTEGER NOT NULL
		)`,
		`CREATE INDEX IF NOT EXISTS idx_gacha_logs_player ON gacha_logs(player_id, pack_type, created_at DESC)`,
		`CREATE TABLE IF NOT EXISTS divination_state (
			player_id TEXT PRIMARY KEY REFERENCES players(id),
			last_day TEXT NOT NULL DEFAULT '',
			last_result TEXT NOT NULL DEFAULT '',
			streak_days INTEGER NOT NULL DEFAULT 0,
			last_shengbei_day TEXT NOT NULL DEFAULT '',
			easter_egg_day TEXT NOT NULL DEFAULT '',
			updated_at INTEGER NOT NULL
		)`,
		`CREATE TABLE IF NOT EXISTS divination_logs (
			id TEXT PRIMARY KEY,
			player_id TEXT NOT NULL REFERENCES players(id),
			day TEXT NOT NULL,
			result TEXT NOT NULL,
			trigger_mode TEXT NOT NULL,
			seed TEXT NOT NULL DEFAULT '',
			reward_granted TEXT NOT NULL DEFAULT '',
			easter_egg INTEGER NOT NULL DEFAULT 0,
			created_at INTEGER NOT NULL
		)`,
		`CREATE INDEX IF NOT EXISTS idx_divination_logs_player ON divination_logs(player_id, created_at DESC)`,
		`CREATE TABLE IF NOT EXISTS checkins (
			id TEXT PRIMARY KEY,
			player_id TEXT NOT NULL REFERENCES players(id),
			poi_id TEXT NOT NULL,
			started_at INTEGER NOT NULL,
			completed_at INTEGER,
			result TEXT NOT NULL DEFAULT 'pending',
			fail_reason TEXT
		)`,
		`CREATE TABLE IF NOT EXISTS player_items (
			player_id TEXT NOT NULL REFERENCES players(id),
			item_id TEXT NOT NULL,
			qty INTEGER NOT NULL DEFAULT 0,
			updated_at INTEGER NOT NULL,
			PRIMARY KEY (player_id, item_id)
		)`,
		`CREATE TABLE IF NOT EXISTS pack_bonuses (
			pack_id TEXT PRIMARY KEY REFERENCES packs(id),
			luck_boost INTEGER NOT NULL DEFAULT 0,
			dust_bonus_pct INTEGER NOT NULL DEFAULT 0
		)`,
		// v1.1 主程序与菜总出门联动：奖励台账 / 兑换台账 / 每日额度。
		`CREATE TABLE IF NOT EXISTS link_grants (
			subject_id TEXT NOT NULL,
			reward_id TEXT NOT NULL,
			main_player_id TEXT NOT NULL,
			amount INTEGER NOT NULL DEFAULT 0,
			created_at INTEGER NOT NULL,
			PRIMARY KEY (subject_id, reward_id)
		)`,
		`CREATE TABLE IF NOT EXISTS link_exchanges (
			subject_id TEXT NOT NULL,
			request_id TEXT NOT NULL,
			direction TEXT NOT NULL,
			package_id TEXT NOT NULL,
			cz_player_id TEXT NOT NULL,
			main_player_id TEXT NOT NULL,
			reward TEXT NOT NULL,
			cost INTEGER NOT NULL DEFAULT 0,
			created_at INTEGER NOT NULL,
			PRIMARY KEY (subject_id, request_id)
		)`,
		`CREATE TABLE IF NOT EXISTS link_daily (
			subject_id TEXT NOT NULL,
			day TEXT NOT NULL,
			metric TEXT NOT NULL,
			value INTEGER NOT NULL DEFAULT 0,
			PRIMARY KEY (subject_id, day, metric)
		)`,
		// 菜总出门模块：一名注册主程序玩家一份存档，不再有独立账号。
		`CREATE TABLE IF NOT EXISTS cz_saves (
			player_id TEXT PRIMARY KEY REFERENCES players(id),
			version INTEGER NOT NULL DEFAULT 0,
			json TEXT NOT NULL,
			postcards INTEGER NOT NULL DEFAULT 0,
			achievements INTEGER NOT NULL DEFAULT 0,
			trips INTEGER NOT NULL DEFAULT 0,
			shop_level INTEGER NOT NULL DEFAULT 1,
			updated_at INTEGER NOT NULL
		)`,
		`CREATE TABLE IF NOT EXISTS cz_friends (
			player_id TEXT NOT NULL,
			friend_id TEXT NOT NULL,
			created_at INTEGER NOT NULL,
			PRIMARY KEY (player_id, friend_id)
		)`,
		`CREATE TABLE IF NOT EXISTS cz_friend_codes (
			player_id TEXT PRIMARY KEY,
			code TEXT NOT NULL UNIQUE
		)`,
		`CREATE TABLE IF NOT EXISTS cz_visits (
			id INTEGER PRIMARY KEY AUTOINCREMENT,
			host_id TEXT NOT NULL,
			guest_id TEXT NOT NULL,
			message TEXT NOT NULL,
			created_at INTEGER NOT NULL
		)`,
		`CREATE INDEX IF NOT EXISTS idx_cz_visits_host ON cz_visits(host_id, created_at DESC)`,
		`CREATE TABLE IF NOT EXISTS cz_postcard_mail (
			id INTEGER PRIMARY KEY AUTOINCREMENT,
			from_id TEXT NOT NULL,
			to_id TEXT NOT NULL,
			postcard_id TEXT NOT NULL,
			text TEXT NOT NULL,
			created_at INTEGER NOT NULL,
			claimed_at INTEGER
		)`,
		`CREATE INDEX IF NOT EXISTS idx_cz_mail_to ON cz_postcard_mail(to_id, created_at DESC)`,
		`CREATE TABLE IF NOT EXISTS cz_wall_posts (
			id INTEGER PRIMARY KEY AUTOINCREMENT,
			player_id TEXT NOT NULL,
			player_name TEXT NOT NULL,
			postcard_id TEXT NOT NULL,
			text TEXT NOT NULL,
			created_at INTEGER NOT NULL,
			hidden INTEGER NOT NULL DEFAULT 0
		)`,
		`CREATE INDEX IF NOT EXISTS idx_cz_wall_created ON cz_wall_posts(created_at DESC)`,
		`CREATE TABLE IF NOT EXISTS cz_wall_likes (
			post_id INTEGER NOT NULL,
			player_id TEXT NOT NULL,
			PRIMARY KEY (post_id, player_id)
		)`,
		`CREATE TABLE IF NOT EXISTS cz_wall_comments (
			id INTEGER PRIMARY KEY AUTOINCREMENT,
			post_id INTEGER NOT NULL,
			player_id TEXT NOT NULL,
			player_name TEXT NOT NULL,
			text TEXT NOT NULL,
			created_at INTEGER NOT NULL
		)`,
		`CREATE INDEX IF NOT EXISTS idx_cz_wall_comments_post ON cz_wall_comments(post_id, id DESC)`,
		`CREATE TABLE IF NOT EXISTS cz_wall_reports (
			post_id INTEGER NOT NULL,
			player_id TEXT NOT NULL,
			PRIMARY KEY (post_id, player_id)
		)`,
		`CREATE TABLE IF NOT EXISTS cz_feed (
			id INTEGER PRIMARY KEY AUTOINCREMENT,
			player_id TEXT NOT NULL,
			player_name TEXT NOT NULL,
			kind TEXT NOT NULL,
			text TEXT NOT NULL,
			rarity TEXT,
			created_at INTEGER NOT NULL
		)`,
		`CREATE INDEX IF NOT EXISTS idx_cz_feed_created ON cz_feed(created_at DESC)`,
		`CREATE TABLE IF NOT EXISTS schema_meta (
			key TEXT PRIMARY KEY,
			value TEXT NOT NULL
		)`,
		`CREATE TABLE IF NOT EXISTS player_behavior_events (
			id INTEGER PRIMARY KEY AUTOINCREMENT,
			player_id TEXT NOT NULL REFERENCES players(id),
			event_type TEXT NOT NULL,
			summary TEXT NOT NULL,
			detail_json TEXT NOT NULL DEFAULT '{}',
			ip TEXT NOT NULL DEFAULT '',
			created_at INTEGER NOT NULL
		)`,
		`CREATE INDEX IF NOT EXISTS idx_behavior_player_time ON player_behavior_events(player_id, created_at DESC)`,
		`CREATE INDEX IF NOT EXISTS idx_behavior_type_time ON player_behavior_events(event_type, created_at DESC)`,
		`CREATE TABLE IF NOT EXISTS player_mails (
			id TEXT PRIMARY KEY,
			campaign_id TEXT NOT NULL DEFAULT '',
			player_id TEXT NOT NULL REFERENCES players(id),
			title TEXT NOT NULL,
			body TEXT NOT NULL,
			attachments_json TEXT NOT NULL DEFAULT '[]',
			read_at INTEGER,
			claimed_at INTEGER,
			expire_at INTEGER NOT NULL,
			created_at INTEGER NOT NULL
		)`,
		`CREATE INDEX IF NOT EXISTS idx_player_mails_player ON player_mails(player_id, created_at DESC)`,
		`CREATE TABLE IF NOT EXISTS chat_messages (
			id INTEGER PRIMARY KEY AUTOINCREMENT,
			channel TEXT NOT NULL,
			sender_id TEXT NOT NULL,
			sender_name TEXT NOT NULL,
			target_id TEXT NOT NULL DEFAULT '',
			content TEXT NOT NULL,
			flagged INTEGER NOT NULL DEFAULT 0,
			matched_rule TEXT NOT NULL DEFAULT '',
			blocked INTEGER NOT NULL DEFAULT 0,
			created_at INTEGER NOT NULL
		)`,
		`CREATE INDEX IF NOT EXISTS idx_chat_created ON chat_messages(created_at DESC)`,
		`CREATE TABLE IF NOT EXISTS sensitive_words (
			id INTEGER PRIMARY KEY AUTOINCREMENT,
			pattern TEXT NOT NULL UNIQUE,
			is_regex INTEGER NOT NULL DEFAULT 0,
			action TEXT NOT NULL DEFAULT 'block',
			enabled INTEGER NOT NULL DEFAULT 1,
			updated_at INTEGER NOT NULL
		)`,
		`CREATE TABLE IF NOT EXISTS liveops_configs (
			config_key TEXT PRIMARY KEY,
			version TEXT NOT NULL,
			payload_json TEXT NOT NULL,
			updated_at INTEGER NOT NULL
		)`,
		`CREATE TABLE IF NOT EXISTS server_realms (
			id TEXT PRIMARY KEY,
			name TEXT NOT NULL,
			status TEXT NOT NULL DEFAULT 'smooth',
			is_recommended INTEGER NOT NULL DEFAULT 0,
			traffic_weight INTEGER NOT NULL DEFAULT 100,
			player_count INTEGER NOT NULL DEFAULT 0,
			online_count INTEGER NOT NULL DEFAULT 0,
			opened_at INTEGER NOT NULL,
			updated_at INTEGER NOT NULL
		)`,
	}
	for _, q := range stmts {
		if _, err := s.DB.Exec(q); err != nil {
			return fmt.Errorf("migrate: %w", err)
		}
	}
	// Existing databases predate these columns; CREATE TABLE IF NOT EXISTS does
	// not add them, so keep the upgrades idempotent.
	for _, col := range []struct{ table, name, ddl string }{
		{"players", "display_name", "TEXT NOT NULL DEFAULT ''"},
		{"players", "avatar", "TEXT NOT NULL DEFAULT ''"},
		{"players", "role", "TEXT NOT NULL DEFAULT 'player'"},
		{"players", "banned_until", "INTEGER NOT NULL DEFAULT 0"},
		{"players", "ban_reason", "TEXT NOT NULL DEFAULT ''"},
		{"players", "muted_until", "INTEGER NOT NULL DEFAULT 0"},
		{"players", "realm_id", "TEXT NOT NULL DEFAULT 's1'"},
		{"players", "last_active_at", "INTEGER NOT NULL DEFAULT 0"},
		{"user_cards", "decomposed", "INTEGER NOT NULL DEFAULT 0"},
		{"user_cards", "decomposed_at", "INTEGER"},
		{"pity", "r_count", "INTEGER NOT NULL DEFAULT 0"},
		{"pity", "sr_count", "INTEGER NOT NULL DEFAULT 0"},
		{"pity", "ssr_count", "INTEGER NOT NULL DEFAULT 0"},
		{"pity", "ur_count", "INTEGER NOT NULL DEFAULT 0"},
		{"pity", "total_draws", "INTEGER NOT NULL DEFAULT 0"},
	} {
		if err := s.ensureColumn(col.table, col.name, col.ddl); err != nil {
			return fmt.Errorf("migrate %s.%s: %w", col.table, col.name, err)
		}
	}
	// 对战表死字段清理：round / end_reason 不再写入与消费，从旧库删除。
	for _, col := range []struct{ table, name string }{
		{"battle_matches", "round"},
		{"battle_matches", "end_reason"},
	} {
		if err := s.dropColumnIfExists(col.table, col.name); err != nil {
			return fmt.Errorf("migrate drop %s.%s: %w", col.table, col.name, err)
		}
	}
	if err := s.migrateRemovedPois(); err != nil {
		return fmt.Errorf("migrate removed pois: %w", err)
	}
	// 菜总数据按用户确认全部重开：首次升级到模块版时清空旧的联动台账。
	var marker string
	err := s.DB.QueryRow(`SELECT value FROM schema_meta WHERE key = 'cz_module_v1'`).Scan(&marker)
	if errors.Is(err, sql.ErrNoRows) {
		for _, q := range []string{
			`DELETE FROM link_grants`,
			`DELETE FROM link_exchanges`,
			`DELETE FROM link_daily`,
			`INSERT OR REPLACE INTO schema_meta (key, value) VALUES ('cz_module_v1', '1')`,
		} {
			if _, execErr := s.DB.Exec(q); execErr != nil {
				return fmt.Errorf("migrate cz reset: %w", execErr)
			}
		}
	} else if err != nil {
		return fmt.Errorf("migrate schema_meta: %w", err)
	}
	// 主/副玩法共享经济：碎片钱包、统一账本与旧档对账种子。
	if err := s.migrateEconomyV1(); err != nil {
		return fmt.Errorf("migrate economy: %w", err)
	}
	// 故事模式：剧情进度表 + 老玩家跳过标记。
	if err := s.migrateStoryV1(); err != nil {
		return fmt.Errorf("migrate story: %w", err)
	}
	// 对战入队日志：剧情对战步骤的服务端核验依据。
	if err := s.migrateBattleQueueLogV1(); err != nil {
		return fmt.Errorf("migrate battle queue log: %w", err)
	}
	// 四维保底表迁移 + 剧情 max_act_id 与第一章 500 粉尘老玩家补发。
	if err := s.migratePityAndStoryV2(); err != nil {
		return fmt.Errorf("migrate pity and story v2: %w", err)
	}
	if err := s.seedDefaultRealm(); err != nil {
		return fmt.Errorf("seed default realm: %w", err)
	}
	return nil
}

// ensureColumn adds a column when it is missing. SQLite has no
// ADD COLUMN IF NOT EXISTS, so inspect PRAGMA table_info first.
func (s *Store) ensureColumn(table, column, ddl string) error {
	rows, err := s.DB.Query(`PRAGMA table_info(` + table + `)`)
	if err != nil {
		return err
	}
	found := false
	for rows.Next() {
		var cid, notNull, pk int
		var name, ctype string
		var dflt sql.NullString
		if err := rows.Scan(&cid, &name, &ctype, &notNull, &dflt, &pk); err != nil {
			rows.Close()
			return err
		}
		if name == column {
			found = true
		}
	}
	if err := rows.Err(); err != nil {
		rows.Close()
		return err
	}
	rows.Close()
	if found {
		return nil
	}
	_, err = s.DB.Exec(`ALTER TABLE ` + table + ` ADD COLUMN ` + column + ` ` + ddl)
	return err
}

// dropColumnIfExists drops a column if the table still has it (idempotent).
// Used to remove dead columns from databases that predate their removal.
func (s *Store) dropColumnIfExists(table, column string) error {
	rows, err := s.DB.Query(`PRAGMA table_info(` + table + `)`)
	if err != nil {
		return err
	}
	found := false
	for rows.Next() {
		var cid, notNull, pk int
		var name, ctype string
		var dflt sql.NullString
		if err := rows.Scan(&cid, &name, &ctype, &notNull, &dflt, &pk); err != nil {
			rows.Close()
			return err
		}
		if name == column {
			found = true
		}
	}
	if err := rows.Err(); err != nil {
		rows.Close()
		return err
	}
	rows.Close()
	if !found {
		return nil
	}
	_, err = s.DB.Exec(`ALTER TABLE ` + table + ` DROP COLUMN ` + column)
	return err
}

// migrateRemovedPois folds the three synthetic B-level POIs into real
// landmarks. POI data removed in v1.3; historical packs/cards/dust/checkins
// must not point at ids that no longer exist.
func (s *Store) migrateRemovedPois() error {
	var marker string
	err := s.DB.QueryRow(`SELECT value FROM schema_meta WHERE key = 'poi_b_removed_v1'`).Scan(&marker)
	if err == nil {
		return nil
	}
	if !errors.Is(err, sql.ErrNoRows) {
		return err
	}
	remap := map[string]string{
		"poi-b-community": "poi-xihu",
		"poi-b-oldshop":   "poi-sanfang",
		"poi-b-metro":     "poi-sanfang",
	}
	tx, err := s.DB.Begin()
	if err != nil {
		return fmt.Errorf("begin: %w", err)
	}
	defer tx.Rollback()
	for oldID, newID := range remap {
		for _, q := range []string{
			`UPDATE packs SET poi_id = ? WHERE poi_id = ?`,
			`UPDATE user_cards SET poi_id = ? WHERE poi_id = ?`,
			`UPDATE checkins SET poi_id = ? WHERE poi_id = ?`,
		} {
			if _, err := tx.Exec(q, newID, oldID); err != nil {
				return fmt.Errorf("exec %s: %w", q, err)
			}
		}
		if _, err := tx.Exec(`
			INSERT INTO dust (player_id, poi_id, amount)
			SELECT player_id, ?, amount FROM dust WHERE poi_id = ?
			ON CONFLICT(player_id, poi_id) DO UPDATE SET amount = dust.amount + excluded.amount`,
			newID, oldID); err != nil {
			return fmt.Errorf("merge dust: %w", err)
		}
		if _, err := tx.Exec(`DELETE FROM dust WHERE poi_id = ?`, oldID); err != nil {
			return fmt.Errorf("delete dust: %w", err)
		}
	}
	if _, err := tx.Exec(`INSERT OR REPLACE INTO schema_meta (key, value) VALUES ('poi_b_removed_v1', '1')`); err != nil {
		return err
	}
	return tx.Commit()
}
