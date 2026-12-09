package store

import (
	"context"
	"database/sql"
	"encoding/json"
	"errors"
	"fmt"
	"regexp"
	"strings"
	"time"

	"github.com/google/uuid"
)

func (s *Store) seedDefaultRealm() error {
	var cnt int
	if err := s.DB.QueryRow(`SELECT COUNT(1) FROM server_realms`).Scan(&cnt); err != nil {
		return err
	}
	if cnt > 0 {
		return nil
	}
	now := time.Now().Unix()
	_, err := s.DB.Exec(
		`INSERT INTO server_realms (id, name, status, is_recommended, traffic_weight, player_count, online_count, opened_at, updated_at)
		 VALUES ('s1', '一区·三坊七巷', 'smooth', 1, 100, (SELECT COUNT(1) FROM players), 0, ?, ?)`,
		now, now,
	)
	return err
}

// --- Player Status & Behavior Events ---

type PlayerStatusInfo struct {
	PlayerID     string `json:"playerId"`
	Role         string `json:"role"`
	BannedUntil  int64  `json:"bannedUntil"`
	BanReason    string `json:"banReason"`
	MutedUntil   int64  `json:"mutedUntil"`
	RealmID      string `json:"realmId"`
	LastActiveAt int64  `json:"lastActiveAt"`
}

func (s *Store) GetPlayerStatusInfo(ctx context.Context, playerID string) (*PlayerStatusInfo, error) {
	var info PlayerStatusInfo
	err := s.DB.QueryRowContext(ctx,
		`SELECT id, role, banned_until, ban_reason, muted_until, realm_id, last_active_at FROM players WHERE id = ?`,
		playerID,
	).Scan(&info.PlayerID, &info.Role, &info.BannedUntil, &info.BanReason, &info.MutedUntil, &info.RealmID, &info.LastActiveAt)
	if errors.Is(err, sql.ErrNoRows) {
		return nil, ErrNotFound
	}
	if err != nil {
		return nil, err
	}
	return &info, nil
}

func (s *Store) TouchPlayerActive(ctx context.Context, playerID string) {
	now := time.Now().Unix()
	_, _ = s.DB.ExecContext(ctx,
		`UPDATE players SET last_active_at = ? WHERE id = ? AND last_active_at < ?`,
		now, playerID, now-30,
	)
}

func (s *Store) RecordBehaviorEvent(ctx context.Context, playerID, eventType, summary string, detail any, ip string) {
	if playerID == "" {
		return
	}
	detailJSON := "{}"
	if detail != nil {
		if b, err := json.Marshal(detail); err == nil {
			detailJSON = string(b)
		}
	}
	_, _ = s.DB.ExecContext(ctx,
		`INSERT INTO player_behavior_events (player_id, event_type, summary, detail_json, ip, created_at)
		 VALUES (?, ?, ?, ?, ?, ?)`,
		playerID, eventType, summary, detailJSON, ip, time.Now().Unix(),
	)
}

// --- BI Overview ---

type BIOverview struct {
	TotalPlayers   int64            `json:"totalPlayers"`
	DAU            int64            `json:"dau"`
	MAU            int64            `json:"mau"`
	NewToday       int64            `json:"newToday"`
	Active24h      int64            `json:"active24h"`
	TotalPacks     int64            `json:"totalPacks"`
	TotalBattles   int64            `json:"totalBattles"`
	TotalDust      int64            `json:"totalDust"`
	TotalFragments int64            `json:"totalFragments"`
	D1RetentionPct float64          `json:"d1RetentionPct"`
	D7RetentionPct float64          `json:"d7RetentionPct"`
	PayConvPct     float64          `json:"payConvPct"`
	DailySeries    []BIDailyPoint   `json:"dailySeries"`
	RealmCounts    []map[string]any `json:"realmCounts"`
}

type BIDailyPoint struct {
	Day        string `json:"day"`
	NewPlayers int64  `json:"newPlayers"`
	Active     int64  `json:"active"`
	Packs      int64  `json:"packs"`
	Battles    int64  `json:"battles"`
}

func (s *Store) GetBIOverview(ctx context.Context, days int) (*BIOverview, error) {
	if days <= 0 || days > 90 {
		days = 7
	}
	now := time.Now().Unix()
	dayStart := now - (now % 86400)
	out := &BIOverview{}

	_ = s.DB.QueryRowContext(ctx, `SELECT COUNT(1) FROM players`).Scan(&out.TotalPlayers)
	_ = s.DB.QueryRowContext(ctx, `SELECT COUNT(1) FROM players WHERE created_at >= ?`, dayStart).Scan(&out.NewToday)
	_ = s.DB.QueryRowContext(ctx, `SELECT COUNT(1) FROM players WHERE last_active_at >= ? OR created_at >= ?`, now-86400, now-86400).Scan(&out.DAU)
	_ = s.DB.QueryRowContext(ctx, `SELECT COUNT(1) FROM players WHERE last_active_at >= ? OR created_at >= ?`, now-30*86400, now-30*86400).Scan(&out.MAU)
	out.Active24h = out.DAU
	_ = s.DB.QueryRowContext(ctx, `SELECT COUNT(1) FROM packs`).Scan(&out.TotalPacks)
	_ = s.DB.QueryRowContext(ctx, `SELECT COUNT(1) FROM battle_matches`).Scan(&out.TotalBattles)
	_ = s.DB.QueryRowContext(ctx, `SELECT COALESCE(SUM(amount),0) FROM dust`).Scan(&out.TotalDust)
	_ = s.DB.QueryRowContext(ctx, `SELECT COALESCE(SUM(amount),0) FROM fragments`).Scan(&out.TotalFragments)

	// Retention approximations based on created_at vs last_active_at
	var d1Base, d1Retained, d7Base, d7Retained, shopBuyers int64
	_ = s.DB.QueryRowContext(ctx, `SELECT COUNT(1) FROM players WHERE created_at < ?`, dayStart).Scan(&d1Base)
	_ = s.DB.QueryRowContext(ctx, `SELECT COUNT(1) FROM players WHERE created_at < ? AND last_active_at >= created_at + 86400`, dayStart).Scan(&d1Retained)
	_ = s.DB.QueryRowContext(ctx, `SELECT COUNT(1) FROM players WHERE created_at < ?`, dayStart-6*86400).Scan(&d7Base)
	_ = s.DB.QueryRowContext(ctx, `SELECT COUNT(1) FROM players WHERE created_at < ? AND last_active_at >= created_at + 6*86400`, dayStart-6*86400).Scan(&d7Retained)
	_ = s.DB.QueryRowContext(ctx, `SELECT COUNT(DISTINCT player_id) FROM economy_ledger WHERE source LIKE 'shop%'`).Scan(&shopBuyers)

	if d1Base > 0 {
		out.D1RetentionPct = float64(d1Retained) * 100.0 / float64(d1Base)
	}
	if d7Base > 0 {
		out.D7RetentionPct = float64(d7Retained) * 100.0 / float64(d7Base)
	}
	if out.TotalPlayers > 0 {
		out.PayConvPct = float64(shopBuyers) * 100.0 / float64(out.TotalPlayers)
	}

	series := make([]BIDailyPoint, 0, days)
	for i := days - 1; i >= 0; i-- {
		start := dayStart - int64(i)*86400
		end := start + 86400
		pt := BIDailyPoint{Day: time.Unix(start, 0).Format("01-02")}
		_ = s.DB.QueryRowContext(ctx, `SELECT COUNT(1) FROM players WHERE created_at >= ? AND created_at < ?`, start, end).Scan(&pt.NewPlayers)
		_ = s.DB.QueryRowContext(ctx, `SELECT COUNT(1) FROM players WHERE (last_active_at >= ? AND last_active_at < ?) OR (created_at >= ? AND created_at < ?)`, start, end, start, end).Scan(&pt.Active)
		_ = s.DB.QueryRowContext(ctx, `SELECT COUNT(1) FROM packs WHERE granted_at >= ? AND granted_at < ?`, start, end).Scan(&pt.Packs)
		_ = s.DB.QueryRowContext(ctx, `SELECT COUNT(1) FROM battle_matches WHERE created_at >= ? AND created_at < ?`, start, end).Scan(&pt.Battles)
		series = append(series, pt)
	}
	out.DailySeries = series

	rows, err := s.DB.QueryContext(ctx, `SELECT realm_id, COUNT(1) FROM players GROUP BY realm_id`)
	if err == nil {
		defer rows.Close()
		for rows.Next() {
			var rid string
			var cnt int64
			if rows.Scan(&rid, &cnt) == nil {
				out.RealmCounts = append(out.RealmCounts, map[string]any{"realmId": rid, "count": cnt})
			}
		}
	}
	return out, nil
}

