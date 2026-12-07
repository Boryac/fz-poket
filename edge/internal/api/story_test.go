package api

import (
	"context"
	"encoding/json"
	"fmt"
	"net/http"
	"reflect"
	"testing"
)

func TestStoryIndexIsPublic(t *testing.T) {
	h := newTestHandler(t, &fakeEngine{})
	rr := do(t, h, "GET", "/api/v1/story", nil, "", "")
	if rr.Code != http.StatusOK {
		t.Fatalf("story index: %d %s", rr.Code, rr.Body.String())
	}
	var file StoryFile
	if err := json.Unmarshal(rr.Body.Bytes(), &file); err != nil {
		t.Fatalf("decode: %v", err)
	}
	if len(file.Acts) != 5 {
		t.Fatalf("expect 5 acts, got %d", len(file.Acts))
	}
	// 归一化：剧情里的点位别名应已指向仓内真实 id。
	act1 := file.Acts[0]
	if act1.EntryRewards[0].Pack.PoiID != "poi-sanfang" {
		t.Fatalf("act1 pack poi not normalized: %s", act1.EntryRewards[0].Pack.PoiID)
	}
}

// 契约：say beat 必须显式携带 mood（idle/smug/surprised），非 say 不带；
// 服务端解码-再编码不能把该字段丢掉。
func TestStorySayBeatsCarryMood(t *testing.T) {
	valid := map[string]bool{"idle": true, "smug": true, "surprised": true}
	say := 0
	for _, act := range StoryContent().Acts {
		for _, beat := range act.Beats {
			if beat.Kind != "say" {
				if beat.Mood != "" {
					t.Fatalf("%s 非 say 不应带 mood: %s", beat.ID, beat.Mood)
				}
				continue
			}
			say++
			if !valid[beat.Mood] {
				t.Fatalf("%s say 缺 mood 或不在白名单: %q", beat.ID, beat.Mood)
			}
		}
	}
	if say == 0 {
		t.Fatal("剧情里没有 say beat")
	}
}

func TestStoryEntryRewardGrantedOnce(t *testing.T) {
	h := newTestHandler(t, &fakeEngine{})
	cookie, csrf := sessionFlow(t, h)
	playerID := playerIDOf(t, h, cookie)

	body := map[string]any{"actId": "act1", "beat": 0}
	rr := do(t, h, "PUT", "/api/v1/story/progress", body, cookie, csrf)
	if rr.Code != http.StatusOK {
		t.Fatalf("progress: %d %s", rr.Code, rr.Body.String())
	}
	var resp struct {
		Granted []string `json:"granted"`
	}
	if err := json.Unmarshal(rr.Body.Bytes(), &resp); err != nil {
		t.Fatalf("decode: %v", err)
	}
	if len(resp.Granted) != 1 || resp.Granted[0] != "pack:act1-entry-pack" {
		t.Fatalf("expect one pack grant, got %v", resp.Granted)
	}
	if n := packCount(t, h, playerID); n != 1 {
		t.Fatalf("expect 1 pack after first entry, got %d", n)
	}

	// 再次进入同一幕：不重复发奖。
	rr = do(t, h, "PUT", "/api/v1/story/progress", body, cookie, csrf)
	if rr.Code != http.StatusOK {
		t.Fatalf("progress again: %d %s", rr.Code, rr.Body.String())
	}
	if err := json.Unmarshal(rr.Body.Bytes(), &resp); err != nil {
		t.Fatalf("decode: %v", err)
	}
	if len(resp.Granted) != 0 {
		t.Fatalf("second entry should not grant, got %v", resp.Granted)
	}
	if n := packCount(t, h, playerID); n != 1 {
		t.Fatalf("pack count should stay 1, got %d", n)
	}
}

