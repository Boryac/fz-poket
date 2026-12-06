package store

import (
	"context"
	"crypto/rand"
	"database/sql"
	"encoding/json"
	"errors"
	"fmt"
	"strings"
	"time"
)

// 菜总出门现在是主程序附属模块：所有数据都以注册主程序 playerId 为主键，
// 不再有独立账号、cz_session、恢复码或玩家表。

var (
	ErrNoCZSave     = errors.New("cz save not found")
	ErrCZCurrency   = errors.New("cz currency insufficient")
	ErrCZFriendFull = errors.New("cz friend limit")
)

type CZSave struct {
	PlayerID  string
	Version   int
	JSON      []byte
	UpdatedAt int64
}

type CZSnapshot struct {
	PlayerID         string
	Name             string
	Postcards        int
	SpecialPostcards int
	Trips            int
	TripsToday       int
	Stamps           int
	ShopLevel        int
	Achievements     int
	LastSeenAt       int64
	UpdatedAt        int64
}

type CZFriend struct {
	ID         string
	Name       string
	ShopLevel  int
	Postcards  int
	Wall       [3]any
	Mood       float64
	LastSeenAt int64
}

type CZWallPost struct {
	ID         int64
	PlayerID   string
	PlayerName string
	PostcardID string
	Text       string
	CreatedAt  int64
	Likes      int
	Comments   int
	LikedByMe  bool
}

type CZMail struct {
	ID         int64
	FromID     string
	PostcardID string
	Text       string
	CreatedAt  int64
	ClaimedAt  *int64
}

func (s *Store) CZSave(ctx context.Context, playerID string) (*CZSave, error) {
	var row CZSave
	var raw string
	err := s.DB.QueryRowContext(ctx,
		`SELECT player_id, version, json, updated_at FROM cz_saves WHERE player_id = ?`, playerID,
	).Scan(&row.PlayerID, &row.Version, &raw, &row.UpdatedAt)
	if errors.Is(err, sql.ErrNoRows) {
		return nil, ErrNoCZSave
	}
	if err != nil {
		return nil, err
	}
	row.JSON = []byte(raw)
	return &row, nil
}

func (s *Store) CZSnapshot(ctx context.Context, playerID string) (*CZSnapshot, error) {
	var snap CZSnapshot
	var raw string
	err := s.DB.QueryRowContext(ctx, `
		SELECT s.player_id, COALESCE(a.username, ''), s.json, s.shop_level, s.updated_at
		FROM cz_saves s LEFT JOIN accounts a ON a.player_id = s.player_id
		WHERE s.player_id = ?
	`, playerID).Scan(&snap.PlayerID, &snap.Name, &raw, &snap.ShopLevel, &snap.UpdatedAt)
	if errors.Is(err, sql.ErrNoRows) {
		return nil, ErrNoCZSave
	}
	if err != nil {
		return nil, err
	}
	data, err := czParse([]byte(raw))
	if err != nil {
		return nil, err
	}
	snap.Postcards = len(czSlice(data["postcards"]))
	for _, id := range czSlice(data["postcards"]) {
		if s, ok := id.(string); ok && strings.HasPrefix(s, "postcard-sp-") {
			snap.SpecialPostcards++
		}
	}
	stats := czMap(data["stats"])
	snap.Trips = czInt(stats["trips"])
	daily := czMap(data["daily"])
	if date, _ := daily["date"].(string); date == localDay() {
		snap.TripsToday = czInt(daily["trips"])
	}
	snap.Stamps = len(czMap(data["stamps"]))
	snap.Achievements = len(czSlice(data["achievements"]))
	snap.LastSeenAt = int64(czInt(data["lastSeenAt"]))
	return &snap, nil
}

// CZSaveMap returns the save with dust mirrored from the shared wallet.
func (s *Store) CZSaveMap(ctx context.Context, playerID string) (map[string]any, int, error) {
	row, err := s.CZSaveView(ctx, playerID)
	if err != nil {
		return nil, 0, err
	}
	if row == nil {
		return nil, 0, ErrNoCZSave
	}
	data, err := czParse(row.JSON)
	return data, row.Version, err
}

