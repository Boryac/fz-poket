package api

import (
	"encoding/json"
	"fmt"
	"net/http"
	"os"
	"path/filepath"
	"strconv"
	"strings"
	"testing"
)

type czSessionResp struct {
	Player struct {
		ID   string `json:"id"`
		Name string `json:"name"`
	} `json:"player"`
	Save    json.RawMessage `json:"save"`
	Version int             `json:"version"`
	Link    struct {
		MainPlayerID string `json:"mainPlayerId"`
		MainName     string `json:"mainName"`
	} `json:"link"`
	CurrentMain struct {
		PlayerID      string `json:"playerId"`
		DisplayName   string `json:"displayName"`
		Authenticated bool   `json:"authenticated"`
	} `json:"currentMain"`
	MainURL string `json:"mainUrl"`
}

func TestCZModuleRequiresRegisteredAccount(t *testing.T) {
	h := newTestHandler(t, &fakeEngine{})

	// 无会话：401 login_required，绝不允许匿名建档。
	rr := do(t, h, "POST", "/caizong/api/session", nil, "", "")
	if rr.Code != http.StatusUnauthorized {
		t.Fatalf("no cookie status = %d body=%s", rr.Code, rr.Body.String())
	}
	var errBody struct {
		Code    string `json:"code"`
		Message string `json:"message"`
	}
	if err := json.Unmarshal(rr.Body.Bytes(), &errBody); err != nil {
		t.Fatal(err)
	}
	if errBody.Code != "login_required" || errBody.Message == "" {
		t.Fatalf("no cookie error = %+v", errBody)
	}

	// 匿名玩家（会话存在但未注册）：403，同样不能读写存档。
	anon, err := h.store.CreatePlayer(t.Context())
	if err != nil {
		t.Fatal(err)
	}
	anonCookie := cookieOf(t, h, anon.ID)
	rr = do(t, h, "POST", "/caizong/api/session", nil, anonCookie, "")
	if rr.Code != http.StatusForbidden {
		t.Fatalf("anonymous session status = %d body=%s", rr.Code, rr.Body.String())
	}
	save := map[string]any{"version": 1, "lastSeenAt": 1, "postcards": []string{}, "shopLevel": 1, "dust": 5}
	rr = do(t, h, "PUT", "/caizong/api/save", map[string]any{"save": save}, anonCookie, "")
	if rr.Code != http.StatusForbidden {
		t.Fatalf("anonymous save status = %d body=%s", rr.Code, rr.Body.String())
	}

	// 注册账号：一次登录，直接拥有模块身份。
	playerID, cookie := registerAccount(t, h, "cz-owner")
	rr = do(t, h, "POST", "/caizong/api/session", nil, cookie, "")
	if rr.Code != http.StatusOK {
		t.Fatalf("registered session status = %d body=%s", rr.Code, rr.Body.String())
	}
	var session czSessionResp
	if err := json.Unmarshal(rr.Body.Bytes(), &session); err != nil {
		t.Fatal(err)
	}
	if session.Player.ID != playerID || session.Player.Name != "cz-owner" {
		t.Fatalf("player = %+v", session.Player)
	}
	if string(session.Save) != "null" || session.Version != 0 {
		t.Fatalf("fresh save = %s version=%d", session.Save, session.Version)
	}
	if session.Link.MainPlayerID != playerID || session.Link.MainName != "cz-owner" {
		t.Fatalf("link = %+v", session.Link)
	}
	if session.CurrentMain.PlayerID != playerID || !session.CurrentMain.Authenticated {
		t.Fatalf("currentMain = %+v", session.CurrentMain)
	}
	if session.MainURL != "/play/map" {
		t.Fatalf("mainUrl = %q", session.MainURL)
	}
}

