package store

import (
	"context"
	"database/sql"
	"encoding/json"
	"errors"
	"fmt"
	"os"
	"path/filepath"
	"strings"
	"time"

	"adminserver/internal/security"

	"github.com/google/uuid"
	"golang.org/x/crypto/bcrypt"
	_ "modernc.org/sqlite"
)

var ErrNotFound = errors.New("not found")

type Store struct {
	DB *sql.DB
}

func Open(path string) (*Store, error) {
	if dir := filepath.Dir(path); dir != "." && dir != "" {
		if err := os.MkdirAll(dir, 0o755); err != nil {
			return nil, fmt.Errorf("mkdir: %w", err)
		}
	}
	db, err := sql.Open("sqlite", path+"?_pragma=busy_timeout(5000)&_pragma=journal_mode(WAL)&_pragma=foreign_keys(1)&_pragma=temp_store(MEMORY)")
	if err != nil {
		return nil, fmt.Errorf("open sqlite: %w", err)
	}
	db.SetMaxOpenConns(1)
	db.SetMaxIdleConns(1)
	if err := db.Ping(); err != nil {
		return nil, fmt.Errorf("ping: %w", err)
	}
	s := &Store{DB: db}
	if err := s.migrate(); err != nil {
		return nil, err
	}
	return s, nil
}

func (s *Store) Close() error { return s.DB.Close() }

