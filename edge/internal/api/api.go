package api

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"net/http"
	"net/url"
	"os"
	"path/filepath"
	"strings"
	"time"

	"fzd/internal/engineclient"
	"fzd/internal/store"
)

// Handler holds shared dependencies.
type Handler struct {
	store         *store.Store
	engine        *engineclient.Client
	webDir        string
	czWeb         string
	publicOrigin  string
	tileUpstream  string
	tileClient    *http.Client
	tileCache     *tileCache
	loginAttempts *loginAttemptLimiter
}

func New(s *store.Store, webDir, engineURL, publicOrigin string) (*Handler, error) {
	if _, err := os.Stat(webDir); errors.Is(err, os.ErrNotExist) {
		// Fall back to embedded placeholder SPA shell so the server still boots.
		webDir = ""
	}
	czWeb := strings.TrimSpace(os.Getenv("CZ_WEB"))
	if czWeb == "" {
		czWeb = "caizong/dist"
	}
	if abs, err := filepath.Abs(czWeb); err == nil {
		czWeb = abs
	}
	if _, err := os.Stat(filepath.Join(czWeb, "index.html")); err != nil {
		czWeb = ""
	}
	tileUpstream := os.Getenv("FZ_TILE_UPSTREAM")
	if tileUpstream == "" {
		tileUpstream = defaultTileUpstream
	}
	return &Handler{
		store:         s,
		engine:        engineclient.New(engineURL),
		webDir:        webDir,
		czWeb:         czWeb,
		publicOrigin:  strings.TrimRight(publicOrigin, "/"),
		tileUpstream:  tileUpstream,
		tileClient:    &http.Client{Timeout: 10 * time.Second},
		tileCache:     newTileCache(512),
		loginAttempts: newLoginAttemptLimiter(),
	}, nil
}

func (h *Handler) Routes() http.Handler {
	mux := http.NewServeMux()

	mux.HandleFunc("GET /healthz", h.health)
	mux.HandleFunc("GET /readyz", h.ready)
	mux.HandleFunc("POST /api/v1/session", h.createSession)
	mux.HandleFunc("POST /api/v1/session/recover", h.recoverSession)
	mux.HandleFunc("POST /api/v1/auth/register", h.withCSRF(h.register))
	mux.HandleFunc("POST /api/v1/auth/login", h.withCSRF(h.login))
	mux.HandleFunc("POST /api/v1/auth/logout", h.withCSRF(h.logout))
	mux.HandleFunc("POST /api/v1/auth/password", h.withCSRF(h.changePassword))
	mux.HandleFunc("GET /api/v1/account", h.withAuth(h.account))
	mux.HandleFunc("GET /api/v1/bootstrap", h.bootstrap)
	mux.HandleFunc("GET /api/v1/pois", h.withAuth(h.listPois))
	mux.HandleFunc("POST /api/v1/checkins", h.withCSRF(h.withAuth(h.startCheckin)))
	mux.HandleFunc("POST /api/v1/checkins/{id}/complete", h.withCSRF(h.withAuth(h.completeCheckin)))
	mux.HandleFunc("POST /api/v1/packs/{id}/open", h.withCSRF(h.withAuth(h.openPack)))
	mux.HandleFunc("POST /api/v1/packs/{id}/settle", h.withCSRF(h.withAuth(h.settlePack)))
	mux.HandleFunc("POST /api/v1/cards/{id}/dust", h.withCSRF(h.withAuth(h.dustCard)))
	mux.HandleFunc("POST /api/v1/exchange", h.withCSRF(h.withAuth(h.exchangePack)))
	mux.HandleFunc("GET /api/v1/shop", h.withAuth(h.shopIndex))
	mux.HandleFunc("POST /api/v1/shop/purchase", h.withCSRF(h.withAuth(h.purchaseShopItem)))
	mux.HandleFunc("GET /api/v1/collection", h.withAuth(h.collection))
	mux.HandleFunc("GET /api/v1/records", h.withAuth(h.records))
	mux.HandleFunc("GET /api/v1/odds", h.odds)
	mux.HandleFunc("GET /api/v1/leaderboard", h.leaderboard)
	// 主程序「养成」与菜总出门联动：配置 / 只读状态 / 入账同步 / 同源反向代理。
	mux.HandleFunc("GET /api/v1/growth/config", h.growthConfig)
	mux.HandleFunc("GET /api/v1/growth/status", h.withAuth(h.growthStatus))
	mux.HandleFunc("POST /api/v1/growth/sync", h.withCSRF(h.withAuth(h.growthSync)))
	// 菜总出门作为主程序的附属模块，由 edge 直接托管静态页与 API。
	mux.HandleFunc("GET /caizong", func(w http.ResponseWriter, r *http.Request) {
		http.Redirect(w, r, "/caizong/", http.StatusPermanentRedirect)
	})
	caizong := h.caizongModule()
	for _, method := range []string{"GET", "HEAD", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"} {
		mux.Handle(method+" /caizong/", caizong)
	}
	mux.HandleFunc("GET /tiles/{z}/{x}/{y}", h.tile)
	mux.HandleFunc("GET /s/{id}", h.sharePage)

	// rate limits: writes 20/min, API reads 300/min; static assets are exempt
	return securityHeaders(h.static(withRecoverer(rateLimit(
		writeAware(mux), 300))))
}