func TestStoryStepVerifyBlocksThenPasses(t *testing.T) {
	h := newTestHandler(t, &fakeEngine{})
	cookie, csrf := sessionFlow(t, h)
	playerID := playerIDOf(t, h, cookie)

	do(t, h, "PUT", "/api/v1/story/progress", map[string]any{"actId": "act1", "beat": 0}, cookie, csrf)

	// 尚未开包：pack_opened 核验不通过。
	rr := do(t, h, "POST", "/api/v1/story/steps/s1-1/complete", nil, cookie, csrf)
	if rr.Code != http.StatusConflict {
		t.Fatalf("expect 409 before opening, got %d %s", rr.Code, rr.Body.String())
	}

	// 造一个已开包，核验通过后可完成。
	insertOpenedPack(t, h, playerID)

	rr = do(t, h, "POST", "/api/v1/story/steps/s1-1/complete", nil, cookie, csrf)
	if rr.Code != http.StatusOK {
		t.Fatalf("complete: %d %s", rr.Code, rr.Body.String())
	}
	var resp struct {
		Completed bool `json:"completed"`
	}
	if err := json.Unmarshal(rr.Body.Bytes(), &resp); err != nil {
		t.Fatalf("decode: %v", err)
	}
	if !resp.Completed {
		t.Fatalf("expect completed=true")
	}

	// 幂等：重复完成返回 already，不重复发奖。
	rr = do(t, h, "POST", "/api/v1/story/steps/s1-1/complete", nil, cookie, csrf)
	if rr.Code != http.StatusOK {
		t.Fatalf("complete again: %d %s", rr.Code, rr.Body.String())
	}
	var again struct {
		Completed bool `json:"completed"`
		Already   bool `json:"already"`
	}
	if err := json.Unmarshal(rr.Body.Bytes(), &again); err != nil {
		t.Fatalf("decode: %v", err)
	}
	if again.Completed || !again.Already {
		t.Fatalf("repeat should be already, got %+v", again)
	}
}

func TestStorySkipUnlocksAll(t *testing.T) {
	h := newTestHandler(t, &fakeEngine{})
	cookie, csrf := sessionFlow(t, h)

	rr := do(t, h, "POST", "/api/v1/story/skip", nil, cookie, csrf)
	if rr.Code != http.StatusOK {
		t.Fatalf("skip: %d %s", rr.Code, rr.Body.String())
	}
	var resp struct {
		Story storyProgressView `json:"story"`
	}
	if err := json.Unmarshal(rr.Body.Bytes(), &resp); err != nil {
		t.Fatalf("decode: %v", err)
	}
	if !resp.Story.Skipped {
		t.Fatalf("expect skipped=true")
	}
	if len(resp.Story.Unlocks) != 6 {
		t.Fatalf("expect all 6 unlocks, got %v", resp.Story.Unlocks)
	}
}

func TestStoryBootstrapCarriesProgress(t *testing.T) {
	h := newTestHandler(t, &fakeEngine{})
	cookie, _ := sessionFlow(t, h)
	rr := do(t, h, "GET", "/api/v1/bootstrap", nil, cookie, "")
	if rr.Code != http.StatusOK {
		t.Fatalf("bootstrap: %d %s", rr.Code, rr.Body.String())
	}
	var boot struct {
		Story storyProgressView `json:"story"`
	}
	if err := json.Unmarshal(rr.Body.Bytes(), &boot); err != nil {
		t.Fatalf("decode: %v", err)
	}
	if boot.Story.ActID != "" || boot.Story.Skipped {
		t.Fatalf("fresh player should have empty act and not skipped: %+v", boot.Story)
	}
	// 从未进入剧情：按第一幕解锁，保证自动入场前开包页可用。
	if len(boot.Story.Unlocks) != 2 || boot.Story.Unlocks[0] != "open" {
		t.Fatalf("fresh unlocks should be act1 set: %v", boot.Story.Unlocks)
	}
}

// ---- 辅助 ----

func playerIDOf(t *testing.T, h *Handler, cookie string) string {
	t.Helper()
	rr := do(t, h, "GET", "/api/v1/bootstrap", nil, cookie, "")
	var boot struct {
		PlayerID string `json:"playerId"`
	}
	if err := json.Unmarshal(rr.Body.Bytes(), &boot); err != nil {
		t.Fatalf("decode bootstrap: %v", err)
	}
	return boot.PlayerID
}

func packCount(t *testing.T, h *Handler, playerID string) int {
	t.Helper()
	var n int
	if err := h.store.DB.QueryRow(`SELECT COUNT(1) FROM packs WHERE player_id = ?`, playerID).Scan(&n); err != nil {
		t.Fatalf("pack count: %v", err)
	}
	return n
}

func insertOpenedPack(t *testing.T, h *Handler, playerID string) {
	t.Helper()
	_, err := h.store.DB.Exec(
		`INSERT INTO packs (id, player_id, pack_type, poi_id, seed, card_ids, status, granted_at, opened_at, idempotency_key)
		 VALUES ('pack-test-1', ?, 'S', 'poi-sanfang', 'seed', '["card-n-01"]', 'opened', 1, 2, 'test-1')`,
		playerID)
	if err != nil {
		t.Fatalf("insert pack: %v", err)
	}
}