func (s *Store) migrate() error {
	stmts := []string{
		`CREATE TABLE IF NOT EXISTS admin_roles (
			id TEXT PRIMARY KEY,
			name TEXT NOT NULL,
			description TEXT NOT NULL DEFAULT '',
			permissions_json TEXT NOT NULL
		)`,
		`CREATE TABLE IF NOT EXISTS admin_users (
			id TEXT PRIMARY KEY,
			username TEXT NOT NULL UNIQUE COLLATE NOCASE,
			display_name TEXT NOT NULL DEFAULT '',
			password_hash TEXT NOT NULL,
			role_id TEXT NOT NULL REFERENCES admin_roles(id),
			totp_secret TEXT NOT NULL DEFAULT '',
			totp_enabled INTEGER NOT NULL DEFAULT 0,
			status TEXT NOT NULL DEFAULT 'active',
			failed_attempts INTEGER NOT NULL DEFAULT 0,
			locked_until INTEGER NOT NULL DEFAULT 0,
			last_login_at INTEGER NOT NULL DEFAULT 0,
			last_login_ip TEXT NOT NULL DEFAULT '',
			created_at INTEGER NOT NULL,
			updated_at INTEGER NOT NULL
		)`,
		`CREATE TABLE IF NOT EXISTS admin_sessions (
			token_hash TEXT PRIMARY KEY,
			admin_id TEXT NOT NULL REFERENCES admin_users(id) ON DELETE CASCADE,
			csrf_token TEXT NOT NULL,
			ip TEXT NOT NULL,
			user_agent TEXT NOT NULL,
			expires_at INTEGER NOT NULL,
			created_at INTEGER NOT NULL
		)`,
		`CREATE TABLE IF NOT EXISTS admin_mfa_tickets (
			ticket_hash TEXT PRIMARY KEY,
			admin_id TEXT NOT NULL REFERENCES admin_users(id) ON DELETE CASCADE,
			pending_secret TEXT NOT NULL DEFAULT '',
			expires_at INTEGER NOT NULL
		)`,
		`CREATE TABLE IF NOT EXISTS audit_logs (
			id INTEGER PRIMARY KEY AUTOINCREMENT,
			admin_id TEXT NOT NULL,
			admin_username TEXT NOT NULL,
			role_id TEXT NOT NULL,
			ip TEXT NOT NULL,
			module TEXT NOT NULL,
			action TEXT NOT NULL,
			risk_level TEXT NOT NULL,
			target_type TEXT NOT NULL DEFAULT '',
			target_id TEXT NOT NULL DEFAULT '',
			impact_summary TEXT NOT NULL DEFAULT '',
			before_json TEXT NOT NULL DEFAULT '{}',
			after_json TEXT NOT NULL DEFAULT '{}',
			status TEXT NOT NULL DEFAULT 'success',
			error_msg TEXT NOT NULL DEFAULT '',
			created_at INTEGER NOT NULL
		)`,
		`CREATE INDEX IF NOT EXISTS idx_audit_logs_time ON audit_logs(created_at DESC)`,
		`CREATE INDEX IF NOT EXISTS idx_audit_logs_module ON audit_logs(module, created_at DESC)`,
		`CREATE TABLE IF NOT EXISTS hotfix_releases (
			id INTEGER PRIMARY KEY AUTOINCREMENT,
			config_key TEXT NOT NULL,
			version TEXT NOT NULL,
			payload_json TEXT NOT NULL,
			diff_summary TEXT NOT NULL DEFAULT '',
			status TEXT NOT NULL DEFAULT 'active',
			published_by TEXT NOT NULL,
			published_at INTEGER NOT NULL
		)`,
		`CREATE INDEX IF NOT EXISTS idx_hotfix_key_time ON hotfix_releases(config_key, id DESC)`,
		`CREATE TABLE IF NOT EXISTS mail_campaigns (
			id TEXT PRIMARY KEY,
			title TEXT NOT NULL,
			body TEXT NOT NULL,
			target_mode TEXT NOT NULL,
			target_spec_json TEXT NOT NULL,
			attachments_json TEXT NOT NULL,
			send_at INTEGER NOT NULL,
			expire_at INTEGER NOT NULL,
			status TEXT NOT NULL DEFAULT 'scheduled',
			recipient_count INTEGER NOT NULL DEFAULT 0,
			created_by TEXT NOT NULL,
			created_at INTEGER NOT NULL
		)`,
		`CREATE TABLE IF NOT EXISTS roll_policies (
			id INTEGER PRIMARY KEY AUTOINCREMENT,
			name TEXT NOT NULL,
			enabled INTEGER NOT NULL DEFAULT 1,
			auto_open_threshold INTEGER NOT NULL DEFAULT 2000,
			next_realm_prefix TEXT NOT NULL DEFAULT '榕城',
			weights_json TEXT NOT NULL DEFAULT '{}',
			updated_by TEXT NOT NULL DEFAULT '',
			updated_at INTEGER NOT NULL
		)`,
		`CREATE TABLE IF NOT EXISTS merge_jobs (
			id TEXT PRIMARY KEY,
			source_realm_ids_json TEXT NOT NULL,
			target_realm_id TEXT NOT NULL,
			conflicts_json TEXT NOT NULL DEFAULT '[]',
			status TEXT NOT NULL DEFAULT 'checked',
			progress_pct INTEGER NOT NULL DEFAULT 0,
			logs_json TEXT NOT NULL DEFAULT '[]',
			created_by TEXT NOT NULL,
			created_at INTEGER NOT NULL,
			finished_at INTEGER
		)`,
	}
	for _, q := range stmts {
		if _, err := s.DB.Exec(q); err != nil {
			return fmt.Errorf("migrate: %w", err)
		}
	}

	// Seed built-in roles idempotently
	for _, role := range security.BuiltinRoles {
		permsB, _ := json.Marshal(role.Permissions)
		if _, err := s.DB.Exec(
			`INSERT INTO admin_roles (id, name, description, permissions_json) VALUES (?, ?, ?, ?)
			 ON CONFLICT(id) DO UPDATE SET name = excluded.name, description = excluded.description, permissions_json = excluded.permissions_json`,
			role.ID, role.Name, role.Description, string(permsB),
		); err != nil {
			return fmt.Errorf("seed role %s: %w", role.ID, err)
		}
	}

	// Seed default roll policy if empty
	var rollCnt int
	if err := s.DB.QueryRow(`SELECT COUNT(1) FROM roll_policies`).Scan(&rollCnt); err == nil && rollCnt == 0 {
		_, _ = s.DB.Exec(
			`INSERT INTO roll_policies (name, enabled, auto_open_threshold, next_realm_prefix, weights_json, updated_by, updated_at)
			 VALUES ('默认自动滚服策略', 1, 2000, '榕城', '{"s1":100}', 'system', ?)`,
			time.Now().Unix(),
		)
	}
	return nil
}

// --- Admin Users, Auth & Sessions ---

type AdminUser struct {
	ID             string   `json:"id"`
	Username       string   `json:"username"`
	DisplayName    string   `json:"displayName"`
	PasswordHash   string   `json:"-"`
	RoleID         string   `json:"roleId"`
	RoleName       string   `json:"roleName"`
	Permissions    []string `json:"permissions"`
	TOTPSecretEnc  string   `json:"-"`
	TOTPEnabled    bool     `json:"totpEnabled"`
	Status         string   `json:"status"`
	FailedAttempts int      `json:"failedAttempts"`
	LockedUntil    int64    `json:"lockedUntil"`
	LastLoginAt    int64    `json:"lastLoginAt"`
	LastLoginIP    string   `json:"lastLoginIp"`
	CreatedAt      int64    `json:"createdAt"`
}

