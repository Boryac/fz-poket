package api

import (
	"crypto/subtle"
	"encoding/json"
	"errors"
	"fmt"
	"net/http"
	"os"
	"runtime"
	"sort"
	"strconv"
	"strings"
	"sync"
	"time"

	"fzd/internal/engineclient"
	"fzd/internal/store"
)

type ServerLogEntry struct {
	Timestamp int64  `json:"timestamp"`
	Level     string `json:"level"`
	Method    string `json:"method"`
	Path      string `json:"path"`
	Status    int    `json:"status"`
	LatencyMs int64  `json:"latencyMs"`
	Message   string `json:"message"`
}

type runtimeMetrics struct {
	mu          sync.Mutex
	startedAt   int64
	totalReqs   int64
	errorReqs   int64
	latenciesMs [500]int64
	latIdx      int
	latCount    int
	logs        [500]ServerLogEntry
	logIdx      int
	logCount    int
}

func newRuntimeMetrics() *runtimeMetrics {
	return &runtimeMetrics{startedAt: time.Now().Unix()}
}

func (m *runtimeMetrics) record(method, path string, status int, dur time.Duration, msg string) {
	m.mu.Lock()
	defer m.mu.Unlock()
	ms := dur.Milliseconds()
	m.totalReqs++
	if status >= 500 {
		m.errorReqs++
	}
	m.latenciesMs[m.latIdx] = ms
	m.latIdx = (m.latIdx + 1) % len(m.latenciesMs)
	if m.latCount < len(m.latenciesMs) {
		m.latCount++
	}
	level := "info"
	if status >= 500 {
		level = "error"
	} else if status >= 400 {
		level = "warn"
	}
	m.logs[m.logIdx] = ServerLogEntry{
		Timestamp: time.Now().Unix(),
		Level:     level,
		Method:    method,
		Path:      path,
		Status:    status,
		LatencyMs: ms,
		Message:   msg,
	}
	m.logIdx = (m.logIdx + 1) % len(m.logs)
	if m.logCount < len(m.logs) {
		m.logCount++
	}
}

func (m *runtimeMetrics) snapshot() map[string]any {
	m.mu.Lock()
	defer m.mu.Unlock()
	samples := make([]int64, m.latCount)
	copy(samples, m.latenciesMs[:m.latCount])
	sort.Slice(samples, func(i, j int) bool { return samples[i] < samples[j] })
	var p50, p95 int64
	if len(samples) > 0 {
		p50 = samples[len(samples)*50/100]
		idx95 := len(samples) * 95 / 100
		if idx95 >= len(samples) {
			idx95 = len(samples) - 1
		}
		p95 = samples[idx95]
	}
	var mem runtime.MemStats
	runtime.ReadMemStats(&mem)
	return map[string]any{
		"uptimeSec":    time.Now().Unix() - m.startedAt,
		"totalReqs":    m.totalReqs,
		"errorReqs":    m.errorReqs,
		"p50Ms":        p50,
		"p95Ms":        p95,
		"goroutines":   runtime.NumGoroutine(),
		"heapAllocMB":  float64(mem.HeapAlloc) / (1024 * 1024),
		"sysMemMB":     float64(mem.Sys) / (1024 * 1024),
		"numGC":        mem.NumGC,
		"sampledCount": m.latCount,
	}
}

func (m *runtimeMetrics) recentLogs(level, q string, limit int) []ServerLogEntry {
	m.mu.Lock()
	defer m.mu.Unlock()
	if limit <= 0 || limit > 500 {
		limit = 100
	}
	out := make([]ServerLogEntry, 0, limit)
	for i := 0; i < m.logCount; i++ {
		idx := (m.logIdx - 1 - i + len(m.logs)) % len(m.logs)
		entry := m.logs[idx]
		if level != "" && entry.Level != level {
			continue
		}
		if q != "" && !strings.Contains(strings.ToLower(entry.Path+" "+entry.Message), strings.ToLower(q)) {
			continue
		}
		out = append(out, entry)
		if len(out) >= limit {
			break
		}
	}
	return out
}

