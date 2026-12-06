package api

import (
	"context"
	"encoding/json"
	"errors"
	"mime"
	"net/http"
	"os"
	"path"
	"path/filepath"
	"regexp"
	"sort"
	"strconv"
	"strings"
	"sync"
	"time"

	"fzd/internal/store"
)

// 菜总出门是主程序的附属模块：静态页与 API 都由 edge 直接提供。
// 身份只来自主程序 fz_session + 注册账号，不再有 cz_session / 独立玩家。

const czMaxBody = 512 << 10

// czURScenes maps a main-game UR card id to the caizong hidden destination it
// unlocks. The server owns this mapping so a client cannot forge urCards.
// 2026-12-05 口径：5 张 UR 各配一个独特特殊事件。
var czURScenes = map[string]string{
	"card-ur-02-chuanzheng":            "hidden-chuanzheng-night",
	"card-ur-01-sanfang-qixiang-night": "hidden-sanfang-lantern",
	"card-ur-02-min-river-light-show":  "hidden-minjiang-lights",
	"card-ur-03-twin-pagodas":          "hidden-twin-pagodas",
	"card-ur-04":                       "hidden-minan-ancient",
}

func playerDisplayName(p *store.Player, username string) string {
	if p != nil {
		if name := strings.TrimSpace(p.DisplayName); name != "" {
			return name
		}
	}
	return username
}

// normalizeCZUR overwrites the client-supplied UR unlock fields with the
// player's real main-game ownership.
func (h *Handler) normalizeCZUR(ctx context.Context, playerID string, raw []byte) []byte {
	if len(raw) == 0 || string(raw) == "null" {
		return raw
	}
	var data map[string]any
	if err := json.Unmarshal(raw, &data); err != nil || data == nil {
		return raw
	}
	owned, err := h.store.OwnedCardDefs(ctx, playerID)
	if err != nil {
		return raw
	}
	urCards := make([]string, 0)
	scenes := make([]string, 0)
	for cardID := range owned {
		if scene, ok := czURScenes[cardID]; ok {
			urCards = append(urCards, cardID)
			scenes = append(scenes, scene)
		}
	}
	sort.Strings(urCards)
	sort.Strings(scenes)
	data["urCards"] = urCards
	data["hiddenUnlocks"] = scenes
	out, err := json.Marshal(data)
	if err != nil {
		return raw
	}
	return out
}

var czFriendCodePattern = regexp.MustCompile(`^[A-HJ-NP-Z2-9]{8}$`)

func init() {
	_ = mime.AddExtensionType(".webp", "image/webp")
	_ = mime.AddExtensionType(".woff2", "font/woff2")
}

func (h *Handler) caizongModule() http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		sub := strings.TrimPrefix(r.URL.Path, "/caizong")
		if sub == "" || sub == "/" {
			h.czStatic(w, r, "/")
			return
		}
		if strings.HasPrefix(sub, "/api/") {
			h.czAPI(w, r, sub)
			return
		}
		h.czStatic(w, r, sub)
	})
}

