package store

import (
	"context"
	"database/sql"
	"errors"
	"fmt"
	"time"
)

// ErrAlreadyDivinedToday indicates the player already threw bamboo blocks today.
var ErrAlreadyDivinedToday = errors.New("already divined today")

type DivinationStatus struct {
	Today                   string `json:"today"`
	ThrewToday              bool   `json:"threw_today"`
	TodayResult             string `json:"today_result,omitempty"`
	StreakDays              int    `json:"streak_days"`
	PackBoostActive         bool   `json:"pack_boost_active"`
	BattleBoostActive       bool   `json:"battle_boost_active"`
	EasterEggTriggeredToday bool   `json:"easter_egg_triggered_today"`
}

type DivinationLogEntry struct {
	ID            string `json:"id"`
	PlayerID      string `json:"player_id"`
	Day           string `json:"day"`
	Result        string `json:"result"`
	TriggerMode   string `json:"trigger_mode"`
	Seed          string `json:"seed"`
	RewardGranted string `json:"reward_granted"`
	EasterEgg     bool   `json:"easter_egg"`
	CreatedAt     int64  `json:"created_at"`
}

func localDayOffset(days int) string {
	return time.Now().In(time.Local).AddDate(0, 0, days).Format("2006-01-02")
}

// GetDivinationStatus returns the player's daily divination state and active blessings.
func (s *Store) GetDivinationStatus(ctx context.Context, playerID string) (DivinationStatus, error) {
	todayDay := localDayOffset(0)
	yesterday := localDayOffset(-1)

	st := DivinationStatus{Today: todayDay}
	var lastDay, lastResult, lastShengbeiDay, easterEggDay string
	var streak int
	err := s.DB.QueryRowContext(ctx,
		`SELECT last_day, last_result, streak_days, last_shengbei_day, easter_egg_day
		 FROM divination_state WHERE player_id = ?`, playerID).
		Scan(&lastDay, &lastResult, &streak, &lastShengbeiDay, &easterEggDay)
	if err != nil && !isNoRows(err) {
		return st, err
	}
	if lastDay == todayDay {
		st.ThrewToday = true
		st.TodayResult = lastResult
	}
	if lastShengbeiDay == todayDay || lastShengbeiDay == yesterday {
		st.StreakDays = streak
	}
	if easterEggDay == todayDay {
		st.EasterEggTriggeredToday = true
	}

	inv, err := s.GetInventory(ctx, playerID)
	if err != nil {
		return st, err
	}
	st.PackBoostActive = inv["shengbei-pack-boost"] > 0
	st.BattleBoostActive = inv["shengbei-battle-boost"] > 0
	return st, nil
}