type socialHub struct {
	mu      sync.Mutex
	clients map[chan store.ChatMessage]struct{}
}

func newSocialHub() *socialHub {
	return &socialHub{clients: map[chan store.ChatMessage]struct{}{}}
}

func (sh *socialHub) subscribe() chan store.ChatMessage {
	ch := make(chan store.ChatMessage, 32)
	sh.mu.Lock()
	sh.clients[ch] = struct{}{}
	sh.mu.Unlock()
	return ch
}

func (sh *socialHub) unsubscribe(ch chan store.ChatMessage) {
	sh.mu.Lock()
	delete(sh.clients, ch)
	close(ch)
	sh.mu.Unlock()
}

func (sh *socialHub) publish(msg store.ChatMessage) {
	sh.mu.Lock()
	defer sh.mu.Unlock()
	for ch := range sh.clients {
		select {
		case ch <- msg:
		default:
		}
	}
}

type statusCaptureWriter struct {
	http.ResponseWriter
	status int
}

func (w *statusCaptureWriter) WriteHeader(code int) {
	w.status = code
	w.ResponseWriter.WriteHeader(code)
}

func (w *statusCaptureWriter) Flush() {
	if f, ok := w.ResponseWriter.(http.Flusher); ok {
		f.Flush()
	}
}

func (h *Handler) metricsMiddleware(next http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		start := time.Now()
		cw := &statusCaptureWriter{ResponseWriter: w, status: http.StatusOK}
		next.ServeHTTP(cw, r)
		if h.metrics != nil {
			h.metrics.record(r.Method, r.URL.Path, cw.status, time.Since(start), "")
		}
	})
}

// --- Player-facing Mail / LiveOps / Chat Endpoints ---

func (h *Handler) listMyMails(w http.ResponseWriter, r *http.Request) {
	p, _ := h.playerFromRequest(r)
	mails, err := h.store.ListPlayerMails(r.Context(), p.ID)
	if err != nil {
		writeError(w, http.StatusInternalServerError, "db_error", "读取邮件失败")
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"mails": mails})
}

func (h *Handler) claimMyMail(w http.ResponseWriter, r *http.Request) {
	p, _ := h.playerFromRequest(r)
	id := r.PathValue("id")
	if id == "" {
		writeError(w, http.StatusBadRequest, "bad_request", "缺少邮件 ID")
		return
	}
	err := h.store.ClaimPlayerMail(r.Context(), p.ID, id)
	if errors.Is(err, store.ErrNotFound) {
		writeError(w, http.StatusNotFound, "not_found", "邮件不存在")
		return
	}
	if err != nil {
		writeError(w, http.StatusBadRequest, "claim_failed", err.Error())
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"ok": true})
}

func (h *Handler) publicLiveOps(w http.ResponseWriter, r *http.Request) {
	res := map[string]any{}
	for _, key := range []string{"announcements", "events", "shop"} {
		if cfg, err := h.store.GetLiveOpsConfig(r.Context(), key); err == nil {
			var parsed any
			_ = json.Unmarshal([]byte(cfg.PayloadJSON), &parsed)
			res[key] = map[string]any{"version": cfg.Version, "data": parsed, "updatedAt": cfg.UpdatedAt}
		}
	}
	writeJSON(w, http.StatusOK, res)
}

