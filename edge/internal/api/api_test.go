package api

import (
	"context"
	"encoding/json"
	"fmt"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
	"time"

	"fzd/internal/engineclient"
	"fzd/internal/store"
)

// fakeEngine stubs engine calls for the full-flow test.
type fakeEngine struct {
	gachaCards []string
	checkinOK  bool
	gachaReqs  []engineclient.GachaRequest
	// rewardDelay 模拟引擎奖励接口的耗时，用于验证结算锁外调引擎。
	rewardDelay time.Duration
}

func (f *fakeEngine) gacha(req engineclient.GachaRequest) (*engineclient.GachaResponse, error) {
	f.gachaReqs = append(f.gachaReqs, req)
	return &engineclient.GachaResponse{
		PackType: req.PackType,
		Seed:     req.SeedHex,
		Cards:    f.gachaCards,
	}, nil
}

func (f *fakeEngine) checkin(req engineclient.CheckinRequest) (*engineclient.CheckinResponse, error) {
	return &engineclient.CheckinResponse{
		Valid:          f.checkinOK,
		Reason:         "sample_invalid",
		AccumulatedSec: 90,
	}, nil
}

func newTestHandler(t *testing.T, eng *fakeEngine) *Handler {
	t.Helper()
	s, err := store.Open(":memory:")
	if err != nil {
		t.Fatalf("open store: %v", err)
	}
	t.Cleanup(func() { s.Close() })
	h := &Handler{store: s, engine: nil, webDir: "", loginAttempts: newLoginAttemptLimiter()}
	h.engine = engineclient.New("http://127.0.0.1:0")
	// inject fake engine via the same client interface
	h.engine = newFakeClient(t, eng)
	return h
}

func newFakeClient(t *testing.T, eng *fakeEngine) *engineclient.Client {
	t.Helper()
	// Use a local httptest server that mimics the engine endpoints.
	mux := http.NewServeMux()
	mux.HandleFunc("/gacha", func(w http.ResponseWriter, r *http.Request) {
		var req engineclient.GachaRequest
		_ = json.NewDecoder(r.Body).Decode(&req)
		resp, _ := eng.gacha(req)
		_ = json.NewEncoder(w).Encode(resp)
	})
	mux.HandleFunc("/checkin/validate", func(w http.ResponseWriter, r *http.Request) {
		var req engineclient.CheckinRequest
		_ = json.NewDecoder(r.Body).Decode(&req)
		resp, _ := eng.checkin(req)
		_ = json.NewEncoder(w).Encode(resp)
	})
	mux.HandleFunc("/battle/config", func(w http.ResponseWriter, r *http.Request) {
		_ = json.NewEncoder(w).Encode(engineclient.BattleConfig{
			ConfigVersion: "test",
			Characters: []engineclient.BattleCharacter{
				{ID: "rongrong", Name: "榕榕", Category: "history", CategoryLabel: "历史"},
				{ID: "yuwan", Name: "鱼丸", Category: "food", CategoryLabel: "美食"},
			},
			StakeRules: []engineclient.BattleStakeRule{
				{Rarity: "N", Copies: 10, Draws: 1},
				{Rarity: "R", Copies: 5, Draws: 1},
				{Rarity: "SR", Copies: 1, Draws: 1},
				{Rarity: "SSR", Copies: 1, Draws: 2},
			},
			GapTiers: []engineclient.BattleGapTier{
				{MinGap: 1, MaxGap: 3, Rarity: "R"},
				{MinGap: 4, MaxGap: 6, Rarity: "SR"},
				{MinGap: 7, MaxGap: 8, Rarity: "SSR"},
				{MinGap: 9, MaxGap: 10, Rarity: "UR"},
			},
			QuestionSeconds: 15, QuestionsPerPlayer: 2, MaxRounds: 2,
			PreferredPercent: 60, RevealMS: 0, RoundBreakMS: 0, MatchStartMS: 0,
		})
	})
	mux.HandleFunc("/battle/stake", func(w http.ResponseWriter, r *http.Request) {
		var req struct {
			Rarity string `json:"rarity"`
		}
		_ = json.NewDecoder(r.Body).Decode(&req)
		rules := map[string]engineclient.BattleStakeRule{
			"N":   {Rarity: "N", Copies: 10, Draws: 1},
			"R":   {Rarity: "R", Copies: 5, Draws: 1},
			"SR":  {Rarity: "SR", Copies: 1, Draws: 1},
			"SSR": {Rarity: "SSR", Copies: 1, Draws: 2},
		}
		rule, ok := rules[req.Rarity]
		if !ok {
			http.Error(w, "invalid rarity", http.StatusBadRequest)
			return
		}
		_ = json.NewEncoder(w).Encode(rule)
	})
	mux.HandleFunc("/battle/reward", func(w http.ResponseWriter, r *http.Request) {
		var req struct {
			StakeRarity string `json:"stake_rarity"`
			ScoreGap    int    `json:"score_gap"`
		}
		_ = json.NewDecoder(r.Body).Decode(&req)
		rarity := "R"
		if req.ScoreGap >= 9 {
			rarity = "UR"
		} else if req.ScoreGap >= 7 {
			rarity = "SSR"
		} else if req.ScoreGap >= 4 {
			rarity = "SR"
		}
		draws := 1
		if req.StakeRarity == "SSR" {
			draws = 2
		}
		if eng.rewardDelay > 0 {
			time.Sleep(eng.rewardDelay)
		}
		_ = json.NewEncoder(w).Encode(engineclient.BattleReward{Rarity: rarity, Draws: draws})
	})
	srv := httptest.NewServer(mux)
	t.Cleanup(srv.Close)
	return engineclient.New(srv.URL)
}

