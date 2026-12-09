package api

import (
	"context"
	"crypto/subtle"
	"encoding/json"
	"io/fs"
	"net/http"
	"os"
	"path/filepath"
	"strings"
	"time"

	"adminserver/internal/edgeclient"
	"adminserver/internal/security"
	"adminserver/internal/store"
)

type Handler struct {
	store          *store.Store
	edge           *edgeclient.Client
	webDir         string
	ipAllowlistRaw string
}

func New(st *store.Store, edge *edgeclient.Client, webDir, ipAllowlist string) *Handler {
	if webDir != "" {
		if _, err := os.Stat(filepath.Join(webDir, "index.html")); err != nil {
			webDir = ""
		}
	}
	return &Handler{
		store:          st,
		edge:           edge,
		webDir:         webDir,
		ipAllowlistRaw: ipAllowlist,
	}
}

type ctxKey int

const (
	ctxAdminKey ctxKey = iota
	ctxSessionKey
)

func (h *Handler) Routes() http.Handler {
	mux := http.NewServeMux()

	mux.HandleFunc("GET /healthz", func(w http.ResponseWriter, r *http.Request) {
		writeJSON(w, http.StatusOK, map[string]any{"ok": true})
	})

	// Auth (no session required for login/totp)
	mux.HandleFunc("POST /api/auth/login", h.login)
	mux.HandleFunc("POST /api/auth/totp/verify", h.verifyTOTP)
	mux.HandleFunc("POST /api/auth/logout", h.withAuth("", true, h.logout))
	mux.HandleFunc("GET /api/auth/me", h.withAuth("", false, h.me))

	// Security & RBAC (super_admin)
	mux.HandleFunc("GET /api/security/roles", h.withAuth("security:manage", false, h.listRoles))
	mux.HandleFunc("GET /api/security/admins", h.withAuth("security:manage", false, h.listAdmins))
	mux.HandleFunc("POST /api/security/admins", h.withAuth("security:manage", true, h.createAdmin))
	mux.HandleFunc("PATCH /api/security/admins/{id}", h.withAuth("security:manage", true, h.updateAdmin))
	mux.HandleFunc("POST /api/security/admins/{id}/reset-totp", h.withAuth("security:manage", true, h.resetAdminTOTP))
	mux.HandleFunc("GET /api/security/policy", h.withAuth("security:manage", false, h.securityPolicy))

	// Module 1: BI & System Metrics
	mux.HandleFunc("GET /api/bi/overview", h.withAuth("bi:read", false, h.biOverview))
	mux.HandleFunc("GET /api/bi/metrics", h.withAuth("bi:read", false, h.biMetrics))

	// Module 2: Players & Timeline
	mux.HandleFunc("GET /api/players", h.withAuth("player:read", false, h.searchPlayers))
	mux.HandleFunc("GET /api/players/{id}", h.withAuth("player:read", false, h.playerDetail))
	mux.HandleFunc("POST /api/players/{id}/assets", h.withAuth("player:write", true, h.adjustPlayerAssets))
	mux.HandleFunc("POST /api/players/{id}/status", h.withAuth("player:sanction", true, h.updatePlayerStatus))
	mux.HandleFunc("GET /api/players/{id}/timeline", h.withAuth("player:read", false, h.playerTimeline))

	// Module 3: LiveOps & Odds Hotfix
	mux.HandleFunc("GET /api/liveops/odds", h.withAuth("liveops:read", false, h.getOdds))
	mux.HandleFunc("POST /api/liveops/odds/publish", h.withAuth("liveops:write", true, h.publishOdds))
	mux.HandleFunc("POST /api/liveops/odds/reset", h.withAuth("liveops:write", true, h.resetOdds))
	mux.HandleFunc("GET /api/liveops/{key}", h.withAuth("liveops:read", false, h.getLiveOps))
	mux.HandleFunc("POST /api/liveops/{key}/publish", h.withAuth("liveops:write", true, h.publishLiveOps))
	mux.HandleFunc("GET /api/liveops/{key}/history", h.withAuth("liveops:read", false, h.liveOpsHistory))
	mux.HandleFunc("POST /api/liveops/{key}/rollback/{releaseId}", h.withAuth("liveops:write", true, h.rollbackLiveOps))

	// Module 4: Mail Campaigns
	mux.HandleFunc("POST /api/mails/preview", h.withAuth("mail:send", true, h.previewMail))
	mux.HandleFunc("POST /api/mails/send", h.withAuth("mail:send", true, h.sendMail))
	mux.HandleFunc("GET /api/mails/campaigns", h.withAuth("mail:read", false, h.listMailCampaigns))
	mux.HandleFunc("POST /api/mails/campaigns/{id}/cancel", h.withAuth("mail:send", true, h.cancelMailCampaign))

	// Module 5: Social Monitoring & Content Risk
	mux.HandleFunc("GET /api/social/stream", h.withAuth("social:read", false, h.socialStream))
	mux.HandleFunc("GET /api/social/messages", h.withAuth("social:read", false, h.socialMessages))
	mux.HandleFunc("GET /api/social/words", h.withAuth("social:read", false, h.listWords))
	mux.HandleFunc("POST /api/social/words", h.withAuth("social:moderate", true, h.upsertWord))
	mux.HandleFunc("DELETE /api/social/words/{id}", h.withAuth("social:moderate", true, h.deleteWord))
	mux.HandleFunc("POST /api/social/sanction", h.withAuth("social:moderate", true, h.socialSanction))
	mux.HandleFunc("GET /api/social/relations", h.withAuth("social:read", false, h.socialRelations))

	// Module 6: Realms, Roll & Merge
	mux.HandleFunc("GET /api/realms", h.withAuth("realm:read", false, h.listRealms))
	mux.HandleFunc("POST /api/realms", h.withAuth("realm:write", true, h.upsertRealm))
	mux.HandleFunc("GET /api/realms/roll-policy", h.withAuth("realm:read", false, h.getRollPolicy))
	mux.HandleFunc("PUT /api/realms/roll-policy", h.withAuth("realm:write", true, h.updateRollPolicy))
	mux.HandleFunc("POST /api/realms/merge/check", h.withAuth("realm:merge", true, h.mergeCheck))
	mux.HandleFunc("POST /api/realms/merge/execute", h.withAuth("realm:merge", true, h.mergeExecute))
	mux.HandleFunc("GET /api/realms/merge/jobs", h.withAuth("realm:read", false, h.listMergeJobs))

	// Module 7: Logs & Visual DB Tool
	mux.HandleFunc("GET /api/logs/audit", h.withAuth("logs:read", false, h.listAuditLogs))
	mux.HandleFunc("GET /api/logs/server", h.withAuth("logs:read", false, h.listServerLogs))
	mux.HandleFunc("GET /api/db/tables", h.withAuth("db:query", false, h.dbTables))
	mux.HandleFunc("POST /api/db/query", h.withAuth("db:query", true, h.dbQuery))
	mux.HandleFunc("POST /api/db/row/update", h.withAuth("db:edit", true, h.dbRowUpdate))

	// Static SPA fallback
	mux.Handle("/", h.spaHandler())

	return security.IPAllowlistMiddleware(
		h.ipAllowlistRaw,
		security.SecurityHeadersMiddleware(mux),
	)
}