func (h *Handler) czAPI(w http.ResponseWriter, r *http.Request, route string) {
	if r.Method == http.MethodOptions {
		w.WriteHeader(http.StatusNoContent)
		return
	}
	player, ok := h.playerFromRequest(r)
	if !ok {
		writeError(w, http.StatusUnauthorized, "login_required", "请先登录主程序")
		return
	}
	account, err := h.store.AccountByPlayer(r.Context(), player.ID)
	if errors.Is(err, store.ErrNotFound) {
		writeError(w, http.StatusForbidden, "login_required", "菜总出门依附主程序账号，请先登录")
		return
	}
	if err != nil {
		writeError(w, http.StatusInternalServerError, "account_failed", "读取账号失败")
		return
	}
	r.Body = http.MaxBytesReader(w, r.Body, czMaxBody)
	displayName := playerDisplayName(player, account.Username)

	if route == "/api/session" && r.Method == http.MethodPost {
		h.czSession(w, r, player, displayName, account.CreatedAt)
		return
	}
	if route == "/api/save" && r.Method == http.MethodPut {
		h.czSavePut(w, r, player.ID)
		return
	}

	if route == "/api/friends" || route == "/api/visits" || route == "/api/postcard-mail" ||
		route == "/api/wall" || strings.HasPrefix(route, "/api/wall/") || strings.HasPrefix(route, "/api/postcard-mail/") {
		if czRateLimited(player.ID, czRouteKey(route)) {
			writeError(w, http.StatusTooManyRequests, "rate_limited", "手速太快了，休息一分钟再试")
			return
		}
	}

	switch {
	case route == "/api/friends":
		h.czFriends(w, r, player.ID)
	case route == "/api/visits":
		h.czVisits(w, r, player.ID)
	case route == "/api/postcard-mail":
		h.czMail(w, r, player.ID)
	case strings.HasPrefix(route, "/api/postcard-mail/"):
		h.czMailClaim(w, r, player.ID, route)
	case route == "/api/wall":
		h.czWall(w, r, player.ID, displayName)
	case strings.HasPrefix(route, "/api/wall/"):
		h.czWallAction(w, r, player.ID, displayName, route)
	case route == "/api/leaderboard" && r.Method == http.MethodGet:
		rows, err := h.store.CZLeaderboard(r.Context())
		if err != nil {
			writeError(w, http.StatusInternalServerError, "leaderboard_failed", "读取排行失败")
			return
		}
		writeJSON(w, http.StatusOK, map[string]any{"rows": rows})
	case route == "/api/feed" && r.Method == http.MethodGet:
		rows, err := h.store.CZFeed(r.Context())
		if err != nil {
			writeError(w, http.StatusInternalServerError, "feed_failed", "读取动态失败")
			return
		}
		writeJSON(w, http.StatusOK, map[string]any{"rows": rows})
	case route == "/api/feed" && r.Method == http.MethodPost:
		h.czFeedPost(w, r, player.ID, displayName)
	case route == "/api/link/snapshot" && r.Method == http.MethodGet:
		h.czLinkSnapshot(w, r, player.ID, displayName, account.CreatedAt)
	case route == "/api/link/main-to-cz" && r.Method == http.MethodPost:
		h.czLinkExchange(w, r, player.ID, "main-to-cz")
	case route == "/api/link/cz-to-main" && r.Method == http.MethodPost:
		h.czLinkExchange(w, r, player.ID, "cz-to-main")
	default:
		writeError(w, http.StatusNotFound, "not_found", "没有这个接口")
	}
}

func (h *Handler) czSession(w http.ResponseWriter, r *http.Request, player *store.Player, displayName string, createdAt int64) {
	save, err := h.store.CZSaveView(r.Context(), player.ID)
	if err != nil && !errors.Is(err, store.ErrNoCZSave) {
		writeError(w, http.StatusInternalServerError, "save_failed", "读取存档失败")
		return
	}
	var raw json.RawMessage = json.RawMessage("null")
	version := 0
	if save != nil {
		raw = json.RawMessage(h.normalizeCZUR(r.Context(), player.ID, save.JSON))
		version = save.Version
	}
	// One roundtrip carries the save, link catalog and main snapshot; the
	// iframe can boot without a second /link/snapshot request.
	snapshot, snapErr := h.linkSnapshotFor(r.Context(), player.ID)
	if snapErr != nil {
		snapshot = map[string]any{}
	}
	snapshot["link"] = map[string]any{"mainPlayerId": player.ID, "mainName": displayName, "linkedAt": createdAt}
	snapshot["currentMain"] = map[string]any{"playerId": player.ID, "displayName": displayName, "authenticated": true}
	writeJSON(w, http.StatusOK, map[string]any{
		"player":       map[string]any{"id": player.ID, "name": displayName},
		"save":         raw,
		"version":      version,
		"link":         snapshot["link"],
		"currentMain":  snapshot["currentMain"],
		"mainUrl":      "/play/map",
		"linkSnapshot": snapshot,
		// 菜总兑换需调用主程序 POST /api/v1/fragments/exchange（CSRF 保护）。
		"csrfToken": h.csrfFor(player.ID),
	})
}