func TestCZSaveRoundTripAndIsolation(t *testing.T) {
	h := newTestHandler(t, &fakeEngine{})
	playerA, cookieA := registerAccount(t, h, "save-a")
	playerB, cookieB := registerAccount(t, h, "save-b")

	saveA := map[string]any{
		"version": 1, "lastSeenAt": 100, "postcards": []string{"pc-a"}, "shopLevel": 3, "dust": 7,
		"stats": map[string]any{"trips": 2},
	}
	rr := do(t, h, "PUT", "/caizong/api/save", map[string]any{"save": saveA}, cookieA, "")
	if rr.Code != http.StatusOK {
		t.Fatalf("put status = %d body=%s", rr.Code, rr.Body.String())
	}
	var put struct {
		Version int `json:"version"`
	}
	_ = json.Unmarshal(rr.Body.Bytes(), &put)
	if put.Version != 1 {
		t.Fatalf("version = %d", put.Version)
	}

	rr = do(t, h, "POST", "/caizong/api/session", nil, cookieA, "")
	var session czSessionResp
	if err := json.Unmarshal(rr.Body.Bytes(), &session); err != nil {
		t.Fatal(err)
	}
	if session.Version != 1 {
		t.Fatalf("session version = %d", session.Version)
	}
	var saved map[string]any
	if err := json.Unmarshal(session.Save, &saved); err != nil {
		t.Fatal(err)
	}
	if n, _ := saved["dust"].(float64); int(n) != 7 {
		t.Fatalf("saved dust = %v", saved["dust"])
	}
	if saved["lastSeenAt"] != float64(100) {
		t.Fatalf("saved lastSeenAt = %v", saved["lastSeenAt"])
	}

	// 第二账号完全隔离：各自一份空店。
	rr = do(t, h, "POST", "/caizong/api/session", nil, cookieB, "")
	var sessionB czSessionResp
	if err := json.Unmarshal(rr.Body.Bytes(), &sessionB); err != nil {
		t.Fatal(err)
	}
	if string(sessionB.Save) != "null" || sessionB.Version != 0 {
		t.Fatalf("account B save leaked: %s version=%d", sessionB.Save, sessionB.Version)
	}
	if sessionB.Player.ID != playerB || sessionB.Player.ID == playerA {
		t.Fatalf("account B id = %q", sessionB.Player.ID)
	}

	// 非法存档直接拒绝。
	bad := map[string]any{"version": 2, "lastSeenAt": 1, "postcards": []string{}, "shopLevel": 1}
	rr = do(t, h, "PUT", "/caizong/api/save", map[string]any{"save": bad}, cookieA, "")
	if rr.Code != http.StatusBadRequest {
		t.Fatalf("bad save status = %d body=%s", rr.Code, rr.Body.String())
	}

	// 线上版本不提供重置存档接口：数据只归服务器账号所有。
	rr = do(t, h, "DELETE", "/caizong/api/save", nil, cookieA, "")
	if rr.Code != http.StatusNotFound {
		t.Fatalf("delete status = %d body=%s", rr.Code, rr.Body.String())
	}
	rr = do(t, h, "POST", "/caizong/api/session", nil, cookieA, "")
	var sessionAfter czSessionResp
	if err := json.Unmarshal(rr.Body.Bytes(), &sessionAfter); err != nil {
		t.Fatal(err)
	}
	if string(sessionAfter.Save) == "null" || sessionAfter.Version != 1 {
		t.Fatalf("save must survive: save=%s version=%d", sessionAfter.Save, sessionAfter.Version)
	}
}