// CZUpdateSaveTx mutates a module save inside an existing transaction.
func (s *Store) CZUpdateSaveTx(ctx context.Context, tx *sql.Tx, playerID string, fn func(map[string]any) error) error {
	var raw string
	var version int
	err := tx.QueryRowContext(ctx, `SELECT json, version FROM cz_saves WHERE player_id = ?`, playerID).Scan(&raw, &version)
	if errors.Is(err, sql.ErrNoRows) {
		return ErrNoCZSave
	}
	if err != nil {
		return err
	}
	data, err := czParse([]byte(raw))
	if err != nil {
		return err
	}
	if err := fn(data); err != nil {
		return err
	}
	next, err := json.Marshal(data)
	if err != nil {
		return err
	}
	_, err = tx.ExecContext(ctx, `
		UPDATE cz_saves SET json = ?, version = ?, updated_at = ?, postcards = ?, achievements = ?, trips = ?, shop_level = ?
		WHERE player_id = ?
	`, string(next), version+1, time.Now().UnixMilli(),
		len(czSlice(data["postcards"])), len(czSlice(data["achievements"])),
		czInt(czMap(data["stats"])["trips"]), max(1, czInt(data["shopLevel"])), playerID)
	return err
}

func (s *Store) CZCreditRewardTx(ctx context.Context, tx *sql.Tx, playerID, kind, id string, qty int) error {
	if qty <= 0 {
		return nil
	}
	return s.CZUpdateSaveTx(ctx, tx, playerID, func(data map[string]any) error {
		switch kind {
		case "dust":
			// 坊巷尘与菜总共用主钱包；存档里的 dust 同步为钱包余额。
			if err := s.mergeStoredCurrenciesTx(ctx, tx, playerID, data); err != nil {
				return err
			}
			if err := s.AddDust(ctx, tx, playerID, CZDustPOI, qty); err != nil {
				return err
			}
			if _, err := s.AppendLedgerTx(ctx, tx, playerID, CurrencyDust, qty,
				"cz_reward", "cz_save", id, ""); err != nil {
				return err
			}
			total, err := totalDustTx(ctx, tx, playerID)
			if err != nil {
				return err
			}
			data["dust"] = total
			fragments, err := s.fragmentBalanceTx(ctx, tx, playerID)
			if err != nil {
				return err
			}
			data["fragments"] = fragments
		case "clover":
			items := czMap(data["items"])
			items["clover"] = czInt(items["clover"]) + qty
			data["items"] = items
		case "meal":
			if id == "" {
				return fmt.Errorf("meal reward missing id")
			}
			meals := czMap(data["meals"])
			meals[id] = czInt(meals[id]) + qty
			data["meals"] = meals
		default:
			return fmt.Errorf("unsupported cz reward kind: %s", kind)
		}
		return nil
	})
}

func (s *Store) CZSpendTx(ctx context.Context, tx *sql.Tx, playerID string, dust, clover int) error {
	return s.CZUpdateSaveTx(ctx, tx, playerID, func(data map[string]any) error {
		if err := s.mergeStoredCurrenciesTx(ctx, tx, playerID, data); err != nil {
			return err
		}
		if dust > 0 {
			// 菜总尘即坊巷尘：从主钱包扣，余额不足时统一映射为 ErrCZCurrency。
			if err := s.SpendDustTx(ctx, tx, playerID, dust); err != nil {
				if errors.Is(err, ErrNotEnoughDust) {
					return ErrCZCurrency
				}
				return err
			}
			if _, err := s.AppendLedgerTx(ctx, tx, playerID, CurrencyDust, -dust,
				"cz_spend", "cz_save", playerID, ""); err != nil {
				return err
			}
		}
		if clover > 0 {
			items := czMap(data["items"])
			if czInt(items["clover"]) < clover {
				return ErrCZCurrency
			}
			items["clover"] = czInt(items["clover"]) - clover
			data["items"] = items
		}
		total, err := totalDustTx(ctx, tx, playerID)
		if err != nil {
			return err
		}
		data["dust"] = total
		fragments, err := s.fragmentBalanceTx(ctx, tx, playerID)
		if err != nil {
			return err
		}
		data["fragments"] = fragments
		return nil
	})
}