// --- Player Management ---

type AdminPlayerSummary struct {
	ID           string `json:"id"`
	Username     string `json:"username"`
	DisplayName  string `json:"displayName"`
	Avatar       string `json:"avatar"`
	Role         string `json:"role"`
	RealmID      string `json:"realmId"`
	BannedUntil  int64  `json:"bannedUntil"`
	BanReason    string `json:"banReason"`
	MutedUntil   int64  `json:"mutedUntil"`
	DustTotal    int64  `json:"dustTotal"`
	Fragments    int64  `json:"fragments"`
	CardCount    int64  `json:"cardCount"`
	CreatedAt    int64  `json:"createdAt"`
	LastActiveAt int64  `json:"lastActiveAt"`
}

func (s *Store) SearchPlayers(ctx context.Context, q, realm, status string, page, pageSize int) ([]AdminPlayerSummary, int64, error) {
	if page <= 0 {
		page = 1
	}
	if pageSize <= 0 || pageSize > 100 {
		pageSize = 20
	}
	where := []string{"1=1"}
	args := []any{}
	if q = strings.TrimSpace(q); q != "" {
		like := "%" + q + "%"
		where = append(where, "(p.id LIKE ? OR p.display_name LIKE ? OR COALESCE(a.username,'') LIKE ?)")
		args = append(args, like, like, like)
	}
	if realm != "" {
		where = append(where, "p.realm_id = ?")
		args = append(args, realm)
	}
	now := time.Now().Unix()
	switch status {
	case "banned":
		where = append(where, "(p.banned_until = -1 OR p.banned_until > ?)")
		args = append(args, now)
	case "muted":
		where = append(where, "(p.muted_until = -1 OR p.muted_until > ?)")
		args = append(args, now)
	case "gm":
		where = append(where, "p.role IN ('tester','gm')")
	}
	whereSQL := strings.Join(where, " AND ")

	var total int64
	countSQL := `SELECT COUNT(1) FROM players p LEFT JOIN accounts a ON a.player_id = p.id WHERE ` + whereSQL
	if err := s.DB.QueryRowContext(ctx, countSQL, args...).Scan(&total); err != nil {
		return nil, 0, err
	}

	offset := (page - 1) * pageSize
	querySQL := `
		SELECT p.id, COALESCE(a.username,''), p.display_name, p.avatar, p.role, p.realm_id,
		       p.banned_until, p.ban_reason, p.muted_until,
		       COALESCE((SELECT SUM(amount) FROM dust WHERE player_id = p.id), 0),
		       COALESCE((SELECT amount FROM fragments WHERE player_id = p.id), 0),
		       COALESCE((SELECT COUNT(1) FROM user_cards WHERE player_id = p.id AND decomposed = 0), 0),
		       p.created_at, p.last_active_at
		FROM players p
		LEFT JOIN accounts a ON a.player_id = p.id
		WHERE ` + whereSQL + `
		ORDER BY p.created_at DESC
		LIMIT ? OFFSET ?`
	queryArgs := append(args, pageSize, offset)
	rows, err := s.DB.QueryContext(ctx, querySQL, queryArgs...)
	if err != nil {
		return nil, 0, err
	}
	defer rows.Close()
	list := []AdminPlayerSummary{}
	for rows.Next() {
		var item AdminPlayerSummary
		if err := rows.Scan(
			&item.ID, &item.Username, &item.DisplayName, &item.Avatar, &item.Role, &item.RealmID,
			&item.BannedUntil, &item.BanReason, &item.MutedUntil,
			&item.DustTotal, &item.Fragments, &item.CardCount, &item.CreatedAt, &item.LastActiveAt,
		); err != nil {
			return nil, 0, err
		}
		list = append(list, item)
	}
	return list, total, rows.Err()
}

type AdminPlayerDetail struct {
	Summary  AdminPlayerSummary `json:"summary"`
	DustByPOI map[string]int64  `json:"dustByPoi"`
	Items     map[string]int64  `json:"items"`
	UnopenedPacks int64         `json:"unopenedPacks"`
}