func (h *Handler) sendChat(w http.ResponseWriter, r *http.Request) {
	p, _ := h.playerFromRequest(r)
	if info, err := h.store.GetPlayerStatusInfo(r.Context(), p.ID); err == nil {
		now := time.Now().Unix()
		if info.MutedUntil == -1 || info.MutedUntil > now {
			writeError(w, http.StatusForbidden, "muted", "账号处于禁言状态")
			return
		}
	}
	var req struct {
		Channel  string `json:"channel"`
		TargetID string `json:"targetId"`
		Content  string `json:"content"`
	}
	if err := decodeJSON(r, &req); err != nil || strings.TrimSpace(req.Content) == "" {
		writeError(w, http.StatusBadRequest, "bad_request", "消息内容不能为空")
		return
	}
	if req.Channel != "world" && req.Channel != "guild" && req.Channel != "whisper" {
		req.Channel = "world"
	}
	name := strings.TrimSpace(p.DisplayName)
	if name == "" {
		name = p.ID[:8]
	}
	msg, err := h.store.InsertChatMessage(r.Context(), req.Channel, p.ID, name, req.TargetID, strings.TrimSpace(req.Content))
	if err != nil {
		writeError(w, http.StatusInternalServerError, "db_error", "发送失败")
		return
	}
	if h.socialHub != nil {
		h.socialHub.publish(*msg)
	}
	h.store.RecordBehaviorEvent(r.Context(), p.ID, "chat", fmt.Sprintf("[%s] %s", req.Channel, msg.Content), msg, clientIP(r))
	if msg.Blocked {
		writeError(w, http.StatusBadRequest, "content_blocked", "消息包含违禁词已被拦截")
		return
	}
	writeJSON(w, http.StatusOK, msg)
}

func (h *Handler) recentChat(w http.ResponseWriter, r *http.Request) {
	msgs, err := h.store.ListRecentChatMessages(r.Context(), 50, false)
	if err != nil {
		writeError(w, http.StatusInternalServerError, "db_error", "读取失败")
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"messages": msgs})
}

// --- Private Internal Admin HTTP Handler (port :8081 only) ---

func InternalSecret() string {
	if s := strings.TrimSpace(os.Getenv("FZ_INTERNAL_SECRET")); s != "" {
		return s
	}
	return "fz-internal-dev-secret"
}

func (h *Handler) InternalAdminRoutes(secret string) http.Handler {
	mux := http.NewServeMux()
	mux.HandleFunc("GET /internal/admin/metrics", h.internalMetrics)
	mux.HandleFunc("GET /internal/admin/bi", h.internalBI)
	mux.HandleFunc("GET /internal/admin/players", h.internalSearchPlayers)
	mux.HandleFunc("GET /internal/admin/players/{id}", h.internalPlayerDetail)
	mux.HandleFunc("POST /internal/admin/players/{id}/assets", h.internalAdjustAssets)
	mux.HandleFunc("POST /internal/admin/players/{id}/status", h.internalUpdatePlayerStatus)
	mux.HandleFunc("GET /internal/admin/players/{id}/timeline", h.internalPlayerTimeline)

	mux.HandleFunc("GET /internal/admin/liveops/odds/engine", h.internalGetEngineOdds)
	mux.HandleFunc("POST /internal/admin/liveops/odds/override", h.internalOverrideEngineOdds)
	mux.HandleFunc("POST /internal/admin/liveops/odds/reset", h.internalResetEngineOdds)
	mux.HandleFunc("GET /internal/admin/liveops/{key}", h.internalGetLiveOps)
	mux.HandleFunc("PUT /internal/admin/liveops/{key}", h.internalPutLiveOps)

	mux.HandleFunc("POST /internal/admin/mails/deliver", h.internalDeliverMails)

	mux.HandleFunc("GET /internal/admin/social/stream", h.internalSocialStream)
	mux.HandleFunc("GET /internal/admin/social/messages", h.internalSocialMessages)
	mux.HandleFunc("GET /internal/admin/social/words", h.internalListWords)
	mux.HandleFunc("POST /internal/admin/social/words", h.internalUpsertWord)
	mux.HandleFunc("DELETE /internal/admin/social/words/{id}", h.internalDeleteWord)
	mux.HandleFunc("GET /internal/admin/social/relations", h.internalSocialRelations)

	mux.HandleFunc("GET /internal/admin/realms", h.internalListRealms)
	mux.HandleFunc("POST /internal/admin/realms", h.internalUpsertRealm)
	mux.HandleFunc("POST /internal/admin/realms/merge/check", h.internalMergeCheck)
	mux.HandleFunc("POST /internal/admin/realms/merge/execute", h.internalMergeExecute)

	mux.HandleFunc("GET /internal/admin/logs", h.internalServerLogs)
	mux.HandleFunc("GET /internal/admin/db/tables", h.internalDBTables)
	mux.HandleFunc("POST /internal/admin/db/query", h.internalDBQuery)
	mux.HandleFunc("POST /internal/admin/db/row/update", h.internalDBRowUpdate)

	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		got := r.Header.Get("X-Admin-Internal-Secret")
		if subtle.ConstantTimeCompare([]byte(got), []byte(secret)) != 1 {
			writeError(w, http.StatusUnauthorized, "unauthorized", "invalid internal secret")
			return
		}
		mux.ServeHTTP(w, r)
	})
}