func (s *Store) CZOwnsPostcard(ctx context.Context, playerID, postcardID string) bool {
	var raw string
	if err := s.DB.QueryRowContext(ctx, `SELECT json FROM cz_saves WHERE player_id = ?`, playerID).Scan(&raw); err != nil {
		return false
	}
	data, err := czParse([]byte(raw))
	if err != nil {
		return false
	}
	for _, id := range czSlice(data["postcards"]) {
		if s, ok := id.(string); ok && s == postcardID {
			return true
		}
	}
	return false
}

func (s *Store) CZAccountExists(ctx context.Context, playerID string) bool {
	var one int
	return s.DB.QueryRowContext(ctx, `SELECT 1 FROM accounts WHERE player_id = ?`, playerID).Scan(&one) == nil
}

func (s *Store) CZName(ctx context.Context, playerID string) string {
	var name string
	if err := s.DB.QueryRowContext(ctx, `
		SELECT COALESCE(NULLIF(TRIM(p.display_name), ''), a.username)
		FROM accounts a JOIN players p ON p.id = a.player_id
		WHERE a.player_id = ?`, playerID).Scan(&name); err == nil {
		return name
	}
	return "旅人"
}

func (s *Store) CZFriends(ctx context.Context, playerID string) ([]CZFriend, error) {
	rows, err := s.DB.QueryContext(ctx, `
		SELECT f.friend_id, COALESCE(NULLIF(TRIM(p.display_name), ''), a.username, ''), COALESCE(s.json, ''), COALESCE(s.shop_level, 1)
		FROM cz_friends f
		LEFT JOIN accounts a ON a.player_id = f.friend_id
		LEFT JOIN players p ON p.id = f.friend_id
		LEFT JOIN cz_saves s ON s.player_id = f.friend_id
		WHERE f.player_id = ? ORDER BY f.created_at ASC
	`, playerID)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	out := []CZFriend{}
	for rows.Next() {
		var f CZFriend
		var raw string
		if err := rows.Scan(&f.ID, &f.Name, &raw, &f.ShopLevel); err != nil {
			return nil, err
		}
		if f.Name == "" {
			f.Name = "旅人"
		}
		f.Wall = [3]any{nil, nil, nil}
		f.Mood = 60
		if raw != "" {
			if data, err := czParse([]byte(raw)); err == nil {
				f.Postcards = len(czSlice(data["postcards"]))
				wall := czSlice(data["wall"])
				if len(wall) == 3 {
					f.Wall = [3]any{wall[0], wall[1], wall[2]}
				}
				if mood, ok := czMap(data["mood"])["value"]; ok {
					f.Mood = float64(czInt(mood))
				}
				f.LastSeenAt = int64(czInt(data["lastSeenAt"]))
				if lvl := czInt(data["shopLevel"]); lvl > 0 {
					f.ShopLevel = lvl
				}
			}
		}
		out = append(out, f)
	}
	return out, rows.Err()
}

func (s *Store) CZFriendIDByCode(ctx context.Context, code string) (string, error) {
	var id string
	err := s.DB.QueryRowContext(ctx, `SELECT player_id FROM cz_friend_codes WHERE code = ?`, code).Scan(&id)
	if errors.Is(err, sql.ErrNoRows) {
		return "", ErrNotFound
	}
	return id, err
}

func (s *Store) CZEnsureFriendCode(ctx context.Context, playerID string) (string, error) {
	var code string
	err := s.DB.QueryRowContext(ctx, `SELECT code FROM cz_friend_codes WHERE player_id = ?`, playerID).Scan(&code)
	if err == nil {
		return code, nil
	}
	if !errors.Is(err, sql.ErrNoRows) {
		return "", err
	}
	const chars = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789"
	for attempt := 0; attempt < 10; attempt++ {
		var b [8]byte
		if _, err := rand.Read(b[:]); err != nil {
			return "", err
		}
		code = ""
		for _, v := range b {
			code += string(chars[int(v)%len(chars)])
		}
		if _, err := s.DB.ExecContext(ctx, `INSERT INTO cz_friend_codes (player_id, code) VALUES (?, ?)`, playerID, code); err == nil {
			return code, nil
		}
	}
	return "", fmt.Errorf("generate friend code")
}