func TestCZSocialFriendsWallAndFeed(t *testing.T) {
	h := newTestHandler(t, &fakeEngine{})
	playerA, cookieA := registerAccount(t, h, "social-a")
	playerB, cookieB := registerAccount(t, h, "social-b")

	for _, id := range []string{playerA, playerB} {
		seedCZSave(t, h, id, map[string]any{"postcards": []string{"pc-wall-1"}, "dust": 0})
	}

	// 好友码：A 展示，B 添加。
	rr := do(t, h, "GET", "/caizong/api/friends", nil, cookieA, "")
	if rr.Code != http.StatusOK {
		t.Fatalf("friends status = %d body=%s", rr.Code, rr.Body.String())
	}
	var friendsResp struct {
		Code    string           `json:"code"`
		Friends []map[string]any `json:"friends"`
	}
	if err := json.Unmarshal(rr.Body.Bytes(), &friendsResp); err != nil {
		t.Fatal(err)
	}
	if len(friendsResp.Code) != 8 {
		t.Fatalf("friend code = %q", friendsResp.Code)
	}
	rr = do(t, h, "POST", "/caizong/api/friends", map[string]any{"code": friendsResp.Code}, cookieB, "")
	if rr.Code != http.StatusOK {
		t.Fatalf("add friend status = %d body=%s", rr.Code, rr.Body.String())
	}
	rr = do(t, h, "GET", "/caizong/api/friends", nil, cookieA, "")
	if err := json.Unmarshal(rr.Body.Bytes(), &friendsResp); err != nil {
		t.Fatal(err)
	}
	if len(friendsResp.Friends) != 1 || friendsResp.Friends[0]["id"] != playerB {
		t.Fatalf("friends = %+v", friendsResp.Friends)
	}

	// B 发全服墙，A 点赞并评论。
	rr = do(t, h, "POST", "/caizong/api/wall", map[string]any{"postcardId": "pc-wall-1", "text": "今天出门啦"}, cookieB, "")
	if rr.Code != http.StatusOK {
		t.Fatalf("wall post status = %d body=%s", rr.Code, rr.Body.String())
	}
	rr = do(t, h, "POST", "/caizong/api/wall", map[string]any{"postcardId": "pc-wall-1", "text": "再来一条"}, cookieB, "")
	if rr.Code != http.StatusBadRequest {
		t.Fatalf("wall daily limit status = %d body=%s", rr.Code, rr.Body.String())
	}

	rr = do(t, h, "GET", "/caizong/api/wall", nil, cookieA, "")
	var wallResp struct {
		Rows []struct {
			ID         int64  `json:"id"`
			PlayerID   string `json:"playerId"`
			PlayerName string `json:"playerName"`
			Text       string `json:"text"`
			Likes      int    `json:"likes"`
			LikedByMe  bool   `json:"likedByMe"`
		} `json:"rows"`
	}
	if err := json.Unmarshal(rr.Body.Bytes(), &wallResp); err != nil {
		t.Fatal(err)
	}
	if len(wallResp.Rows) != 1 || wallResp.Rows[0].PlayerID != playerB || wallResp.Rows[0].PlayerName != "social-b" {
		t.Fatalf("wall rows = %+v", wallResp.Rows)
	}
	postID := wallResp.Rows[0].ID

	rr = do(t, h, "POST", "/caizong/api/wall/"+strconv.FormatInt(postID, 10)+"/like", nil, cookieA, "")
	if rr.Code != http.StatusOK {
		t.Fatalf("like status = %d body=%s", rr.Code, rr.Body.String())
	}
	rr = do(t, h, "POST", "/caizong/api/wall/"+strconv.FormatInt(postID, 10)+"/comments", map[string]any{"text": "好看"}, cookieA, "")
	if rr.Code != http.StatusOK {
		t.Fatalf("comment status = %d body=%s", rr.Code, rr.Body.String())
	}

	rr = do(t, h, "GET", "/caizong/api/wall", nil, cookieA, "")
	if err := json.Unmarshal(rr.Body.Bytes(), &wallResp); err != nil {
		t.Fatal(err)
	}
	if len(wallResp.Rows) != 1 || wallResp.Rows[0].Likes != 1 || !wallResp.Rows[0].LikedByMe {
		t.Fatalf("wall after like = %+v", wallResp.Rows)
	}
	rr = do(t, h, "GET", "/caizong/api/wall/"+strconv.FormatInt(postID, 10)+"/comments", nil, cookieA, "")
	if rr.Code != http.StatusOK || !strings.Contains(rr.Body.String(), "好看") {
		t.Fatalf("comments = %d %s", rr.Code, rr.Body.String())
	}

	// 动态与排行冒烟。
	rr = do(t, h, "POST", "/caizong/api/feed", map[string]any{"text": "第一次出门", "kind": "milestone"}, cookieA, "")
	if rr.Code != http.StatusOK {
		t.Fatalf("feed post status = %d body=%s", rr.Code, rr.Body.String())
	}
	rr = do(t, h, "GET", "/caizong/api/feed", nil, cookieA, "")
	if rr.Code != http.StatusOK || !strings.Contains(rr.Body.String(), "第一次出门") {
		t.Fatalf("feed = %d %s", rr.Code, rr.Body.String())
	}
	rr = do(t, h, "GET", "/caizong/api/leaderboard", nil, cookieA, "")
	if rr.Code != http.StatusOK || !strings.Contains(rr.Body.String(), "social-a") {
		t.Fatalf("leaderboard = %d %s", rr.Code, rr.Body.String())
	}
}