func (h *Handler) withAuth(perm string, requireCSRF bool, next http.HandlerFunc) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		c, err := r.Cookie("fz_admin_session")
		if err != nil || c.Value == "" {
			writeError(w, http.StatusUnauthorized, "unauthorized", "请先登录管理后台")
			return
		}
		sess, admin, err := h.store.GetSessionAndUser(r.Context(), c.Value)
		if err != nil {
			writeError(w, http.StatusUnauthorized, "unauthorized", "会话已失效，请重新登录")
			return
		}
		if requireCSRF {
			got := r.Header.Get("X-Admin-CSRF")
			if subtle.ConstantTimeCompare([]byte(got), []byte(sess.CSRFToken)) != 1 {
				writeError(w, http.StatusForbidden, "csrf_invalid", "CSRF 校验失败，请刷新重试")
				return
			}
		}
		if perm != "" && !security.HasPermission(admin.Permissions, perm) {
			writeError(w, http.StatusForbidden, "forbidden", "当前角色无此操作权限: "+perm)
			return
		}
		ctx := context.WithValue(r.Context(), ctxAdminKey, admin)
		ctx = context.WithValue(ctx, ctxSessionKey, sess)
		next(w, r.WithContext(ctx))
	}
}

func currentAdmin(r *http.Request) *store.AdminUser {
	u, _ := r.Context().Value(ctxAdminKey).(*store.AdminUser)
	return u
}

func (h *Handler) spaHandler() http.Handler {
	if h.webDir == "" {
		return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
			w.Header().Set("Content-Type", "text/html; charset=utf-8")
			_, _ = w.Write([]byte(`<!doctype html><html><body><h3>FZ Poket Admin Portal</h3><p>admin-web/dist not built yet.</p></body></html>`))
		})
	}
	sub, err := fs.Sub(os.DirFS(h.webDir), ".")
	if err != nil {
		return http.NotFoundHandler()
	}
	fileServer := http.FileServer(http.FS(sub))
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if strings.HasPrefix(r.URL.Path, "/api/") {
			writeError(w, http.StatusNotFound, "not_found", "API route not found")
			return
		}
		clean := strings.TrimPrefix(filepath.Clean(r.URL.Path), string(filepath.Separator))
		if clean == "." || clean == "" {
			http.ServeFile(w, r, filepath.Join(h.webDir, "index.html"))
			return
		}
		target := filepath.Join(h.webDir, clean)
		if info, err := os.Stat(target); err == nil && !info.IsDir() {
			fileServer.ServeHTTP(w, r)
			return
		}
		http.ServeFile(w, r, filepath.Join(h.webDir, "index.html"))
	})
}

