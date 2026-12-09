package api

import (
	"bytes"
	"encoding/csv"
	"encoding/json"
	"fmt"
	"io"
	"math"
	"net/http"
	"net/url"
	"strconv"
	"strings"
	"time"

	"adminserver/internal/security"
	"adminserver/internal/store"

	"github.com/google/uuid"
)

func requireConfirmPhrase(got, expected string, w http.ResponseWriter) bool {
	if strings.TrimSpace(got) != expected {
		writeError(w, http.StatusBadRequest, "confirm_required", "高危操作二次确认失败，请输入确认词: "+expected)
		return false
	}
	return true
}

func (h *Handler) proxyEdgeJSON(w http.ResponseWriter, r *http.Request, method, path string, body any) {
	status, raw, err := h.edge.DoJSON(r.Context(), method, path, body, nil)
	if err != nil {
		if status == 0 {
			writeError(w, http.StatusBadGateway, "edge_unreachable", err.Error())
			return
		}
		w.Header().Set("Content-Type", "application/json; charset=utf-8")
		w.WriteHeader(status)
		_, _ = w.Write(raw)
		return
	}
	w.Header().Set("Content-Type", "application/json; charset=utf-8")
	w.WriteHeader(http.StatusOK)
	_, _ = w.Write(raw)
}

// --- Module 1: BI & Metrics ---

func (h *Handler) biOverview(w http.ResponseWriter, r *http.Request) {
	days := r.URL.Query().Get("days")
	if days == "" {
		days = "7"
	}
	h.proxyEdgeJSON(w, r, http.MethodGet, "/internal/admin/bi?days="+url.QueryEscape(days), nil)
}

func (h *Handler) biMetrics(w http.ResponseWriter, r *http.Request) {
	h.proxyEdgeJSON(w, r, http.MethodGet, "/internal/admin/metrics", nil)
}

// --- Module 2: Players & Timeline ---

func (h *Handler) searchPlayers(w http.ResponseWriter, r *http.Request) {
	h.proxyEdgeJSON(w, r, http.MethodGet, "/internal/admin/players?"+r.URL.RawQuery, nil)
}

func (h *Handler) playerDetail(w http.ResponseWriter, r *http.Request) {
	id := r.PathValue("id")
	h.proxyEdgeJSON(w, r, http.MethodGet, "/internal/admin/players/"+url.PathEscape(id), nil)
}

func (h *Handler) adjustPlayerAssets(w http.ResponseWriter, r *http.Request) {
	id := r.PathValue("id")
	var req struct {
		DustDelta     int64  `json:"dustDelta"`
		DustPOI       string `json:"dustPoi"`
		FragmentDelta int64  `json:"fragmentDelta"`
		ItemID        string `json:"itemId"`
		ItemDelta     int64  `json:"itemDelta"`
		Reason        string `json:"reason"`
		DryRun        bool   `json:"dryRun"`
		ConfirmPhrase string `json:"confirmPhrase"`
	}
	if err := decodeJSON(r, &req); err != nil {
		writeError(w, http.StatusBadRequest, "bad_json", err.Error())
		return
	}
	var before any
	if _, _, err := h.edge.DoJSON(r.Context(), http.MethodGet, "/internal/admin/players/"+url.PathEscape(id), nil, &before); err != nil {
		writeError(w, http.StatusNotFound, "player_not_found", "玩家不存在")
		return
	}
	if req.DryRun {
		writeJSON(w, http.StatusOK, map[string]any{
			"dryRun":        true,
			"confirmPhrase": "CONFIRM-ASSET",
			"impactSummary": fmt.Sprintf("将调整玩家 %s 资产（尘 %+d / 碎片 %+d / 道具 %s %+d）", id, req.DustDelta, req.FragmentDelta, req.ItemID, req.ItemDelta),
			"before":        before,
			"proposed":      req,
		})
		return
	}
	if !requireConfirmPhrase(req.ConfirmPhrase, "CONFIRM-ASSET", w) {
		return
	}
	actor := currentAdmin(r)
	var after any
	status, raw, err := h.edge.DoJSON(r.Context(), http.MethodPost, "/internal/admin/players/"+url.PathEscape(id)+"/assets", map[string]any{
		"dustDelta": req.DustDelta, "dustPoi": req.DustPOI,
		"fragmentDelta": req.FragmentDelta, "itemId": req.ItemID, "itemDelta": req.ItemDelta,
		"reason": req.Reason, "adminActor": actor.Username,
	}, &after)
	if err != nil {
		writeError(w, maxStatus(status, 502), "adjust_failed", string(raw)+err.Error())
		return
	}
	h.store.WriteAuditLog(r.Context(), store.AuditLog{
		AdminID: actor.ID, AdminUsername: actor.Username, RoleID: actor.RoleID, IP: security.ClientIP(r),
		Module: "player", Action: "player.assets.adjust", RiskLevel: "high",
		TargetType: "player", TargetID: id, ImpactSummary: req.Reason,
		BeforeJSON: mustJSON(before), AfterJSON: mustJSON(after),
	})
	writeJSON(w, http.StatusOK, after)
}