func (s *Store) SeedSuperAdmin(ctx context.Context, username, password, displayName string) error {
	username = strings.TrimSpace(username)
	if username == "" || len(password) < 8 {
		return fmt.Errorf("username required and password >= 8 chars")
	}
	hash, err := bcrypt.GenerateFromPassword([]byte(password), bcrypt.DefaultCost)
	if err != nil {
		return err
	}
	now := time.Now().Unix()
	var existingID string
	err = s.DB.QueryRowContext(ctx, `SELECT id FROM admin_users WHERE username = ?`, username).Scan(&existingID)
	if err == nil {
		_, err = s.DB.ExecContext(ctx,
			`UPDATE admin_users SET password_hash = ?, role_id = 'super_admin', status = 'active', failed_attempts = 0, locked_until = 0, updated_at = ? WHERE id = ?`,
			string(hash), now, existingID)
		return err
	}
	id := "adm-" + uuid.NewString()[:8]
	if displayName == "" {
		displayName = "超级管理员"
	}
	_, err = s.DB.ExecContext(ctx,
		`INSERT INTO admin_users (id, username, display_name, password_hash, role_id, status, created_at, updated_at)
		 VALUES (?, ?, ?, ?, 'super_admin', 'active', ?, ?)`,
		id, username, displayName, string(hash), now, now)
	return err
}

func (s *Store) CountAdmins(ctx context.Context) (int, error) {
	var c int
	err := s.DB.QueryRowContext(ctx, `SELECT COUNT(1) FROM admin_users`).Scan(&c)
	return c, err
}

func (s *Store) GetAdminByUsername(ctx context.Context, username string) (*AdminUser, error) {
	return s.scanAdmin(s.DB.QueryRowContext(ctx, `
		SELECT u.id, u.username, u.display_name, u.password_hash, u.role_id, r.name, r.permissions_json,
		       u.totp_secret, u.totp_enabled, u.status, u.failed_attempts, u.locked_until,
		       u.last_login_at, u.last_login_ip, u.created_at
		FROM admin_users u JOIN admin_roles r ON r.id = u.role_id
		WHERE u.username = ?`, username))
}

func (s *Store) GetAdminByID(ctx context.Context, id string) (*AdminUser, error) {
	return s.scanAdmin(s.DB.QueryRowContext(ctx, `
		SELECT u.id, u.username, u.display_name, u.password_hash, u.role_id, r.name, r.permissions_json,
		       u.totp_secret, u.totp_enabled, u.status, u.failed_attempts, u.locked_until,
		       u.last_login_at, u.last_login_ip, u.created_at
		FROM admin_users u JOIN admin_roles r ON r.id = u.role_id
		WHERE u.id = ?`, id))
}

func (s *Store) scanAdmin(row *sql.Row) (*AdminUser, error) {
	var u AdminUser
	var permsRaw string
	var totpEn int
	if err := row.Scan(
		&u.ID, &u.Username, &u.DisplayName, &u.PasswordHash, &u.RoleID, &u.RoleName, &permsRaw,
		&u.TOTPSecretEnc, &totpEn, &u.Status, &u.FailedAttempts, &u.LockedUntil,
		&u.LastLoginAt, &u.LastLoginIP, &u.CreatedAt,
	); err != nil {
		if errors.Is(err, sql.ErrNoRows) {
			return nil, ErrNotFound
		}
		return nil, err
	}
	u.TOTPEnabled = totpEn == 1
	_ = json.Unmarshal([]byte(permsRaw), &u.Permissions)
	return &u, nil
}

func (s *Store) RecordLoginFailure(ctx context.Context, adminID string) (int, int64, error) {
	var failed int
	_ = s.DB.QueryRowContext(ctx, `SELECT failed_attempts FROM admin_users WHERE id = ?`, adminID).Scan(&failed)
	failed++
	var lockedUntil int64
	if failed >= 5 {
		lockedUntil = time.Now().Add(15 * time.Minute).Unix()
	}
	_, err := s.DB.ExecContext(ctx,
		`UPDATE admin_users SET failed_attempts = ?, locked_until = ?, updated_at = ? WHERE id = ?`,
		failed, lockedUntil, time.Now().Unix(), adminID)
	return failed, lockedUntil, err
}

func (s *Store) ResetLoginFailures(ctx context.Context, adminID, ip string) error {
	now := time.Now().Unix()
	_, err := s.DB.ExecContext(ctx,
		`UPDATE admin_users SET failed_attempts = 0, locked_until = 0, last_login_at = ?, last_login_ip = ?, updated_at = ? WHERE id = ?`,
		now, ip, now, adminID)
	return err
}