func (h *Handler) czSavePut(w http.ResponseWriter, r *http.Request, playerID string) {
	var body struct {
		Save          json.RawMessage `json:"save"`
		BaseDust      *int            `json:"baseDust"`
		BaseFragments *int            `json:"baseFragments"`
	}
	if err := decodeJSON(r, &body); err != nil {
		writeError(w, http.StatusBadRequest, "bad_request", "存档参数不完整")
		return
	}
	if !validCZSave(body.Save) {
		writeError(w, http.StatusBadRequest, "bad_save", "存档格式不对")
		return
	}
	body.Save = h.normalizeCZUR(r.Context(), playerID, body.Save)
	version, dust, fragments, err := h.store.CZSavePutMerged(r.Context(), playerID, body.Save, body.BaseDust, body.BaseFragments)
	if err != nil {
		writeError(w, http.StatusInternalServerError, "save_failed", "保存失败")
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"version": version, "dust": dust, "fragments": fragments})
}

func validCZSave(raw []byte) bool {
	var s map[string]any
	if err := json.Unmarshal(raw, &s); err != nil || s == nil {
		return false
	}
	version, ok := s["version"].(float64)
	if !ok || int(version) != 1 {
		return false
	}
	if _, ok := s["lastSeenAt"].(float64); !ok {
		return false
	}
	if _, ok := s["postcards"].([]any); !ok {
		return false
	}
	_, ok = s["shopLevel"].(float64)
	return ok
}

func (h *Handler) czFriends(w http.ResponseWriter, r *http.Request, playerID string) {
	switch r.Method {
	case http.MethodGet:
		code, err := h.store.CZEnsureFriendCode(r.Context(), playerID)
		if err != nil {
			writeError(w, http.StatusInternalServerError, "friend_code_failed", "生成好友码失败")
			return
		}
		friends, err := h.store.CZFriends(r.Context(), playerID)
		if err != nil {
			writeError(w, http.StatusInternalServerError, "friends_failed", "读取好友失败")
			return
		}
		rows := make([]map[string]any, 0, len(friends))
		for _, f := range friends {
			rows = append(rows, map[string]any{
				"id": f.ID, "name": f.Name, "shopLevel": f.ShopLevel, "postcards": f.Postcards,
				"wall": f.Wall, "mood": f.Mood, "lastSeenAt": f.LastSeenAt,
			})
		}
		writeJSON(w, http.StatusOK, map[string]any{"code": code, "friends": rows})
	case http.MethodPost:
		var body struct {
			Code string `json:"code"`
		}
		if err := decodeJSON(r, &body); err != nil {
			writeError(w, http.StatusBadRequest, "bad_request", "好友码参数不完整")
			return
		}
		code := strings.ToUpper(strings.TrimSpace(body.Code))
		if !czFriendCodePattern.MatchString(code) {
			writeError(w, http.StatusBadRequest, "bad_code", "好友码是 8 位字母数字")
			return
		}
		target, err := h.store.CZFriendIDByCode(r.Context(), code)
		if err != nil {
			writeError(w, http.StatusNotFound, "friend_not_found", "没有找到这个好友码")
			return
		}
		if target == playerID {
			writeError(w, http.StatusBadRequest, "self_friend", "不能加自己为好友")
			return
		}
		if h.store.CZFriendCount(r.Context(), playerID) >= 20 {
			writeError(w, http.StatusBadRequest, "friend_full", "好友最多 20 个")
			return
		}
		if err := h.store.CZAddFriend(r.Context(), playerID, target); err != nil {
			writeError(w, http.StatusInternalServerError, "friend_failed", "加好友失败")
			return
		}
		writeJSON(w, http.StatusOK, map[string]any{"ok": true})
	case http.MethodDelete:
		var body struct {
			ID string `json:"id"`
		}
		if err := decodeJSON(r, &body); err != nil {
			writeError(w, http.StatusBadRequest, "bad_request", "好友参数不完整")
			return
		}
		if err := h.store.CZRemoveFriend(r.Context(), playerID, body.ID); err != nil {
			writeError(w, http.StatusInternalServerError, "friend_failed", "删除好友失败")
			return
		}
		writeJSON(w, http.StatusOK, map[string]any{"ok": true})
	default:
		writeError(w, http.StatusMethodNotAllowed, "method_not_allowed", "不支持的请求")
	}
}