func (h *Handler) updatePlayerStatus(w http.ResponseWriter, r *http.Request) {
	id := r.PathValue("id")
	var req struct {
		Role          *string `json:"role"`
		BannedUntil   *int64  `json:"bannedUntil"`
		BanReason     *string `json:"banReason"`
		MutedUntil    *int64  `json:"mutedUntil"`
		KickSession   bool    `json:"kickSession"`
		RealmID       *string `json:"realmId"`
		DryRun        bool    `json:"dryRun"`
		ConfirmPhrase string  `json:"confirmPhrase"`
	}
	if err := decodeJSON(r, &req); err != nil {
		writeError(w, http.StatusBadRequest, "bad_json", err.Error())
		return
	}
	var before any
	_, _, _ = h.edge.DoJSON(r.Context(), http.MethodGet, "/internal/admin/players/"+url.PathEscape(id), nil, &before)
	if req.DryRun {
		writeJSON(w, http.StatusOK, map[string]any{
			"dryRun":        true,
			"confirmPhrase": "CONFIRM-STATUS",
			"impactSummary": "变更玩家权限/封禁/禁言状态并强制踢下线",
			"before":        before,
			"proposed":      req,
		})
		return
	}
	if !requireConfirmPhrase(req.ConfirmPhrase, "CONFIRM-STATUS", w) {
		return
	}
	actor := currentAdmin(r)
	var after any
	status, raw, err := h.edge.DoJSON(r.Context(), http.MethodPost, "/internal/admin/players/"+url.PathEscape(id)+"/status", map[string]any{
		"role": req.Role, "bannedUntil": req.BannedUntil, "banReason": req.BanReason,
		"mutedUntil": req.MutedUntil, "kickSession": req.KickSession, "realmId": req.RealmID,
		"adminActor": actor.Username,
	}, &after)
	if err != nil {
		writeError(w, maxStatus(status, 502), "status_failed", string(raw)+err.Error())
		return
	}
	h.store.WriteAuditLog(r.Context(), store.AuditLog{
		AdminID: actor.ID, AdminUsername: actor.Username, RoleID: actor.RoleID, IP: security.ClientIP(r),
		Module: "player", Action: "player.status.update", RiskLevel: "high",
		TargetType: "player", TargetID: id, ImpactSummary: "修改玩家状态/权限/封禁",
		BeforeJSON: mustJSON(before), AfterJSON: mustJSON(after),
	})
	writeJSON(w, http.StatusOK, after)
}

func (h *Handler) playerTimeline(w http.ResponseWriter, r *http.Request) {
	id := r.PathValue("id")
	h.proxyEdgeJSON(w, r, http.MethodGet, "/internal/admin/players/"+url.PathEscape(id)+"/timeline?"+r.URL.RawQuery, nil)
}

// --- Module 3: LiveOps & Odds Hotfix ---

func (h *Handler) getOdds(w http.ResponseWriter, r *http.Request) {
	h.proxyEdgeJSON(w, r, http.MethodGet, "/internal/admin/liveops/odds/engine", nil)
}

func validateOddsMap(pack string, m map[string]float64) error {
	if len(m) == 0 {
		return fmt.Errorf("%s 权重不能为空", pack)
	}
	sum := 0.0
	for k, v := range m {
		if v < 0 || math.IsNaN(v) || math.IsInf(v, 0) {
			return fmt.Errorf("%s.%s 权重非法", pack, k)
		}
		if pack == "B" && (k == "SSR" || k == "UR") && v > 0 {
			return fmt.Errorf("B 级卡包不允许配置 %s", k)
		}
		if pack == "A" && k == "UR" && v > 0 {
			return fmt.Errorf("A 级卡包不允许配置 UR")
		}
		sum += v
	}
	if math.Abs(sum-1.0) > 1e-6 {
		return fmt.Errorf("%s 级卡包总概率必须为 1.0000（当前 %.6f）", pack, sum)
	}
	return nil
}