func (s *Store) CreateMFATicket(ctx context.Context, adminID, pendingSecretEnc string) (string, error) {
	tok, err := security.RandomHex(24)
	if err != nil {
		return "", err
	}
	hash := security.HashToken(tok)
	exp := time.Now().Add(5 * time.Minute).Unix()
	_, err = s.DB.ExecContext(ctx,
		`INSERT INTO admin_mfa_tickets (ticket_hash, admin_id, pending_secret, expires_at) VALUES (?, ?, ?, ?)`,
		hash, adminID, pendingSecretEnc, exp)
	return tok, err
}

func (s *Store) ConsumeMFATicket(ctx context.Context, rawTicket string) (adminID, pendingSecretEnc string, err error) {
	hash := security.HashToken(rawTicket)
	var exp int64
	err = s.DB.QueryRowContext(ctx,
		`SELECT admin_id, pending_secret, expires_at FROM admin_mfa_tickets WHERE ticket_hash = ?`, hash).
		Scan(&adminID, &pendingSecretEnc, &exp)
	if errors.Is(err, sql.ErrNoRows) {
		return "", "", ErrNotFound
	}
	if err != nil {
		return "", "", err
	}
	if exp <= time.Now().Unix() {
		_, _ = s.DB.ExecContext(ctx, `DELETE FROM admin_mfa_tickets WHERE ticket_hash = ?`, hash)
		return "", "", fmt.Errorf("ticket_expired")
	}
	return adminID, pendingSecretEnc, nil
}

func (s *Store) DeleteMFATicket(ctx context.Context, rawTicket string) {
	_, _ = s.DB.ExecContext(ctx, `DELETE FROM admin_mfa_tickets WHERE ticket_hash = ?`, security.HashToken(rawTicket))
}

func (s *Store) EnableAdminTOTP(ctx context.Context, adminID, encSecret string) error {
	_, err := s.DB.ExecContext(ctx,
		`UPDATE admin_users SET totp_secret = ?, totp_enabled = 1, updated_at = ? WHERE id = ?`,
		encSecret, time.Now().Unix(), adminID)
	return err
}

func (s *Store) ResetAdminTOTP(ctx context.Context, adminID string) error {
	_, err := s.DB.ExecContext(ctx,
		`UPDATE admin_users SET totp_secret = '', totp_enabled = 0, updated_at = ? WHERE id = ?`,
		time.Now().Unix(), adminID)
	return err
}

type AdminSession struct {
	TokenHash string
	AdminID   string
	CSRFToken string
	IP        string
	UserAgent string
	ExpiresAt int64
}

func (s *Store) CreateSession(ctx context.Context, adminID, ip, ua string) (rawTok, csrf string, err error) {
	rawTok, err = security.RandomHex(32)
	if err != nil {
		return "", "", err
	}
	csrf, err = security.RandomHex(16)
	if err != nil {
		return "", "", err
	}
	now := time.Now().Unix()
	exp := now + 8*3600
	_, err = s.DB.ExecContext(ctx,
		`INSERT INTO admin_sessions (token_hash, admin_id, csrf_token, ip, user_agent, expires_at, created_at)
		 VALUES (?, ?, ?, ?, ?, ?, ?)`,
		security.HashToken(rawTok), adminID, csrf, ip, ua, exp, now)
	return rawTok, csrf, err
}

func (s *Store) GetSessionAndUser(ctx context.Context, rawTok string) (*AdminSession, *AdminUser, error) {
	hash := security.HashToken(rawTok)
	var sess AdminSession
	err := s.DB.QueryRowContext(ctx,
		`SELECT token_hash, admin_id, csrf_token, ip, user_agent, expires_at FROM admin_sessions WHERE token_hash = ?`, hash).
		Scan(&sess.TokenHash, &sess.AdminID, &sess.CSRFToken, &sess.IP, &sess.UserAgent, &sess.ExpiresAt)
	if errors.Is(err, sql.ErrNoRows) {
		return nil, nil, ErrNotFound
	}
	if err != nil {
		return nil, nil, err
	}
	if sess.ExpiresAt <= time.Now().Unix() {
		_, _ = s.DB.ExecContext(ctx, `DELETE FROM admin_sessions WHERE token_hash = ?`, hash)
		return nil, nil, ErrNotFound
	}
	u, err := s.GetAdminByID(ctx, sess.AdminID)
	if err != nil {
		return nil, nil, err
	}
	if u.Status != "active" {
		return nil, nil, fmt.Errorf("admin disabled")
	}
	return &sess, u, nil
}