func (h *Handler) czVisits(w http.ResponseWriter, r *http.Request, playerID string) {
	switch r.Method {
	case http.MethodPost:
		var body struct {
			HostID  string `json:"hostId"`
			Message string `json:"message"`
		}
		if err := decodeJSON(r, &body); err != nil {
			writeError(w, http.StatusBadRequest, "bad_request", "串门参数不完整")
			return
		}
		hostID := czClean(body.HostID, 64)
		message := czClean(body.Message, 60)
		if hostID == "" {
			writeError(w, http.StatusBadRequest, "bad_host", "串门目标不对")
			return
		}
		if message == "" {
			writeError(w, http.StatusBadRequest, "empty_message", "留言不能为空")
			return
		}
		if h.store.CZCountToday(r.Context(), "cz_visits", "guest_id", playerID) >= 5 {
			writeError(w, http.StatusBadRequest, "daily_limit", "今天已经留了 5 条脚印，明天再来串门")
			return
		}
		if !h.store.CZAccountExists(r.Context(), hostID) {
			writeError(w, http.StatusNotFound, "host_not_found", "这家店不存在")
			return
		}
		if err := h.store.CZAddVisit(r.Context(), hostID, playerID, message); err != nil {
			writeError(w, http.StatusInternalServerError, "visit_failed", "串门失败")
			return
		}
		writeJSON(w, http.StatusOK, map[string]any{"ok": true})
	case http.MethodGet:
		host := r.URL.Query().Get("host")
		if host != "" && host != "me" && host != playerID {
			writeError(w, http.StatusForbidden, "forbidden", "只能看自己收到的脚印")
			return
		}
		rows, err := h.store.CZVisits(r.Context(), playerID)
		if err != nil {
			writeError(w, http.StatusInternalServerError, "visits_failed", "读取脚印失败")
			return
		}
		writeJSON(w, http.StatusOK, map[string]any{"rows": rows})
	default:
		writeError(w, http.StatusMethodNotAllowed, "method_not_allowed", "不支持的请求")
	}
}

func (h *Handler) czMail(w http.ResponseWriter, r *http.Request, playerID string) {
	switch r.Method {
	case http.MethodPost:
		var body struct {
			ToID       string `json:"toId"`
			PostcardID string `json:"postcardId"`
			Text       string `json:"text"`
		}
		if err := decodeJSON(r, &body); err != nil {
			writeError(w, http.StatusBadRequest, "bad_request", "寄信参数不完整")
			return
		}
		toID := czClean(body.ToID, 64)
		postcardID := czClean(body.PostcardID, 64)
		text := czClean(body.Text, 60)
		if toID == "" || postcardID == "" {
			writeError(w, http.StatusBadRequest, "bad_mail", "收件人和明信片都要选")
			return
		}
		if text == "" {
			writeError(w, http.StatusBadRequest, "empty_text", "写一句想说的话吧")
			return
		}
		if h.store.CZCountToday(r.Context(), "cz_postcard_mail", "from_id", playerID) >= 3 {
			writeError(w, http.StatusBadRequest, "daily_limit", "今天已经寄出 3 张明信片，明天再寄")
			return
		}
		if !h.store.CZOwnsPostcard(r.Context(), playerID, postcardID) {
			writeError(w, http.StatusBadRequest, "not_owned", "还没有这张明信片，寄不出没拿到的卡")
			return
		}
		if toID == playerID {
			writeError(w, http.StatusBadRequest, "self_mail", "不用寄给自己")
			return
		}
		if !h.store.CZAccountExists(r.Context(), toID) {
			writeError(w, http.StatusNotFound, "to_not_found", "收件人不存在")
			return
		}
		if err := h.store.CZAddMail(r.Context(), playerID, toID, postcardID, text); err != nil {
			writeError(w, http.StatusInternalServerError, "mail_failed", "寄信失败")
			return
		}
		writeJSON(w, http.StatusOK, map[string]any{"ok": true})
	case http.MethodGet:
		rows, err := h.store.CZMail(r.Context(), playerID)
		if err != nil {
			writeError(w, http.StatusInternalServerError, "mail_failed", "读取信件失败")
			return
		}
		out := make([]map[string]any, 0, len(rows))
		for _, m := range rows {
			out = append(out, map[string]any{
				"id": m.ID, "fromId": m.FromID, "postcardId": m.PostcardID,
				"text": m.Text, "createdAt": m.CreatedAt, "claimedAt": m.ClaimedAt,
			})
		}
		writeJSON(w, http.StatusOK, map[string]any{"rows": out})
	default:
		writeError(w, http.StatusMethodNotAllowed, "method_not_allowed", "不支持的请求")
	}
}