func (s *Store) CZAddFriend(ctx context.Context, playerID, friendID string) error {
	now := time.Now().UnixMilli()
	if _, err := s.DB.ExecContext(ctx, `INSERT OR IGNORE INTO cz_friends (player_id, friend_id, created_at) VALUES (?, ?, ?)`, playerID, friendID, now); err != nil {
		return err
	}
	_, err := s.DB.ExecContext(ctx, `INSERT OR IGNORE INTO cz_friends (player_id, friend_id, created_at) VALUES (?, ?, ?)`, friendID, playerID, now)
	return err
}

func (s *Store) CZRemoveFriend(ctx context.Context, playerID, friendID string) error {
	if _, err := s.DB.ExecContext(ctx, `DELETE FROM cz_friends WHERE player_id = ? AND friend_id = ?`, playerID, friendID); err != nil {
		return err
	}
	_, err := s.DB.ExecContext(ctx, `DELETE FROM cz_friends WHERE player_id = ? AND friend_id = ?`, friendID, playerID)
	return err
}

func (s *Store) CZFriendCount(ctx context.Context, playerID string) int {
	var n int
	_ = s.DB.QueryRowContext(ctx, `SELECT COUNT(*) FROM cz_friends WHERE player_id = ?`, playerID).Scan(&n)
	return n
}

func (s *Store) CZCountToday(ctx context.Context, table, column, playerID string) int {
	if table != "cz_visits" && table != "cz_postcard_mail" && table != "cz_wall_posts" {
		return 0
	}
	if column != "guest_id" && column != "from_id" && column != "player_id" {
		return 0
	}
	var n int
	now := time.Now()
	start := time.Date(now.Year(), now.Month(), now.Day(), 0, 0, 0, 0, now.Location()).UnixMilli()
	_ = s.DB.QueryRowContext(ctx,
		fmt.Sprintf(`SELECT COUNT(*) FROM %s WHERE %s = ? AND created_at >= ?`, table, column),
		playerID, start).Scan(&n)
	return n
}

func (s *Store) CZAddVisit(ctx context.Context, hostID, guestID, message string) error {
	_, err := s.DB.ExecContext(ctx, `INSERT INTO cz_visits (host_id, guest_id, message, created_at) VALUES (?, ?, ?, ?)`,
		hostID, guestID, message, time.Now().UnixMilli())
	return err
}

func (s *Store) CZVisits(ctx context.Context, hostID string) ([]map[string]any, error) {
	rows, err := s.DB.QueryContext(ctx, `
		SELECT v.id, v.message, v.created_at, COALESCE(a.username, '旅人')
		FROM cz_visits v LEFT JOIN accounts a ON a.player_id = v.guest_id
		WHERE v.host_id = ? ORDER BY v.id DESC LIMIT 30
	`, hostID)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	out := []map[string]any{}
	for rows.Next() {
		var id, createdAt int64
		var message, guestName string
		if err := rows.Scan(&id, &message, &createdAt, &guestName); err != nil {
			return nil, err
		}
		out = append(out, map[string]any{"id": id, "message": message, "createdAt": createdAt, "guestName": guestName})
	}
	return out, rows.Err()
}

func (s *Store) CZAddMail(ctx context.Context, fromID, toID, postcardID, text string) error {
	_, err := s.DB.ExecContext(ctx, `INSERT INTO cz_postcard_mail (from_id, to_id, postcard_id, text, created_at) VALUES (?, ?, ?, ?, ?)`,
		fromID, toID, postcardID, text, time.Now().UnixMilli())
	return err
}

