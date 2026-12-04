package store

import (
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
	db, err := sql.Open("sqlite", path+"?_pragma=busy_timeout(5000)&_pragma=journal_mode(WAL)&_pragma=foreign_keys(1)")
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
	return s, nil
}

func (s *Store) Close() error { return s.DB.Close() }

func (s *Store) migrate() error {
	stmts := []string{
		`CREATE TABLE IF NOT EXISTS players (
			id TEXT PRIMARY KEY,
			created_at INTEGER NOT NULL,
			recovery_secret TEXT NOT NULL DEFAULT ''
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
			UNIQUE(pack_id, card_def_id)
		)`,
		`CREATE TABLE IF NOT EXISTS dust (
			player_id TEXT NOT NULL REFERENCES players(id),
			poi_id TEXT NOT NULL,
			amount INTEGER NOT NULL DEFAULT 0,
			PRIMARY KEY (player_id, poi_id)
		)`,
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
			PRIMARY KEY (player_id, pack_type)
		)`,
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
	}
	for _, q := range stmts {
		if _, err := s.DB.Exec(q); err != nil {
			return fmt.Errorf("migrate: %w", err)
		}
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
	return nil
}
