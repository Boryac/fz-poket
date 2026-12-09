package api

import (
	"errors"
	"fmt"
	"net/http"
	"strings"
	"time"

	"adminserver/internal/security"
	"adminserver/internal/store"

	"golang.org/x/crypto/bcrypt"
)

func (h *Handler) login(w http.ResponseWriter, r *http.Request) {
	var req struct {
		Username string `json:"username"`
		Password string `json:"password"`
	}
	if err := decodeJSON(r, &req); err != nil {
		writeError(w, http.StatusBadRequest, "bad_json", "请求格式错误")
		return
	}
	ip := security.ClientIP(r)
	u, err := h.store.GetAdminByUsername(r.Context(), strings.TrimSpace(req.Username))
	if err != nil {
		writeError(w, http.StatusUnauthorized, "invalid_credentials", "账号或密码错误")
		return
	}
	now := time.Now().Unix()
	if u.Status != "active" {
		writeError(w, http.StatusForbidden, "account_disabled", "管理员账号已被停用")
		return
	}
	if u.LockedUntil > now {
		remain := (u.LockedUntil - now + 59) / 60
		writeError(w, http.StatusTooManyRequests, "account_locked", fmt.Sprintf("连续失败次数过多，请在 %d 分钟后重试", remain))
		return
	}
	if bcrypt.CompareHashAndPassword([]byte(u.PasswordHash), []byte(req.Password)) != nil {
		failed, lockedUntil, _ := h.store.RecordLoginFailure(r.Context(), u.ID)
		h.store.WriteAuditLog(r.Context(), store.AuditLog{
			AdminID: u.ID, AdminUsername: u.Username, RoleID: u.RoleID, IP: ip,
			Module: "auth", Action: "auth.login.failed", RiskLevel: "medium",
			ImpactSummary: fmt.Sprintf("密码错误（第 %d 次）", failed), Status: "failed",
		})
		if lockedUntil > now {
			writeError(w, http.StatusTooManyRequests, "account_locked", "连续失败 5 次，账号已锁定 15 分钟")
			return
		}
		writeError(w, http.StatusUnauthorized, "invalid_credentials", fmt.Sprintf("账号或密码错误（剩余尝试 %d 次）", 5-failed))
		return
	}

	var pendingPlain, pendingEnc, otpauthURL string
	needsSetup := !u.TOTPEnabled || u.TOTPSecretEnc == ""
	if needsSetup {
		pendingPlain, err = security.GenerateTOTPSecret()
		if err != nil {
			writeError(w, http.StatusInternalServerError, "totp_error", "生成 TOTP 密钥失败")
			return
		}
		pendingEnc, err = security.EncryptSecret(pendingPlain)
		if err != nil {
			writeError(w, http.StatusInternalServerError, "totp_error", "加密 TOTP 密钥失败")
			return
		}
		otpauthURL = security.BuildOTPAuthURI("FZ Poket GM", u.Username, pendingPlain)
	}

	ticket, err := h.store.CreateMFATicket(r.Context(), u.ID, pendingEnc)
	if err != nil {
		writeError(w, http.StatusInternalServerError, "mfa_error", "创建 MFA 凭证失败")
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{
		"mfaRequired": true,
		"mfaTicket":   ticket,
		"totpSetup":   needsSetup,
		"otpauthUrl":  otpauthURL,
		"secret":      pendingPlain,
	})
}