func do(t *testing.T, h *Handler, method, path string, body any, cookie string, csrf string) *httptest.ResponseRecorder {
	t.Helper()
	routes := h.Routes()
	var r *http.Request
	if body != nil {
		raw, _ := json.Marshal(body)
		r = httptest.NewRequest(method, path, strings.NewReader(string(raw)))
		r.Header.Set("Content-Type", "application/json")
	} else {
		r = httptest.NewRequest(method, path, nil)
	}
	if cookie != "" {
		r.AddCookie(&http.Cookie{Name: "fz_session", Value: cookie})
	}
	if csrf != "" {
		r.Header.Set("X-CSRF-Token", csrf)
	}
	rr := httptest.NewRecorder()
	routes.ServeHTTP(rr, r)
	return rr
}

func sessionFlow(t *testing.T, h *Handler) (cookie, csrf string) {
	t.Helper()
	rr := do(t, h, "POST", "/api/v1/session", nil, "", "")
	if rr.Code != http.StatusOK {
		t.Fatalf("session: %d %s", rr.Code, rr.Body.String())
	}
	var resp struct {
		PlayerID string `json:"playerId"`
	}
	_ = json.Unmarshal(rr.Body.Bytes(), &resp)
	// login again to get the csrf token via bootstrap
	rr = do(t, h, "GET", "/api/v1/bootstrap", nil, cookieOf(t, h, resp.PlayerID), "")
	if rr.Code != http.StatusOK {
		t.Fatalf("bootstrap: %d %s", rr.Code, rr.Body.String())
	}
	var boot struct {
		CSRFToken string `json:"csrfToken"`
	}
	if err := json.Unmarshal(rr.Body.Bytes(), &boot); err != nil {
		t.Fatalf("bootstrap decode: %v", err)
	}
	return cookieOf(t, h, resp.PlayerID), boot.CSRFToken
}

// cookieOf resolves the session cookie by creating one for the player.
func cookieOf(t *testing.T, h *Handler, playerID string) string {
	t.Helper()
	tok, err := h.store.CreateSession(context.Background(), playerID)
	if err != nil {
		t.Fatalf("create session: %v", err)
	}
	return tok
}