// TestStoryBattleQueuedVerify：s4-2 的 battle_queued 核验——入队前拦截，入队后放行。
// 对战是纯 PVP 匹配，用「入队」而非「完成对局」作为确定性可达的进度信号。
func TestStoryBattleQueuedVerify(t *testing.T) {
	h := newTestHandler(t, &fakeEngine{})
	cookie, csrf := sessionFlow(t, h)
	playerID := playerIDOf(t, h, cookie)

	// 进入第四幕，s4-2 才可完成。
	rr := do(t, h, "PUT", "/api/v1/story/progress", map[string]any{"actId": "act4", "beat": 0}, cookie, csrf)
	if rr.Code != http.StatusOK {
		t.Fatalf("enter act4: %d %s", rr.Code, rr.Body.String())
	}

	// 尚未入队：battle_queued 核验不通过。
	rr = do(t, h, "POST", "/api/v1/story/steps/s4-2/complete", nil, cookie, csrf)
	if rr.Code != http.StatusConflict {
		t.Fatalf("expect 409 before queue, got %d %s", rr.Code, rr.Body.String())
	}

	// 记录一次入队。
	if err := h.store.LogBattleQueueJoin(context.Background(), playerID); err != nil {
		t.Fatalf("log queue join: %v", err)
	}

	rr = do(t, h, "POST", "/api/v1/story/steps/s4-2/complete", nil, cookie, csrf)
	if rr.Code != http.StatusOK {
		t.Fatalf("complete after queue: %d %s", rr.Code, rr.Body.String())
	}
	var resp struct {
		Completed bool `json:"completed"`
	}
	if err := json.Unmarshal(rr.Body.Bytes(), &resp); err != nil {
		t.Fatalf("decode: %v", err)
	}
	if !resp.Completed {
		t.Fatalf("expect completed=true after queue")
	}
}

// TestStoryActCompletionGrantsThreePacksOnce：一幕必做步骤全部完成时发三个卡包，
// 最后一步之前不发，重复提交最后一步也不再发（story_grants 幂等）。
func TestStoryActCompletionGrantsThreePacksOnce(t *testing.T) {
	h := newTestHandler(t, &fakeEngine{})
	cookie, csrf := sessionFlow(t, h)
	playerID := playerIDOf(t, h, cookie)

	rr := do(t, h, "PUT", "/api/v1/story/progress", map[string]any{"actId": "act1", "beat": 0}, cookie, csrf)
	if rr.Code != http.StatusOK {
		t.Fatalf("enter act1: %d %s", rr.Code, rr.Body.String())
	}
	insertOpenedPack(t, h, playerID)
	insertSettledCard(t, h, playerID)
	base := packCount(t, h, playerID)

	completeStep := func(stepID string) []string {
		t.Helper()
		r := do(t, h, "POST", "/api/v1/story/steps/"+stepID+"/complete", nil, cookie, csrf)
		if r.Code != http.StatusOK {
			t.Fatalf("complete %s: %d %s", stepID, r.Code, r.Body.String())
		}
		var resp struct {
			Granted []string `json:"granted"`
		}
		if err := json.Unmarshal(r.Body.Bytes(), &resp); err != nil {
			t.Fatalf("decode %s: %v", stepID, err)
		}
		return resp.Granted
	}

	// 前两步只推进进度，不触发通关奖励。
	for _, stepID := range []string{"s1-1", "s1-2"} {
		if granted := completeStep(stepID); len(granted) != 0 {
			t.Fatalf("%s should not grant completion rewards, got %v", stepID, granted)
		}
	}
	if n := packCount(t, h, playerID); n != base {
		t.Fatalf("pack count before act clear should stay %d, got %d", base, n)
	}

	want := []string{"pack:act1-complete-pack-1", "pack:act1-complete-pack-2", "pack:act1-complete-pack-3", "dust:500"}
	if granted := completeStep("s1-3"); !reflect.DeepEqual(granted, want) {
		t.Fatalf("act1 clear should grant three packs and 500 dust, got %v", granted)
	}
	if n := packCount(t, h, playerID); n != base+3 {
		t.Fatalf("expect %d packs after act clear, got %d", base+3, n)
	}
	if d, err := h.store.TotalDust(context.Background(), playerID); err != nil || d < 500 {
		t.Fatalf("expect at least 500 dust after act1 clear, got %d (err=%v)", d, err)
	}

	// 幂等：重复提交最后一步不再发放。
	if granted := completeStep("s1-3"); len(granted) != 0 {
		t.Fatalf("repeat completion should not grant, got %v", granted)
	}
	if n := packCount(t, h, playerID); n != base+3 {
		t.Fatalf("pack count should stay %d, got %d", base+3, n)
	}
}