func (h *Handler) publishOdds(w http.ResponseWriter, r *http.Request) {
	var req struct {
		S             map[string]float64 `json:"S"`
		A             map[string]float64 `json:"A"`
		B             map[string]float64 `json:"B"`
		Summary       string             `json:"summary"`
		DryRun        bool               `json:"dryRun"`
		ConfirmPhrase string             `json:"confirmPhrase"`
	}
	if err := decodeJSON(r, &req); err != nil {
		writeError(w, http.StatusBadRequest, "bad_json", err.Error())
		return
	}
	for pack, m := range map[string]map[string]float64{"S": req.S, "A": req.A, "B": req.B} {
		if m != nil {
			if err := validateOddsMap(pack, m); err != nil {
				writeError(w, http.StatusBadRequest, "invalid_odds", err.Error())
				return
			}
		}
	}
	var before any
	_, _, _ = h.edge.DoJSON(r.Context(), http.MethodGet, "/internal/admin/liveops/odds/engine", nil, &before)
	if req.DryRun {
		writeJSON(w, http.StatusOK, map[string]any{
			"dryRun":        true,
			"confirmPhrase": "CONFIRM-HOTFIX",
			"impactSummary": "全服免停服热更新抽卡概率（即时生效于 Engine 内核）",
			"before":        before,
			"proposed":      req,
		})
		return
	}
	if !requireConfirmPhrase(req.ConfirmPhrase, "CONFIRM-HOTFIX", w) {
		return
	}

	version := time.Now().Format("20060102.150405")
	actor := currentAdmin(r)
	var after any
	status, raw, err := h.edge.DoJSON(r.Context(), http.MethodPost, "/internal/admin/liveops/odds/override", map[string]any{
		"S": req.S, "A": req.A, "B": req.B, "version": version,
	}, &after)
	if err != nil {
		writeError(w, maxStatus(status, 502), "hotfix_failed", string(raw)+err.Error())
		return
	}
	payloadJSON := mustJSON(map[string]any{"S": req.S, "A": req.A, "B": req.B})
	_, _, _ = h.edge.DoJSON(r.Context(), http.MethodPut, "/internal/admin/liveops/odds", map[string]any{
		"version": version, "payloadJson": payloadJSON,
	}, nil)
	rel, _ := h.store.SaveHotfixRelease(r.Context(), "odds", version, payloadJSON, req.Summary, actor.Username)

	h.store.WriteAuditLog(r.Context(), store.AuditLog{
		AdminID: actor.ID, AdminUsername: actor.Username, RoleID: actor.RoleID, IP: security.ClientIP(r),
		Module: "liveops", Action: "odds.hotfix.publish", RiskLevel: "critical",
		TargetType: "engine_odds", TargetID: version, ImpactSummary: "全服概率热更新: " + req.Summary,
		BeforeJSON: mustJSON(before), AfterJSON: mustJSON(after),
	})
	writeJSON(w, http.StatusOK, map[string]any{"engine": after, "release": rel})
}

func (h *Handler) resetOdds(w http.ResponseWriter, r *http.Request) {
	var req struct {
		ConfirmPhrase string `json:"confirmPhrase"`
	}
	_ = decodeJSON(r, &req)
	if !requireConfirmPhrase(req.ConfirmPhrase, "CONFIRM-HOTFIX", w) {
		return
	}
	var before, after any
	_, _, _ = h.edge.DoJSON(r.Context(), http.MethodGet, "/internal/admin/liveops/odds/engine", nil, &before)
	status, raw, err := h.edge.DoJSON(r.Context(), http.MethodPost, "/internal/admin/liveops/odds/reset", nil, &after)
	if err != nil {
		writeError(w, maxStatus(status, 502), "reset_failed", string(raw)+err.Error())
		return
	}
	actor := currentAdmin(r)
	h.store.WriteAuditLog(r.Context(), store.AuditLog{
		AdminID: actor.ID, AdminUsername: actor.Username, RoleID: actor.RoleID, IP: security.ClientIP(r),
		Module: "liveops", Action: "odds.hotfix.reset", RiskLevel: "critical",
		TargetType: "engine_odds", TargetID: "default", ImpactSummary: "一键重置抽卡概率为构建期默认值",
		BeforeJSON: mustJSON(before), AfterJSON: mustJSON(after),
	})
	writeJSON(w, http.StatusOK, after)
}

func (h *Handler) getLiveOps(w http.ResponseWriter, r *http.Request) {
	key := r.PathValue("key")
	h.proxyEdgeJSON(w, r, http.MethodGet, "/internal/admin/liveops/"+url.PathEscape(key), nil)
}