// StartScheduler runs periodic checks for due mail campaigns and auto-roll realm thresholds.
func (h *Handler) StartScheduler(ctx context.Context) {
	ticker := time.NewTicker(15 * time.Second)
	defer ticker.Stop()
	for {
		select {
		case <-ctx.Done():
			return
		case <-ticker.C:
			h.processDueCampaigns(ctx)
			h.checkAutoRoll(ctx)
		}
	}
}

func (h *Handler) processDueCampaigns(ctx context.Context) {
	campaigns, err := h.store.DueScheduledCampaigns(ctx, time.Now().Unix())
	if err != nil {
		return
	}
	for _, c := range campaigns {
		var spec struct {
			RealmID    string   `json:"realmId"`
			ActiveOnly bool     `json:"activeOnly"`
			UIDs       []string `json:"uids"`
		}
		var atts []any
		_ = json.Unmarshal([]byte(c.TargetSpecJSON), &spec)
		_ = json.Unmarshal([]byte(c.AttachmentsJSON), &atts)
		var out struct {
			RecipientCount int64 `json:"recipientCount"`
		}
		_, _, err := h.edge.DoJSON(ctx, http.MethodPost, "/internal/admin/mails/deliver", map[string]any{
			"campaignId":  c.ID,
			"title":       c.Title,
			"body":        c.Body,
			"targetMode":  c.TargetMode,
			"realmId":     spec.RealmID,
			"activeOnly":  spec.ActiveOnly,
			"uids":        spec.UIDs,
			"attachments": atts,
			"expireAt":    c.ExpireAt,
		}, &out)
		if err != nil {
			_ = h.store.UpdateMailCampaignStatus(ctx, c.ID, "failed", 0)
		} else {
			_ = h.store.UpdateMailCampaignStatus(ctx, c.ID, "sent", out.RecipientCount)
		}
	}
}

func (h *Handler) checkAutoRoll(ctx context.Context) {
	policy, err := h.store.GetRollPolicy(ctx)
	if err != nil || !policy.Enabled || policy.AutoOpenThreshold <= 0 {
		return
	}
	var res struct {
		Realms []struct {
			ID          string `json:"id"`
			Name        string `json:"name"`
			PlayerCount int64  `json:"playerCount"`
			OpenedAt    int64  `json:"openedAt"`
		} `json:"realms"`
	}
	if _, _, err := h.edge.DoJSON(ctx, http.MethodGet, "/internal/admin/realms", nil, &res); err != nil || len(res.Realms) == 0 {
		return
	}
	latest := res.Realms[len(res.Realms)-1]
	if latest.PlayerCount >= policy.AutoOpenThreshold {
		nextNum := len(res.Realms) + 1
		nextID := "s" + itoa(nextNum)
		nextName := policy.NextRealmPrefix + itoa(nextNum) + "服"
		_, _, err := h.edge.DoJSON(ctx, http.MethodPost, "/internal/admin/realms", map[string]any{
			"id":            nextID,
			"name":          nextName,
			"status":        "new",
			"isRecommended": true,
			"trafficWeight": 100,
		}, nil)
		if err == nil {
			h.store.WriteAuditLog(ctx, store.AuditLog{
				AdminID:       "system-autoroll",
				AdminUsername: "auto-roll-scheduler",
				RoleID:        "system",
				IP:            "127.0.0.1",
				Module:        "realm",
				Action:        "realm.autoroll.open",
				RiskLevel:     "medium",
				TargetType:    "realm",
				TargetID:      nextID,
				ImpactSummary: "最新服创角达阈值，自动开启新服并切换推荐服",
			})
		}
	}
}

func decodeJSON(r *http.Request, v any) error {
	return json.NewDecoder(r.Body).Decode(v)
}

func writeJSON(w http.ResponseWriter, status int, v any) {
	w.Header().Set("Content-Type", "application/json; charset=utf-8")
	w.WriteHeader(status)
	_ = json.NewEncoder(w).Encode(v)
}

func writeError(w http.ResponseWriter, status int, code, msg string) {
	writeJSON(w, status, map[string]string{"code": code, "message": msg})
}

func mustJSON(v any) string {
	b, _ := json.Marshal(v)
	return string(b)
}

func itoa(n int) string {
	if n == 0 {
		return "0"
	}
	neg := n < 0
	if neg {
		n = -n
	}
	var b [12]byte
	i := len(b)
	for n > 0 {
		i--
		b[i] = byte('0' + n%10)
		n /= 10
	}
	if neg {
		i--
		b[i] = '-'
	}
	return string(b[i:])
}