func (h *Handler) czMailClaim(w http.ResponseWriter, r *http.Request, playerID, route string) {
	if r.Method != http.MethodPost || !strings.HasSuffix(route, "/claim") {
		writeError(w, http.StatusNotFound, "not_found", "没有这个接口")
		return
	}
	mid := strings.TrimSuffix(strings.TrimPrefix(route, "/api/postcard-mail/"), "/claim")
	id, err := strconv.ParseInt(mid, 10, 64)
	if err != nil {
		writeError(w, http.StatusNotFound, "not_found", "这封明信片不存在")
		return
	}
	res, err := h.store.CZClaimMail(r.Context(), playerID, id)
	if errors.Is(err, store.ErrNotFound) {
		writeError(w, http.StatusNotFound, "mail_not_found", "这封明信片不存在")
		return
	}
	if err != nil {
		writeError(w, http.StatusInternalServerError, "mail_failed", "收信失败")
		return
	}
	resp := map[string]any{"ok": true, "postcardId": res.PostcardID, "already": res.Already, "granted": res.Granted}
	// 携带服务端权威结果，前端只应用不落本地奖励：重复卡转碎片回传余额，
	// 新明信片回传完整列表（避免客户端陈旧列表覆盖服务端）。
	if res.Granted == "fragments" {
		fragments, err := h.store.FragmentBalance(r.Context(), playerID)
		if err != nil {
			writeError(w, http.StatusInternalServerError, "mail_failed", "收信失败")
			return
		}
		resp["fragments"] = fragments
	} else if res.Granted == "postcard" {
		data, _, err := h.store.CZSaveMap(r.Context(), playerID)
		if err != nil {
			writeError(w, http.StatusInternalServerError, "mail_failed", "收信失败")
			return
		}
		resp["postcards"] = data["postcards"]
	}
	writeJSON(w, http.StatusOK, resp)
}

func (h *Handler) czWall(w http.ResponseWriter, r *http.Request, playerID, username string) {
	switch r.Method {
	case http.MethodGet:
		rows, err := h.store.CZWall(r.Context(), playerID)
		if err != nil {
			writeError(w, http.StatusInternalServerError, "wall_failed", "读取全服墙失败")
			return
		}
		out := make([]map[string]any, 0, len(rows))
		for _, p := range rows {
			out = append(out, map[string]any{
				"id": p.ID, "playerId": p.PlayerID, "playerName": p.PlayerName,
				"postcardId": p.PostcardID, "text": p.Text, "createdAt": p.CreatedAt,
				"likes": p.Likes, "comments": p.Comments, "likedByMe": p.LikedByMe,
			})
		}
		writeJSON(w, http.StatusOK, map[string]any{"rows": out})
	case http.MethodPost:
		var body struct {
			PostcardID string `json:"postcardId"`
			Text       string `json:"text"`
		}
		if err := decodeJSON(r, &body); err != nil {
			writeError(w, http.StatusBadRequest, "bad_request", "发帖参数不完整")
			return
		}
		postcardID := czClean(body.PostcardID, 64)
		text := czClean(body.Text, 80)
		if postcardID == "" || text == "" {
			writeError(w, http.StatusBadRequest, "bad_post", "选一张明信片并写一句话")
			return
		}
		if h.store.CZCountToday(r.Context(), "cz_wall_posts", "player_id", playerID) >= 1 {
			writeError(w, http.StatusBadRequest, "daily_limit", "全服墙今天已经发过一条了")
			return
		}
		if !h.store.CZOwnsPostcard(r.Context(), playerID, postcardID) {
			writeError(w, http.StatusBadRequest, "not_owned", "还没有这张明信片，发不出去")
			return
		}
		if err := h.store.CZAddWallPost(r.Context(), playerID, username, postcardID, text); err != nil {
			writeError(w, http.StatusInternalServerError, "wall_failed", "发帖失败")
			return
		}
		writeJSON(w, http.StatusOK, map[string]any{"ok": true})
	default:
		writeError(w, http.StatusMethodNotAllowed, "method_not_allowed", "不支持的请求")
	}
}