func (s *Store) DeleteSession(ctx context.Context, rawTok string) {
	_, _ = s.DB.ExecContext(ctx, `DELETE FROM admin_sessions WHERE token_hash = ?`, security.HashToken(rawTok))
}

func (s *Store) ListAdmins(ctx context.Context) ([]AdminUser, error) {
	rows, err := s.DB.QueryContext(ctx, `
		SELECT u.id, u.username, u.display_name, u.password_hash, u.role_id, r.name, r.permissions_json,
		       u.totp_secret, u.totp_enabled, u.status, u.failed_attempts, u.locked_until,
		       u.last_login_at, u.last_login_ip, u.created_at
		FROM admin_users u JOIN admin_roles r ON r.id = u.role_id ORDER BY u.created_at ASC`)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	out := []AdminUser{}
	for rows.Next() {
		var u AdminUser
		var permsRaw string
		var totpEn int
		if err := rows.Scan(
			&u.ID, &u.Username, &u.DisplayName, &u.PasswordHash, &u.RoleID, &u.RoleName, &permsRaw,
			&u.TOTPSecretEnc, &totpEn, &u.Status, &u.FailedAttempts, &u.LockedUntil,
			&u.LastLoginAt, &u.LastLoginIP, &u.CreatedAt,
		); err != nil {
			return nil, err
		}
		u.TOTPEnabled = totpEn == 1
		_ = json.Unmarshal([]byte(permsRaw), &u.Permissions)
		out = append(out, u)
	}
	return out, rows.Err()
}

func (s *Store) CreateAdminUser(ctx context.Context, username, displayName, password, roleID string) (*AdminUser, error) {
	hash, err := bcrypt.GenerateFromPassword([]byte(password), bcrypt.DefaultCost)
	if err != nil {
		return nil, err
	}
	id := "adm-" + uuid.NewString()[:8]
	now := time.Now().Unix()
	_, err = s.DB.ExecContext(ctx,
		`INSERT INTO admin_users (id, username, display_name, password_hash, role_id, status, created_at, updated_at)
		 VALUES (?, ?, ?, ?, ?, 'active', ?, ?)`,
		id, strings.TrimSpace(username), strings.TrimSpace(displayName), string(hash), roleID, now, now)
	if err != nil {
		return nil, err
	}
	return s.GetAdminByID(ctx, id)
}

func (s *Store) UpdateAdminUser(ctx context.Context, id, roleID, status string) (*AdminUser, error) {
	_, err := s.DB.ExecContext(ctx,
		`UPDATE admin_users SET role_id = ?, status = ?, updated_at = ? WHERE id = ?`,
		roleID, status, time.Now().Unix(), id)
	if err != nil {
		return nil, err
	}
	return s.GetAdminByID(ctx, id)
}

func (s *Store) ListRoles(ctx context.Context) ([]security.RoleDefinition, error) {
	rows, err := s.DB.QueryContext(ctx, `SELECT id, name, description, permissions_json FROM admin_roles`)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	out := []security.RoleDefinition{}
	for rows.Next() {
		var r security.RoleDefinition
		var raw string
		if err := rows.Scan(&r.ID, &r.Name, &r.Description, &raw); err != nil {
			return nil, err
		}
		_ = json.Unmarshal([]byte(raw), &r.Permissions)
		out = append(out, r)
	}
	return out, rows.Err()
}

// --- Audit Logs ---

type AuditLog struct {
	ID            int64  `json:"id"`
	AdminID       string `json:"adminId"`
	AdminUsername string `json:"adminUsername"`
	RoleID        string `json:"roleId"`
	IP            string `json:"ip"`
	Module        string `json:"module"`
	Action        string `json:"action"`
	RiskLevel     string `json:"riskLevel"`
	TargetType    string `json:"targetType"`
	TargetID      string `json:"targetId"`
	ImpactSummary string `json:"impactSummary"`
	BeforeJSON    string `json:"beforeJson"`
	AfterJSON     string `json:"afterJson"`
	Status        string `json:"status"`
	ErrorMsg      string `json:"errorMsg"`
	CreatedAt     int64  `json:"createdAt"`
}

