package store

import (
	"context"
	"database/sql"
	"encoding/json"
	"errors"
	"fmt"
	"time"
)

// ErrNotEnoughBattleCards means the player no longer owns enough copies to fund a wager.
var ErrNotEnoughBattleCards = errors.New("not enough battle cards")

// BattleStakeCard is one card definition + how many copies the player wagers.
type BattleStakeCard struct {
	CardDefID string `json:"cardDefId"`
	Copies    int    `json:"copies"`
}

// BattleMatch is the persisted header for a battle. Live turn state stays in memory.
type BattleMatch struct {
	ID         string
	PlayerA    string
	PlayerB    string
	NameA      string
	NameB      string
	CharacterA string
	CharacterB string
	StakeA     []BattleStakeCard
	StakeB     []BattleStakeCard
	CreatedAt  int64
}

// BattleRewardCard is a concrete card inserted into the winner's collection.
type BattleRewardCard struct {
	CardDefID string
	PoiID     string
	Rarity    string
}

// BattleSettlement is the final, idempotent settlement payload.
type BattleSettlement struct {
	MatchID            string
	Status             string // settled | draw | cancelled
	WinnerID           string
	ScoreA             int
	ScoreB             int
	RoundsJSON         string // [{"round":1,"scores":[6,5]}]
	Rewards            []BattleRewardCard
	ConsumeBattleBoost bool
}

// AvailableStakeCards returns the player's settled, non-decomposed, unlocked card
// counts available to wager in a battle.
func (s *Store) AvailableStakeCards(ctx context.Context, playerID string) (map[string]int, error) {
	rows, err := s.DB.QueryContext(ctx,
		`SELECT card_def_id, COUNT(*) FROM user_cards
		 WHERE player_id = ? AND settled = 1 AND decomposed = 0
		   AND id NOT IN (SELECT user_card_id FROM battle_stakes)
		 GROUP BY card_def_id`, playerID)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	out := make(map[string]int)
	for rows.Next() {
		var id string
		var cnt int
		if err := rows.Scan(&id, &cnt); err != nil {
			return nil, err
		}
		out[id] = cnt
	}
	return out, rows.Err()
}