func (h *Handler) czWallAction(w http.ResponseWriter, r *http.Request, playerID, username, route string) {
	rest := strings.TrimPrefix(route, "/api/wall/")
	parts := strings.Split(rest, "/")
	if len(parts) != 2 {
		writeError(w, http.StatusNotFound, "not_found", "没有这个接口")
		return
	}
	postID, err := strconv.ParseInt(parts[0], 10, 64)
	if err != nil || !h.store.CZWallPostExists(r.Context(), postID) {
		writeError(w, http.StatusNotFound, "post_not_found", "这条帖子不存在")
		return
	}
	switch parts[1] {
	case "like":
		if r.Method != http.MethodPost && r.Method != http.MethodDelete {
			writeError(w, http.StatusMethodNotAllowed, "method_not_allowed", "不支持的请求")
			return
		}
		if r.Method == http.MethodPost {
			err = h.store.CZLikeWall(r.Context(), postID, playerID)
		} else {
			err = h.store.CZUnlikeWall(r.Context(), postID, playerID)
		}
		if err != nil {
			writeError(w, http.StatusInternalServerError, "like_failed", "点赞失败")
			return
		}
		writeJSON(w, http.StatusOK, map[string]any{"ok": true})
	case "comments":
		if r.Method == http.MethodGet {
			rows, err := h.store.CZWallComments(r.Context(), postID)
			if err != nil {
				writeError(w, http.StatusInternalServerError, "comments_failed", "读取评论失败")
				return
			}
			writeJSON(w, http.StatusOK, map[string]any{"rows": rows})
			return
		}
		if r.Method != http.MethodPost {
			writeError(w, http.StatusMethodNotAllowed, "method_not_allowed", "不支持的请求")
			return
		}
		if h.store.CZWallCommentCount(r.Context(), postID) >= 50 {
			writeError(w, http.StatusBadRequest, "comments_full", "这条帖子的评论已经满了")
			return
		}
		var body struct {
			Text string `json:"text"`
		}
		if err := decodeJSON(r, &body); err != nil {
			writeError(w, http.StatusBadRequest, "bad_request", "评论参数不完整")
			return
		}
		text := czClean(body.Text, 80)
		if text == "" {
			writeError(w, http.StatusBadRequest, "empty_text", "评论不能为空")
			return
		}
		if err := h.store.CZAddWallComment(r.Context(), postID, playerID, username, text); err != nil {
			writeError(w, http.StatusInternalServerError, "comment_failed", "评论失败")
			return
		}
		writeJSON(w, http.StatusOK, map[string]any{"ok": true})
	case "report":
		if r.Method != http.MethodPost {
			writeError(w, http.StatusMethodNotAllowed, "method_not_allowed", "不支持的请求")
			return
		}
		n, err := h.store.CZReportWall(r.Context(), postID, playerID)
		if err != nil {
			writeError(w, http.StatusInternalServerError, "report_failed", "举报失败")
			return
		}
		writeJSON(w, http.StatusOK, map[string]any{"ok": true, "hidden": n >= 3})
	default:
		writeError(w, http.StatusNotFound, "not_found", "没有这个接口")
	}
}

func (h *Handler) czFeedPost(w http.ResponseWriter, r *http.Request, playerID, username string) {
	var body struct {
		Text   string `json:"text"`
		Kind   string `json:"kind"`
		Rarity string `json:"rarity"`
	}
	if err := decodeJSON(r, &body); err != nil {
		writeError(w, http.StatusBadRequest, "bad_request", "动态参数不完整")
		return
	}
	text := czClean(body.Text, 180)
	if text == "" {
		writeError(w, http.StatusBadRequest, "empty_text", "动态内容不能为空")
		return
	}
	kind := czClean(body.Kind, 20)
	if kind == "" {
		kind = "milestone"
	}
	rarity := czClean(body.Rarity, 8)
	if err := h.store.CZAddFeed(r.Context(), playerID, username, kind, text, rarity); err != nil {
		writeError(w, http.StatusInternalServerError, "feed_failed", "发布动态失败")
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"ok": true})
}

func (h *Handler) czLinkSnapshot(w http.ResponseWriter, r *http.Request, playerID, username string, createdAt int64) {
	snapshot, err := h.linkSnapshotFor(r.Context(), playerID)
	if err != nil {
		writeError(w, http.StatusInternalServerError, "link_failed", "读取主程序进度失败")
		return
	}
	snapshot["link"] = map[string]any{"mainPlayerId": playerID, "mainName": username, "linkedAt": createdAt}
	snapshot["currentMain"] = map[string]any{"playerId": playerID, "displayName": username, "authenticated": true}
	writeJSON(w, http.StatusOK, snapshot)
}