func (s *Store) WriteAuditLog(ctx context.Context, entry AuditLog) {
	if entry.BeforeJSON == "" {
		entry.BeforeJSON = "{}"
	}
	if entry.AfterJSON == "" {
		entry.AfterJSON = "{}"
	}
	if entry.Status == "" {
		entry.Status = "success"
	}
	if entry.CreatedAt == 0 {
		entry.CreatedAt = time.Now().Unix()
	}
	_, _ = s.DB.ExecContext(ctx,
		`INSERT INTO audit_logs (admin_id, admin_username, role_id, ip, module, action, risk_level, target_type, target_id, impact_summary, before_json, after_json, status, error_msg, created_at)
		 VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
		entry.AdminID, entry.AdminUsername, entry.RoleID, entry.IP, entry.Module, entry.Action, entry.RiskLevel,
		entry.TargetType, entry.TargetID, entry.ImpactSummary, entry.BeforeJSON, entry.AfterJSON, entry.Status, entry.ErrorMsg, entry.CreatedAt)
}

func (s *Store) ListAuditLogs(ctx context.Context, module, risk, q string, limit int) ([]AuditLog, error) {
	if limit <= 0 || limit > 500 {
		limit = 100
	}
	where := []string{"1=1"}
	args := []any{}
	if module != "" {
		where = append(where, "module = ?")
		args = append(args, module)
	}
	if risk != "" {
		where = append(where, "risk_level = ?")
		args = append(args, risk)
	}
	if q = strings.TrimSpace(q); q != "" {
		like := "%" + q + "%"
		where = append(where, "(admin_username LIKE ? OR action LIKE ? OR target_id LIKE ? OR impact_summary LIKE ?)")
		args = append(args, like, like, like, like)
	}
	args = append(args, limit)
	rows, err := s.DB.QueryContext(ctx,
		`SELECT id, admin_id, admin_username, role_id, ip, module, action, risk_level, target_type, target_id, impact_summary, before_json, after_json, status, error_msg, created_at
		 FROM audit_logs WHERE `+strings.Join(where, " AND ")+` ORDER BY id DESC LIMIT ?`, args...)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	out := []AuditLog{}
	for rows.Next() {
		var l AuditLog
		if err := rows.Scan(&l.ID, &l.AdminID, &l.AdminUsername, &l.RoleID, &l.IP, &l.Module, &l.Action, &l.RiskLevel,
			&l.TargetType, &l.TargetID, &l.ImpactSummary, &l.BeforeJSON, &l.AfterJSON, &l.Status, &l.ErrorMsg, &l.CreatedAt); err != nil {
			return nil, err
		}
		out = append(out, l)
	}
	return out, rows.Err()
}

// --- LiveOps Hotfix Releases ---

type HotfixRelease struct {
	ID          int64  `json:"id"`
	ConfigKey   string `json:"configKey"`
	Version     string `json:"version"`
	PayloadJSON string `json:"payloadJson"`
	DiffSummary string `json:"diffSummary"`
	Status      string `json:"status"`
	PublishedBy string `json:"publishedBy"`
	PublishedAt int64  `json:"publishedAt"`
}

func (s *Store) SaveHotfixRelease(ctx context.Context, key, version, payloadJSON, diffSummary, actor string) (*HotfixRelease, error) {
	now := time.Now().Unix()
	tx, err := s.DB.BeginTx(ctx, nil)
	if err != nil {
		return nil, err
	}
	defer tx.Rollback()
	_, _ = tx.ExecContext(ctx, `UPDATE hotfix_releases SET status = 'superseded' WHERE config_key = ? AND status = 'active'`, key)
	res, err := tx.ExecContext(ctx,
		`INSERT INTO hotfix_releases (config_key, version, payload_json, diff_summary, status, published_by, published_at)
		 VALUES (?, ?, ?, ?, 'active', ?, ?)`,
		key, version, payloadJSON, diffSummary, actor, now)
	if err != nil {
		return nil, err
	}
	id, _ := res.LastInsertId()
	if err := tx.Commit(); err != nil {
		return nil, err
	}
	return &HotfixRelease{
		ID: id, ConfigKey: key, Version: version, PayloadJSON: payloadJSON,
		DiffSummary: diffSummary, Status: "active", PublishedBy: actor, PublishedAt: now,
	}, nil
}

func (s *Store) ListHotfixReleases(ctx context.Context, key string) ([]HotfixRelease, error) {
	rows, err := s.DB.QueryContext(ctx,
		`SELECT id, config_key, version, payload_json, diff_summary, status, published_by, published_at
		 FROM hotfix_releases WHERE config_key = ? ORDER BY id DESC LIMIT 30`, key)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	out := []HotfixRelease{}
	for rows.Next() {
		var r HotfixRelease
		if err := rows.Scan(&r.ID, &r.ConfigKey, &r.Version, &r.PayloadJSON, &r.DiffSummary, &r.Status, &r.PublishedBy, &r.PublishedAt); err != nil {
			return nil, err
		}
		out = append(out, r)
	}
	return out, rows.Err()
}

func (s *Store) GetHotfixRelease(ctx context.Context, id int64) (*HotfixRelease, error) {
	var r HotfixRelease
	err := s.DB.QueryRowContext(ctx,
		`SELECT id, config_key, version, payload_json, diff_summary, status, published_by, published_at
		 FROM hotfix_releases WHERE id = ?`, id).
		Scan(&r.ID, &r.ConfigKey, &r.Version, &r.PayloadJSON, &r.DiffSummary, &r.Status, &r.PublishedBy, &r.PublishedAt)
	if errors.Is(err, sql.ErrNoRows) {
		return nil, ErrNotFound
	}
	return &r, err
}

// --- Mail Campaigns ---

type MailCampaign struct {
	ID              string `json:"id"`
	Title           string `json:"title"`
	Body            string `json:"body"`
	TargetMode      string `json:"targetMode"`
	TargetSpecJSON  string `json:"targetSpecJson"`
	AttachmentsJSON string `json:"attachmentsJson"`
	SendAt          int64  `json:"sendAt"`
	ExpireAt        int64  `json:"expireAt"`
	Status          string `json:"status"`
	RecipientCount  int64  `json:"recipientCount"`
	CreatedBy       string `json:"createdBy"`
	CreatedAt       int64  `json:"createdAt"`
}

func (s *Store) CreateMailCampaign(ctx context.Context, c MailCampaign) (*MailCampaign, error) {
	if c.ID == "" {
		c.ID = "mc-" + uuid.NewString()[:8]
	}
	if c.CreatedAt == 0 {
		c.CreatedAt = time.Now().Unix()
	}
	_, err := s.DB.ExecContext(ctx,
		`INSERT INTO mail_campaigns (id, title, body, target_mode, target_spec_json, attachments_json, send_at, expire_at, status, recipient_count, created_by, created_at)
		 VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
		c.ID, c.Title, c.Body, c.TargetMode, c.TargetSpecJSON, c.AttachmentsJSON, c.SendAt, c.ExpireAt, c.Status, c.RecipientCount, c.CreatedBy, c.CreatedAt)
	if err != nil {
		return nil, err
	}
	return &c, nil
}

