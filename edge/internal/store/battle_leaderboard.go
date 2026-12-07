package store

import (
	"context"
	"crypto/rand"
	"database/sql"
	"encoding/hex"
	"encoding/json"
	"fmt"
	"strings"
	"time"
)

// ShanghaiLocation is used for natural-month leaderboard boundaries.
var ShanghaiLocation = func() *time.Location {
	loc, err := time.LoadLocation("Asia/Shanghai")
	if err != nil {
		return time.FixedZone("CST", 8*3600)
	}
	return loc
}()

// CurrentMonthKey returns YYYY-MM in Asia/Shanghai.
func CurrentMonthKey(now time.Time) string {
	return now.In(ShanghaiLocation).Format("2006-01")
}

// PrevMonthKey returns the previous calendar month's YYYY-MM in Asia/Shanghai.
func PrevMonthKey(now time.Time) string {
	t := now.In(ShanghaiLocation)
	first := time.Date(t.Year(), t.Month(), 1, 0, 0, 0, 0, ShanghaiLocation)
	return first.AddDate(0, -1, 0).Format("2006-01")
}

// MonthlyPackReward describes one pack tier granted to a top-10 player.
type MonthlyPackReward struct {
	PackType string `json:"packType"`
	Count    int    `json:"count"`
}

// MonthlyRewardsForRank returns the rank-tiered pack rewards for ranks 1..10.
func MonthlyRewardsForRank(rank int) []MonthlyPackReward {
	switch {
	case rank == 1:
		return []MonthlyPackReward{{PackType: "S", Count: 3}, {PackType: "A", Count: 2}}
	case rank >= 2 && rank <= 3:
		return []MonthlyPackReward{{PackType: "S", Count: 2}, {PackType: "A", Count: 1}}
	case rank >= 4 && rank <= 6:
		return []MonthlyPackReward{{PackType: "S", Count: 1}, {PackType: "A", Count: 2}}
	case rank >= 7 && rank <= 10:
		return []MonthlyPackReward{{PackType: "A", Count: 2}, {PackType: "B", Count: 1}}
	default:
		return nil
	}
}

// BattleLeaderboardEntry is one row in the monthly battle leaderboard.
type BattleLeaderboardEntry struct {
	Rank           int                 `json:"rank"`
	PlayerID       string              `json:"playerId"`
	DisplayName    string              `json:"displayName"`
	TotalScore     int                 `json:"totalScore"`
	Wins           int                 `json:"wins"`
	Matches        int                 `json:"matches"`
	BestMatchScore int                 `json:"bestMatchScore"`
	Rewards        []MonthlyPackReward `json:"rewards,omitempty"`
}

// BattleLeaderboardView is the full payload returned by GET /api/v1/battle/leaderboard.
type BattleLeaderboardView struct {
	MonthKey       string                   `json:"monthKey"`
	Settled        bool                     `json:"settled"`
	Entries        []BattleLeaderboardEntry `json:"entries"`
	MyRank         int                      `json:"myRank"`
	MyScore        int                      `json:"myScore"`
	MyWins         int                      `json:"myWins"`
	MyMatches      int                      `json:"myMatches"`
	GapToTop10     int                      `json:"gapToTop10"`
	RewardTiers    []RankRewardTier         `json:"rewardTiers"`
}

// RankRewardTier documents the monthly top-10 pack reward tiers for the UI.
type RankRewardTier struct {
	RankLabel string              `json:"rankLabel"`
	Rewards   []MonthlyPackReward `json:"rewards"`
}

// DefaultRankRewardTiers returns the static tier table for display.
func DefaultRankRewardTiers() []RankRewardTier {
	return []RankRewardTier{
		{RankLabel: "第 1 名", Rewards: MonthlyRewardsForRank(1)},
		{RankLabel: "第 2-3 名", Rewards: MonthlyRewardsForRank(2)},
		{RankLabel: "第 4-6 名", Rewards: MonthlyRewardsForRank(4)},
		{RankLabel: "第 7-10 名", Rewards: MonthlyRewardsForRank(7)},
	}
}

// GetBattleLoadout returns the player's saved 5-slot battle loadout card IDs.
func (s *Store) GetBattleLoadout(ctx context.Context, playerID string) ([]string, error) {
	var raw string
	err := s.DB.QueryRowContext(ctx,
		`SELECT card_ids_json FROM player_battle_loadouts WHERE player_id = ?`, playerID).Scan(&raw)
	if err == sql.ErrNoRows {
		return []string{}, nil
	}
	if err != nil {
		return nil, err
	}
	var ids []string
	if err := json.Unmarshal([]byte(raw), &ids); err != nil {
		return []string{}, nil
	}
	return ids, nil
}