func (s *Store) GetAdminPlayerDetail(ctx context.Context, playerID string) (*AdminPlayerDetail, error) {
	list, _, err := s.SearchPlayers(ctx, playerID, "", "", 1, 1)
	if err != nil {
		return nil, err
	}
	var summary *AdminPlayerSummary
	for i := range list {
		if list[i].ID == playerID {
			summary = &list[i]
			break
		}
	}
	if summary == nil {
		// Exact lookup fallback
		var sItem AdminPlayerSummary
		err := s.DB.QueryRowContext(ctx, `
			SELECT p.id, COALESCE(a.username,''), p.display_name, p.avatar, p.role, p.realm_id,
			       p.banned_until, p.ban_reason, p.muted_until,
			       COALESCE((SELECT SUM(amount) FROM dust WHERE player_id = p.id), 0),
			       COALESCE((SELECT amount FROM fragments WHERE player_id = p.id), 0),
			       COALESCE((SELECT COUNT(1) FROM user_cards WHERE player_id = p.id AND decomposed = 0), 0),
			       p.created_at, p.last_active_at
			FROM players p LEFT JOIN accounts a ON a.player_id = p.id WHERE p.id = ?`, playerID).
			Scan(&sItem.ID, &sItem.Username, &sItem.DisplayName, &sItem.Avatar, &sItem.Role, &sItem.RealmID,
				&sItem.BannedUntil, &sItem.BanReason, &sItem.MutedUntil,
				&sItem.DustTotal, &sItem.Fragments, &sItem.CardCount, &sItem.CreatedAt, &sItem.LastActiveAt)
		if errors.Is(err, sql.ErrNoRows) {
			return nil, ErrNotFound
		}
		if err != nil {
			return nil, err
		}
		summary = &sItem
	}

	detail := &AdminPlayerDetail{
		Summary:   *summary,
		DustByPOI: map[string]int64{},
		Items:     map[string]int64{},
	}
	dRows, err := s.DB.QueryContext(ctx, `SELECT poi_id, amount FROM dust WHERE player_id = ?`, playerID)
	if err == nil {
		defer dRows.Close()
		for dRows.Next() {
			var k string
			var v int64
			if dRows.Scan(&k, &v) == nil {
				detail.DustByPOI[k] = v
			}
		}
	}
	iRows, err := s.DB.QueryContext(ctx, `SELECT item_id, qty FROM player_items WHERE player_id = ?`, playerID)
	if err == nil {
		defer iRows.Close()
		for iRows.Next() {
			var k string
			var v int64
			if iRows.Scan(&k, &v) == nil {
				detail.Items[k] = v
			}
		}
	}
	_ = s.DB.QueryRowContext(ctx, `SELECT COUNT(1) FROM packs WHERE player_id = ? AND status = 'unopened'`, playerID).Scan(&detail.UnopenedPacks)
	return detail, nil
}

type AssetAdjustRequest struct {
	DustDelta     int64  `json:"dustDelta"`
	DustPOI       string `json:"dustPoi"`
	FragmentDelta int64  `json:"fragmentDelta"`
	ItemID        string `json:"itemId"`
	ItemDelta     int64  `json:"itemDelta"`
	Reason        string `json:"reason"`
	AdminActor    string `json:"adminActor"`
}

func (s *Store) AdjustPlayerAssets(ctx context.Context, playerID string, req AssetAdjustRequest) (*AdminPlayerDetail, error) {
	if _, err := s.GetPlayerStatusInfo(ctx, playerID); err != nil {
		return nil, err
	}
	tx, err := s.DB.BeginTx(ctx, nil)
	if err != nil {
		return nil, err
	}
	defer tx.Rollback()

	now := time.Now().Unix()
	if req.DustDelta != 0 {
		poi := strings.TrimSpace(req.DustPOI)
		if poi == "" {
			poi = "poi-sanfang"
		}
		var cur int64
		_ = tx.QueryRowContext(ctx, `SELECT amount FROM dust WHERE player_id = ? AND poi_id = ?`, playerID, poi).Scan(&cur)
		next := cur + req.DustDelta
		if next < 0 {
			next = 0
		}
		if _, err := tx.ExecContext(ctx,
			`INSERT INTO dust (player_id, poi_id, amount) VALUES (?, ?, ?)
			 ON CONFLICT(player_id, poi_id) DO UPDATE SET amount = excluded.amount`,
			playerID, poi, next); err != nil {
			return nil, err
		}
		idem := "gm:dust:" + uuid.NewString()
		_, _ = tx.ExecContext(ctx,
			`INSERT INTO economy_ledger (player_id, currency, delta, balance_after, source, ref_type, ref_id, idem_key, created_at)
			 VALUES (?, 'dust', ?, ?, 'gm_adjust', 'admin', ?, ?, ?)`,
			playerID, req.DustDelta, next, req.AdminActor, idem, now)
	}

	if req.FragmentDelta != 0 {
		var cur int64
		_ = tx.QueryRowContext(ctx, `SELECT amount FROM fragments WHERE player_id = ?`, playerID).Scan(&cur)
		next := cur + req.FragmentDelta
		if next < 0 {
			next = 0
		}
		if _, err := tx.ExecContext(ctx,
			`INSERT INTO fragments (player_id, amount) VALUES (?, ?)
			 ON CONFLICT(player_id) DO UPDATE SET amount = excluded.amount`,
			playerID, next); err != nil {
			return nil, err
		}
		idem := "gm:frag:" + uuid.NewString()
		_, _ = tx.ExecContext(ctx,
			`INSERT INTO economy_ledger (player_id, currency, delta, balance_after, source, ref_type, ref_id, idem_key, created_at)
			 VALUES (?, 'fragment', ?, ?, 'gm_adjust', 'admin', ?, ?, ?)`,
			playerID, req.FragmentDelta, next, req.AdminActor, idem, now)
	}

	if req.ItemID != "" && req.ItemDelta != 0 {
		var cur int64
		_ = tx.QueryRowContext(ctx, `SELECT qty FROM player_items WHERE player_id = ? AND item_id = ?`, playerID, req.ItemID).Scan(&cur)
		next := cur + req.ItemDelta
		if next < 0 {
			next = 0
		}
		if _, err := tx.ExecContext(ctx,
			`INSERT INTO player_items (player_id, item_id, qty, updated_at) VALUES (?, ?, ?, ?)
			 ON CONFLICT(player_id, item_id) DO UPDATE SET qty = excluded.qty, updated_at = excluded.updated_at`,
			playerID, req.ItemID, next, now); err != nil {
			return nil, err
		}
	}

	detailB, _ := json.Marshal(req)
	_, _ = tx.ExecContext(ctx,
		`INSERT INTO player_behavior_events (player_id, event_type, summary, detail_json, ip, created_at)
		 VALUES (?, 'admin_op', ?, ?, '', ?)`,
		playerID, fmt.Sprintf("GM资产调整: %s", req.Reason), string(detailB), now)

	if err := tx.Commit(); err != nil {
		return nil, err
	}
	return s.GetAdminPlayerDetail(ctx, playerID)
}