func (s *Store) CZMail(ctx context.Context, playerID string) ([]CZMail, error) {
	rows, err := s.DB.QueryContext(ctx, `
		SELECT id, from_id, postcard_id, text, created_at, claimed_at
		FROM cz_postcard_mail WHERE to_id = ? ORDER BY id DESC LIMIT 40
	`, playerID)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	out := []CZMail{}
	for rows.Next() {
		var m CZMail
		var claimed sql.NullInt64
		if err := rows.Scan(&m.ID, &m.FromID, &m.PostcardID, &m.Text, &m.CreatedAt, &claimed); err != nil {
			return nil, err
		}
		if claimed.Valid {
			v := claimed.Int64
			m.ClaimedAt = &v
		}
		out = append(out, m)
	}
	return out, rows.Err()
}

// CZClaimResult 是明信片邮件领取的结果。
type CZClaimResult struct {
	PostcardID string
	// Already 为 true 表示该邮件此前已领取：幂等返回，不重复发奖。
	Already bool
	// Granted 为 "postcard"（首次收入）或 "fragments"（重复卡转 10 碎片）；
	// Already 为 true 时为空。
	Granted string
}

// CZClaimMail 在单事务内标记领取并发放奖励，服务端是唯一发奖方：
// 已拥有该明信片 → +10 碎片并入账本；未拥有 → 收入明信片列表并更新计数。
// claimed_at 已存在时直接幂等返回，重复点击/重进只发一次奖励。
func (s *Store) CZClaimMail(ctx context.Context, playerID string, mailID int64) (CZClaimResult, error) {
	tx, err := s.DB.BeginTx(ctx, nil)
	if err != nil {
		return CZClaimResult{}, err
	}
	defer func() { _ = tx.Rollback() }()

	var postcardID string
	var claimed sql.NullInt64
	err = tx.QueryRowContext(ctx, `SELECT postcard_id, claimed_at FROM cz_postcard_mail WHERE id = ? AND to_id = ?`,
		mailID, playerID).Scan(&postcardID, &claimed)
	if errors.Is(err, sql.ErrNoRows) {
		return CZClaimResult{}, ErrNotFound
	}
	if err != nil {
		return CZClaimResult{}, err
	}
	if claimed.Valid {
		return CZClaimResult{PostcardID: postcardID, Already: true}, tx.Commit()
	}

	if _, err := tx.ExecContext(ctx, `UPDATE cz_postcard_mail SET claimed_at = ? WHERE id = ?`,
		time.Now().UnixMilli(), mailID); err != nil {
		return CZClaimResult{}, err
	}

	res := CZClaimResult{PostcardID: postcardID}
	if s.czOwnsPostcardTx(ctx, tx, playerID, postcardID) {
		if err := s.AddFragmentsTx(ctx, tx, playerID, 10); err != nil {
			return CZClaimResult{}, err
		}
		if _, err := s.AppendLedgerTx(ctx, tx, playerID, CurrencyFragment, 10,
			"cz_mail", "cz_postcard_mail", fmt.Sprintf("%d", mailID),
			fmt.Sprintf("cz-mail-claim-%d", mailID)); err != nil {
			return CZClaimResult{}, err
		}
		res.Granted = "fragments"
	} else {
		if err := s.CZUpdateSaveTx(ctx, tx, playerID, func(data map[string]any) error {
			data["postcards"] = append(czSlice(data["postcards"]), postcardID)
			stats := czMap(data["stats"])
			stats["postcards"] = czInt(stats["postcards"]) + 1
			data["stats"] = stats
			return nil
		}); err != nil {
			return CZClaimResult{}, err
		}
		res.Granted = "postcard"
	}
	if err := tx.Commit(); err != nil {
		return CZClaimResult{}, err
	}
	return res, nil
}