func (h *Handler) publishLiveOps(w http.ResponseWriter, r *http.Request) {
	key := r.PathValue("key")
	var req struct {
		Payload       any    `json:"payload"`
		Summary       string `json:"summary"`
		DryRun        bool   `json:"dryRun"`
		ConfirmPhrase string `json:"confirmPhrase"`
	}
	if err := decodeJSON(r, &req); err != nil {
		writeError(w, http.StatusBadRequest, "bad_json", err.Error())
		return
	}
	var before any
	_, _, _ = h.edge.DoJSON(r.Context(), http.MethodGet, "/internal/admin/liveops/"+url.PathEscape(key), nil, &before)
	if req.DryRun {
		writeJSON(w, http.StatusOK, map[string]any{
			"dryRun":        true,
			"confirmPhrase": "CONFIRM-LIVEOPS",
			"impactSummary": "推送全服配置热更新: " + key,
			"before":        before,
			"proposed":      req.Payload,
		})
		return
	}
	if !requireConfirmPhrase(req.ConfirmPhrase, "CONFIRM-LIVEOPS", w) {
		return
	}
	version := time.Now().Format("20060102.150405")
	payloadJSON := mustJSON(req.Payload)
	var after any
	status, raw, err := h.edge.DoJSON(r.Context(), http.MethodPut, "/internal/admin/liveops/"+url.PathEscape(key), map[string]any{
		"version": version, "payloadJson": payloadJSON,
	}, &after)
	if err != nil {
		writeError(w, maxStatus(status, 502), "liveops_failed", string(raw)+err.Error())
		return
	}
	actor := currentAdmin(r)
	rel, _ := h.store.SaveHotfixRelease(r.Context(), key, version, payloadJSON, req.Summary, actor.Username)
	h.store.WriteAuditLog(r.Context(), store.AuditLog{
		AdminID: actor.ID, AdminUsername: actor.Username, RoleID: actor.RoleID, IP: security.ClientIP(r),
		Module: "liveops", Action: "liveops.publish." + key, RiskLevel: "high",
		TargetType: "liveops", TargetID: key + "@" + version, ImpactSummary: req.Summary,
		BeforeJSON: mustJSON(before), AfterJSON: payloadJSON,
	})
	writeJSON(w, http.StatusOK, map[string]any{"config": after, "release": rel})
}

func (h *Handler) liveOpsHistory(w http.ResponseWriter, r *http.Request) {
	list, err := h.store.ListHotfixReleases(r.Context(), r.PathValue("key"))
	if err != nil {
		writeError(w, http.StatusInternalServerError, "db_error", err.Error())
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"releases": list})
}

func (h *Handler) rollbackLiveOps(w http.ResponseWriter, r *http.Request) {
	key := r.PathValue("key")
	relID, _ := strconv.ParseInt(r.PathValue("releaseId"), 10, 64)
	var req struct {
		ConfirmPhrase string `json:"confirmPhrase"`
	}
	_ = decodeJSON(r, &req)
	if !requireConfirmPhrase(req.ConfirmPhrase, "CONFIRM-ROLLBACK", w) {
		return
	}
	rel, err := h.store.GetHotfixRelease(r.Context(), relID)
	if err != nil || rel.ConfigKey != key {
		writeError(w, http.StatusNotFound, "not_found", "历史版本不存在")
		return
	}
	actor := currentAdmin(r)
	if key == "odds" {
		var parsed map[string]map[string]float64
		_ = json.Unmarshal([]byte(rel.PayloadJSON), &parsed)
		_, _, err = h.edge.DoJSON(r.Context(), http.MethodPost, "/internal/admin/liveops/odds/override", map[string]any{
			"S": parsed["S"], "A": parsed["A"], "B": parsed["B"], "version": rel.Version + "-rb",
		}, nil)
		if err != nil {
			writeError(w, http.StatusBadGateway, "rollback_failed", err.Error())
			return
		}
	}
	_, _, _ = h.edge.DoJSON(r.Context(), http.MethodPut, "/internal/admin/liveops/"+url.PathEscape(key), map[string]any{
		"version": rel.Version + "-rb", "payloadJson": rel.PayloadJSON,
	}, nil)
	saved, _ := h.store.SaveHotfixRelease(r.Context(), key, rel.Version+"-rb", rel.PayloadJSON, "回滚至 "+rel.Version, actor.Username)
	h.store.WriteAuditLog(r.Context(), store.AuditLog{
		AdminID: actor.ID, AdminUsername: actor.Username, RoleID: actor.RoleID, IP: security.ClientIP(r),
		Module: "liveops", Action: "liveops.rollback." + key, RiskLevel: "critical",
		TargetType: "liveops", TargetID: rel.Version, ImpactSummary: "一键回滚配表至历史版本 " + rel.Version,
		AfterJSON: rel.PayloadJSON,
	})
	writeJSON(w, http.StatusOK, map[string]any{"release": saved})
}

// --- Module 4: Mail Campaigns ---

func (h *Handler) previewMail(w http.ResponseWriter, r *http.Request) {
	var req map[string]any
	if err := decodeJSON(r, &req); err != nil {
		writeError(w, http.StatusBadRequest, "bad_json", err.Error())
		return
	}
	req["dryRun"] = true
	var out struct {
		RecipientCount int64 `json:"recipientCount"`
	}
	if _, raw, err := h.edge.DoJSON(r.Context(), http.MethodPost, "/internal/admin/mails/deliver", req, &out); err != nil {
		writeError(w, http.StatusBadRequest, "preview_failed", string(raw)+err.Error())
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{
		"recipientCount": out.RecipientCount,
		"confirmPhrase":  "CONFIRM-MAIL",
	})
}