func (h *Handler) health(w http.ResponseWriter, r *http.Request) {
	writeJSON(w, http.StatusOK, map[string]string{"status": "ok"})
}

func (h *Handler) ready(w http.ResponseWriter, r *http.Request) {
	ctx, cancel := context.WithTimeout(r.Context(), 2*time.Second)
	defer cancel()
	if err := h.store.DB.PingContext(ctx); err != nil {
		writeError(w, http.StatusServiceUnavailable, "db_unavailable", err.Error())
		return
	}
	if err := h.engine.Health(); err != nil {
		writeError(w, http.StatusServiceUnavailable, "engine_unavailable", err.Error())
		return
	}
	writeJSON(w, http.StatusOK, map[string]string{"status": "ready"})
}

func (h *Handler) createSession(w http.ResponseWriter, r *http.Request) {
	p, err := h.store.CreatePlayer(r.Context())
	if err != nil {
		writeError(w, http.StatusInternalServerError, "create_player_failed", err.Error())
		return
	}
	tok, err := h.store.CreateSession(r.Context(), p.ID)
	if err != nil {
		writeError(w, http.StatusInternalServerError, "create_session_failed", err.Error())
		return
	}
	http.SetCookie(w, &http.Cookie{
		Name:     "fz_session",
		Value:    tok,
		Path:     "/",
		HttpOnly: true,
		SameSite: http.SameSiteLaxMode,
		Secure:   isSecureRequest(r),
		MaxAge:   7 * 24 * 3600,
	})
	writeJSON(w, http.StatusOK, map[string]any{
		"playerId":       p.ID,
		"recoverySecret": p.RecoveryToken,
		"mode":           "real",
	})
}

func (h *Handler) recoverSession(w http.ResponseWriter, r *http.Request) {
	var body struct {
		Secret string `json:"secret"`
	}
	if err := decodeJSON(r, &body); err != nil {
		writeError(w, http.StatusBadRequest, "bad_request", err.Error())
		return
	}
	id, secret, ok := parseRecovery(body.Secret)
	if !ok {
		writeError(w, http.StatusBadRequest, "bad_recovery", "格式不正确")
		return
	}
	p, err := h.store.RecoverPlayer(r.Context(), body.Secret)
	if err != nil {
		writeError(w, http.StatusNotFound, "not_found", "恢复码无效")
		return
	}
	_ = id
	_ = secret
	tok, err := h.store.CreateSession(r.Context(), p.ID)
	if err != nil {
		writeError(w, http.StatusInternalServerError, "create_session_failed", err.Error())
		return
	}
	http.SetCookie(w, &http.Cookie{
		Name:     "fz_session",
		Value:    tok,
		Path:     "/",
		HttpOnly: true,
		SameSite: http.SameSiteLaxMode,
		Secure:   isSecureRequest(r),
		MaxAge:   7 * 24 * 3600,
	})
	writeJSON(w, http.StatusOK, map[string]any{
		"playerId":       p.ID,
		"recoverySecret": p.RecoveryToken,
		"mode":           "real",
	})
}

func (h *Handler) bootstrap(w http.ResponseWriter, r *http.Request) {
	// implemented in handlers.go (returns CSRF token)
	h.bootstrapImpl(w, r)
}