// czOwnsPostcardTx 在事务内判断是否已拥有明信片（读走 tx，避免同事务内换连接）。
func (s *Store) czOwnsPostcardTx(ctx context.Context, tx *sql.Tx, playerID, postcardID string) bool {
	var raw string
	if err := tx.QueryRowContext(ctx, `SELECT json FROM cz_saves WHERE player_id = ?`, playerID).Scan(&raw); err != nil {
		return false
	}
	data, err := czParse([]byte(raw))
	if err != nil {
		return false
	}
	for _, id := range czSlice(data["postcards"]) {
		if s, ok := id.(string); ok && s == postcardID {
			return true
		}
	}
	return false
}

func (s *Store) CZAddWallPost(ctx context.Context, playerID, playerName, postcardID, text string) error {
	_, err := s.DB.ExecContext(ctx, `INSERT INTO cz_wall_posts (player_id, player_name, postcard_id, text, created_at) VALUES (?, ?, ?, ?, ?)`,
		playerID, playerName, postcardID, text, time.Now().UnixMilli())
	return err
}

func (s *Store) CZWall(ctx context.Context, playerID string) ([]CZWallPost, error) {
	rows, err := s.DB.QueryContext(ctx, `
		SELECT id, player_id, player_name, postcard_id, text, created_at
		FROM cz_wall_posts WHERE hidden = 0 ORDER BY id DESC LIMIT 30
	`)
	if err != nil {
		return nil, err
	}
	out := []CZWallPost{}
	for rows.Next() {
		var p CZWallPost
		if err := rows.Scan(&p.ID, &p.PlayerID, &p.PlayerName, &p.PostcardID, &p.Text, &p.CreatedAt); err != nil {
			rows.Close()
			return nil, err
		}
		out = append(out, p)
	}
	if err := rows.Err(); err != nil {
		rows.Close()
		return nil, err
	}
	rows.Close()
	for i := range out {
		p := &out[i]
		_ = s.DB.QueryRowContext(ctx, `SELECT COUNT(*) FROM cz_wall_likes WHERE post_id = ?`, p.ID).Scan(&p.Likes)
		_ = s.DB.QueryRowContext(ctx, `SELECT COUNT(*) FROM cz_wall_comments WHERE post_id = ?`, p.ID).Scan(&p.Comments)
		var one int
		p.LikedByMe = s.DB.QueryRowContext(ctx, `SELECT 1 FROM cz_wall_likes WHERE post_id = ? AND player_id = ?`, p.ID, playerID).Scan(&one) == nil
	}
	return out, nil
}

func (s *Store) CZWallPostExists(ctx context.Context, postID int64) bool {
	var one int
	return s.DB.QueryRowContext(ctx, `SELECT 1 FROM cz_wall_posts WHERE id = ?`, postID).Scan(&one) == nil
}

func (s *Store) CZLikeWall(ctx context.Context, postID int64, playerID string) error {
	_, err := s.DB.ExecContext(ctx, `INSERT OR IGNORE INTO cz_wall_likes (post_id, player_id) VALUES (?, ?)`, postID, playerID)
	return err
}

func (s *Store) CZUnlikeWall(ctx context.Context, postID int64, playerID string) error {
	_, err := s.DB.ExecContext(ctx, `DELETE FROM cz_wall_likes WHERE post_id = ? AND player_id = ?`, postID, playerID)
	return err
}

func (s *Store) CZWallComments(ctx context.Context, postID int64) ([]map[string]any, error) {
	rows, err := s.DB.QueryContext(ctx, `
		SELECT id, COALESCE(player_name, '旅人'), text, created_at
		FROM cz_wall_comments WHERE post_id = ? ORDER BY id DESC LIMIT 50
	`, postID)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	out := []map[string]any{}
	for rows.Next() {
		var id, createdAt int64
		var name, text string
		if err := rows.Scan(&id, &name, &text, &createdAt); err != nil {
			return nil, err
		}
		out = append(out, map[string]any{"id": id, "playerName": name, "text": text, "createdAt": createdAt})
	}
	return out, rows.Err()
}

func (s *Store) CZAddWallComment(ctx context.Context, postID int64, playerID, playerName, text string) error {
	_, err := s.DB.ExecContext(ctx, `INSERT INTO cz_wall_comments (post_id, player_id, player_name, text, created_at) VALUES (?, ?, ?, ?, ?)`,
		postID, playerID, playerName, text, time.Now().UnixMilli())
	return err
}