func (h *Handler) sendMail(w http.ResponseWriter, r *http.Request) {
	var req struct {
		Title         string   `json:"title"`
		Body          string   `json:"body"`
		TargetMode    string   `json:"targetMode"`
		RealmID       string   `json:"realmId"`
		ActiveOnly    bool     `json:"activeOnly"`
		UIDs          []string `json:"uids"`
		Attachments   []any    `json:"attachments"`
		SendAt        int64    `json:"sendAt"`
		ExpireAt      int64    `json:"expireAt"`
		ConfirmPhrase string   `json:"confirmPhrase"`
	}
	if err := decodeJSON(r, &req); err != nil || strings.TrimSpace(req.Title) == "" {
		writeError(w, http.StatusBadRequest, "bad_request", "邮件标题不能为空")
		return
	}
	actor := currentAdmin(r)
	if req.TargetMode == "all" {
		if !security.HasPermission(actor.Permissions, "mail:broadcast") {
			writeError(w, http.StatusForbidden, "forbidden", "当前角色无全服群发权限")
			return
		}
		if !requireConfirmPhrase(req.ConfirmPhrase, "CONFIRM-MAIL", w) {
			return
		}
	}
	now := time.Now().Unix()
	if req.SendAt <= 0 {
		req.SendAt = now
	}
	if req.ExpireAt <= now {
		req.ExpireAt = now + 30*86400
	}
	cid := "mc-" + uuid.NewString()[:8]
	specJSON := mustJSON(map[string]any{"realmId": req.RealmID, "activeOnly": req.ActiveOnly, "uids": req.UIDs})
	attJSON := mustJSON(req.Attachments)
	camp, err := h.store.CreateMailCampaign(r.Context(), store.MailCampaign{
		ID: cid, Title: req.Title, Body: req.Body, TargetMode: req.TargetMode,
		TargetSpecJSON: specJSON, AttachmentsJSON: attJSON,
		SendAt: req.SendAt, ExpireAt: req.ExpireAt, Status: "scheduled", CreatedBy: actor.Username,
	})
	if err != nil {
		writeError(w, http.StatusInternalServerError, "db_error", err.Error())
		return
	}
	if req.SendAt <= now {
		var out struct {
			RecipientCount int64 `json:"recipientCount"`
		}
		_, raw, err := h.edge.DoJSON(r.Context(), http.MethodPost, "/internal/admin/mails/deliver", map[string]any{
			"campaignId": cid, "title": req.Title, "body": req.Body, "targetMode": req.TargetMode,
			"realmId": req.RealmID, "activeOnly": req.ActiveOnly, "uids": req.UIDs,
			"attachments": req.Attachments, "expireAt": req.ExpireAt,
		}, &out)
		if err != nil {
			_ = h.store.UpdateMailCampaignStatus(r.Context(), cid, "failed", 0)
			writeError(w, http.StatusBadGateway, "deliver_failed", string(raw)+err.Error())
			return
		}
		_ = h.store.UpdateMailCampaignStatus(r.Context(), cid, "sent", out.RecipientCount)
		camp.Status = "sent"
		camp.RecipientCount = out.RecipientCount
	}

	risk := "medium"
	if req.TargetMode == "all" {
		risk = "critical"
	}
	h.store.WriteAuditLog(r.Context(), store.AuditLog{
		AdminID: actor.ID, AdminUsername: actor.Username, RoleID: actor.RoleID, IP: security.ClientIP(r),
		Module: "mail", Action: "mail.campaign.create", RiskLevel: risk,
		TargetType: "mail_campaign", TargetID: cid,
		ImpactSummary: fmt.Sprintf("邮件[%s] 模式=%s 触达=%d", req.Title, req.TargetMode, camp.RecipientCount),
		AfterJSON:     mustJSON(camp),
	})
	writeJSON(w, http.StatusOK, camp)
}

func (h *Handler) listMailCampaigns(w http.ResponseWriter, r *http.Request) {
	list, err := h.store.ListMailCampaigns(r.Context())
	if err != nil {
		writeError(w, http.StatusInternalServerError, "db_error", err.Error())
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"campaigns": list})
}

func (h *Handler) cancelMailCampaign(w http.ResponseWriter, r *http.Request) {
	id := r.PathValue("id")
	if err := h.store.UpdateMailCampaignStatus(r.Context(), id, "cancelled", 0); err != nil {
		writeError(w, http.StatusInternalServerError, "db_error", err.Error())
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"ok": true})
}

// --- Module 5: Social Monitoring & Risk Control ---

func (h *Handler) socialStream(w http.ResponseWriter, r *http.Request) {
	resp, err := h.edge.StreamSSE(r.Context(), "/internal/admin/social/stream")
	if err != nil {
		writeError(w, http.StatusBadGateway, "sse_error", err.Error())
		return
	}
	defer resp.Body.Close()
	w.Header().Set("Content-Type", "text/event-stream")
	w.Header().Set("Cache-Control", "no-cache")
	w.Header().Set("Connection", "keep-alive")
	flusher, _ := w.(http.Flusher)
	buf := make([]byte, 4096)
	for {
		n, err := resp.Body.Read(buf)
		if n > 0 {
			_, _ = w.Write(buf[:n])
			if flusher != nil {
				flusher.Flush()
			}
		}
		if err != nil {
			if err != io.EOF {
				return
			}
			return
		}
	}
}