// TestStoryActCompletionIgnoresOptionalStep：可选步骤不参与通关判定。
func TestStoryActCompletionIgnoresOptionalStep(t *testing.T) {
	h := newTestHandler(t, &fakeEngine{})
	cookie, csrf := sessionFlow(t, h)
	playerID := playerIDOf(t, h, cookie)

	rr := do(t, h, "PUT", "/api/v1/story/progress", map[string]any{"actId": "act3", "beat": 0}, cookie, csrf)
	if rr.Code != http.StatusOK {
		t.Fatalf("enter act3: %d %s", rr.Code, rr.Body.String())
	}

	// s3-1 完成后，本幕还差 s3-3，不触发通关。
	rr = do(t, h, "POST", "/api/v1/story/steps/s3-1/complete", nil, cookie, csrf)
	if rr.Code != http.StatusOK {
		t.Fatalf("complete s3-1: %d %s", rr.Code, rr.Body.String())
	}
	if n := packCount(t, h, playerID); n != 0 {
		t.Fatalf("s3-1 alone should not grant, got %d packs", n)
	}

	// s3-2 是可选步：没做也应视为本幕完成。
	rr = do(t, h, "POST", "/api/v1/story/steps/s3-3/complete", nil, cookie, csrf)
	if rr.Code != http.StatusOK {
		t.Fatalf("complete s3-3: %d %s", rr.Code, rr.Body.String())
	}
	var resp struct {
		Granted []string `json:"granted"`
	}
	if err := json.Unmarshal(rr.Body.Bytes(), &resp); err != nil {
		t.Fatalf("decode: %v", err)
	}
	if len(resp.Granted) != 3 {
		t.Fatalf("act3 clear should grant three packs, got %v", resp.Granted)
	}
	if n := packCount(t, h, playerID); n != 3 {
		t.Fatalf("expect 3 packs, got %d", n)
	}
}

// TestStoryCompletionPacksDeterministic：通关包按奖励 id 轮转卡池——
// 每个包四张卡、稀有度分布固定（N R R SR），同奖励可复现，不同奖励内容不同。
func TestStoryCompletionPacksDeterministic(t *testing.T) {
	loadContent()
	var packs [][]string
	for n := 1; n <= 3; n++ {
		seed := fmt.Sprintf("act1-complete-pack-%d", n)
		cards := storyPackCards("S", nil, seed)
		if len(cards) != 4 {
			t.Fatalf("%s expect 4 cards, got %v", seed, cards)
		}
		wantRarities := []string{"N", "R", "R", "SR"}
		for i, cardID := range cards {
			def, ok := cardsByID[cardID]
			if !ok {
				t.Fatalf("%s unknown card %s", seed, cardID)
			}
			if def.Rarity != wantRarities[i] {
				t.Fatalf("%s slot %d expect %s, got %s (%s)", seed, i, wantRarities[i], def.Rarity, cardID)
			}
		}
		if again := storyPackCards("S", nil, seed); !reflect.DeepEqual(cards, again) {
			t.Fatalf("%s not deterministic: %v vs %v", seed, cards, again)
		}
		packs = append(packs, cards)
	}
	if reflect.DeepEqual(packs[0], packs[1]) && reflect.DeepEqual(packs[1], packs[2]) {
		t.Fatalf("completion packs should differ per reward, got identical %v", packs[0])
	}
}

// insertSettledCard 造一张已入库的卡，供 cards_owned_min / pack_settled 核验。
func insertSettledCard(t *testing.T, h *Handler, playerID string) {
	t.Helper()
	_, err := h.store.DB.Exec(
		`INSERT INTO user_cards (id, player_id, pack_id, card_def_id, poi_id, obtained_at, source, is_new, settled)
		 VALUES ('uc-test-1', ?, 'pack-test-1', 'card-n-01', 'poi-sanfang', 1, 'pack', 0, 1)`,
		playerID)
	if err != nil {
		t.Fatalf("insert card: %v", err)
	}
}
