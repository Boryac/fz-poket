# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

FZ Poket! — 福州文旅实景收集小游戏（到场 → 停留 → 实景扫描 → 开卡包 → 图鉴）。当前卡池仅 6 张（P0 垂直切片），PRD 目标 60 张；视觉全浅色；概率/经济变更属数值红线，走 PR + 版本记录，无运行时热更。

## 工作目录约定

- Go/Rust/Node 命令都在**仓库根**执行（`edge/`、`engine/`、`web/` 是子目录）。
- 前端命令走 npm workspaces：`npm --workspace web run <script>`（caizong 同理），或直接进目录跑。
- engine 命令必须在 `engine/` workspace 内执行（`cargo run -p fz-service`）。

## 常用命令

```bash
# 本地全栈（三终端）
cd web && npm install && npm run dev          # :5173 Vite
cargo run -p fz-service                        # engine :8090（engine/ 目录内）
go run ./edge/cmd/fzd                          # edge :8080，托管 SPA 产物

# 一键起停（engine + edge，自动等 /healthz）
node scripts/integration/run-stack.mjs up|status|down

# 质量门禁（CI 同款）
cd engine && cargo test --workspace && cargo clippy --workspace --all-targets -- -D warnings
cd edge && go vet ./... && go test ./...
npm run check                                  # tsc -b && eslint . --max-warnings=0
npm test                                       # vitest run（jsdom）
node --test tests/unit-contract/*.test.ts      # 跨语言契约（odds.json 一致性、数值红线）

# E2E / UI 回归（Playwright，独立 Chromium）
npx playwright test --config tests/e2e/playwright.config.ts
node scripts/ui-shots.mjs                      # UI_BASE=http://127.0.0.1:8080 切 edge
node scripts/ui-flow.mjs                       # 地图→停留→撕包→翻牌→结算 全链路冒烟

# 局域网真机预览（HTTPS 是硬要求，定位/相机只在 secure context 可用）
npm run lan -- --build        # http://<局域网IP>:8080
npm run lan:https -- --build   # https://<局域网IP>:8443 真机定位
```

## 架构

三层服务端权威架构，前端只是表现层：

```
web/ (React SPA)
   ↓ HTTP
edge/  Go 边缘 —— 唯一面向浏览器的服务
   ├─ 静态托管 web/dist、SSR 分享页、匿名会话、SQLite 持久化、限流
   ├─ internal/api  REST handlers；internal/auth 邮箱/密码登录
   ├─ internal/engineclient —— HTTP 调 engine（FZ_ENGINE，默认 http://127.0.0.1:8090）
   └─ internal/caizong.go —— 菜总出门：同源 /caizong/ 托管 caizong/ 产物，共用主程序账号与 SQLite
engine/ Rust workspace —— 无状态业务规则内核
   ├─ fz-core   定种/保底/地理围栏/停留/经济（weights() 硬编码于 lib.rs）
   ├─ fz-service 内部 HTTP 服务（edge 调它）
   ├─ fz-wasm   同内核的 WASM 构建
   └─ fz-asset  GLB 资产校验（manifest.json）
shared/        openapi.yaml（契约）、odds.json（概率与数值唯一来源，构建期打包）、shop.json
assets3d/      GLB 模型（incoming/ 放正式模型，placeholder/ 占位）
caizong/       养成交付模块（React，非独立应用）
```

关键数据流：edge 不做业务判断，所有规则（发卡、围栏停留校验、兑换扣费）在 engine；SQLite（`data/fz.db`）是 edge 侧唯一持久化。菜总出门兑换由服务端在单一事务内扣费发货。

注意：`web/src/components/scene/PackScene.tsx` 是保留的 3D 展示层（README 已知限制注明「留作后续可选展示」），当前零引用——three / @react-three/fiber / drei 三个依赖仅为它存在，不要因「无引用」误判为冗余而删除。

## 路由与健康检查

- 健康端点统一为 `/healthz`（edge 与 engine 同名）；`/readyz` 检查 DB + 引擎就绪。
- 页面路由以 `web/src/App.tsx` 为准：`/play/map`、`/play/poi/:id`、`/play/scan/:poiId`、`/play/growth`、`/play/packs`、`/play/open/:packId`、`/play/result/:packId`、`/play/collection`、`/play/card/:cardId`、`/play/exchange`、`/play/records`、`/play/settings(/preferences)`、`/play/shop`、`/play/login`、`/play/odds`。
- 坐标体系：围栏中心为 GCJ-02（高德），edge-facing 用 camelCase API。

## 数值与概率红线

- 概率/经济/限制变更需改 `engine/crates/fz-core/src/lib.rs`（weights）+ `shared/odds.json`（公示页数据源），两处必须一致（`tests/unit-contract` 校验），并记录 `configVersion` + `docs/prd-deviation.md`。
- 变更后必须 `docker compose up -d --build` 重建镜像——odds.json 是构建期打包，无热更。

## 文档索引

- `DEPLOY.md` — Docker Compose 部署（Caddy HTTPS）、局域网预览、HTTPS 硬要求。
- `docs/operations.md` — 运营手册；`docs/prd-deviation.md` — PRD 偏差记录；`docs/dependency-decisions.md` — 依赖选型。
- `docs/references/` — 归档的设计参考（ui/ 设计资产、设计稿 HTML、PRD pdf、截图）。
- `docs/caizong-expansion/` — 菜总出门扩展（link.md 同源托管契约、ownership.md、ur-bridge.md）。
- `caizong/README.md` — 菜总出门模块说明。