// SaveBattleLoadout persists the player's 5-slot battle loadout card IDs.
func (s *Store) SaveBattleLoadout(ctx context.Context, playerID string, cardIDs []string) error {
	if cardIDs == nil {
		cardIDs = []string{}
	}
	raw, err := json.Marshal(cardIDs)
	if err != nil {
		return err
	}
	_, err = s.DB.ExecContext(ctx,
		`INSERT INTO player_battle_loadouts (player_id, card_ids_json, updated_at)
		 VALUES (?, ?, ?)
		 ON CONFLICT(player_id) DO UPDATE SET card_ids_json = excluded.card_ids_json, updated_at = excluded.updated_at`,
		playerID, string(raw), time.Now().Unix())
	return err
}

// RecordMonthlyBattleScoreTx accumulates natural-month battle scores for human players.
func RecordMonthlyBattleScoreTx(ctx context.Context, tx *sql.Tx, monthKey, playerID string, score int, won bool, nowUnix int64) error {
	if playerID == "" || strings.HasPrefix(playerID, "bot-") {
		return nil
	}
	winInc := 0
	if won {
		winInc = 1
	}
	_, err := tx.ExecContext(ctx,
		`INSERT INTO battle_monthly_scores (month_key, player_id, total_score, wins, matches, best_match_score, updated_at)
		 VALUES (?, ?, ?, ?, 1, ?, ?)
		 ON CONFLICT(month_key, player_id) DO UPDATE SET
		   total_score = battle_monthly_scores.total_score + excluded.total_score,
		   wins = battle_monthly_scores.wins + excluded.wins,
		   matches = battle_monthly_scores.matches + 1,
		   best_match_score = MAX(battle_monthly_scores.best_match_score, excluded.best_match_score),
		   updated_at = excluded.updated_at`,
		monthKey, playerID, score, winInc, score, nowUnix)
	return err
}

// GetMonthlyLeaderboard returns the top N players for monthKey plus the viewer's rank.
func (s *Store) GetMonthlyLeaderboard(ctx context.Context, monthKey, viewerID string, limit int) (*BattleLeaderboardView, error) {
	if limit <= 0 || limit > 100 {
		limit = 20
	}
	view := &BattleLeaderboardView{
		MonthKey:    monthKey,
		Entries:     []BattleLeaderboardEntry{},
		RewardTiers: DefaultRankRewardTiers(),
	}

	var settledCount int
	if err := s.DB.QueryRowContext(ctx,
		`SELECT COUNT(*) FROM battle_monthly_settlements WHERE month_key = ?`, monthKey).Scan(&settledCount); err == nil {
		view.Settled = settledCount > 0
	}

	rows, err := s.DB.QueryContext(ctx,
		`SELECT s.player_id, COALESCE(NULLIF(p.display_name, ''), a.username, '榕城旅人') AS name,
		        s.total_score, s.wins, s.matches, s.best_match_score,
		        COALESCE(r.rewards_json, '')
		 FROM battle_monthly_scores s
		 LEFT JOIN players p ON p.id = s.player_id
		 LEFT JOIN accounts a ON a.player_id = s.player_id
		 LEFT JOIN battle_monthly_rewards r ON r.month_key = s.month_key AND r.player_id = s.player_id
		 WHERE s.month_key = ?
		 ORDER BY s.total_score DESC, s.wins DESC, s.updated_at ASC
		 LIMIT ?`, monthKey, limit)
	if err != nil {
		return nil, err
	}
	defer rows.Close()

	rank := 0
	tenthScore := 0
	for rows.Next() {
		rank++
		var e BattleLeaderboardEntry
		var rewardsRaw string
		if err := rows.Scan(&e.PlayerID, &e.DisplayName, &e.TotalScore, &e.Wins, &e.Matches, &e.BestMatchScore, &rewardsRaw); err != nil {
			return nil, err
		}
		e.Rank = rank
		if rewardsRaw != "" {
			_ = json.Unmarshal([]byte(rewardsRaw), &e.Rewards)
		} else if rank <= 10 {
			e.Rewards = MonthlyRewardsForRank(rank)
		}
		if rank == 10 {
			tenthScore = e.TotalScore
		}
		if e.PlayerID == viewerID {
			view.MyRank = rank
			view.MyScore = e.TotalScore
			view.MyWins = e.Wins
			view.MyMatches = e.Matches
		}
		view.Entries = append(view.Entries, e)
	}
	if err := rows.Err(); err != nil {
		return nil, err
	}

	if viewerID != "" && view.MyRank == 0 {
		var myScore, myWins, myMatches int
		var myUpdated int64
		err := s.DB.QueryRowContext(ctx,
			`SELECT total_score, wins, matches, updated_at
			 FROM battle_monthly_scores WHERE month_key = ? AND player_id = ?`,
			monthKey, viewerID).Scan(&myScore, &myWins, &myMatches, &myUpdated)
		if err == nil {
			view.MyScore = myScore
			view.MyWins = myWins
			view.MyMatches = myMatches
			var ahead int
			_ = s.DB.QueryRowContext(ctx,
				`SELECT COUNT(*) FROM battle_monthly_scores
				 WHERE month_key = ? AND (total_score > ? OR (total_score = ? AND wins > ?) OR (total_score = ? AND wins = ? AND updated_at < ?))`,
				monthKey, myScore, myScore, myWins, myScore, myWins, myUpdated).Scan(&ahead)
			view.MyRank = ahead + 1
		}
	}

	if len(view.Entries) >= 10 && (view.MyRank == 0 || view.MyRank > 10) && tenthScore >= view.MyScore {
		view.GapToTop10 = tenthScore - view.MyScore + 1
	}
	return view, nil
}