func (h *Handler) socialMessages(w http.ResponseWriter, r *http.Request) {
	h.proxyEdgeJSON(w, r, http.MethodGet, "/internal/admin/social/messages?"+r.URL.RawQuery, nil)
}

func (h *Handler) listWords(w http.ResponseWriter, r *http.Request) {
	h.proxyEdgeJSON(w, r, http.MethodGet, "/internal/admin/social/words", nil)
}

func (h *Handler) upsertWord(w http.ResponseWriter, r *http.Request) {
	var body any
	if err := decodeJSON(r, &body); err != nil {
		writeError(w, http.StatusBadRequest, "bad_json", err.Error())
		return
	}
	actor := currentAdmin(r)
	h.store.WriteAuditLog(r.Context(), store.AuditLog{
		AdminID: actor.ID, AdminUsername: actor.Username, RoleID: actor.RoleID, IP: security.ClientIP(r),
		Module: "social", Action: "social.word.upsert", RiskLevel: "medium",
		ImpactSummary: "热更新敏感词/正则规则", AfterJSON: mustJSON(body),
	})
	h.proxyEdgeJSON(w, r, http.MethodPost, "/internal/admin/social/words", body)
}

func (h *Handler) deleteWord(w http.ResponseWriter, r *http.Request) {
	id := r.PathValue("id")
	actor := currentAdmin(r)
	h.store.WriteAuditLog(r.Context(), store.AuditLog{
		AdminID: actor.ID, AdminUsername: actor.Username, RoleID: actor.RoleID, IP: security.ClientIP(r),
		Module: "social", Action: "social.word.delete", RiskLevel: "medium",
		TargetType: "sensitive_word", TargetID: id, ImpactSummary: "删除敏感词规则",
	})
	h.proxyEdgeJSON(w, r, http.MethodDelete, "/internal/admin/social/words/"+url.PathEscape(id), nil)
}

func (h *Handler) socialSanction(w http.ResponseWriter, r *http.Request) {
	var req struct {
		PlayerID string `json:"playerId"`
		Action   string `json:"action"` // mute_1h | mute_24h | kick | ban_perm
		Reason   string `json:"reason"`
	}
	if err := decodeJSON(r, &req); err != nil || req.PlayerID == "" {
		writeError(w, http.StatusBadRequest, "bad_request", "playerId required")
		return
	}
	now := time.Now().Unix()
	payload := map[string]any{"adminActor": currentAdmin(r).Username}
	switch req.Action {
	case "mute_1h":
		v := now + 3600
		payload["mutedUntil"] = v
	case "mute_24h":
		v := now + 86400
		payload["mutedUntil"] = v
	case "kick":
		payload["kickSession"] = true
	case "ban_perm":
		v := int64(-1)
		payload["bannedUntil"] = v
		payload["banReason"] = req.Reason
		payload["kickSession"] = true
	default:
		writeError(w, http.StatusBadRequest, "invalid_action", "未知处置动作")
		return
	}
	actor := currentAdmin(r)
	h.store.WriteAuditLog(r.Context(), store.AuditLog{
		AdminID: actor.ID, AdminUsername: actor.Username, RoleID: actor.RoleID, IP: security.ClientIP(r),
		Module: "social", Action: "social.sanction." + req.Action, RiskLevel: "high",
		TargetType: "player", TargetID: req.PlayerID, ImpactSummary: "社交监控一键处置: " + req.Reason,
	})
	h.proxyEdgeJSON(w, r, http.MethodPost, "/internal/admin/players/"+url.PathEscape(req.PlayerID)+"/status", payload)
}

func (h *Handler) socialRelations(w http.ResponseWriter, r *http.Request) {
	h.proxyEdgeJSON(w, r, http.MethodGet, "/internal/admin/social/relations?"+r.URL.RawQuery, nil)
}

// --- Module 6: Realms, Auto-Roll & Merge ---

func (h *Handler) listRealms(w http.ResponseWriter, r *http.Request) {
	h.proxyEdgeJSON(w, r, http.MethodGet, "/internal/admin/realms", nil)
}

func (h *Handler) upsertRealm(w http.ResponseWriter, r *http.Request) {
	var body map[string]any
	if err := decodeJSON(r, &body); err != nil {
		writeError(w, http.StatusBadRequest, "bad_json", err.Error())
		return
	}
	actor := currentAdmin(r)
	h.store.WriteAuditLog(r.Context(), store.AuditLog{
		AdminID: actor.ID, AdminUsername: actor.Username, RoleID: actor.RoleID, IP: security.ClientIP(r),
		Module: "realm", Action: "realm.upsert", RiskLevel: "high",
		ImpactSummary: "区服状态/导流权重调整", AfterJSON: mustJSON(body),
	})
	h.proxyEdgeJSON(w, r, http.MethodPost, "/internal/admin/realms", body)
}