type PlayerStatusUpdate struct {
	Role        *string `json:"role"`
	BannedUntil *int64  `json:"bannedUntil"`
	BanReason   *string `json:"banReason"`
	MutedUntil  *int64  `json:"mutedUntil"`
	KickSession bool    `json:"kickSession"`
	RealmID     *string `json:"realmId"`
	AdminActor  string  `json:"adminActor"`
}

func (s *Store) UpdatePlayerStatus(ctx context.Context, playerID string, req PlayerStatusUpdate) (*PlayerStatusInfo, error) {
	before, err := s.GetPlayerStatusInfo(ctx, playerID)
	if err != nil {
		return nil, err
	}
	role := before.Role
	if req.Role != nil && (*req.Role == "player" || *req.Role == "tester" || *req.Role == "gm") {
		role = *req.Role
	}
	bannedUntil := before.BannedUntil
	if req.BannedUntil != nil {
		bannedUntil = *req.BannedUntil
	}
	banReason := before.BanReason
	if req.BanReason != nil {
		banReason = *req.BanReason
	}
	mutedUntil := before.MutedUntil
	if req.MutedUntil != nil {
		mutedUntil = *req.MutedUntil
	}
	realmID := before.RealmID
	if req.RealmID != nil && *req.RealmID != "" {
		realmID = *req.RealmID
	}

	tx, err := s.DB.BeginTx(ctx, nil)
	if err != nil {
		return nil, err
	}
	defer tx.Rollback()

	if _, err := tx.ExecContext(ctx,
		`UPDATE players SET role = ?, banned_until = ?, ban_reason = ?, muted_until = ?, realm_id = ? WHERE id = ?`,
		role, bannedUntil, banReason, mutedUntil, realmID, playerID); err != nil {
		return nil, err
	}
	if req.KickSession || bannedUntil == -1 || bannedUntil > time.Now().Unix() {
		_, _ = tx.ExecContext(ctx, `DELETE FROM sessions WHERE player_id = ?`, playerID)
	}
	detailB, _ := json.Marshal(req)
	_, _ = tx.ExecContext(ctx,
		`INSERT INTO player_behavior_events (player_id, event_type, summary, detail_json, ip, created_at)
		 VALUES (?, 'admin_op', ?, ?, '', ?)`,
		playerID, "GM状态/权限变更", string(detailB), time.Now().Unix())

	if err := tx.Commit(); err != nil {
		return nil, err
	}
	return s.GetPlayerStatusInfo(ctx, playerID)
}

type BehaviorEvent struct {
	ID         int64  `json:"id"`
	PlayerID   string `json:"playerId"`
	EventType  string `json:"eventType"`
	Summary    string `json:"summary"`
	DetailJSON string `json:"detailJson"`
	IP         string `json:"ip"`
	CreatedAt  int64  `json:"createdAt"`
}

func (s *Store) ListBehaviorEvents(ctx context.Context, playerID string, types []string, from, to int64, limit int) ([]BehaviorEvent, error) {
	if limit <= 0 || limit > 200 {
		limit = 100
	}
	where := []string{"player_id = ?"}
	args := []any{playerID}
	if len(types) > 0 {
		placeholders := make([]string, len(types))
		for i, t := range types {
			placeholders[i] = "?"
			args = append(args, t)
		}
		where = append(where, "event_type IN ("+strings.Join(placeholders, ",")+")")
	}
	if from > 0 {
		where = append(where, "created_at >= ?")
		args = append(args, from)
	}
	if to > 0 {
		where = append(where, "created_at <= ?")
		args = append(args, to)
	}
	args = append(args, limit)
	q := `SELECT id, player_id, event_type, summary, detail_json, ip, created_at
	      FROM player_behavior_events WHERE ` + strings.Join(where, " AND ") + `
	      ORDER BY created_at DESC, id DESC LIMIT ?`
	rows, err := s.DB.QueryContext(ctx, q, args...)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	events := []BehaviorEvent{}
	for rows.Next() {
		var ev BehaviorEvent
		if err := rows.Scan(&ev.ID, &ev.PlayerID, &ev.EventType, &ev.Summary, &ev.DetailJSON, &ev.IP, &ev.CreatedAt); err != nil {
			return nil, err
		}
		events = append(events, ev)
	}
	return events, rows.Err()
}

// --- Mails ---

type MailAttachment struct {
	Type string `json:"type"` // dust | fragment | item | pack
	ID   string `json:"id"`   // poiId for dust, itemId for item, packType (S/A/B) for pack
	Qty  int64  `json:"qty"`
}

type MailDeliverRequest struct {
	CampaignID  string           `json:"campaignId"`
	Title       string           `json:"title"`
	Body        string           `json:"body"`
	TargetMode  string           `json:"targetMode"` // all | filter | uids
	RealmID     string           `json:"realmId"`
	UIDs        []string         `json:"uids"`
	ActiveOnly  bool             `json:"activeOnly"`
	Attachments []MailAttachment `json:"attachments"`
	ExpireAt    int64            `json:"expireAt"`
	DryRun      bool             `json:"dryRun"`
}