// SettleMonthlyRewards idempotently grants tiered packs to the top 10 players of monthKey.
func (s *Store) SettleMonthlyRewards(ctx context.Context, monthKey string, now time.Time) (int, error) {
	tx, err := s.DB.BeginTx(ctx, nil)
	if err != nil {
		return 0, err
	}
	defer tx.Rollback()

	var existing int
	if err := tx.QueryRowContext(ctx,
		`SELECT COUNT(*) FROM battle_monthly_settlements WHERE month_key = ?`, monthKey).Scan(&existing); err != nil {
		return 0, err
	}
	if existing > 0 {
		return 0, nil
	}

	rows, err := tx.QueryContext(ctx,
		`SELECT player_id, total_score
		 FROM battle_monthly_scores
		 WHERE month_key = ? AND total_score > 0
		 ORDER BY total_score DESC, wins DESC, updated_at ASC
		 LIMIT 10`, monthKey)
	if err != nil {
		return 0, err
	}
	type winner struct {
		playerID string
		score    int
	}
	var winners []winner
	for rows.Next() {
		var w winner
		if err := rows.Scan(&w.playerID, &w.score); err != nil {
			rows.Close()
			return 0, err
		}
		winners = append(winners, w)
	}
	if err := rows.Close(); err != nil {
		return 0, err
	}

	nowUnix := now.Unix()
	for i, w := range winners {
		rank := i + 1
		rewards := MonthlyRewardsForRank(rank)
		rewardsJSON, _ := json.Marshal(rewards)
		packSeq := 0
		for _, tier := range rewards {
			for c := 0; c < tier.Count; c++ {
				packSeq++
				idemKey := fmt.Sprintf("battle-rank:%s:%s:%d", monthKey, w.playerID, packSeq)
				packID := newMonthlyPackID()
				if _, err := tx.ExecContext(ctx,
					`INSERT OR IGNORE INTO packs (id, player_id, pack_type, poi_id, seed, card_ids, status, granted_at, idempotency_key)
					 VALUES (?, ?, ?, 'battle-leaderboard', ?, '[]', 'unopened', ?, ?)`,
					packID, w.playerID, tier.PackType, idemKey, nowUnix, idemKey); err != nil {
					return 0, fmt.Errorf("grant monthly rank pack: %w", err)
				}
			}
		}
		if _, err := tx.ExecContext(ctx,
			`INSERT OR IGNORE INTO battle_monthly_rewards (month_key, rank, player_id, total_score, rewards_json, granted_at)
			 VALUES (?, ?, ?, ?, ?, ?)`,
			monthKey, rank, w.playerID, w.score, string(rewardsJSON), nowUnix); err != nil {
			return 0, fmt.Errorf("insert monthly reward record: %w", err)
		}
	}

	if _, err := tx.ExecContext(ctx,
		`INSERT INTO battle_monthly_settlements (month_key, settled_at, rewarded_count)
		 VALUES (?, ?, ?)`,
		monthKey, nowUnix, len(winners)); err != nil {
		return 0, fmt.Errorf("insert monthly settlement: %w", err)
	}
	if err := tx.Commit(); err != nil {
		return 0, err
	}
	return len(winners), nil
}

func newMonthlyPackID() string {
	var b [8]byte
	_, _ = rand.Read(b[:])
	return "pack-rank-" + hex.EncodeToString(b[:])
}