func TestCZStaticServing(t *testing.T) {
	h := newTestHandler(t, &fakeEngine{})
	dir := t.TempDir()
	if err := os.MkdirAll(filepath.Join(dir, "assets"), 0o755); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(filepath.Join(dir, "index.html"), []byte("<!doctype html><title>cz</title>"), 0o644); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(filepath.Join(dir, "assets", "app.js"), []byte("console.log(1)"), 0o644); err != nil {
		t.Fatal(err)
	}
	h.czWeb = dir

	rr := do(t, h, "GET", "/caizong/", nil, "", "")
	if rr.Code != http.StatusOK || !strings.Contains(rr.Body.String(), "<title>cz</title>") {
		t.Fatalf("index = %d %s", rr.Code, rr.Body.String())
	}
	if ct := rr.Header().Get("Content-Type"); !strings.Contains(ct, "text/html") {
		t.Fatalf("index content-type = %q", ct)
	}
	if cc := rr.Header().Get("Cache-Control"); cc != "no-cache" {
		t.Fatalf("index cache = %q", cc)
	}
	if rr.Header().Get("X-Frame-Options") != "SAMEORIGIN" {
		t.Fatalf("index framing = %q", rr.Header().Get("X-Frame-Options"))
	}

	rr = do(t, h, "GET", "/caizong/assets/app.js", nil, "", "")
	if rr.Code != http.StatusOK {
		t.Fatalf("asset status = %d", rr.Code)
	}
	if cc := rr.Header().Get("Cache-Control"); !strings.Contains(cc, "max-age=604800") {
		t.Fatalf("asset cache = %q", cc)
	}

	// SPA 深链回退首页，缺失资源保持 404。
	rr = do(t, h, "GET", "/caizong/deep/route", nil, "", "")
	if rr.Code != http.StatusOK || !strings.Contains(rr.Body.String(), "<title>cz</title>") {
		t.Fatalf("spa fallback = %d %s", rr.Code, rr.Body.String())
	}
	rr = do(t, h, "GET", "/caizong/assets/missing.js", nil, "", "")
	if rr.Code != http.StatusNotFound {
		t.Fatalf("missing asset = %d", rr.Code)
	}

	// 未构建时给出明确 503，而不是把 API 当成静态页。
	h.czWeb = ""
	rr = do(t, h, "GET", "/caizong/", nil, "", "")
	if rr.Code != http.StatusServiceUnavailable {
		t.Fatalf("unbuilt static = %d", rr.Code)
	}
	rr = do(t, h, "GET", "/caizong/api/session", nil, "", "")
	if rr.Code != http.StatusUnauthorized {
		t.Fatalf("api without build = %d", rr.Code)
	}
}

func itoa64(n int64) string {
	if n == 0 {
		return "0"
	}
	neg := n < 0
	if neg {
		n = -n
	}
	var buf [20]byte
	i := len(buf)
	for n > 0 {
		i--
		buf[i] = byte('0' + n%10)
		n /= 10
	}
	if neg {
		i--
		buf[i] = '-'
	}
	return string(buf[i:])
}