// RecordDivination records today's bamboo-blocks throw, grants blessings, and updates streak.
func (s *Store) RecordDivination(ctx context.Context, playerID, result, triggerMode, seed, logID string) (DivinationStatus, DivinationLogEntry, error) {
	todayDay := localDayOffset(0)
	yesterday := localDayOffset(-1)
	now := time.Now().Unix()

	tx, err := s.DB.BeginTx(ctx, nil)
	if err != nil {
		return DivinationStatus{}, DivinationLogEntry{}, fmt.Errorf("begin tx: %w", err)
	}
	defer tx.Rollback()

	var lastDay, lastResult, lastShengbeiDay, easterEggDay string
	var streak int
	err = tx.QueryRowContext(ctx,
		`SELECT last_day, last_result, streak_days, last_shengbei_day, easter_egg_day
		 FROM divination_state WHERE player_id = ?`, playerID).
		Scan(&lastDay, &lastResult, &streak, &lastShengbeiDay, &easterEggDay)
	if err != nil && !errors.Is(err, sql.ErrNoRows) {
		return DivinationStatus{}, DivinationLogEntry{}, err
	}
	if lastDay == todayDay {
		return DivinationStatus{}, DivinationLogEntry{}, ErrAlreadyDivinedToday
	}

	newStreak := 0
	rewardGranted := ""
	easterEgg := false
	nextShengbeiDay := lastShengbeiDay
	nextEasterEggDay := easterEggDay

	if result == "shengbei" {
		if lastShengbeiDay == yesterday {
			newStreak = streak + 1
		} else {
			newStreak = 1
		}
		nextShengbeiDay = todayDay
		if _, err := tx.ExecContext(ctx,
			`INSERT INTO player_items (player_id, item_id, qty, updated_at) VALUES (?, 'shengbei-pack-boost', 1, ?)
			 ON CONFLICT(player_id, item_id) DO UPDATE SET qty = MAX(qty, 1), updated_at = ?`,
			playerID, now, now); err != nil {
			return DivinationStatus{}, DivinationLogEntry{}, err
		}
		rewardGranted = "shengbei-pack-boost"

		if newStreak >= 3 {
			easterEgg = true
			newStreak = 0 // 连续 3 日达成后重置，等待下一轮累计
			nextEasterEggDay = todayDay
			if _, err := tx.ExecContext(ctx,
				`INSERT INTO player_items (player_id, item_id, qty, updated_at) VALUES (?, 'shengbei-battle-boost', 1, ?)
				 ON CONFLICT(player_id, item_id) DO UPDATE SET qty = MAX(qty, 1), updated_at = ?`,
				playerID, now, now); err != nil {
				return DivinationStatus{}, DivinationLogEntry{}, err
			}
			rewardGranted = "shengbei-pack-boost,shengbei-battle-boost"
		}
	}

	if _, err := tx.ExecContext(ctx,
		`INSERT INTO divination_state (player_id, last_day, last_result, streak_days, last_shengbei_day, easter_egg_day, updated_at)
		 VALUES (?, ?, ?, ?, ?, ?, ?)
		 ON CONFLICT(player_id) DO UPDATE SET
			last_day = excluded.last_day,
			last_result = excluded.last_result,
			streak_days = excluded.streak_days,
			last_shengbei_day = excluded.last_shengbei_day,
			easter_egg_day = excluded.easter_egg_day,
			updated_at = excluded.updated_at`,
		playerID, todayDay, result, newStreak, nextShengbeiDay, nextEasterEggDay, now); err != nil {
		return DivinationStatus{}, DivinationLogEntry{}, err
	}

	eggInt := 0
	if easterEgg {
		eggInt = 1
	}
	entry := DivinationLogEntry{
		ID:            logID,
		PlayerID:      playerID,
		Day:           todayDay,
		Result:        result,
		TriggerMode:   triggerMode,
		Seed:          seed,
		RewardGranted: rewardGranted,
		EasterEgg:     easterEgg,
		CreatedAt:     now,
	}
	if _, err := tx.ExecContext(ctx,
		`INSERT INTO divination_logs (id, player_id, day, result, trigger_mode, seed, reward_granted, easter_egg, created_at)
		 VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
		entry.ID, entry.PlayerID, entry.Day, entry.Result, entry.TriggerMode, entry.Seed, entry.RewardGranted, eggInt, entry.CreatedAt); err != nil {
		return DivinationStatus{}, DivinationLogEntry{}, err
	}

	if err := tx.Commit(); err != nil {
		return DivinationStatus{}, DivinationLogEntry{}, err
	}
	st, err := s.GetDivinationStatus(ctx, playerID)
	if err != nil {
		return DivinationStatus{}, entry, err
	}
	return st, entry, nil
}

// ListDivinationLogs returns recent divination throws for a player.
func (s *Store) ListDivinationLogs(ctx context.Context, playerID string, limit int) ([]DivinationLogEntry, error) {
	if limit <= 0 || limit > 100 {
		limit = 30
	}
	rows, err := s.DB.QueryContext(ctx,
		`SELECT id, player_id, day, result, trigger_mode, seed, reward_granted, easter_egg, created_at
		 FROM divination_logs WHERE player_id = ? ORDER BY created_at DESC, rowid DESC LIMIT ?`,
		playerID, limit)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	out := make([]DivinationLogEntry, 0)
	for rows.Next() {
		var e DivinationLogEntry
		var egg int
		if err := rows.Scan(&e.ID, &e.PlayerID, &e.Day, &e.Result, &e.TriggerMode, &e.Seed, &e.RewardGranted, &egg, &e.CreatedAt); err != nil {
			return nil, err
		}
		e.EasterEgg = egg != 0
		out = append(out, e)
	}
	return out, rows.Err()
}
