package api

import (
	"errors"
	"net/http"
	"strings"
	"sync"
	"time"
	"unicode/utf8"

	authpkg "fzd/internal/auth"
	"fzd/internal/store"
)

type loginAttemptLimiter struct {
	mu       sync.Mutex
	minuteAt time.Time
	hourAt   time.Time
	minute   map[string]int
	hour     map[string]int
}

func newLoginAttemptLimiter() *loginAttemptLimiter {
	now := time.Now()
	return &loginAttemptLimiter{
		minuteAt: now,
		hourAt:   now,
		minute:   map[string]int{},
		hour:     map[string]int{},
	}
}

// allow returns false when the key exceeds 5/min or 10/hour.
func (l *loginAttemptLimiter) allow(key string) bool {
	l.mu.Lock()
	defer l.mu.Unlock()
	now := time.Now()
	if now.Sub(l.minuteAt) >= time.Minute {
		l.minuteAt = now
		l.minute = map[string]int{}
	}
	if now.Sub(l.hourAt) >= time.Hour {
		l.hourAt = now
		l.hour = map[string]int{}
	}
	l.minute[key]++
	l.hour[key]++
	return l.minute[key] <= 5 && l.hour[key] <= 10
}

func (h *Handler) setSessionCookie(w http.ResponseWriter, r *http.Request, playerID string) (string, error) {
	if c, err := r.Cookie("fz_session"); err == nil && c.Value != "" {
		_ = h.store.DeleteSession(r.Context(), authpkg.HashToken(c.Value))
	}
	tok, err := h.store.CreateSession(r.Context(), playerID)
	if err != nil {
		return "", err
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
	return tok, nil
}

func (h *Handler) accountView(r *http.Request, p *store.Player) map[string]any {
	authenticated := false
	username := ""
	createdAt := p.CreatedAt
	if a, err := h.store.AccountByPlayer(r.Context(), p.ID); err == nil {
		authenticated = true
		username = a.Username
		createdAt = a.CreatedAt
	}
	displayName := strings.TrimSpace(p.DisplayName)
	if displayName == "" {
		displayName = username
	}
	return map[string]any{
		"authenticated":  authenticated,
		"playerId":       p.ID,
		"username":       username,
		"displayName":    displayName,
		"avatar":         p.Avatar,
		"recoverySecret": p.RecoveryToken,
		"createdAt":      time.Unix(createdAt, 0).UTC().Format(time.RFC3339),
	}
}

var avatarIDs = map[string]bool{
	"bee": true, "bird": true, "butterfly": true, "crab": true,
	"frog": true, "mouse": true, "snail": true, "turtle": true,
}

// updateProfile changes the player-facing display name and avatar. Avatars
// are a fixed catalog; there is no upload path.
func (h *Handler) updateProfile(w http.ResponseWriter, r *http.Request) {
	p, ok := h.playerFromRequest(r)
	if !ok {
		writeError(w, http.StatusUnauthorized, "unauthorized", "需要登录")
		return
	}
	if _, err := h.store.AccountByPlayer(r.Context(), p.ID); err != nil {
		writeError(w, http.StatusUnauthorized, "login_required", "请先登录主程序账号")
		return
	}
	var body struct {
		DisplayName string `json:"displayName"`
		Avatar      string `json:"avatar"`
	}
	if err := decodeJSON(r, &body); err != nil {
		writeError(w, http.StatusBadRequest, "bad_request", "参数不完整")
		return
	}
	name := strings.TrimSpace(body.DisplayName)
	if n := utf8.RuneCountInString(name); n < 1 || n > 16 {
		writeError(w, http.StatusBadRequest, "bad_name", "昵称需要 1–16 个字符")
		return
	}
	for _, ch := range name {
		if ch < 32 || ch == 127 {
			writeError(w, http.StatusBadRequest, "bad_name", "昵称包含不可用字符")
			return
		}
	}
	avatar := strings.TrimSpace(body.Avatar)
	if avatar == "" || !avatarIDs[avatar] {
		writeError(w, http.StatusBadRequest, "bad_avatar", "请选择一个默认伙伴头像")
		return
	}
	if err := h.store.UpdateProfile(r.Context(), p.ID, name, avatar); err != nil {
		writeError(w, http.StatusInternalServerError, "profile_failed", "保存资料失败")
		return
	}
	p.DisplayName = name
	p.Avatar = avatar
	writeJSON(w, http.StatusOK, h.accountView(r, p))
}

func (h *Handler) account(w http.ResponseWriter, r *http.Request) {
	p, ok := h.playerFromRequest(r)
	if !ok {
		writeError(w, http.StatusUnauthorized, "unauthorized", "需要登录")
		return
	}
	writeJSON(w, http.StatusOK, h.accountView(r, p))
}

func (h *Handler) register(w http.ResponseWriter, r *http.Request) {
	p, ok := h.playerFromRequest(r)
	if !ok {
		writeError(w, http.StatusUnauthorized, "unauthorized", "需要登录")
		return
	}
	var body struct {
		Username string `json:"username"`
		Password string `json:"password"`
	}
	if err := decodeJSON(r, &body); err != nil {
		writeError(w, http.StatusBadRequest, "bad_request", "请输入用户名和密码")
		return
	}
	username := strings.TrimSpace(body.Username)
	if err := authpkg.ValidateCredentials(username, body.Password); err != nil {
		writeError(w, http.StatusBadRequest, "bad_credentials", err.Error())
		return
	}
	hash, err := authpkg.HashPassword(body.Password)
	if err != nil {
		writeError(w, http.StatusInternalServerError, "hash_failed", "注册失败，请稍后再试")
		return
	}
	if _, err := h.store.CreateAccount(r.Context(), p.ID, username, hash); err != nil {
		if errors.Is(err, store.ErrAccountExists) {
			writeError(w, http.StatusConflict, "username_taken", "该用户名已被使用")
			return
		}
		writeError(w, http.StatusInternalServerError, "account_failed", "注册失败，请稍后再试")
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{
		"account":   h.accountView(r, p),
		"csrfToken": h.csrfFor(p.ID),
	})
}

func (h *Handler) login(w http.ResponseWriter, r *http.Request) {
	var body struct {
		Username string `json:"username"`
		Password string `json:"password"`
	}
	if err := decodeJSON(r, &body); err != nil {
		writeError(w, http.StatusBadRequest, "bad_request", "请输入用户名和密码")
		return
	}
	username := authpkg.NormalizeUsername(body.Username)
	if !h.loginAttempts.allow(clientIP(r) + "|" + username) {
		writeError(w, http.StatusTooManyRequests, "rate_limited", "尝试次数过多，请稍后再试")
		return
	}
	a, err := h.store.AccountByUsername(r.Context(), username)
	if err != nil || !authpkg.VerifyPassword(body.Password, a.PasswordHash) {
		writeError(w, http.StatusUnauthorized, "invalid_credentials", "用户名或密码不正确")
		return
	}
	p, err := h.store.GetPlayer(r.Context(), a.PlayerID)
	if err != nil {
		writeError(w, http.StatusInternalServerError, "account_failed", "登录失败，请稍后再试")
		return
	}
	if _, err := h.setSessionCookie(w, r, p.ID); err != nil {
		writeError(w, http.StatusInternalServerError, "session_failed", "登录失败，请稍后再试")
		return
	}
	h.store.RecordBehaviorEvent(r.Context(), p.ID, "login", "玩家账号登录", map[string]string{"username": a.Username}, clientIP(r))
	writeJSON(w, http.StatusOK, map[string]any{
		"account":   h.accountView(r, p),
		"csrfToken": h.csrfFor(p.ID),
	})
}

func (h *Handler) logout(w http.ResponseWriter, r *http.Request) {
	if c, err := r.Cookie("fz_session"); err == nil && c.Value != "" {
		_ = h.store.DeleteSession(r.Context(), authpkg.HashToken(c.Value))
	}
	http.SetCookie(w, &http.Cookie{
		Name:     "fz_session",
		Value:    "",
		Path:     "/",
		HttpOnly: true,
		SameSite: http.SameSiteLaxMode,
		Secure:   isSecureRequest(r),
		MaxAge:   -1,
	})
	p, ok := h.playerFromRequest(r)
	if !ok {
		writeJSON(w, http.StatusOK, map[string]any{"ok": true})
		return
	}
	h.store.RecordBehaviorEvent(r.Context(), p.ID, "logout", "玩家登出", nil, clientIP(r))
	writeJSON(w, http.StatusOK, map[string]any{"ok": true, "playerId": p.ID})
}

func (h *Handler) changePassword(w http.ResponseWriter, r *http.Request) {
	p, ok := h.playerFromRequest(r)
	if !ok {
		writeError(w, http.StatusUnauthorized, "unauthorized", "需要登录")
		return
	}
	a, err := h.store.AccountByPlayer(r.Context(), p.ID)
	if err != nil {
		writeError(w, http.StatusBadRequest, "not_registered", "当前会话尚未绑定账号")
		return
	}
	var body struct {
		CurrentPassword string `json:"currentPassword"`
		NewPassword     string `json:"newPassword"`
	}
	if err := decodeJSON(r, &body); err != nil {
		writeError(w, http.StatusBadRequest, "bad_request", "参数不完整")
		return
	}
	if !authpkg.VerifyPassword(body.CurrentPassword, a.PasswordHash) {
		writeError(w, http.StatusUnauthorized, "invalid_credentials", "当前密码不正确")
		return
	}
	if err := authpkg.ValidateCredentials(a.Username, body.NewPassword); err != nil {
		writeError(w, http.StatusBadRequest, "bad_credentials", err.Error())
		return
	}
	hash, err := authpkg.HashPassword(body.NewPassword)
	if err != nil {
		writeError(w, http.StatusInternalServerError, "hash_failed", "修改失败，请稍后再试")
		return
	}
	if err := h.store.UpdatePassword(r.Context(), p.ID, hash); err != nil {
		writeError(w, http.StatusInternalServerError, "account_failed", "修改失败，请稍后再试")
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"ok": true})
}