func (h *Handler) internalMetrics(w http.ResponseWriter, r *http.Request) {
	snap := map[string]any{}
	if h.metrics != nil {
		snap = h.metrics.snapshot()
	}
	var dbSizeBytes int64
	if info, err := os.Stat(h.dbPath); err == nil {
		dbSizeBytes = info.Size()
	}
	var activeSessions int64
	_ = h.store.DB.QueryRowContext(r.Context(), `SELECT COUNT(1) FROM sessions WHERE expires_at > ?`, time.Now().Unix()).Scan(&activeSessions)
	var battleRooms int
	if h.battleHub != nil {
		h.battleHub.mu.Lock()
		battleRooms = len(h.battleHub.rooms)
		h.battleHub.mu.Unlock()
	}
	engineOK := h.engine.Health() == nil
	snap["dbSizeBytes"] = dbSizeBytes
	snap["activeSessions"] = activeSessions
	snap["battleRooms"] = battleRooms
	snap["engineHealthy"] = engineOK
	snap["dbHealthy"] = h.store.DB.PingContext(r.Context()) == nil
	writeJSON(w, http.StatusOK, snap)
}

func (h *Handler) internalBI(w http.ResponseWriter, r *http.Request) {
	days, _ := strconv.Atoi(r.URL.Query().Get("days"))
	bi, err := h.store.GetBIOverview(r.Context(), days)
	if err != nil {
		writeError(w, http.StatusInternalServerError, "bi_error", err.Error())
		return
	}
	writeJSON(w, http.StatusOK, bi)
}

func (h *Handler) internalSearchPlayers(w http.ResponseWriter, r *http.Request) {
	q := r.URL.Query().Get("q")
	realm := r.URL.Query().Get("realm")
	status := r.URL.Query().Get("status")
	page, _ := strconv.Atoi(r.URL.Query().Get("page"))
	pageSize, _ := strconv.Atoi(r.URL.Query().Get("pageSize"))
	list, total, err := h.store.SearchPlayers(r.Context(), q, realm, status, page, pageSize)
	if err != nil {
		writeError(w, http.StatusInternalServerError, "db_error", err.Error())
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"players": list, "total": total})
}

func (h *Handler) internalPlayerDetail(w http.ResponseWriter, r *http.Request) {
	detail, err := h.store.GetAdminPlayerDetail(r.Context(), r.PathValue("id"))
	if errors.Is(err, store.ErrNotFound) {
		writeError(w, http.StatusNotFound, "not_found", "player not found")
		return
	}
	if err != nil {
		writeError(w, http.StatusInternalServerError, "db_error", err.Error())
		return
	}
	writeJSON(w, http.StatusOK, detail)
}

func (h *Handler) internalAdjustAssets(w http.ResponseWriter, r *http.Request) {
	var req store.AssetAdjustRequest
	if err := decodeJSON(r, &req); err != nil {
		writeError(w, http.StatusBadRequest, "bad_json", err.Error())
		return
	}
	detail, err := h.store.AdjustPlayerAssets(r.Context(), r.PathValue("id"), req)
	if errors.Is(err, store.ErrNotFound) {
		writeError(w, http.StatusNotFound, "not_found", "player not found")
		return
	}
	if err != nil {
		writeError(w, http.StatusInternalServerError, "db_error", err.Error())
		return
	}
	writeJSON(w, http.StatusOK, detail)
}