func TestCSRF403CarriesCurrentToken(t *testing.T) {
	eng := &fakeEngine{gachaCards: []string{"N"}, checkinOK: true}
	h := newTestHandler(t, eng)
	cookie, csrf := sessionFlow(t, h)

	// stale token（模拟 localStorage 残留旧玩家 token）→ 403 且响应体附当前会话有效 token
	rr := do(t, h, "POST", "/api/v1/checkins", map[string]any{"poi_id": "poi-sanfang"}, cookie, "csrf-stale-token")
	if rr.Code != http.StatusForbidden {
		t.Fatalf("stale token: expect 403, got %d %s", rr.Code, rr.Body.String())
	}
	var body struct {
		Code      string `json:"code"`
		CSRFToken string `json:"csrfToken"`
	}
	if err := json.Unmarshal(rr.Body.Bytes(), &body); err != nil {
		t.Fatalf("decode 403 body: %v", err)
	}
	if body.Code != "csrf_failed" {
		t.Fatalf("code = %q", body.Code)
	}
	if body.CSRFToken != csrf {
		t.Fatalf("403 body must carry current token %q, got %q", csrf, body.CSRFToken)
	}

	// empty header → 同上
	rr = do(t, h, "POST", "/api/v1/checkins", map[string]any{"poi_id": "poi-sanfang"}, cookie, "")
	if rr.Code != http.StatusForbidden {
		t.Fatalf("empty token: expect 403, got %d", rr.Code)
	}
	if !strings.Contains(rr.Body.String(), `"csrfToken":"`+csrf+`"`) {
		t.Fatalf("empty-token 403 body must carry token: %s", rr.Body.String())
	}
}