func (s *Store) UpdateMailCampaignStatus(ctx context.Context, id, status string, recipientCount int64) error {
	_, err := s.DB.ExecContext(ctx, `UPDATE mail_campaigns SET status = ?, recipient_count = ? WHERE id = ?`, status, recipientCount, id)
	return err
}

func (s *Store) ListMailCampaigns(ctx context.Context) ([]MailCampaign, error) {
	rows, err := s.DB.QueryContext(ctx,
		`SELECT id, title, body, target_mode, target_spec_json, attachments_json, send_at, expire_at, status, recipient_count, created_by, created_at
		 FROM mail_campaigns ORDER BY created_at DESC LIMIT 50`)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	out := []MailCampaign{}
	for rows.Next() {
		var c MailCampaign
		if err := rows.Scan(&c.ID, &c.Title, &c.Body, &c.TargetMode, &c.TargetSpecJSON, &c.AttachmentsJSON, &c.SendAt, &c.ExpireAt, &c.Status, &c.RecipientCount, &c.CreatedBy, &c.CreatedAt); err != nil {
			return nil, err
		}
		out = append(out, c)
	}
	return out, rows.Err()
}

func (s *Store) DueScheduledCampaigns(ctx context.Context, now int64) ([]MailCampaign, error) {
	rows, err := s.DB.QueryContext(ctx,
		`SELECT id, title, body, target_mode, target_spec_json, attachments_json, send_at, expire_at, status, recipient_count, created_by, created_at
		 FROM mail_campaigns WHERE status = 'scheduled' AND send_at <= ?`, now)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	out := []MailCampaign{}
	for rows.Next() {
		var c MailCampaign
		if err := rows.Scan(&c.ID, &c.Title, &c.Body, &c.TargetMode, &c.TargetSpecJSON, &c.AttachmentsJSON, &c.SendAt, &c.ExpireAt, &c.Status, &c.RecipientCount, &c.CreatedBy, &c.CreatedAt); err != nil {
			return nil, err
		}
		out = append(out, c)
	}
	return out, rows.Err()
}

// --- Roll Policies & Merge Jobs ---