// P0-1：邮件领取由服务端幂等发奖。首次领取收入明信片/重复卡转 10 碎片，
// 重复点击与重进只发一次；claimed_at 落库且碎片入账本。
func TestCZMailClaimIdempotentGrantsServerSide(t *testing.T) {
	h := newTestHandler(t, &fakeEngine{})
	playerID, cookie := registerAccount(t, h, "cz-mail-claim")
	seedCZSave(t, h, playerID, map[string]any{
		"dust":      0,
		"fragments": 0,
		"postcards": []string{"postcard-sp-1"},
		"stats":     map[string]any{"postcards": 1},
	})

	addMail := func(postcardID string) int64 {
		if err := h.store.CZAddMail(t.Context(), "other-player", playerID, postcardID, "你好"); err != nil {
			t.Fatal(err)
		}
		mails, err := h.store.CZMail(t.Context(), playerID)
		if err != nil {
			t.Fatal(err)
		}
		return mails[0].ID
	}
	claim := func(mailID int64) map[string]any {
		rr := do(t, h, "POST", fmt.Sprintf("/caizong/api/postcard-mail/%d/claim", mailID), nil, cookie, "")
		if rr.Code != http.StatusOK {
			t.Fatalf("claim status = %d body=%s", rr.Code, rr.Body.String())
		}
		var body map[string]any
		if err := json.Unmarshal(rr.Body.Bytes(), &body); err != nil {
			t.Fatal(err)
		}
		return body
	}

	// 1) 新明信片：首次领取收入图鉴，服务端 claimed_at 非 null。
	newID := addMail("postcard-new-1")
	first := claim(newID)
	if first["granted"] != "postcard" || first["already"] != false {
		t.Fatalf("first claim = %+v", first)
	}
	postcards, _ := first["postcards"].([]any)
	if len(postcards) != 2 {
		t.Fatalf("postcards after first claim = %v, want 2 entries", postcards)
	}
	mails, _ := h.store.CZMail(t.Context(), playerID)
	if mails[0].ClaimedAt == nil {
		t.Fatal("claimed_at must be set after claim")
	}

	// 2) 重复点击同一邮件：幂等，不再发奖。
	second := claim(newID)
	if second["already"] != true || second["granted"] != "" {
		t.Fatalf("repeat claim = %+v, want already=true granted empty", second)
	}

	// 3) 重复卡邮件：转 10 碎片，入账本。
	dupID := addMail("postcard-sp-1")
	dup := claim(dupID)
	if dup["granted"] != "fragments" || dup["fragments"] != float64(10) {
		t.Fatalf("duplicate claim = %+v, want granted=fragments fragments=10", dup)
	}
	balance, err := h.store.FragmentBalance(t.Context(), playerID)
	if err != nil || balance != 10 {
		t.Fatalf("fragment balance = %d err=%v, want 10", balance, err)
	}
	entries, err := h.store.ListLedger(t.Context(), playerID, "fragment", 20)
	if err != nil {
		t.Fatal(err)
	}
	mailCredits := 0
	for _, e := range entries {
		if e.Source == "cz_mail" {
			mailCredits++
		}
	}
	if mailCredits != 1 {
		t.Fatalf("cz_mail ledger entries = %d, want 1", mailCredits)
	}

	// 4) 重复卡邮件再次领取：不重复发碎片。
	dupAgain := claim(dupID)
	if dupAgain["already"] != true || dupAgain["granted"] != "" {
		t.Fatalf("repeat dup claim = %+v, want already=true", dupAgain)
	}
	balance, _ = h.store.FragmentBalance(t.Context(), playerID)
	if balance != 10 {
		t.Fatalf("fragment balance after repeat = %d, want 10", balance)
	}
}

// P1-20：服务端按 OwnedCardDefs 覆写客户端 UR 字段，客户端不可伪造。
func TestCZUROverridesClientFakeCards(t *testing.T) {
	h := newTestHandler(t, &fakeEngine{})
	playerID, cookie := registerAccount(t, h, "cz-ur-override")
	csrf := h.csrfFor(playerID)
	seedUserCardRows(t, h, playerID, "card-ur-02-chuanzheng", 1)

	// 客户端伪造 urCards（含未拥有的 UR）与 hiddenUnlocks。
	save := map[string]any{
		"version":       1,
		"lastSeenAt":    1,
		"postcards":     []string{},
		"shopLevel":     1,
		"dust":          0,
		"fragments":     0,
		"urCards":       []string{"card-ur-02-chuanzheng", "card-fake-ur"},
		"hiddenUnlocks": []string{"fake-scene"},
	}
	rr := do(t, h, "PUT", "/caizong/api/save", map[string]any{"save": save}, cookie, csrf)
	if rr.Code != http.StatusOK {
		t.Fatalf("save put: %d %s", rr.Code, rr.Body.String())
	}

	data, _, err := h.store.CZSaveMap(t.Context(), playerID)
	if err != nil {
		t.Fatal(err)
	}
	urCards, _ := data["urCards"].([]any)
	if len(urCards) != 1 || urCards[0] != "card-ur-02-chuanzheng" {
		t.Fatalf("urCards = %v, want 服务端拥有的 UR 覆写", urCards)
	}
	scenes, _ := data["hiddenUnlocks"].([]any)
	if len(scenes) != 1 || scenes[0] != "hidden-chuanzheng-night" {
		t.Fatalf("hiddenUnlocks = %v, want 场景表覆写", scenes)
	}
}

