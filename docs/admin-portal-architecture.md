# FZ Poket! GM 运营与服务器管理后台（Admin Portal）架构与运维规范

## 1. 安全架构与隐蔽路由隔离

- **进程与数据物理隔离**：
  - `admin-server`（独立 Go 进程，监听 `:8095`，持久化于独立 `data/admin.db`）托管 `admin-web` 静态产物与 `/api/*`。
  - 所有游戏侧数据读写通过 `edge` 仅内网监听的私有接口 `:8081`（`/internal/admin/*`，强校验 `X-Admin-Internal-Secret`）转发，避免 SQLite 多进程并发写锁冲突。
- **隐蔽子路径挂载**：
  - 由 `ADMIN_MOUNT_PATH` 环境变量控制（默认 `/sys-ops-portal`），Caddy 通过 `handle_path {$ADMIN_MOUNT_PATH:/sys-ops-portal}*` 反代至 `admin-server:8095`，并附加 `X-Robots-Tag: noindex, nofollow`。
  - `admin-web` 采用 `base: './'` + `HashRouter` 构建，更换隐蔽路径无需重新编译前端。
  - 主站 `web/` 与 `caizong/` 代码及构建产物中**零引用**后台路径。
- **认证与防爆破**：
  - 关闭公开注册，首个超级管理员通过 `ADMIN_BOOTSTRAP_USER` / `ADMIN_BOOTSTRAP_PASS` 或 `admin-server seed` 初始化。
  - 强制密码 + **RFC 6238 TOTP** 双因素认证（未绑定者首次登录展示二维码完成绑定），`totp_secret` 使用 AES-256-GCM 加密存储。
  - 连续失败 5 次锁定 15 分钟；支持可选 `ADMIN_IP_ALLOWLIST`（CIDR 列表，未命中直接返回 `404`）。
- **RBAC 与高危风控**：
  - 4 个内置角色：`super_admin`、`operator`、`support`、`auditor`。
  - 高危操作（资产调整、封禁升权、概率热更/回滚、全服邮件、合服、数据库白名单字段修改）强制走 Dry-Run 影响预览 + Before/After Diff + 手动确认词弹窗，并写入不可篡改的 `audit_logs`。

## 2. 核心表结构索引

- **`data/admin.db`**：`admin_roles`、`admin_users`、`admin_sessions`、`admin_mfa_tickets`、`audit_logs`、`hotfix_releases`、`mail_campaigns`、`roll_policies`、`merge_jobs`。
- **`data/fz.db` 增量表/列**：`players`（`role`, `banned_until`, `ban_reason`, `muted_until`, `realm_id`, `last_active_at`）、`player_behavior_events`、`player_mails`、`chat_messages`、`sensitive_words`、`liveops_configs`、`server_realms`。

## 3. 本地开发与生产运维命令

```bash
# 1. 初始化/重置超管账号
go -C admin-server run ./cmd/admin-server seed --db ../data/admin.db --user admin_fzpkt001 --pass <你的强密码>

# 2. 启动三层服务
cd engine && cargo run -p fz-service
go -C edge run ./cmd/fzd
go -C admin-server run ./cmd/admin-server

# 3. 生产容器一键启动
docker compose up -d --build
```