func (h *Handler) czLinkExchange(w http.ResponseWriter, r *http.Request, playerID, direction string) {
	var body struct {
		PackageID string `json:"packageId"`
		RequestID string `json:"requestId"`
	}
	if err := decodeJSON(r, &body); err != nil {
		writeError(w, http.StatusBadRequest, "bad_request", "兑换参数不完整")
		return
	}
	body.PackageID = strings.TrimSpace(body.PackageID)
	body.RequestID = strings.TrimSpace(body.RequestID)
	if body.PackageID == "" || !validRequestID(body.RequestID) {
		writeError(w, http.StatusBadRequest, "bad_request", "兑换参数不完整")
		return
	}
	data, status, err := h.linkExchange(r.Context(), playerID, direction, body.PackageID, body.RequestID)
	if err != nil {
		writeError(w, status, "exchange_failed", err.Error())
		return
	}
	writeJSON(w, status, data)
}

// ---------------- 静态资源 ----------------

func (h *Handler) czStatic(w http.ResponseWriter, r *http.Request, sub string) {
	if r.Method != http.MethodGet && r.Method != http.MethodHead {
		w.Header().Set("Allow", "GET, HEAD")
		http.Error(w, "Method Not Allowed", http.StatusMethodNotAllowed)
		return
	}
	if h.czWeb == "" {
		http.Error(w, "菜总出门尚未构建", http.StatusServiceUnavailable)
		return
	}
	clean := path.Clean("/" + sub)
	rel := strings.TrimPrefix(clean, "/")
	filePath := filepath.Join(h.czWeb, filepath.FromSlash(rel))
	if rel == "" {
		filePath = filepath.Join(h.czWeb, "index.html")
	}
	stat, err := os.Stat(filePath)
	if err != nil || stat.IsDir() || rel == "" {
		// 未知的无扩展名路径回退到 SPA 首页；缺失的静态资源保持 404。
		if rel != "" && filepath.Ext(rel) != "" {
			http.NotFound(w, r)
			return
		}
		filePath = filepath.Join(h.czWeb, "index.html")
		stat, err = os.Stat(filePath)
	}
	if err != nil || stat.IsDir() {
		http.NotFound(w, r)
		return
	}
	ext := strings.ToLower(filepath.Ext(filePath))
	contentType := mime.TypeByExtension(ext)
	if contentType == "" {
		contentType = "application/octet-stream"
	}
	w.Header().Set("Content-Type", contentType)
	w.Header().Set("Cache-Control", staticCacheControl("/"+rel))
	w.Header().Set("X-Content-Type-Options", "nosniff")
	f, err := os.Open(filePath)
	if err != nil {
		http.NotFound(w, r)
		return
	}
	defer f.Close()
	http.ServeContent(w, r, stat.Name(), stat.ModTime(), f)
}

// ---------------- helpers ----------------

func czClean(value string, max int) string {
	cleaned := strings.Map(func(r rune) rune {
		if r < 0x20 {
			return -1
		}
		return r
	}, value)
	cleaned = strings.TrimSpace(cleaned)
	runes := []rune(cleaned)
	if len(runes) > max {
		cleaned = string(runes[:max])
	}
	return cleaned
}

func czRouteKey(route string) string {
	if strings.HasPrefix(route, "/api/wall/") {
		return "/api/wall"
	}
	return route
}

var czRate = struct {
	sync.Mutex
	hits map[string][]time.Time
}{hits: map[string][]time.Time{}}

func czRateLimited(playerID, route string) bool {
	const window = time.Minute
	const limit = 10
	now := time.Now()
	key := playerID + "|" + route
	czRate.Lock()
	defer czRate.Unlock()
	hits := czRate.hits[key]
	kept := hits[:0]
	for _, at := range hits {
		if now.Sub(at) < window {
			kept = append(kept, at)
		}
	}
	if len(kept) >= limit {
		czRate.hits[key] = kept
		return true
	}
	czRate.hits[key] = append(kept, now)
	if len(czRate.hits) > 2000 {
		czRate.hits = map[string][]time.Time{key: czRate.hits[key]}
	}
	return false
}