func (h *Handler) verifyTOTP(w http.ResponseWriter, r *http.Request) {
	var req struct {
		MFATicket string `json:"mfaTicket"`
		Code      string `json:"code"`
	}
	if err := decodeJSON(r, &req); err != nil {
		writeError(w, http.StatusBadRequest, "bad_json", "请求格式错误")
		return
	}
	adminID, pendingEnc, err := h.store.ConsumeMFATicket(r.Context(), req.MFATicket)
	if err != nil {
		writeError(w, http.StatusUnauthorized, "ticket_invalid", "MFA 验证凭证无效或已过期，请重新登录")
		return
	}
	u, err := h.store.GetAdminByID(r.Context(), adminID)
	if err != nil {
		writeError(w, http.StatusUnauthorized, "unauthorized", "管理员不存在")
		return
	}

	ip := security.ClientIP(r)
	encSecret := u.TOTPSecretEnc
	isSetup := false
	if pendingEnc != "" {
		encSecret = pendingEnc
		isSetup = true
	}
	plainSecret, err := security.DecryptSecret(encSecret)
	if err != nil || !security.VerifyTOTPCode(plainSecret, req.Code, time.Now()) {
		_, _, _ = h.store.RecordLoginFailure(r.Context(), u.ID)
		writeError(w, http.StatusUnauthorized, "invalid_totp", "动态验证码错误，请核对身份验证器时间")
		return
	}

	if isSetup {
		if err := h.store.EnableAdminTOTP(r.Context(), u.ID, pendingEnc); err != nil {
			writeError(w, http.StatusInternalServerError, "totp_save_failed", "保存 TOTP 失败")
			return
		}
	}
	h.store.DeleteMFATicket(r.Context(), req.MFATicket)
	_ = h.store.ResetLoginFailures(r.Context(), u.ID, ip)

	rawTok, csrf, err := h.store.CreateSession(r.Context(), u.ID, ip, r.UserAgent())
	if err != nil {
		writeError(w, http.StatusInternalServerError, "session_error", "创建会话失败")
		return
	}

	isSecure := r.TLS != nil || r.Header.Get("X-Forwarded-Proto") == "https"
	http.SetCookie(w, &http.Cookie{
		Name:     "fz_admin_session",
		Value:    rawTok,
		Path:     "/",
		HttpOnly: true,
		SameSite: http.SameSiteStrictMode,
		Secure:   isSecure,
		MaxAge:   8 * 3600,
	})

	h.store.WriteAuditLog(r.Context(), store.AuditLog{
		AdminID: u.ID, AdminUsername: u.Username, RoleID: u.RoleID, IP: ip,
		Module: "auth", Action: "auth.login.success", RiskLevel: "low",
		ImpactSummary: "MFA 登录成功",
	})

	u.TOTPEnabled = true
	writeJSON(w, http.StatusOK, map[string]any{
		"admin":     u,
		"csrfToken": csrf,
	})
}

func (h *Handler) logout(w http.ResponseWriter, r *http.Request) {
	if c, err := r.Cookie("fz_admin_session"); err == nil && c.Value != "" {
		h.store.DeleteSession(r.Context(), c.Value)
	}
	http.SetCookie(w, &http.Cookie{
		Name:     "fz_admin_session",
		Value:    "",
		Path:     "/",
		HttpOnly: true,
		SameSite: http.SameSiteStrictMode,
		MaxAge:   -1,
	})
	writeJSON(w, http.StatusOK, map[string]any{"ok": true})
}

func (h *Handler) me(w http.ResponseWriter, r *http.Request) {
	sess, _ := r.Context().Value(ctxSessionKey).(*store.AdminSession)
	writeJSON(w, http.StatusOK, map[string]any{
		"admin":     currentAdmin(r),
		"csrfToken": sess.CSRFToken,
	})
}

func (h *Handler) listRoles(w http.ResponseWriter, r *http.Request) {
	roles, err := h.store.ListRoles(r.Context())
	if err != nil {
		writeError(w, http.StatusInternalServerError, "db_error", err.Error())
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"roles": roles})
}

func (h *Handler) listAdmins(w http.ResponseWriter, r *http.Request) {
	admins, err := h.store.ListAdmins(r.Context())
	if err != nil {
		writeError(w, http.StatusInternalServerError, "db_error", err.Error())
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"admins": admins})
}