// P1-20：拥有全部 5 张 UR 时，服务端解锁全部隐藏地点，客户端伪造无效。
func TestCZURUnlocksAllFiveHiddenDestinations(t *testing.T) {
	h := newTestHandler(t, &fakeEngine{})
	playerID, cookie := registerAccount(t, h, "cz-ur-all")
	csrf := h.csrfFor(playerID)
	urCards := []string{
		"card-ur-02-chuanzheng",
		"card-ur-01-sanfang-qixiang-night",
		"card-ur-02-min-river-light-show",
		"card-ur-03-twin-pagodas",
		"card-ur-04",
	}
	for _, id := range urCards {
		seedUserCardRows(t, h, playerID, id, 1)
	}

	save := map[string]any{
		"version":       1,
		"lastSeenAt":    1,
		"postcards":     []string{},
		"shopLevel":     1,
		"dust":          0,
		"fragments":     0,
		"urCards":       []string{"card-fake-ur"},
		"hiddenUnlocks": []string{"fake-scene"},
	}
	rr := do(t, h, "PUT", "/caizong/api/save", map[string]any{"save": save}, cookie, csrf)
	if rr.Code != http.StatusOK {
		t.Fatalf("save put: %d %s", rr.Code, rr.Body.String())
	}

	data, _, err := h.store.CZSaveMap(t.Context(), playerID)
	if err != nil {
		t.Fatal(err)
	}
	gotUR, _ := data["urCards"].([]any)
	if len(gotUR) != 5 {
		t.Fatalf("urCards = %v, want 5 张服务端拥有的 UR", gotUR)
	}
	gotScenes, _ := data["hiddenUnlocks"].([]any)
	if len(gotScenes) != 5 {
		t.Fatalf("hiddenUnlocks = %v, want 5 个隐藏地点", gotScenes)
	}
}

// P1-21：菜总花碎片后，主程序 bootstrap 看到同一份钱包余额。
func TestCZFragmentSpendVisibleInBootstrap(t *testing.T) {
	h := newTestHandler(t, &fakeEngine{})
	playerID, cookie := registerAccount(t, h, "cz-sync-bootstrap")
	csrf := h.csrfFor(playerID)
	seedFragments(t, h, playerID, 100)

	// 菜总侧：碎片换尘（2 碎片 → 20 尘）。
	rr := do(t, h, "POST", "/api/v1/fragments/exchange",
		map[string]any{"direction": "fragments-to-dust", "count": 2, "requestId": "cz-sync-1"}, cookie, csrf)
	if rr.Code != http.StatusOK {
		t.Fatalf("exchange: %d %s", rr.Code, rr.Body.String())
	}

	// 主程序 bootstrap 必须看到一致余额。
	rr = do(t, h, "GET", "/api/v1/bootstrap", nil, cookie, "")
	if rr.Code != http.StatusOK {
		t.Fatalf("bootstrap: %d %s", rr.Code, rr.Body.String())
	}
	var boot struct {
		Dust      []map[string]any `json:"dust"`
		Fragments int              `json:"fragments"`
	}
	if err := json.Unmarshal(rr.Body.Bytes(), &boot); err != nil {
		t.Fatal(err)
	}
	dustTotal := 0
	for _, row := range boot.Dust {
		dustTotal += int(row["amount"].(float64))
	}
	if boot.Fragments != 98 || dustTotal != 20 {
		t.Fatalf("bootstrap 余额 = dust %d fragments %d, want dust 20 fragments 98", dustTotal, boot.Fragments)
	}
}