func (s *Store) DeliverMails(ctx context.Context, req MailDeliverRequest) (int64, error) {
	where := []string{"1=1"}
	args := []any{}
	switch req.TargetMode {
	case "all":
	case "filter":
		if req.RealmID != "" {
			where = append(where, "realm_id = ?")
			args = append(args, req.RealmID)
		}
		if req.ActiveOnly {
			where = append(where, "last_active_at >= ?")
			args = append(args, time.Now().Unix()-7*86400)
		}
	case "uids":
		if len(req.UIDs) == 0 {
			return 0, nil
		}
		ph := make([]string, len(req.UIDs))
		for i, id := range req.UIDs {
			ph[i] = "?"
			args = append(args, id)
		}
		where = append(where, "id IN ("+strings.Join(ph, ",")+")")
	default:
		return 0, fmt.Errorf("invalid targetMode")
	}

	whereSQL := strings.Join(where, " AND ")
	if req.DryRun {
		var cnt int64
		err := s.DB.QueryRowContext(ctx, `SELECT COUNT(1) FROM players WHERE `+whereSQL, args...).Scan(&cnt)
		return cnt, err
	}

	rows, err := s.DB.QueryContext(ctx, `SELECT id FROM players WHERE `+whereSQL, args...)
	if err != nil {
		return 0, err
	}
	var targetIDs []string
	for rows.Next() {
		var id string
		if rows.Scan(&id) == nil {
			targetIDs = append(targetIDs, id)
		}
	}
	rows.Close()

	attB, _ := json.Marshal(req.Attachments)
	now := time.Now().Unix()
	expireAt := req.ExpireAt
	if expireAt <= now {
		expireAt = now + 30*86400
	}

	tx, err := s.DB.BeginTx(ctx, nil)
	if err != nil {
		return 0, err
	}
	defer tx.Rollback()

	for _, pid := range targetIDs {
		mid := "mail-" + uuid.NewString()
		if _, err := tx.ExecContext(ctx,
			`INSERT INTO player_mails (id, campaign_id, player_id, title, body, attachments_json, expire_at, created_at)
			 VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
			mid, req.CampaignID, pid, req.Title, req.Body, string(attB), expireAt, now); err != nil {
			return 0, err
		}
	}
	if err := tx.Commit(); err != nil {
		return 0, err
	}
	return int64(len(targetIDs)), nil
}

type PlayerMail struct {
	ID          string           `json:"id"`
	Title       string           `json:"title"`
	Body        string           `json:"body"`
	Attachments []MailAttachment `json:"attachments"`
	ClaimedAt   *int64           `json:"claimedAt"`
	ExpireAt    int64            `json:"expireAt"`
	CreatedAt   int64            `json:"createdAt"`
}

func (s *Store) ListPlayerMails(ctx context.Context, playerID string) ([]PlayerMail, error) {
	now := time.Now().Unix()
	rows, err := s.DB.QueryContext(ctx,
		`SELECT id, title, body, attachments_json, claimed_at, expire_at, created_at
		 FROM player_mails WHERE player_id = ? AND expire_at > ? ORDER BY created_at DESC LIMIT 50`,
		playerID, now)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	out := []PlayerMail{}
	for rows.Next() {
		var m PlayerMail
		var attRaw string
		var claimed sql.NullInt64
		if err := rows.Scan(&m.ID, &m.Title, &m.Body, &attRaw, &claimed, &m.ExpireAt, &m.CreatedAt); err != nil {
			return nil, err
		}
		if claimed.Valid {
			v := claimed.Int64
			m.ClaimedAt = &v
		}
		_ = json.Unmarshal([]byte(attRaw), &m.Attachments)
		out = append(out, m)
	}
	return out, rows.Err()
}

func (s *Store) ClaimPlayerMail(ctx context.Context, playerID, mailID string) error {
	tx, err := s.DB.BeginTx(ctx, nil)
	if err != nil {
		return err
	}
	defer tx.Rollback()

	var attRaw string
	var claimed sql.NullInt64
	var expireAt int64
	err = tx.QueryRowContext(ctx,
		`SELECT attachments_json, claimed_at, expire_at FROM player_mails WHERE id = ? AND player_id = ?`,
		mailID, playerID).Scan(&attRaw, &claimed, &expireAt)
	if errors.Is(err, sql.ErrNoRows) {
		return ErrNotFound
	}
	if err != nil {
		return err
	}
	if claimed.Valid {
		return fmt.Errorf("already_claimed")
	}
	now := time.Now().Unix()
	if expireAt <= now {
		return fmt.Errorf("mail_expired")
	}

	var atts []MailAttachment
	_ = json.Unmarshal([]byte(attRaw), &atts)
	for _, a := range atts {
		if a.Qty <= 0 {
			continue
		}
		switch a.Type {
		case "dust":
			poi := a.ID
			if poi == "" {
				poi = "poi-sanfang"
			}
			var cur int64
			_ = tx.QueryRowContext(ctx, `SELECT amount FROM dust WHERE player_id = ? AND poi_id = ?`, playerID, poi).Scan(&cur)
			next := cur + a.Qty
			_, err = tx.ExecContext(ctx,
				`INSERT INTO dust (player_id, poi_id, amount) VALUES (?, ?, ?)
				 ON CONFLICT(player_id, poi_id) DO UPDATE SET amount = excluded.amount`, playerID, poi, next)
			if err != nil {
				return err
			}
			_, _ = tx.ExecContext(ctx,
				`INSERT INTO economy_ledger (player_id, currency, delta, balance_after, source, ref_type, ref_id, idem_key, created_at)
				 VALUES (?, 'dust', ?, ?, 'mail_claim', 'mail', ?, ?, ?)`,
				playerID, a.Qty, next, mailID, "mail:dust:"+mailID+":"+poi, now)
		case "fragment":
			var cur int64
			_ = tx.QueryRowContext(ctx, `SELECT amount FROM fragments WHERE player_id = ?`, playerID).Scan(&cur)
			next := cur + a.Qty
			_, err = tx.ExecContext(ctx,
				`INSERT INTO fragments (player_id, amount) VALUES (?, ?)
				 ON CONFLICT(player_id) DO UPDATE SET amount = excluded.amount`, playerID, next)
			if err != nil {
				return err
			}
			_, _ = tx.ExecContext(ctx,
				`INSERT INTO economy_ledger (player_id, currency, delta, balance_after, source, ref_type, ref_id, idem_key, created_at)
				 VALUES (?, 'fragment', ?, ?, 'mail_claim', 'mail', ?, ?, ?)`,
				playerID, a.Qty, next, mailID, "mail:frag:"+mailID, now)
		case "item":
			if a.ID == "" {
				continue
			}
			_, err = tx.ExecContext(ctx,
				`INSERT INTO player_items (player_id, item_id, qty, updated_at) VALUES (?, ?, ?, ?)
				 ON CONFLICT(player_id, item_id) DO UPDATE SET qty = qty + excluded.qty, updated_at = excluded.updated_at`,
				playerID, a.ID, a.Qty, now)
			if err != nil {
				return err
			}
		}
	}

	if _, err := tx.ExecContext(ctx, `UPDATE player_mails SET claimed_at = ? WHERE id = ?`, now, mailID); err != nil {
		return err
	}
	_, _ = tx.ExecContext(ctx,
		`INSERT INTO player_behavior_events (player_id, event_type, summary, detail_json, ip, created_at)
		 VALUES (?, 'mail', ?, ?, '', ?)`,
		playerID, "领取系统邮件附件", attRaw, now)
	return tx.Commit()
}

// --- Chat & Sensitive Words ---

type SensitiveWord struct {
	ID        int64  `json:"id"`
	Pattern   string `json:"pattern"`
	IsRegex   bool   `json:"isRegex"`
	Action    string `json:"action"` // block | warn | mask
	Enabled   bool   `json:"enabled"`
	UpdatedAt int64  `json:"updatedAt"`
}

func (s *Store) ListSensitiveWords(ctx context.Context) ([]SensitiveWord, error) {
	rows, err := s.DB.QueryContext(ctx, `SELECT id, pattern, is_regex, action, enabled, updated_at FROM sensitive_words ORDER BY id DESC`)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	out := []SensitiveWord{}
	for rows.Next() {
		var w SensitiveWord
		var ir, en int
		if err := rows.Scan(&w.ID, &w.Pattern, &ir, &w.Action, &en, &w.UpdatedAt); err != nil {
			return nil, err
		}
		w.IsRegex = ir == 1
		w.Enabled = en == 1
		out = append(out, w)
	}
	return out, rows.Err()
}

func (s *Store) UpsertSensitiveWord(ctx context.Context, pattern string, isRegex bool, action string) (*SensitiveWord, error) {
	pattern = strings.TrimSpace(pattern)
	if pattern == "" {
		return nil, fmt.Errorf("empty pattern")
	}
	if isRegex {
		if _, err := regexp.Compile(pattern); err != nil {
			return nil, fmt.Errorf("invalid regex: %w", err)
		}
	}
	if action != "block" && action != "warn" && action != "mask" {
		action = "block"
	}
	ir := 0
	if isRegex {
		ir = 1
	}
	now := time.Now().Unix()
	_, err := s.DB.ExecContext(ctx,
		`INSERT INTO sensitive_words (pattern, is_regex, action, enabled, updated_at) VALUES (?, ?, ?, 1, ?)
		 ON CONFLICT(pattern) DO UPDATE SET is_regex = excluded.is_regex, action = excluded.action, enabled = 1, updated_at = excluded.updated_at`,
		pattern, ir, action, now)
	if err != nil {
		return nil, err
	}
	var w SensitiveWord
	var rInt, eInt int
	_ = s.DB.QueryRowContext(ctx, `SELECT id, pattern, is_regex, action, enabled, updated_at FROM sensitive_words WHERE pattern = ?`, pattern).
		Scan(&w.ID, &w.Pattern, &rInt, &w.Action, &eInt, &w.UpdatedAt)
	w.IsRegex = rInt == 1
	w.Enabled = eInt == 1
	return &w, nil
}

func (s *Store) DeleteSensitiveWord(ctx context.Context, id int64) error {
	_, err := s.DB.ExecContext(ctx, `DELETE FROM sensitive_words WHERE id = ?`, id)
	return err
}

type ChatMessage struct {
	ID          int64  `json:"id"`
	Channel     string `json:"channel"`
	SenderID    string `json:"senderId"`
	SenderName  string `json:"senderName"`
	TargetID    string `json:"targetId"`
	Content     string `json:"content"`
	Flagged     bool   `json:"flagged"`
	MatchedRule string `json:"matchedRule"`
	Blocked     bool   `json:"blocked"`
	CreatedAt   int64  `json:"createdAt"`
}

func (s *Store) InsertChatMessage(ctx context.Context, channel, senderID, senderName, targetID, content string) (*ChatMessage, error) {
	words, _ := s.ListSensitiveWords(ctx)
	flagged := false
	blocked := false
	matchedRule := ""
	cleanContent := content

	for _, w := range words {
		if !w.Enabled {
			continue
		}
		hit := false
		if w.IsRegex {
			if re, err := regexp.Compile(w.Pattern); err == nil && re.MatchString(cleanContent) {
				hit = true
				if w.Action == "mask" {
					cleanContent = re.ReplaceAllString(cleanContent, "***")
				}
			}
		} else if strings.Contains(strings.ToLower(cleanContent), strings.ToLower(w.Pattern)) {
			hit = true
			if w.Action == "mask" {
				cleanContent = strings.ReplaceAll(cleanContent, w.Pattern, "***")
			}
		}
		if hit {
			flagged = true
			matchedRule = w.Pattern
			if w.Action == "block" {
				blocked = true
				break
			}
		}
	}

	now := time.Now().Unix()
	fInt, bInt := 0, 0
	if flagged {
		fInt = 1
	}
	if blocked {
		bInt = 1
	}
	res, err := s.DB.ExecContext(ctx,
		`INSERT INTO chat_messages (channel, sender_id, sender_name, target_id, content, flagged, matched_rule, blocked, created_at)
		 VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
		channel, senderID, senderName, targetID, cleanContent, fInt, matchedRule, bInt, now)
	if err != nil {
		return nil, err
	}
	id, _ := res.LastInsertId()
	return &ChatMessage{
		ID:          id,
		Channel:     channel,
		SenderID:    senderID,
		SenderName:  senderName,
		TargetID:    targetID,
		Content:     cleanContent,
		Flagged:     flagged,
		MatchedRule: matchedRule,
		Blocked:     blocked,
		CreatedAt:   now,
	}, nil
}

func (s *Store) ListRecentChatMessages(ctx context.Context, limit int, flaggedOnly bool) ([]ChatMessage, error) {
	if limit <= 0 || limit > 200 {
		limit = 50
	}
	where := ""
	if flaggedOnly {
		where = "WHERE flagged = 1"
	}
	rows, err := s.DB.QueryContext(ctx,
		`SELECT id, channel, sender_id, sender_name, target_id, content, flagged, matched_rule, blocked, created_at
		 FROM chat_messages `+where+` ORDER BY id DESC LIMIT ?`, limit)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	out := []ChatMessage{}
	for rows.Next() {
		var m ChatMessage
		var fl, bl int
		if err := rows.Scan(&m.ID, &m.Channel, &m.SenderID, &m.SenderName, &m.TargetID, &m.Content, &fl, &m.MatchedRule, &bl, &m.CreatedAt); err != nil {
			return nil, err
		}
		m.Flagged = fl == 1
		m.Blocked = bl == 1
		out = append(out, m)
	}
	return out, rows.Err()
}

func (s *Store) GetSocialRelations(ctx context.Context, playerID string) (map[string]any, error) {
	friends := []string{}
	fRows, err := s.DB.QueryContext(ctx, `SELECT friend_id FROM cz_friends WHERE player_id = ?`, playerID)
	if err == nil {
		defer fRows.Close()
		for fRows.Next() {
			var fid string
			if fRows.Scan(&fid) == nil {
				friends = append(friends, fid)
			}
		}
	}
	posts := []map[string]any{}
	pRows, err := s.DB.QueryContext(ctx,
		`SELECT id, postcard_id, text, hidden, created_at FROM cz_wall_posts WHERE player_id = ? ORDER BY created_at DESC LIMIT 20`, playerID)
	if err == nil {
		defer pRows.Close()
		for pRows.Next() {
			var id, hidden int64
			var pid, txt string
			var ca int64
			if pRows.Scan(&id, &pid, &txt, &hidden, &ca) == nil {
				posts = append(posts, map[string]any{"id": id, "postcardId": pid, "text": txt, "hidden": hidden == 1, "createdAt": ca})
			}
		}
	}
	return map[string]any{"playerId": playerID, "friends": friends, "wallPosts": posts}, nil
}

// --- LiveOps Configs ---

type LiveOpsConfig struct {
	Key         string `json:"key"`
	Version     string `json:"version"`
	PayloadJSON string `json:"payloadJson"`
	UpdatedAt   int64  `json:"updatedAt"`
}

func (s *Store) GetLiveOpsConfig(ctx context.Context, key string) (*LiveOpsConfig, error) {
	var cfg LiveOpsConfig
	err := s.DB.QueryRowContext(ctx,
		`SELECT config_key, version, payload_json, updated_at FROM liveops_configs WHERE config_key = ?`, key).
		Scan(&cfg.Key, &cfg.Version, &cfg.PayloadJSON, &cfg.UpdatedAt)
	if errors.Is(err, sql.ErrNoRows) {
		return nil, ErrNotFound
	}
	if err != nil {
		return nil, err
	}
	return &cfg, nil
}

func (s *Store) PutLiveOpsConfig(ctx context.Context, key, version, payloadJSON string) (*LiveOpsConfig, error) {
	now := time.Now().Unix()
	_, err := s.DB.ExecContext(ctx,
		`INSERT INTO liveops_configs (config_key, version, payload_json, updated_at) VALUES (?, ?, ?, ?)
		 ON CONFLICT(config_key) DO UPDATE SET version = excluded.version, payload_json = excluded.payload_json, updated_at = excluded.updated_at`,
		key, version, payloadJSON, now)
	if err != nil {
		return nil, err
	}
	return &LiveOpsConfig{Key: key, Version: version, PayloadJSON: payloadJSON, UpdatedAt: now}, nil
}

// --- Realms & Merge ---

type ServerRealm struct {
	ID            string `json:"id"`
	Name          string `json:"name"`
	Status        string `json:"status"` // new | smooth | crowded | maintenance
	IsRecommended bool   `json:"isRecommended"`
	TrafficWeight int    `json:"trafficWeight"`
	PlayerCount   int64  `json:"playerCount"`
	OnlineCount   int64  `json:"onlineCount"`
	OpenedAt      int64  `json:"openedAt"`
	UpdatedAt     int64  `json:"updatedAt"`
}

func (s *Store) ListRealms(ctx context.Context) ([]ServerRealm, error) {
	rows, err := s.DB.QueryContext(ctx, `
		SELECT r.id, r.name, r.status, r.is_recommended, r.traffic_weight,
		       COALESCE((SELECT COUNT(1) FROM players p WHERE p.realm_id = r.id), 0),
		       r.online_count, r.opened_at, r.updated_at
		FROM server_realms r ORDER BY r.opened_at ASC`)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	out := []ServerRealm{}
	for rows.Next() {
		var r ServerRealm
		var rec int
		if err := rows.Scan(&r.ID, &r.Name, &r.Status, &rec, &r.TrafficWeight, &r.PlayerCount, &r.OnlineCount, &r.OpenedAt, &r.UpdatedAt); err != nil {
			return nil, err
		}
		r.IsRecommended = rec == 1
		out = append(out, r)
	}
	return out, rows.Err()
}

func (s *Store) UpsertRealm(ctx context.Context, r ServerRealm) (*ServerRealm, error) {
	now := time.Now().Unix()
	if r.OpenedAt == 0 {
		r.OpenedAt = now
	}
	rec := 0
	if r.IsRecommended {
		rec = 1
	}
	tx, err := s.DB.BeginTx(ctx, nil)
	if err != nil {
		return nil, err
	}
	defer tx.Rollback()
	if r.IsRecommended {
		_, _ = tx.ExecContext(ctx, `UPDATE server_realms SET is_recommended = 0`)
	}
	_, err = tx.ExecContext(ctx,
		`INSERT INTO server_realms (id, name, status, is_recommended, traffic_weight, player_count, online_count, opened_at, updated_at)
		 VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
		 ON CONFLICT(id) DO UPDATE SET name = excluded.name, status = excluded.status, is_recommended = excluded.is_recommended,
		   traffic_weight = excluded.traffic_weight, updated_at = excluded.updated_at`,
		r.ID, r.Name, r.Status, rec, r.TrafficWeight, r.PlayerCount, r.OnlineCount, r.OpenedAt, now)
	if err != nil {
		return nil, err
	}
	if err := tx.Commit(); err != nil {
		return nil, err
	}
	realms, _ := s.ListRealms(ctx)
	for _, item := range realms {
		if item.ID == r.ID {
			return &item, nil
		}
	}
	return &r, nil
}

type MergeConflict struct {
	Type   string `json:"type"`
	Detail string `json:"detail"`
	Count  int64  `json:"count"`
}

func (s *Store) CheckRealmMergeConflicts(ctx context.Context, sourceIDs []string, targetID string) ([]MergeConflict, error) {
	allIDs := append([]string{targetID}, sourceIDs...)
	ph := make([]string, len(allIDs))
	args := make([]any, len(allIDs))
	for i, id := range allIDs {
		ph[i] = "?"
		args[i] = id
	}
	conflicts := []MergeConflict{}
	var dupNames int64
	_ = s.DB.QueryRowContext(ctx,
		`SELECT COUNT(1) FROM (SELECT display_name FROM players WHERE display_name != '' AND realm_id IN (`+strings.Join(ph, ",")+`) GROUP BY display_name HAVING COUNT(1) > 1)`,
		args...).Scan(&dupNames)
	if dupNames > 0 {
		conflicts = append(conflicts, MergeConflict{
			Type:   "duplicate_display_name",
			Detail: fmt.Sprintf("检测到 %d 组跨服重名玩家，合服后将自动追加区服后缀", dupNames),
			Count:  dupNames,
		})
	}
	return conflicts, nil
}

func (s *Store) ExecuteRealmMerge(ctx context.Context, sourceIDs []string, targetID string) (int64, error) {
	if len(sourceIDs) == 0 || targetID == "" {
		return 0, fmt.Errorf("sourceIds and targetId required")
	}
	tx, err := s.DB.BeginTx(ctx, nil)
	if err != nil {
		return 0, err
	}
	defer tx.Rollback()
	var movedTotal int64
	now := time.Now().Unix()
	for _, sid := range sourceIDs {
		if sid == targetID {
			continue
		}
		res, err := tx.ExecContext(ctx, `UPDATE players SET realm_id = ? WHERE realm_id = ?`, targetID, sid)
		if err != nil {
			return 0, err
		}
		n, _ := res.RowsAffected()
		movedTotal += n
		_, _ = tx.ExecContext(ctx, `UPDATE server_realms SET status = 'maintenance', is_recommended = 0, traffic_weight = 0, updated_at = ? WHERE id = ?`, now, sid)
	}
	if err := tx.Commit(); err != nil {
		return 0, err
	}
	return movedTotal, nil
}

// --- Visual DB Tool (Read-Only SELECT + Whitelisted Safe Field Update) ---

type DBTableMeta struct {
	Name       string   `json:"name"`
	Columns    []string `json:"columns"`
	Editable   bool     `json:"editable"`
	PKColumn   string   `json:"pkColumn"`
	SafeFields []string `json:"safeFields"`
}

var safeEditableTables = map[string]struct {
	PK     string
	Fields []string
}{
	"players":       {PK: "id", Fields: []string{"display_name", "role", "realm_id", "banned_until", "ban_reason", "muted_until"}},
	"server_realms": {PK: "id", Fields: []string{"name", "status", "is_recommended", "traffic_weight"}},
	"sensitive_words": {PK: "id", Fields: []string{"action", "enabled"}},
}

func (s *Store) ListDBTables(ctx context.Context) ([]DBTableMeta, error) {
	rows, err := s.DB.QueryContext(ctx, `SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%' ORDER BY name`)
	if err != nil {
		return nil, err
	}
	var names []string
	for rows.Next() {
		var n string
		if rows.Scan(&n) == nil {
			names = append(names, n)
		}
	}
	rows.Close()

	out := make([]DBTableMeta, 0, len(names))
	for _, name := range names {
		meta := DBTableMeta{Name: name}
		if cfg, ok := safeEditableTables[name]; ok {
			meta.Editable = true
			meta.PKColumn = cfg.PK
			meta.SafeFields = cfg.Fields
		}
		cRows, err := s.DB.QueryContext(ctx, `PRAGMA table_info(`+name+`)`)
		if err == nil {
			for cRows.Next() {
				var cid, nn, pk int
				var cname, ctype string
				var dflt sql.NullString
				if cRows.Scan(&cid, &cname, &ctype, &nn, &dflt, &pk) == nil {
					meta.Columns = append(meta.Columns, cname)
				}
			}
			cRows.Close()
		}
		out = append(out, meta)
	}
	return out, nil
}

var forbiddenSQLPattern = regexp.MustCompile(`(?i)\b(insert|update|delete|drop|alter|create|attach|detach|pragma|replace|vacuum|reindex)\b`)

type DBQueryResult struct {
	Columns []string         `json:"columns"`
	Rows    []map[string]any `json:"rows"`
	Count   int              `json:"count"`
}

func (s *Store) RunReadOnlyQuery(ctx context.Context, rawSQL string) (*DBQueryResult, error) {
	q := strings.TrimSpace(rawSQL)
	q = strings.TrimSuffix(q, ";")
	q = strings.TrimSpace(q)
	if q == "" {
		return nil, fmt.Errorf("SQL 不能为空")
	}
	if strings.Contains(q, ";") {
		return nil, fmt.Errorf("禁止多语句执行")
	}
	upper := strings.ToUpper(q)
	if !strings.HasPrefix(upper, "SELECT ") && !strings.HasPrefix(upper, "WITH ") {
		return nil, fmt.Errorf("仅允许只读 SELECT 查询")
	}
	if forbiddenSQLPattern.MatchString(q) {
		return nil, fmt.Errorf("检测到禁止的写操作或系统关键字")
	}
	if !strings.Contains(upper, " LIMIT ") {
		q += " LIMIT 200"
	}

	rows, err := s.DB.QueryContext(ctx, q)
	if err != nil {
		return nil, err
	}
	defer rows.Close()

	cols, err := rows.Columns()
	if err != nil {
		return nil, err
	}
	result := &DBQueryResult{Columns: cols, Rows: []map[string]any{}}
	for rows.Next() {
		vals := make([]any, len(cols))
		ptrs := make([]any, len(cols))
		for i := range vals {
			ptrs[i] = &vals[i]
		}
		if err := rows.Scan(ptrs...); err != nil {
			return nil, err
		}
		rowMap := make(map[string]any, len(cols))
		for i, col := range cols {
			if b, ok := vals[i].([]byte); ok {
				rowMap[col] = string(b)
			} else {
				rowMap[col] = vals[i]
			}
		}
		result.Rows = append(result.Rows, rowMap)
		if len(result.Rows) >= 200 {
			break
		}
	}
	result.Count = len(result.Rows)
	return result, rows.Err()
}

func (s *Store) SafeUpdateRow(ctx context.Context, table, pkVal string, updates map[string]any) (map[string]any, map[string]any, error) {
	cfg, ok := safeEditableTables[table]
	if !ok {
		return nil, nil, fmt.Errorf("表 %s 不在安全编辑白名单内", table)
	}
	allowed := map[string]bool{}
	for _, f := range cfg.Fields {
		allowed[f] = true
	}
	setClauses := []string{}
	args := []any{}
	for k, v := range updates {
		if !allowed[k] {
			return nil, nil, fmt.Errorf("字段 %s 不允许直接编辑", k)
		}
		setClauses = append(setClauses, k+" = ?")
		args = append(args, v)
	}
	if len(setClauses) == 0 {
		return nil, nil, fmt.Errorf("未提供可更新字段")
	}

	beforeRes, err := s.querySingleRow(ctx, table, cfg.PK, pkVal)
	if err != nil {
		return nil, nil, err
	}
	before := beforeRes

	args = append(args, pkVal)
	q := fmt.Sprintf("UPDATE %s SET %s WHERE %s = ?", table, strings.Join(setClauses, ", "), cfg.PK)
	if _, err := s.DB.ExecContext(ctx, q, args...); err != nil {
		return nil, nil, err
	}

	after, _ := s.querySingleRow(ctx, table, cfg.PK, pkVal)
	return before, after, nil
}

func (s *Store) querySingleRow(ctx context.Context, table, pkCol, pkVal string) (map[string]any, error) {
	rows, err := s.DB.QueryContext(ctx, fmt.Sprintf("SELECT * FROM %s WHERE %s = ? LIMIT 1", table, pkCol), pkVal)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	cols, err := rows.Columns()
	if err != nil {
		return nil, err
	}
	if !rows.Next() {
		return nil, ErrNotFound
	}
	vals := make([]any, len(cols))
	ptrs := make([]any, len(cols))
	for i := range vals {
		ptrs[i] = &vals[i]
	}
	if err := rows.Scan(ptrs...); err != nil {
		return nil, err
	}
	rowMap := make(map[string]any, len(cols))
	for i, col := range cols {
		if b, ok := vals[i].([]byte); ok {
			rowMap[col] = string(b)
		} else {
			rowMap[col] = vals[i]
		}
	}
	return rowMap, nil
}