func TestFullFlowSessionCheckinPackOpenSettle(t *testing.T) {
	eng := &fakeEngine{gachaCards: []string{"N", "R", "SR", "SSR"}, checkinOK: true}
	h := newTestHandler(t, eng)

	cookie, csrf := sessionFlow(t, h)

	// start checkin
	rr := do(t, h, "POST", "/api/v1/checkins", map[string]any{"poi_id": "poi-sanfang"}, cookie, csrf)
	if rr.Code != http.StatusOK {
		t.Fatalf("start checkin: %d %s", rr.Code, rr.Body.String())
	}
	var ck struct {
		ID string `json:"id"`
	}
	if err := json.Unmarshal(rr.Body.Bytes(), &ck); err != nil || ck.ID == "" {
		t.Fatalf("checkin resp: %s", rr.Body.String())
	}

	// complete with valid samples
	rr = do(t, h, "POST", "/api/v1/checkins/"+ck.ID+"/complete", map[string]any{
		"samples": []map[string]any{
			{"lat": 26.0853, "lng": 119.2964, "accuracy_m": 20, "speed_kmh": 0, "t_ms": 0},
			{"lat": 26.0853, "lng": 119.2964, "accuracy_m": 20, "speed_kmh": 0, "t_ms": 30000},
			{"lat": 26.0853, "lng": 119.2964, "accuracy_m": 20, "speed_kmh": 0, "t_ms": 60000},
			{"lat": 26.0853, "lng": 119.2964, "accuracy_m": 20, "speed_kmh": 0, "t_ms": 90000},
			{"lat": 26.0853, "lng": 119.2964, "accuracy_m": 20, "speed_kmh": 0, "t_ms": 120000},
		},
	}, cookie, csrf)
	if rr.Code != http.StatusOK {
		t.Fatalf("complete checkin: %d %s", rr.Code, rr.Body.String())
	}
	var comp struct {
		Result string `json:"result"`
	}
	_ = json.Unmarshal(rr.Body.Bytes(), &comp)
	if comp.Result != "success" {
		t.Fatalf("checkin result = %q", comp.Result)
	}

	// find the pack from records
	rr = do(t, h, "GET", "/api/v1/records", nil, cookie, "")
	if rr.Code != http.StatusOK {
		t.Fatalf("records: %d %s", rr.Code, rr.Body.String())
	}
	var recs struct {
		Packs []struct {
			ID      string   `json:"id"`
			Status  string   `json:"status"`
			CardIDs []string `json:"card_ids"`
		} `json:"packs"`
	}
	if err := json.Unmarshal(rr.Body.Bytes(), &recs); err != nil {
		t.Fatalf("records decode: %v", err)
	}
	if len(recs.Packs) != 1 {
		t.Fatalf("expected 1 pack, got %d", len(recs.Packs))
	}
	pack := recs.Packs[0]
	if pack.Status != "unopened" {
		t.Fatalf("pack must be unopened, got %q", pack.Status)
	}

	// open
	rr = do(t, h, "POST", "/api/v1/packs/"+pack.ID+"/open", nil, cookie, csrf)
	if rr.Code != http.StatusOK {
		t.Fatalf("open pack: %d %s", rr.Code, rr.Body.String())
	}
	var opened struct {
		Settlement struct {
			Settled bool `json:"settled"`
		} `json:"settlement"`
		PackID string `json:"pack_id"`
		Cards  []struct {
			CardDefID string `json:"card_def_id"`
			Rarity    string `json:"rarity"`
		} `json:"cards"`
	}
	if err := json.Unmarshal(rr.Body.Bytes(), &opened); err != nil {
		t.Fatalf("open decode: %v", err)
	}
	if opened.PackID != pack.ID {
		t.Fatalf("open pack id mismatch")
	}
	if len(opened.Cards) != len(pack.CardIDs) {
		t.Fatalf("open cards = %d, want %d", len(opened.Cards), len(pack.CardIDs))
	}

	if !opened.Settlement.Settled {
		t.Fatal("open response missing settlement")
	}
	rr = do(t, h, "GET", "/api/v1/collection", nil, cookie, "")
	var immediate struct {
		Cards []json.RawMessage `json:"cards"`
	}
	if err := json.Unmarshal(rr.Body.Bytes(), &immediate); err != nil || len(immediate.Cards) == 0 {
		t.Fatalf("missing inventory before confirmation: %v", err)
	}

	// settle
	rr = do(t, h, "POST", "/api/v1/packs/"+pack.ID+"/settle", map[string]any{}, cookie, csrf)
	if rr.Code != http.StatusOK {
		t.Fatalf("settle pack: %d %s", rr.Code, rr.Body.String())
	}
	var settled struct {
		Settled    bool `json:"settled"`
		DustEarned int  `json:"dust_earned"`
	}
	if err := json.Unmarshal(rr.Body.Bytes(), &settled); err != nil {
		t.Fatalf("settle decode: %v", err)
	}
	if !settled.Settled {
		t.Fatal("settle must report settled")
	}

	// idempotent settle: same response shape, no double grant
	rr = do(t, h, "POST", "/api/v1/packs/"+pack.ID+"/settle", map[string]any{}, cookie, csrf)
	if rr.Code != http.StatusOK {
		t.Fatalf("settle again: %d %s", rr.Code, rr.Body.String())
	}

	// collection shows owned cards
	rr = do(t, h, "GET", "/api/v1/collection", nil, cookie, "")
	if rr.Code != http.StatusOK {
		t.Fatalf("collection: %d %s", rr.Code, rr.Body.String())
	}
	var coll struct {
		Volumes []struct {
			ID   string `json:"id"`
			Name string `json:"name"`
		} `json:"volumes"`
		Cards []struct {
			CardDefID string `json:"card_def_id"`
		} `json:"cards"`
		Sets []struct {
			ID       string `json:"id"`
			Complete bool   `json:"complete"`
		} `json:"sets"`
	}
	if err := json.Unmarshal(rr.Body.Bytes(), &coll); err != nil {
		t.Fatalf("collection decode: %v", err)
	}
	if len(coll.Cards) == 0 {
		t.Fatal("collection must list owned cards")
	}
	if len(coll.Volumes) != 3 {
		t.Fatalf("volumes = %d, want 3", len(coll.Volumes))
	}

	// odds
	rr = do(t, h, "GET", "/api/v1/odds", nil, "", "")
	if rr.Code != http.StatusOK {
		t.Fatalf("odds: %d %s", rr.Code, rr.Body.String())
	}
	var oddsResp struct {
		ConfigVersion string `json:"config_version"`
	}
	if err := json.Unmarshal(rr.Body.Bytes(), &oddsResp); err != nil || oddsResp.ConfigVersion == "" {
		t.Fatalf("odds decode: %v %s", err, rr.Body.String())
	}

	// leaderboard
	rr = do(t, h, "GET", "/api/v1/leaderboard?week=", nil, "", "")
	if rr.Code != http.StatusOK {
		t.Fatalf("leaderboard: %d %s", rr.Code, rr.Body.String())
	}
}