func (h *Handler) internalUpdatePlayerStatus(w http.ResponseWriter, r *http.Request) {
	var req store.PlayerStatusUpdate
	if err := decodeJSON(r, &req); err != nil {
		writeError(w, http.StatusBadRequest, "bad_json", err.Error())
		return
	}
	info, err := h.store.UpdatePlayerStatus(r.Context(), r.PathValue("id"), req)
	if errors.Is(err, store.ErrNotFound) {
		writeError(w, http.StatusNotFound, "not_found", "player not found")
		return
	}
	if err != nil {
		writeError(w, http.StatusInternalServerError, "db_error", err.Error())
		return
	}
	writeJSON(w, http.StatusOK, info)
}

func (h *Handler) internalPlayerTimeline(w http.ResponseWriter, r *http.Request) {
	var types []string
	if raw := strings.TrimSpace(r.URL.Query().Get("types")); raw != "" {
		for _, t := range strings.Split(raw, ",") {
			if t = strings.TrimSpace(t); t != "" {
				types = append(types, t)
			}
		}
	}
	from, _ := strconv.ParseInt(r.URL.Query().Get("from"), 10, 64)
	to, _ := strconv.ParseInt(r.URL.Query().Get("to"), 10, 64)
	events, err := h.store.ListBehaviorEvents(r.Context(), r.PathValue("id"), types, from, to, 150)
	if err != nil {
		writeError(w, http.StatusInternalServerError, "db_error", err.Error())
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"events": events})
}

func (h *Handler) internalGetEngineOdds(w http.ResponseWriter, r *http.Request) {
	res, err := h.engine.GetOdds()
	if err != nil {
		writeError(w, http.StatusBadGateway, "engine_error", err.Error())
		return
	}
	writeJSON(w, http.StatusOK, res)
}

func (h *Handler) internalOverrideEngineOdds(w http.ResponseWriter, r *http.Request) {
	var payload engineclient.OddsOverridePayload
	if err := decodeJSON(r, &payload); err != nil {
		writeError(w, http.StatusBadRequest, "bad_json", err.Error())
		return
	}
	res, err := h.engine.OverrideOdds(payload)
	if err != nil {
		writeError(w, http.StatusBadRequest, "override_failed", err.Error())
		return
	}
	writeJSON(w, http.StatusOK, res)
}

func (h *Handler) internalResetEngineOdds(w http.ResponseWriter, r *http.Request) {
	res, err := h.engine.ResetOdds()
	if err != nil {
		writeError(w, http.StatusBadGateway, "engine_error", err.Error())
		return
	}
	writeJSON(w, http.StatusOK, res)
}

func (h *Handler) internalGetLiveOps(w http.ResponseWriter, r *http.Request) {
	cfg, err := h.store.GetLiveOpsConfig(r.Context(), r.PathValue("key"))
	if errors.Is(err, store.ErrNotFound) {
		writeJSON(w, http.StatusOK, map[string]any{"key": r.PathValue("key"), "version": "default", "payloadJson": "{}"})
		return
	}
	if err != nil {
		writeError(w, http.StatusInternalServerError, "db_error", err.Error())
		return
	}
	writeJSON(w, http.StatusOK, cfg)
}

func (h *Handler) internalPutLiveOps(w http.ResponseWriter, r *http.Request) {
	var req struct {
		Version     string `json:"version"`
		PayloadJSON string `json:"payloadJson"`
	}
	if err := decodeJSON(r, &req); err != nil {
		writeError(w, http.StatusBadRequest, "bad_json", err.Error())
		return
	}
	cfg, err := h.store.PutLiveOpsConfig(r.Context(), r.PathValue("key"), req.Version, req.PayloadJSON)
	if err != nil {
		writeError(w, http.StatusInternalServerError, "db_error", err.Error())
		return
	}
	writeJSON(w, http.StatusOK, cfg)
}