func (h *Handler) getRollPolicy(w http.ResponseWriter, r *http.Request) {
	p, err := h.store.GetRollPolicy(r.Context())
	if err != nil {
		writeError(w, http.StatusInternalServerError, "db_error", err.Error())
		return
	}
	writeJSON(w, http.StatusOK, p)
}

func (h *Handler) updateRollPolicy(w http.ResponseWriter, r *http.Request) {
	var req store.RollPolicy
	if err := decodeJSON(r, &req); err != nil {
		writeError(w, http.StatusBadRequest, "bad_json", err.Error())
		return
	}
	before, _ := h.store.GetRollPolicy(r.Context())
	actor := currentAdmin(r)
	after, err := h.store.UpdateRollPolicy(r.Context(), req, actor.Username)
	if err != nil {
		writeError(w, http.StatusInternalServerError, "db_error", err.Error())
		return
	}
	h.store.WriteAuditLog(r.Context(), store.AuditLog{
		AdminID: actor.ID, AdminUsername: actor.Username, RoleID: actor.RoleID, IP: security.ClientIP(r),
		Module: "realm", Action: "realm.roll_policy.update", RiskLevel: "high",
		ImpactSummary: fmt.Sprintf("滚服阈值=%d 启用=%v", after.AutoOpenThreshold, after.Enabled),
		BeforeJSON:    mustJSON(before), AfterJSON: mustJSON(after),
	})
	writeJSON(w, http.StatusOK, after)
}

func (h *Handler) mergeCheck(w http.ResponseWriter, r *http.Request) {
	var req struct {
		SourceIDs []string `json:"sourceIds"`
		TargetID  string   `json:"targetId"`
	}
	if err := decodeJSON(r, &req); err != nil {
		writeError(w, http.StatusBadRequest, "bad_json", err.Error())
		return
	}
	var out struct {
		Conflicts []any `json:"conflicts"`
	}
	if _, raw, err := h.edge.DoJSON(r.Context(), http.MethodPost, "/internal/admin/realms/merge/check", req, &out); err != nil {
		writeError(w, http.StatusBadGateway, "check_failed", string(raw)+err.Error())
		return
	}
	job := store.MergeJob{
		ID:             "mrg-" + uuid.NewString()[:8],
		SourceRealmIDs: req.SourceIDs,
		TargetRealmID:  req.TargetID,
		ConflictsJSON:  mustJSON(out.Conflicts),
		Status:         "checked",
		ProgressPct:    0,
		Logs:           []string{"完成合服冲突检测"},
		CreatedBy:      currentAdmin(r).Username,
		CreatedAt:      time.Now().Unix(),
	}
	_ = h.store.SaveMergeJob(r.Context(), job)
	writeJSON(w, http.StatusOK, map[string]any{"job": job, "conflicts": out.Conflicts, "confirmPhrase": "CONFIRM-MERGE"})
}

func (h *Handler) mergeExecute(w http.ResponseWriter, r *http.Request) {
	var req struct {
		JobID         string   `json:"jobId"`
		SourceIDs     []string `json:"sourceIds"`
		TargetID      string   `json:"targetId"`
		ConfirmPhrase string   `json:"confirmPhrase"`
	}
	if err := decodeJSON(r, &req); err != nil {
		writeError(w, http.StatusBadRequest, "bad_json", err.Error())
		return
	}
	if !requireConfirmPhrase(req.ConfirmPhrase, "CONFIRM-MERGE", w) {
		return
	}
	var out struct {
		MovedPlayers int64 `json:"movedPlayers"`
	}
	_, raw, err := h.edge.DoJSON(r.Context(), http.MethodPost, "/internal/admin/realms/merge/execute", map[string]any{
		"sourceIds": req.SourceIDs, "targetId": req.TargetID,
	}, &out)
	if err != nil {
		writeError(w, http.StatusBadGateway, "merge_failed", string(raw)+err.Error())
		return
	}
	now := time.Now().Unix()
	jobID := req.JobID
	if jobID == "" {
		jobID = "mrg-" + uuid.NewString()[:8]
	}
	actor := currentAdmin(r)
	job := store.MergeJob{
		ID: jobID, SourceRealmIDs: req.SourceIDs, TargetRealmID: req.TargetID,
		ConflictsJSON: "[]", Status: "completed", ProgressPct: 100,
		Logs:       []string{fmt.Sprintf("合服完成，迁移玩家数: %d", out.MovedPlayers)},
		CreatedBy:  actor.Username,
		CreatedAt:  now,
		FinishedAt: &now,
	}
	_ = h.store.SaveMergeJob(r.Context(), job)
	h.store.WriteAuditLog(r.Context(), store.AuditLog{
		AdminID: actor.ID, AdminUsername: actor.Username, RoleID: actor.RoleID, IP: security.ClientIP(r),
		Module: "realm", Action: "realm.merge.execute", RiskLevel: "critical",
		TargetType: "realm", TargetID: req.TargetID,
		ImpactSummary: fmt.Sprintf("合并区服 %v -> %s，迁移 %d 名玩家", req.SourceIDs, req.TargetID, out.MovedPlayers),
		AfterJSON:     mustJSON(job),
	})
	writeJSON(w, http.StatusOK, job)
}