func TestInvalidCheckinReturnsNext(t *testing.T) {
	eng := &fakeEngine{gachaCards: []string{"N"}, checkinOK: false}
	h := newTestHandler(t, eng)
	cookie, csrf := sessionFlow(t, h)

	rr := do(t, h, "POST", "/api/v1/checkins", map[string]any{"poi_id": "poi-sanfang"}, cookie, csrf)
	if rr.Code != http.StatusOK {
		t.Fatalf("start: %d %s", rr.Code, rr.Body.String())
	}
	var ck struct {
		ID string `json:"id"`
	}
	_ = json.Unmarshal(rr.Body.Bytes(), &ck)

	rr = do(t, h, "POST", "/api/v1/checkins/"+ck.ID+"/complete", map[string]any{
		"samples": []map[string]any{{"lat": 26.09, "lng": 119.40, "accuracy_m": 20, "speed_kmh": 0, "t_ms": 0}},
	}, cookie, csrf)
	if rr.Code != http.StatusUnprocessableEntity {
		t.Fatalf("complete: %d %s", rr.Code, rr.Body.String())
	}
	var resp struct {
		Code    string `json:"code"`
		Message string `json:"message"`
		Next    string `json:"next"`
	}
	if err := json.Unmarshal(rr.Body.Bytes(), &resp); err != nil {
		t.Fatalf("decode: %v", err)
	}
	if resp.Code != "checkin_invalid" || resp.Next == "" {
		t.Fatalf("invalid response = %+v", resp)
	}
	// no pack granted
	rr = do(t, h, "GET", "/api/v1/records", nil, cookie, "")
	var recs struct {
		Packs []any `json:"packs"`
	}
	_ = json.Unmarshal(rr.Body.Bytes(), &recs)
	if len(recs.Packs) != 0 {
		t.Fatalf("no pack must be granted on invalid checkin, got %d", len(recs.Packs))
	}
}

func TestCSRFEnforcedOnWrites(t *testing.T) {
	eng := &fakeEngine{gachaCards: []string{"N"}, checkinOK: true}
	h := newTestHandler(t, eng)
	cookie, _ := sessionFlow(t, h)

	// missing CSRF header
	rr := do(t, h, "POST", "/api/v1/checkins", map[string]any{"poi_id": "poi-sanfang"}, cookie, "")
	if rr.Code != http.StatusForbidden {
		t.Fatalf("expect 403 without csrf, got %d %s", rr.Code, rr.Body.String())
	}
	// wrong CSRF token
	rr = do(t, h, "POST", "/api/v1/checkins", map[string]any{"poi_id": "poi-sanfang"}, cookie, "wrong-token")
	if rr.Code != http.StatusForbidden {
		t.Fatalf("expect 403 with wrong csrf, got %d %s", rr.Code, rr.Body.String())
	}
}