func (h *Handler) internalDeliverMails(w http.ResponseWriter, r *http.Request) {
	var req store.MailDeliverRequest
	if err := decodeJSON(r, &req); err != nil {
		writeError(w, http.StatusBadRequest, "bad_json", err.Error())
		return
	}
	cnt, err := h.store.DeliverMails(r.Context(), req)
	if err != nil {
		writeError(w, http.StatusBadRequest, "deliver_error", err.Error())
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"recipientCount": cnt})
}

func (h *Handler) internalSocialStream(w http.ResponseWriter, r *http.Request) {
	flusher, ok := w.(http.Flusher)
	if !ok {
		writeError(w, http.StatusInternalServerError, "sse_unsupported", "streaming unsupported")
		return
	}
	w.Header().Set("Content-Type", "text/event-stream")
	w.Header().Set("Cache-Control", "no-cache")
	w.Header().Set("Connection", "keep-alive")
	ch := h.socialHub.subscribe()
	defer h.socialHub.unsubscribe(ch)

	recent, _ := h.store.ListRecentChatMessages(r.Context(), 20, false)
	initB, _ := json.Marshal(recent)
	fmt.Fprintf(w, "event: snapshot\ndata: %s\n\n", initB)
	flusher.Flush()

	ticker := time.NewTicker(15 * time.Second)
	defer ticker.Stop()
	for {
		select {
		case <-r.Context().Done():
			return
		case msg := <-ch:
			b, _ := json.Marshal(msg)
			fmt.Fprintf(w, "event: message\ndata: %s\n\n", b)
			flusher.Flush()
		case <-ticker.C:
			fmt.Fprintf(w, ": ping\n\n")
			flusher.Flush()
		}
	}
}

func (h *Handler) internalSocialMessages(w http.ResponseWriter, r *http.Request) {
	flaggedOnly := r.URL.Query().Get("flagged") == "true"
	msgs, err := h.store.ListRecentChatMessages(r.Context(), 100, flaggedOnly)
	if err != nil {
		writeError(w, http.StatusInternalServerError, "db_error", err.Error())
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"messages": msgs})
}

func (h *Handler) internalListWords(w http.ResponseWriter, r *http.Request) {
	words, err := h.store.ListSensitiveWords(r.Context())
	if err != nil {
		writeError(w, http.StatusInternalServerError, "db_error", err.Error())
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"words": words})
}

func (h *Handler) internalUpsertWord(w http.ResponseWriter, r *http.Request) {
	var req struct {
		Pattern string `json:"pattern"`
		IsRegex bool   `json:"isRegex"`
		Action  string `json:"action"`
	}
	if err := decodeJSON(r, &req); err != nil {
		writeError(w, http.StatusBadRequest, "bad_json", err.Error())
		return
	}
	word, err := h.store.UpsertSensitiveWord(r.Context(), req.Pattern, req.IsRegex, req.Action)
	if err != nil {
		writeError(w, http.StatusBadRequest, "word_error", err.Error())
		return
	}
	writeJSON(w, http.StatusOK, word)
}

func (h *Handler) internalDeleteWord(w http.ResponseWriter, r *http.Request) {
	id, _ := strconv.ParseInt(r.PathValue("id"), 10, 64)
	if err := h.store.DeleteSensitiveWord(r.Context(), id); err != nil {
		writeError(w, http.StatusInternalServerError, "db_error", err.Error())
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"ok": true})
}

func (h *Handler) internalSocialRelations(w http.ResponseWriter, r *http.Request) {
	pid := r.URL.Query().Get("playerId")
	if pid == "" {
		writeError(w, http.StatusBadRequest, "bad_request", "playerId required")
		return
	}
	res, err := h.store.GetSocialRelations(r.Context(), pid)
	if err != nil {
		writeError(w, http.StatusInternalServerError, "db_error", err.Error())
		return
	}
	writeJSON(w, http.StatusOK, res)
}