func (h *Handler) listPois(w http.ResponseWriter, r *http.Request) {
	loadContent()
	pois := make([]map[string]any, 0, len(poisByID))
	for _, p := range poisByID {
		pois = append(pois, map[string]any{
			"id":          p.ID,
			"name":        p.Name,
			"level":       p.Level,
			"lat":         p.Lat,
			"lng":         p.Lng,
			"radius_m":    p.RadiusM,
			"stay_sec":    p.StaySec,
			"daily_limit": p.DailyLimit,
			"pack_type":   p.PackType,
			"theme":       p.Theme,
			"needs_scan":  p.NeedsScan,
			"volume_id":   p.VolumeID,
			"address":     p.Address,
		})
	}
	writeJSON(w, http.StatusOK, map[string]any{"pois": pois})
}

func (h *Handler) static(next http.Handler) http.Handler {
	if h.webDir == "" {
		return next
	}
	fs := http.FileServer(http.Dir(h.webDir))
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if strings.HasPrefix(r.URL.Path, "/api/") ||
			strings.HasPrefix(r.URL.Path, "/tiles/") ||
			strings.HasPrefix(r.URL.Path, "/internal/") ||
			isCaizongPath(r.URL.Path) ||
			r.URL.Path == "/healthz" ||
			r.URL.Path == "/readyz" ||
			strings.HasPrefix(r.URL.Path, "/s/") {
			next.ServeHTTP(w, r)
			return
		}
		// SPA fallback: unknown non-asset paths get index.html
		p := filepath.Join(h.webDir, filepath.Clean(r.URL.Path))
		if _, err := os.Stat(p); err != nil {
			r2 := r.Clone(r.Context())
			r2.URL.Path = "/"
			fs.ServeHTTP(w, r2)
			return
		}
		fs.ServeHTTP(w, r)
	})
}

func securityHeaders(next http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		h := w.Header()
		h.Set("X-Content-Type-Options", "nosniff")
		frameAncestors := "frame-ancestors 'none'"
		if isCaizongPath(r.URL.Path) {
			// 养成页需要在同源 iframe 中加载菜总出门；其余页面继续禁止被嵌入。
			h.Set("X-Frame-Options", "SAMEORIGIN")
			frameAncestors = "frame-ancestors 'self'"
		} else {
			h.Set("X-Frame-Options", "DENY")
		}
		h.Set("Referrer-Policy", "strict-origin-when-cross-origin")
		h.Set("Permissions-Policy", "geolocation=(self), camera=(self), microphone=(), payment=()")
		h.Set("Content-Security-Policy",
			"default-src 'self'; script-src 'self' 'wasm-unsafe-eval'; "+
				"worker-src 'self' blob:; style-src 'self' 'unsafe-inline'; "+
				"font-src 'self'; "+
				"img-src 'self' data: blob: https://tile.openstreetmap.org; "+
				"connect-src 'self' blob: https://tile.openstreetmap.org; media-src 'self' blob:; "+
				"object-src 'none'; base-uri 'self'; "+frameAncestors+"; form-action 'self'")
		next.ServeHTTP(w, r)
	})
}

type recoverer struct{}

func withRecoverer(next http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		defer func() {
			if rec := recover(); rec != nil {
				writeError(w, http.StatusInternalServerError, "panic", fmt.Sprint(rec))
			}
		}()
		next.ServeHTTP(w, r)
	})
}

func (h *Handler) playerFromRequest(r *http.Request) (*store.Player, bool) {
	c, err := r.Cookie("fz_session")
	if err != nil || c.Value == "" {
		return nil, false
	}
	p, err := h.store.PlayerFromSession(r.Context(), c.Value)
	if err != nil {
		return nil, false
	}
	return p, true
}

func (h *Handler) withAuth(next http.HandlerFunc) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		if _, ok := h.playerFromRequest(r); !ok {
			writeError(w, http.StatusUnauthorized, "unauthorized", "会话已过期，请重新进入")
			return
		}
		next(w, r)
	}
}

func isSecureRequest(r *http.Request) bool {
	if r.TLS != nil {
		return true
	}
	return r.Header.Get("X-Forwarded-Proto") == "https"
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

func parseRecovery(s string) (string, string, bool) {
	id, secret, ok := parseRecoveryParts(s)
	return id, secret, ok
}

func parseRecoveryParts(s string) (string, string, bool) {
	parts := strings.SplitN(s, ".", 2)
	if len(parts) != 2 || len(parts[0]) != 32 || len(parts[1]) != 32 {
		return "", "", false
	}
	return parts[0], parts[1], true
}

func init() {
	_ = url.Parse
	_ = time.Now
}