func TestRateLimitWrites(t *testing.T) {
	eng := &fakeEngine{gachaCards: []string{"N"}, checkinOK: true}
	h := newTestHandler(t, eng)
	cookie, csrf := sessionFlow(t, h)

	// Reuse one Routes() instance so the limiter state persists across requests.
	routes := h.Routes()
	var blocked bool
	for i := 0; i < 25; i++ {
		r := httptest.NewRequest("POST", "/api/v1/checkins", strings.NewReader(`{"poi_id":"poi-sanfang"}`))
		r.Header.Set("Content-Type", "application/json")
		r.AddCookie(&http.Cookie{Name: "fz_session", Value: cookie})
		r.Header.Set("X-CSRF-Token", csrf)
		rr := httptest.NewRecorder()
		routes.ServeHTTP(rr, r)
		if rr.Code == http.StatusTooManyRequests {
			blocked = true
			if rr.Header().Get("Retry-After") == "" {
				t.Fatal("429 must include Retry-After")
			}
			break
		}
	}
	if !blocked {
		t.Fatal("write rate limit (20/min) must trigger 429")
	}
}

// TestRateLimitStoryWritesExempt：剧情进度写入豁免 20/min 写限流。
// 阅读位置保存是去抖高频小请求，若不豁免会吃光预算并把开包/步骤完成打成 429、卡住教程。
func TestRateLimitStoryWritesExempt(t *testing.T) {
	h := newTestHandler(t, &fakeEngine{})
	cookie, csrf := sessionFlow(t, h)

	routes := h.Routes()
	for i := 0; i < 25; i++ {
		r := httptest.NewRequest("PUT", "/api/v1/story/progress", strings.NewReader(`{"actId":"act1","beat":0}`))
		r.Header.Set("Content-Type", "application/json")
		r.AddCookie(&http.Cookie{Name: "fz_session", Value: cookie})
		r.Header.Set("X-CSRF-Token", csrf)
		rr := httptest.NewRecorder()
		routes.ServeHTTP(rr, r)
		if rr.Code == http.StatusTooManyRequests {
			t.Fatalf("story progress must be exempt from write limiter, got 429 at request %d", i)
		}
		if rr.Code != http.StatusOK {
			t.Fatalf("story progress: %d %s", rr.Code, rr.Body.String())
		}
	}
}

func TestSessionCookieSecurityHeaders(t *testing.T) {
	eng := &fakeEngine{gachaCards: []string{"N"}, checkinOK: true}
	h := newTestHandler(t, eng)
	rr := do(t, h, "POST", "/api/v1/session", nil, "", "")
	if rr.Code != http.StatusOK {
		t.Fatalf("session: %d", rr.Code)
	}
	var ck http.Cookie
	for _, c := range rr.Result().Cookies() {
		if c.Name == "fz_session" {
			ck = *c
		}
	}
	if !ck.HttpOnly {
		t.Fatal("fz_session must be HttpOnly")
	}
	if ck.SameSite != http.SameSiteLaxMode {
		t.Fatalf("SameSite = %v, want Lax", ck.SameSite)
	}
	// security headers
	if rr.Header().Get("X-Frame-Options") != "DENY" {
		t.Fatal("X-Frame-Options must be DENY")
	}
	if rr.Header().Get("Content-Security-Policy") == "" {
		t.Fatal("CSP header must be set")
	}
}

func TestSharePageSSR(t *testing.T) {
	eng := &fakeEngine{gachaCards: []string{"N"}, checkinOK: true}
	h := newTestHandler(t, eng)
	rr := do(t, h, "GET", "/s/pack-demo", nil, "", "")
	if rr.Code != http.StatusOK {
		t.Fatalf("share page: %d %s", rr.Code, rr.Body.String())
	}
	if !strings.Contains(rr.Body.String(), "og:title") {
		t.Fatal("share page must include OG meta")
	}
	if !strings.Contains(rr.Body.String(), "FZ Poket!") {
		t.Fatal("share page must render title")
	}
}