func (h *Handler) internalListRealms(w http.ResponseWriter, r *http.Request) {
	realms, err := h.store.ListRealms(r.Context())
	if err != nil {
		writeError(w, http.StatusInternalServerError, "db_error", err.Error())
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"realms": realms})
}

func (h *Handler) internalUpsertRealm(w http.ResponseWriter, r *http.Request) {
	var realm store.ServerRealm
	if err := decodeJSON(r, &realm); err != nil {
		writeError(w, http.StatusBadRequest, "bad_json", err.Error())
		return
	}
	saved, err := h.store.UpsertRealm(r.Context(), realm)
	if err != nil {
		writeError(w, http.StatusInternalServerError, "db_error", err.Error())
		return
	}
	writeJSON(w, http.StatusOK, saved)
}

func (h *Handler) internalMergeCheck(w http.ResponseWriter, r *http.Request) {
	var req struct {
		SourceIDs []string `json:"sourceIds"`
		TargetID  string   `json:"targetId"`
	}
	if err := decodeJSON(r, &req); err != nil {
		writeError(w, http.StatusBadRequest, "bad_json", err.Error())
		return
	}
	conflicts, err := h.store.CheckRealmMergeConflicts(r.Context(), req.SourceIDs, req.TargetID)
	if err != nil {
		writeError(w, http.StatusInternalServerError, "db_error", err.Error())
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"conflicts": conflicts})
}

func (h *Handler) internalMergeExecute(w http.ResponseWriter, r *http.Request) {
	var req struct {
		SourceIDs []string `json:"sourceIds"`
		TargetID  string   `json:"targetId"`
	}
	if err := decodeJSON(r, &req); err != nil {
		writeError(w, http.StatusBadRequest, "bad_json", err.Error())
		return
	}
	moved, err := h.store.ExecuteRealmMerge(r.Context(), req.SourceIDs, req.TargetID)
	if err != nil {
		writeError(w, http.StatusInternalServerError, "db_error", err.Error())
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"movedPlayers": moved})
}

func (h *Handler) internalServerLogs(w http.ResponseWriter, r *http.Request) {
	level := r.URL.Query().Get("level")
	q := r.URL.Query().Get("q")
	logs := []ServerLogEntry{}
	if h.metrics != nil {
		logs = h.metrics.recentLogs(level, q, 200)
	}
	writeJSON(w, http.StatusOK, map[string]any{"logs": logs})
}

func (h *Handler) internalDBTables(w http.ResponseWriter, r *http.Request) {
	tables, err := h.store.ListDBTables(r.Context())
	if err != nil {
		writeError(w, http.StatusInternalServerError, "db_error", err.Error())
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"tables": tables})
}

func (h *Handler) internalDBQuery(w http.ResponseWriter, r *http.Request) {
	var req struct {
		SQL string `json:"sql"`
	}
	if err := decodeJSON(r, &req); err != nil {
		writeError(w, http.StatusBadRequest, "bad_json", err.Error())
		return
	}
	res, err := h.store.RunReadOnlyQuery(r.Context(), req.SQL)
	if err != nil {
		writeError(w, http.StatusBadRequest, "sql_rejected", err.Error())
		return
	}
	writeJSON(w, http.StatusOK, res)
}

func (h *Handler) internalDBRowUpdate(w http.ResponseWriter, r *http.Request) {
	var req struct {
		Table   string         `json:"table"`
		PKValue string         `json:"pkValue"`
		Updates map[string]any `json:"updates"`
	}
	if err := decodeJSON(r, &req); err != nil {
		writeError(w, http.StatusBadRequest, "bad_json", err.Error())
		return
	}
	before, after, err := h.store.SafeUpdateRow(r.Context(), req.Table, req.PKValue, req.Updates)
	if err != nil {
		writeError(w, http.StatusBadRequest, "update_rejected", err.Error())
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"before": before, "after": after})
}