// CreateMatchAndReserveStakesTx creates the match header and reserves human
// player stakes in a single atomic transaction.
func (s *Store) CreateMatchAndReserveStakesTx(ctx context.Context, m *BattleMatch, reserveA, reserveB bool) error {
	tx, err := s.DB.BeginTx(ctx, nil)
	if err != nil {
		return err
	}
	defer tx.Rollback()

	stakeA, err := json.Marshal(m.StakeA)
	if err != nil {
		return err
	}
	stakeB, err := json.Marshal(m.StakeB)
	if err != nil {
		return err
	}
	if _, err := tx.ExecContext(ctx,
		`INSERT INTO battle_matches
		 (id, status, player_a, player_b, name_a, name_b, character_a, character_b,
		  stake_a_json, stake_b_json, created_at)
		 VALUES (?, 'playing', ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
		m.ID, m.PlayerA, m.PlayerB, m.NameA, m.NameB, m.CharacterA, m.CharacterB,
		string(stakeA), string(stakeB), m.CreatedAt,
	); err != nil {
		return fmt.Errorf("insert battle match: %w", err)
	}

	reserve := func(playerID string, cards []BattleStakeCard) error {
		for _, card := range cards {
			if card.Copies <= 0 {
				return ErrNotEnoughBattleCards
			}
			rows, err := tx.QueryContext(ctx,
				`SELECT id FROM user_cards
				 WHERE player_id = ? AND card_def_id = ? AND settled = 1 AND decomposed = 0
				   AND id NOT IN (SELECT user_card_id FROM battle_stakes)
				 ORDER BY obtained_at ASC LIMIT ?`,
				playerID, card.CardDefID, card.Copies)
			if err != nil {
				return fmt.Errorf("select battle stake rows: %w", err)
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
			if err := rows.Err(); err != nil {
				rows.Close()
				return err
			}
			rows.Close()
			if len(ids) < card.Copies {
				return ErrNotEnoughBattleCards
			}
			for _, id := range ids {
				if _, err := tx.ExecContext(ctx,
					`INSERT INTO battle_stakes (match_id, player_id, user_card_id, card_def_id)
					 VALUES (?, ?, ?, ?)`,
					m.ID, playerID, id, card.CardDefID); err != nil {
					return fmt.Errorf("insert battle stake: %w", err)
				}
			}
		}
		return nil
	}

	if reserveA {
		if err := reserve(m.PlayerA, m.StakeA); err != nil {
			return err
		}
	}
	if reserveB {
		if err := reserve(m.PlayerB, m.StakeB); err != nil {
			return err
		}
	}
	return tx.Commit()
}

// CreateBattleMatch persists a room header before any stake rows are locked.
func (s *Store) CreateBattleMatch(ctx context.Context, m *BattleMatch) error {
	stakeA, err := json.Marshal(m.StakeA)
	if err != nil {
		return err
	}
	stakeB, err := json.Marshal(m.StakeB)
	if err != nil {
		return err
	}
	_, err = s.DB.ExecContext(ctx,
		`INSERT INTO battle_matches
		 (id, status, player_a, player_b, name_a, name_b, character_a, character_b,
		  stake_a_json, stake_b_json, created_at)
		 VALUES (?, 'playing', ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
		m.ID, m.PlayerA, m.PlayerB, m.NameA, m.NameB, m.CharacterA, m.CharacterB,
		string(stakeA), string(stakeB), m.CreatedAt,
	)
	if err != nil {
		return fmt.Errorf("insert battle match: %w", err)
	}
	return nil
}

// ReserveBattleStakes locks concrete user_cards copies for one player.
// It is intentionally transactional: either every requested copy is reserved
// or the player cannot enter the match.
func (s *Store) ReserveBattleStakes(ctx context.Context, matchID, playerID string, cards []BattleStakeCard) error {
	tx, err := s.DB.BeginTx(ctx, nil)
	if err != nil {
		return err
	}
	defer tx.Rollback()

	for _, card := range cards {
		if card.Copies <= 0 {
			return ErrNotEnoughBattleCards
		}
		rows, err := tx.QueryContext(ctx,
			`SELECT id FROM user_cards
			 WHERE player_id = ? AND card_def_id = ? AND settled = 1 AND decomposed = 0
			   AND id NOT IN (SELECT user_card_id FROM battle_stakes)
			 ORDER BY obtained_at ASC LIMIT ?`,
			playerID, card.CardDefID, card.Copies)
		if err != nil {
			return fmt.Errorf("select battle stake rows: %w", err)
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
		if err := rows.Close(); err != nil {
			return err
		}
		if len(ids) < card.Copies {
			return ErrNotEnoughBattleCards
		}
		for _, id := range ids {
			if _, err := tx.ExecContext(ctx,
				`INSERT INTO battle_stakes (match_id, player_id, user_card_id, card_def_id)
				 VALUES (?, ?, ?, ?)`,
				matchID, playerID, id, card.CardDefID); err != nil {
				return fmt.Errorf("insert battle stake: %w", err)
			}
		}
	}
	return tx.Commit()
}

// AbandonBattleMatch releases any stake rows and marks a match abandoned.
func (s *Store) AbandonBattleMatch(ctx context.Context, matchID string) error {
	tx, err := s.DB.BeginTx(ctx, nil)
	if err != nil {
		return err
	}
	defer tx.Rollback()
	if _, err := tx.ExecContext(ctx, `DELETE FROM battle_stakes WHERE match_id = ?`, matchID); err != nil {
		return err
	}
	if _, err := tx.ExecContext(ctx,
		`UPDATE battle_matches SET status = 'abandoned', finished_at = ? WHERE id = ? AND status = 'playing'`,
		time.Now().Unix(), matchID); err != nil {
		return err
	}
	return tx.Commit()
}

// CardLockedInBattle reports whether a user card copy is reserved by a battle.
func (s *Store) CardLockedInBattle(ctx context.Context, userCardID string) (bool, error) {
	var n int
	if err := s.DB.QueryRowContext(ctx,
		`SELECT COUNT(*) FROM battle_stakes WHERE user_card_id = ?`, userCardID).Scan(&n); err != nil {
		return false, err
	}
	return n > 0, nil
}

// SettleBattle applies the match result in one transaction. It deletes the
// loser's reserved copies, inserts the winner's reward cards, releases both
// wagers and updates the match row. Repeated calls are a no-op.
func (s *Store) SettleBattle(ctx context.Context, result BattleSettlement) error {
	tx, err := s.DB.BeginTx(ctx, nil)
	if err != nil {
		return err
	}
	defer tx.Rollback()

	var status, playerA, playerB string
	if err := tx.QueryRowContext(ctx,
		`SELECT status, player_a, player_b FROM battle_matches WHERE id = ?`,
		result.MatchID).Scan(&status, &playerA, &playerB); err != nil {
		if errors.Is(err, sql.ErrNoRows) {
			return ErrNotFound
		}
		return err
	}
	if status != "playing" {
		return tx.Commit() // idempotent: already settled/abandoned
	}

	if result.Status == "settled" && result.WinnerID != "" {
		loser := playerA
		if result.WinnerID == playerA {
			loser = playerB
		} else if result.WinnerID != playerB {
			return fmt.Errorf("winner %q is not in match", result.WinnerID)
		}
		// Delete the loser's user_cards copies; battle_stakes has ON DELETE
		// CASCADE so the reservation rows disappear with them.
		if _, err := tx.ExecContext(ctx,
			`DELETE FROM user_cards WHERE id IN
			 (SELECT user_card_id FROM battle_stakes WHERE match_id = ? AND player_id = ?)`,
			result.MatchID, loser); err != nil {
			return err
		}
		for _, reward := range result.Rewards {
			if err := insertBattleRewardTx(ctx, tx, result.WinnerID, reward); err != nil {
				return err
			}
		}
		if result.ConsumeBattleBoost {
			_, _ = s.ConsumeItemTx(ctx, tx, result.WinnerID, "shengbei-battle-boost")
		}
	}

	// Release the winner's stake rows as well (and any remaining draw/cancel rows).
	if _, err := tx.ExecContext(ctx, `DELETE FROM battle_stakes WHERE match_id = ?`, result.MatchID); err != nil {
		return err
	}

	rewardsJSON := "[]"
	if len(result.Rewards) > 0 {
		raw, _ := json.Marshal(result.Rewards)
		rewardsJSON = string(raw)
	}
	if result.Status == "" {
		result.Status = "settled"
	}
	if _, err := tx.ExecContext(ctx,
		`UPDATE battle_matches
		 SET status = ?, winner = NULLIF(?, ''), score_a = ?, score_b = ?, rounds_json = ?,
		     rewards_json = ?, finished_at = ?
		 WHERE id = ?`,
		result.Status, result.WinnerID, result.ScoreA, result.ScoreB, result.RoundsJSON,
		rewardsJSON, time.Now().Unix(), result.MatchID); err != nil {
		return err
	}
	if result.Status == "settled" || result.Status == "draw" {
		var playerA, playerB string
		if err := tx.QueryRowContext(ctx, `SELECT player_a, player_b FROM battle_matches WHERE id = ?`, result.MatchID).Scan(&playerA, &playerB); err == nil {
			now := time.Now()
			monthKey := CurrentMonthKey(now)
			if err := RecordMonthlyBattleScoreTx(ctx, tx, monthKey, playerA, result.ScoreA, result.WinnerID == playerA, now.Unix()); err != nil {
				return err
			}
			if err := RecordMonthlyBattleScoreTx(ctx, tx, monthKey, playerB, result.ScoreB, result.WinnerID == playerB, now.Unix()); err != nil {
				return err
			}
		}
	}
	return tx.Commit()
}

func insertBattleRewardTx(ctx context.Context, tx *sql.Tx, playerID string, reward BattleRewardCard) error {
	var existing int
	if err := tx.QueryRowContext(ctx,
		`SELECT COUNT(*) FROM user_cards WHERE player_id = ? AND card_def_id = ? AND decomposed = 0`,
		playerID, reward.CardDefID).Scan(&existing); err != nil {
		return err
	}
	card := &UserCard{
		ID:         newUserCardID(),
		PlayerID:   playerID,
		CardDefID:  reward.CardDefID,
		PoiID:      reward.PoiID,
		ObtainedAt: time.Now().Unix(),
		Source:     "battle",
		IsNew:      existing == 0,
		Settled:    true,
	}
	if _, err := tx.ExecContext(ctx,
		`INSERT INTO user_cards (id, player_id, pack_id, card_def_id, poi_id, obtained_at, source, is_new, settled)
		 VALUES (?, ?, NULL, ?, ?, ?, 'battle', ?, 1)`,
		card.ID, playerID, card.CardDefID, card.PoiID, card.ObtainedAt, boolToInt(card.IsNew)); err != nil {
		return fmt.Errorf("insert battle reward: %w", err)
	}
	return nil
}

// ResetBattleSessions marks stale in-memory rooms as abandoned and releases
// any copies they locked. Called at process start after migrations.
func (s *Store) ResetBattleSessions(ctx context.Context) error {
	if _, err := s.DB.ExecContext(ctx, `DELETE FROM battle_stakes`); err != nil {
		return err
	}
	if _, err := s.DB.ExecContext(ctx,
		`UPDATE battle_matches SET status = 'abandoned', finished_at = ?
		 WHERE status = 'playing'`, time.Now().Unix()); err != nil {
		return err
	}
	return nil
}