func TestLandingPage(t *testing.T) {
	eng := &fakeEngine{gachaCards: []string{"N"}, checkinOK: true}
	h := newTestHandler(t, eng)
	rr := do(t, h, "GET", "/", nil, "", "")
	// 首屏 splash 已移除：根路径不再渲染落地页（无 webDir 时 404，有 SPA 时回退 index.html）。
	if rr.Code == http.StatusOK && strings.Contains(rr.Body.String(), "开始探索") {
		t.Fatal("landing splash page must be removed")
	}
}

func TestShopPurchaseAndInventory(t *testing.T) {
	eng := &fakeEngine{}
	h := newTestHandler(t, eng)
	cookie, csrf := sessionFlow(t, h)

	// Seed dust directly for the anonymous session player.
	rr := do(t, h, "GET", "/api/v1/bootstrap", nil, cookie, "")
	if rr.Code != http.StatusOK {
		t.Fatalf("bootstrap: %d %s", rr.Code, rr.Body.String())
	}
	var boot struct {
		PlayerID string `json:"playerId"`
	}
	_ = json.Unmarshal(rr.Body.Bytes(), &boot)
	tx, _ := h.store.DB.BeginTx(context.Background(), nil)
	_ = h.store.AddDust(context.Background(), tx, boot.PlayerID, "poi-sanfang", 100)
	tx.Commit()

	rr = do(t, h, "GET", "/api/v1/shop", nil, cookie, "")
	if rr.Code != http.StatusOK {
		t.Fatalf("shop index: %d %s", rr.Code, rr.Body.String())
	}
	var shop struct {
		Items []struct {
			ID string `json:"id"`
		} `json:"items"`
		Dust int `json:"dust"`
	}
	if err := json.Unmarshal(rr.Body.Bytes(), &shop); err != nil || len(shop.Items) < 2 || shop.Dust != 100 {
		t.Fatalf("shop response: %s", rr.Body.String())
	}

	rr = do(t, h, "POST", "/api/v1/shop/purchase", map[string]any{"itemId": "lucky-charm"}, cookie, csrf)
	if rr.Code != http.StatusOK {
		t.Fatalf("purchase: %d %s", rr.Code, rr.Body.String())
	}
	var purchased struct {
		Qty  int `json:"qty"`
		Dust int `json:"dust"`
	}
	if err := json.Unmarshal(rr.Body.Bytes(), &purchased); err != nil || purchased.Qty != 1 || purchased.Dust != 40 {
		t.Fatalf("purchase response: %s", rr.Body.String())
	}
}

func TestRequiredStaySecUsesConfiguredWindow(t *testing.T) {
	t.Setenv("FZ_STAY_MIN_SEC", "5")
	t.Setenv("FZ_STAY_MAX_SEC", "8")
	for i := 0; i < 20; i++ {
		got := requiredStaySec(fmt.Sprintf("ck-%d", i), "poi-sanfang", "S")
		if got < 5 || got > 8 {
			t.Fatalf("requiredStaySec = %d, want 5..8", got)
		}
	}
}