func (s *Store) CZWallCommentCount(ctx context.Context, postID int64) int {
	var n int
	_ = s.DB.QueryRowContext(ctx, `SELECT COUNT(*) FROM cz_wall_comments WHERE post_id = ?`, postID).Scan(&n)
	return n
}

func (s *Store) CZReportWall(ctx context.Context, postID int64, playerID string) (int, error) {
	if _, err := s.DB.ExecContext(ctx, `INSERT OR IGNORE INTO cz_wall_reports (post_id, player_id) VALUES (?, ?)`, postID, playerID); err != nil {
		return 0, err
	}
	var n int
	if err := s.DB.QueryRowContext(ctx, `SELECT COUNT(*) FROM cz_wall_reports WHERE post_id = ?`, postID).Scan(&n); err != nil {
		return 0, err
	}
	if n >= 3 {
		_, _ = s.DB.ExecContext(ctx, `UPDATE cz_wall_posts SET hidden = 1 WHERE id = ?`, postID)
	}
	return n, nil
}

func (s *Store) CZLeaderboard(ctx context.Context) ([]map[string]any, error) {
	rows, err := s.DB.QueryContext(ctx, `
		SELECT COALESCE(a.username, '旅人'), s.postcards, s.achievements, s.trips, s.shop_level
		FROM cz_saves s JOIN accounts a ON a.player_id = s.player_id
		ORDER BY s.postcards DESC, s.achievements DESC, s.trips DESC LIMIT 20
	`)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	out := []map[string]any{}
	rank := 0
	for rows.Next() {
		var name string
		var postcards, achievements, trips, shopLevel int
		if err := rows.Scan(&name, &postcards, &achievements, &trips, &shopLevel); err != nil {
			return nil, err
		}
		rank++
		out = append(out, map[string]any{"rank": rank, "name": name, "postcards": postcards, "achievements": achievements, "trips": trips, "shopLevel": shopLevel})
	}
	return out, rows.Err()
}

func (s *Store) CZFeed(ctx context.Context) ([]map[string]any, error) {
	rows, err := s.DB.QueryContext(ctx, `
		SELECT id, player_name, kind, text, COALESCE(rarity, ''), created_at
		FROM cz_feed ORDER BY id DESC LIMIT 30
	`)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	out := []map[string]any{}
	for rows.Next() {
		var id, createdAt int64
		var name, kind, text, rarity string
		if err := rows.Scan(&id, &name, &kind, &text, &rarity, &createdAt); err != nil {
			return nil, err
		}
		out = append(out, map[string]any{"id": id, "playerName": name, "kind": kind, "text": text, "rarity": rarity, "createdAt": createdAt})
	}
	return out, rows.Err()
}

func (s *Store) CZAddFeed(ctx context.Context, playerID, playerName, kind, text, rarity string) error {
	_, err := s.DB.ExecContext(ctx, `INSERT INTO cz_feed (player_id, player_name, kind, text, rarity, created_at) VALUES (?, ?, ?, ?, ?, ?)`,
		playerID, playerName, kind, text, rarity, time.Now().UnixMilli())
	return err
}

// ---- JSON helpers ----

func czParse(raw []byte) (map[string]any, error) {
	var data map[string]any
	if err := json.Unmarshal(raw, &data); err != nil {
		return nil, err
	}
	if data == nil {
		return nil, fmt.Errorf("save is not an object")
	}
	return data, nil
}

func czMap(v any) map[string]any {
	if m, ok := v.(map[string]any); ok {
		return m
	}
	return map[string]any{}
}

func czSlice(v any) []any {
	if s, ok := v.([]any); ok {
		return s
	}
	return nil
}

func czInt(v any) int {
	switch n := v.(type) {
	case float64:
		return int(n)
	case int:
		return n
	case int64:
		return int(n)
	case json.Number:
		i, _ := n.Int64()
		return int(i)
	}
	return 0
}

func localDay() string {
	return time.Now().Format("2006-01-02")
}