type RollPolicy struct {
	ID                int64          `json:"id"`
	Name              string         `json:"name"`
	Enabled           bool           `json:"enabled"`
	AutoOpenThreshold int64          `json:"autoOpenThreshold"`
	NextRealmPrefix   string         `json:"nextRealmPrefix"`
	Weights           map[string]int `json:"weights"`
	UpdatedBy         string         `json:"updatedBy"`
	UpdatedAt         int64          `json:"updatedAt"`
}

func (s *Store) GetRollPolicy(ctx context.Context) (*RollPolicy, error) {
	var p RollPolicy
	var en int
	var wRaw string
	err := s.DB.QueryRowContext(ctx,
		`SELECT id, name, enabled, auto_open_threshold, next_realm_prefix, weights_json, updated_by, updated_at
		 FROM roll_policies ORDER BY id ASC LIMIT 1`).
		Scan(&p.ID, &p.Name, &en, &p.AutoOpenThreshold, &p.NextRealmPrefix, &wRaw, &p.UpdatedBy, &p.UpdatedAt)
	if err != nil {
		return nil, err
	}
	p.Enabled = en == 1
	p.Weights = map[string]int{}
	_ = json.Unmarshal([]byte(wRaw), &p.Weights)
	return &p, nil
}

func (s *Store) UpdateRollPolicy(ctx context.Context, p RollPolicy, actor string) (*RollPolicy, error) {
	en := 0
	if p.Enabled {
		en = 1
	}
	wB, _ := json.Marshal(p.Weights)
	now := time.Now().Unix()
	_, err := s.DB.ExecContext(ctx,
		`UPDATE roll_policies SET name = ?, enabled = ?, auto_open_threshold = ?, next_realm_prefix = ?, weights_json = ?, updated_by = ?, updated_at = ?
		 WHERE id = (SELECT id FROM roll_policies ORDER BY id ASC LIMIT 1)`,
		p.Name, en, p.AutoOpenThreshold, p.NextRealmPrefix, string(wB), actor, now)
	if err != nil {
		return nil, err
	}
	return s.GetRollPolicy(ctx)
}

type MergeJob struct {
	ID             string   `json:"id"`
	SourceRealmIDs []string `json:"sourceRealmIds"`
	TargetRealmID  string   `json:"targetRealmId"`
	ConflictsJSON  string   `json:"conflictsJson"`
	Status         string   `json:"status"`
	ProgressPct    int      `json:"progressPct"`
	Logs           []string `json:"logs"`
	CreatedBy      string   `json:"createdBy"`
	CreatedAt      int64    `json:"createdAt"`
	FinishedAt     *int64   `json:"finishedAt"`
}

func (s *Store) SaveMergeJob(ctx context.Context, j MergeJob) error {
	srcB, _ := json.Marshal(j.SourceRealmIDs)
	logsB, _ := json.Marshal(j.Logs)
	_, err := s.DB.ExecContext(ctx,
		`INSERT INTO merge_jobs (id, source_realm_ids_json, target_realm_id, conflicts_json, status, progress_pct, logs_json, created_by, created_at, finished_at)
		 VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
		 ON CONFLICT(id) DO UPDATE SET conflicts_json=excluded.conflicts_json, status=excluded.status, progress_pct=excluded.progress_pct, logs_json=excluded.logs_json, finished_at=excluded.finished_at`,
		j.ID, string(srcB), j.TargetRealmID, j.ConflictsJSON, j.Status, j.ProgressPct, string(logsB), j.CreatedBy, j.CreatedAt, j.FinishedAt)
	return err
}

func (s *Store) ListMergeJobs(ctx context.Context) ([]MergeJob, error) {
	rows, err := s.DB.QueryContext(ctx,
		`SELECT id, source_realm_ids_json, target_realm_id, conflicts_json, status, progress_pct, logs_json, created_by, created_at, finished_at
		 FROM merge_jobs ORDER BY created_at DESC LIMIT 20`)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	out := []MergeJob{}
	for rows.Next() {
		var j MergeJob
		var srcRaw, logsRaw string
		var fin sql.NullInt64
		if err := rows.Scan(&j.ID, &srcRaw, &j.TargetRealmID, &j.ConflictsJSON, &j.Status, &j.ProgressPct, &logsRaw, &j.CreatedBy, &j.CreatedAt, &fin); err != nil {
			return nil, err
		}
		_ = json.Unmarshal([]byte(srcRaw), &j.SourceRealmIDs)
		_ = json.Unmarshal([]byte(logsRaw), &j.Logs)
		if fin.Valid {
			v := fin.Int64
			j.FinishedAt = &v
		}
		out = append(out, j)
	}
	return out, rows.Err()
}