func TestRollPackTypeDistribution(t *testing.T) {
	// S 点位：S 70% / A 20% / B 10%
	counts := map[string]int{}
	for i := 0; i < 10000; i++ {
		counts[rollPackType("S")]++
	}
	// 10000 次，期望 S≈7000，允许 ±5%
	if counts["S"] < 6500 || counts["S"] > 7500 {
		t.Fatalf("S roll = %d, want ~7000", counts["S"])
	}
	if counts["A"] < 1500 || counts["A"] > 2500 {
		t.Fatalf("A roll = %d, want ~2000", counts["A"])
	}
	if counts["B"] < 500 || counts["B"] > 1500 {
		t.Fatalf("B roll = %d, want ~1000", counts["B"])
	}

	// B 点位：S 5% / A 25% / B 70%
	counts = map[string]int{}
	for i := 0; i < 10000; i++ {
		counts[rollPackType("B")]++
	}
	if counts["S"] < 200 || counts["S"] > 800 {
		t.Fatalf("S roll from B = %d, want ~500", counts["S"])
	}
	if counts["A"] < 1500 || counts["A"] > 3500 {
		t.Fatalf("A roll from B = %d, want ~2500", counts["A"])
	}
	if counts["B"] < 6000 || counts["B"] > 8000 {
		t.Fatalf("B roll from B = %d, want ~7000", counts["B"])
	}
}

// P0-2：bootstrap 与 /collection 同口径，每卡一条并带副本数 count；
// 前端对战选卡/图鉴 ×N 以 count 为准，不再依赖行数这种隐式语义。
func TestBootstrapCardsAggregateCopiesWithCount(t *testing.T) {
	h := newTestHandler(t, &fakeEngine{})
	cookie, _ := sessionFlow(t, h)

	rr := do(t, h, "GET", "/api/v1/bootstrap", nil, cookie, "")
	if rr.Code != http.StatusOK {
		t.Fatalf("bootstrap: %d %s", rr.Code, rr.Body.String())
	}
	var boot struct {
		PlayerID string `json:"playerId"`
	}
	if err := json.Unmarshal(rr.Body.Bytes(), &boot); err != nil {
		t.Fatal(err)
	}
	seedUserCardRows(t, h, boot.PlayerID, "card-sr-01", 3)
	seedUserCardRows(t, h, boot.PlayerID, "card-n-01", 1)
	seedUserCardRows(t, h, boot.PlayerID, "card-n-02", 2)

	rr = do(t, h, "GET", "/api/v1/bootstrap", nil, cookie, "")
	if rr.Code != http.StatusOK {
		t.Fatalf("bootstrap: %d %s", rr.Code, rr.Body.String())
	}
	var cardsResp struct {
		Cards []struct {
			CardDefID string `json:"card_def_id"`
			Count     int    `json:"count"`
		} `json:"cards"`
	}
	if err := json.Unmarshal(rr.Body.Bytes(), &cardsResp); err != nil {
		t.Fatal(err)
	}
	if len(cardsResp.Cards) != 3 {
		t.Fatalf("card entries = %d, want 3（每卡一条，不按副本展开）", len(cardsResp.Cards))
	}
	want := map[string]int{"card-sr-01": 3, "card-n-01": 1, "card-n-02": 2}
	for _, c := range cardsResp.Cards {
		if c.Count != want[c.CardDefID] {
			t.Fatalf("card %s count = %d, want %d", c.CardDefID, c.Count, want[c.CardDefID])
		}
	}
}

// P1-6：抽卡侧 UR 门禁下线——开卡包（含尘兑换所得）请求必须带 UR 解锁。
func TestGachaRequestsUnlockUR(t *testing.T) {
	eng := &fakeEngine{gachaCards: []string{"N"}}
	h := newTestHandler(t, eng)
	cookie, csrf := sessionFlow(t, h)
	playerID := playerIDForCookie(t, h, cookie)
	seedDust(t, h, playerID, 500)

	rr := do(t, h, "POST", "/api/v1/exchange",
		map[string]any{"pack_type": "S", "poi_id": "poi-sanfang"}, cookie, csrf)
	if rr.Code != http.StatusOK {
		t.Fatalf("exchange: %d %s", rr.Code, rr.Body.String())
	}
	if len(eng.gachaReqs) == 0 {
		t.Fatal("exchange did not call gacha")
	}
	for i, req := range eng.gachaReqs {
		if !req.URUnlocked {
			t.Fatalf("gacha[%d] URUnlocked = false, want true（UR 门禁已下线）", i)
		}
	}
}