func (h *Handler) listMergeJobs(w http.ResponseWriter, r *http.Request) {
	jobs, err := h.store.ListMergeJobs(r.Context())
	if err != nil {
		writeError(w, http.StatusInternalServerError, "db_error", err.Error())
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"jobs": jobs})
}

// --- Module 7: Logs & Visual DB Tool ---

func (h *Handler) listAuditLogs(w http.ResponseWriter, r *http.Request) {
	module := r.URL.Query().Get("module")
	risk := r.URL.Query().Get("risk")
	q := r.URL.Query().Get("q")
	export := r.URL.Query().Get("export")
	logs, err := h.store.ListAuditLogs(r.Context(), module, risk, q, 250)
	if err != nil {
		writeError(w, http.StatusInternalServerError, "db_error", err.Error())
		return
	}
	switch export {
	case "csv":
		var buf bytes.Buffer
		cw := csv.NewWriter(&buf)
		_ = cw.Write([]string{"ID", "Time", "Admin", "Role", "IP", "Module", "Action", "Risk", "Target", "Summary"})
		for _, l := range logs {
			_ = cw.Write([]string{
				strconv.FormatInt(l.ID, 10),
				time.Unix(l.CreatedAt, 0).Format(time.RFC3339),
				l.AdminUsername, l.RoleID, l.IP, l.Module, l.Action, l.RiskLevel, l.TargetID, l.ImpactSummary,
			})
		}
		cw.Flush()
		w.Header().Set("Content-Type", "text/csv; charset=utf-8")
		w.Header().Set("Content-Disposition", `attachment; filename="audit-logs.csv"`)
		_, _ = w.Write(buf.Bytes())
	case "json":
		w.Header().Set("Content-Type", "application/json; charset=utf-8")
		w.Header().Set("Content-Disposition", `attachment; filename="audit-logs.json"`)
		_ = json.NewEncoder(w).Encode(logs)
	default:
		writeJSON(w, http.StatusOK, map[string]any{"logs": logs})
	}
}

func (h *Handler) listServerLogs(w http.ResponseWriter, r *http.Request) {
	h.proxyEdgeJSON(w, r, http.MethodGet, "/internal/admin/logs?"+r.URL.RawQuery, nil)
}

func (h *Handler) dbTables(w http.ResponseWriter, r *http.Request) {
	h.proxyEdgeJSON(w, r, http.MethodGet, "/internal/admin/db/tables", nil)
}

func (h *Handler) dbQuery(w http.ResponseWriter, r *http.Request) {
	var body any
	if err := decodeJSON(r, &body); err != nil {
		writeError(w, http.StatusBadRequest, "bad_json", err.Error())
		return
	}
	h.proxyEdgeJSON(w, r, http.MethodPost, "/internal/admin/db/query", body)
}

func (h *Handler) dbRowUpdate(w http.ResponseWriter, r *http.Request) {
	var req struct {
		Table         string         `json:"table"`
		PKValue       string         `json:"pkValue"`
		Updates       map[string]any `json:"updates"`
		ConfirmPhrase string         `json:"confirmPhrase"`
	}
	if err := decodeJSON(r, &req); err != nil {
		writeError(w, http.StatusBadRequest, "bad_json", err.Error())
		return
	}
	if !requireConfirmPhrase(req.ConfirmPhrase, "CONFIRM-DB-EDIT", w) {
		return
	}
	var out struct {
		Before any `json:"before"`
		After  any `json:"after"`
	}
	status, raw, err := h.edge.DoJSON(r.Context(), http.MethodPost, "/internal/admin/db/row/update", map[string]any{
		"table": req.Table, "pkValue": req.PKValue, "updates": req.Updates,
	}, &out)
	if err != nil {
		writeError(w, maxStatus(status, 400), "db_update_failed", string(raw)+err.Error())
		return
	}
	actor := currentAdmin(r)
	h.store.WriteAuditLog(r.Context(), store.AuditLog{
		AdminID: actor.ID, AdminUsername: actor.Username, RoleID: actor.RoleID, IP: security.ClientIP(r),
		Module: "db", Action: "db.row.update", RiskLevel: "critical",
		TargetType: req.Table, TargetID: req.PKValue,
		ImpactSummary: fmt.Sprintf("安全编辑表 %s 主键 %s", req.Table, req.PKValue),
		BeforeJSON:    mustJSON(out.Before), AfterJSON: mustJSON(out.After),
	})
	writeJSON(w, http.StatusOK, out)
}

func maxStatus(code, fallback int) int {
	if code >= 400 {
		return code
	}
	return fallback
}