func (h *Handler) createAdmin(w http.ResponseWriter, r *http.Request) {
	var req struct {
		Username    string `json:"username"`
		DisplayName string `json:"displayName"`
		Password    string `json:"password"`
		RoleID      string `json:"roleId"`
	}
	if err := decodeJSON(r, &req); err != nil {
		writeError(w, http.StatusBadRequest, "bad_json", err.Error())
		return
	}
	if strings.TrimSpace(req.Username) == "" || len(req.Password) < 8 {
		writeError(w, http.StatusBadRequest, "invalid_input", "用户名不能为空且密码不少于 8 位")
		return
	}
	u, err := h.store.CreateAdminUser(r.Context(), req.Username, req.DisplayName, req.Password, req.RoleID)
	if err != nil {
		writeError(w, http.StatusBadRequest, "create_failed", err.Error())
		return
	}
	actor := currentAdmin(r)
	h.store.WriteAuditLog(r.Context(), store.AuditLog{
		AdminID: actor.ID, AdminUsername: actor.Username, RoleID: actor.RoleID, IP: security.ClientIP(r),
		Module: "auth", Action: "security.admin.create", RiskLevel: "high",
		TargetType: "admin_user", TargetID: u.ID, ImpactSummary: "新增管理员账号 " + u.Username + " (" + u.RoleID + ")",
		AfterJSON: mustJSON(u),
	})
	writeJSON(w, http.StatusOK, u)
}

func (h *Handler) updateAdmin(w http.ResponseWriter, r *http.Request) {
	id := r.PathValue("id")
	before, err := h.store.GetAdminByID(r.Context(), id)
	if errors.Is(err, store.ErrNotFound) {
		writeError(w, http.StatusNotFound, "not_found", "管理员不存在")
		return
	}
	var req struct {
		RoleID string `json:"roleId"`
		Status string `json:"status"`
	}
	if err := decodeJSON(r, &req); err != nil {
		writeError(w, http.StatusBadRequest, "bad_json", err.Error())
		return
	}
	if req.RoleID == "" {
		req.RoleID = before.RoleID
	}
	if req.Status == "" {
		req.Status = before.Status
	}
	after, err := h.store.UpdateAdminUser(r.Context(), id, req.RoleID, req.Status)
	if err != nil {
		writeError(w, http.StatusInternalServerError, "update_failed", err.Error())
		return
	}
	actor := currentAdmin(r)
	h.store.WriteAuditLog(r.Context(), store.AuditLog{
		AdminID: actor.ID, AdminUsername: actor.Username, RoleID: actor.RoleID, IP: security.ClientIP(r),
		Module: "auth", Action: "security.admin.update", RiskLevel: "high",
		TargetType: "admin_user", TargetID: id, ImpactSummary: "修改管理员角色/状态",
		BeforeJSON: mustJSON(before), AfterJSON: mustJSON(after),
	})
	writeJSON(w, http.StatusOK, after)
}

func (h *Handler) resetAdminTOTP(w http.ResponseWriter, r *http.Request) {
	id := r.PathValue("id")
	if err := h.store.ResetAdminTOTP(r.Context(), id); err != nil {
		writeError(w, http.StatusInternalServerError, "reset_failed", err.Error())
		return
	}
	actor := currentAdmin(r)
	h.store.WriteAuditLog(r.Context(), store.AuditLog{
		AdminID: actor.ID, AdminUsername: actor.Username, RoleID: actor.RoleID, IP: security.ClientIP(r),
		Module: "auth", Action: "security.admin.reset_totp", RiskLevel: "high",
		TargetType: "admin_user", TargetID: id, ImpactSummary: "重置管理员 TOTP 绑定",
	})
	writeJSON(w, http.StatusOK, map[string]any{"ok": true})
}

func (h *Handler) securityPolicy(w http.ResponseWriter, r *http.Request) {
	writeJSON(w, http.StatusOK, map[string]any{
		"publicRegistration": false,
		"mfaRequired":        true,
		"mfaMode":            "TOTP (RFC 6238)",
		"lockoutThreshold":   5,
		"lockoutMinutes":     15,
		"ipAllowlistActive":  strings.TrimSpace(h.ipAllowlistRaw) != "",
		"ipAllowlist":        h.ipAllowlistRaw,
	})
}
