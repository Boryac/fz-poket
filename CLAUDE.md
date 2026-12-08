# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

FZ Poket! — 福州文旅实景收集小游戏（到场 → 停留 → 实景扫描 → 开卡包 → 图鉴）。当前卡池 63 张（60 张 PRD 卡 + 3 张扩展卡，全部解锁可抽取），PRD 目标 60 张；视觉全浅色；概率/经济变更属数值红线，走 PR + 版本记录，无运行时热更。

## 工作目录约定

- Go/Node 命令在**仓库根**执行（`edge/`、`web/`、`caizong/` 是子目录）。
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
web/ (React SPA：地图 / 开包 / 圣杯祈福 / 答题对战 / 图鉴)
  └─ HTTP / SSE
edge/ (Go 边缘服务：唯一面向浏览器的网关)
  ├─ internal/api          REST 路由与菜总同源代理（/caizong/）
  ├─ internal/auth         邮箱/密码登录与匿名会话
  ├─ internal/battle       对战房间、AI 补位、羁绊/锦囊/随机事件与月榜
  ├─ internal/store        SQLite 持久化（data/fz.db）与经济账本
  └─ internal/engineclient 调用 engine（默认 127.0.0.1:8090）
engine/ (Rust 业务规则内核)
  ├─ fz-core               定种、保底、围栏、经济、对战规则
  ├─ fz-service            内部 HTTP 服务
  ├─ fz-wasm               前端 WASM 校验构建
  └─ fz-asset              GLB 资产校验
shared/                    openapi.yaml、odds.json、shop.json
caizong/                   菜总出门养成模块（共用主账号与 SQLite）
assets3d/                  GLB 模型与 manifest.json
tests/                     unit-contract 跨语言契约 + e2e 用例
```

关键数据流：edge 不做业务判断，所有规则（发卡、围栏停留校验、兑换扣费、对战赌注/奖励档位）在 engine；SQLite（`data/fz.db`）是 edge 侧唯一持久化。菜总出门兑换由服务端在单一事务内扣费发货。答题对战进行中的房间只存内存（SSE 推送），对局头与赌注/结算记录落 `battle_matches` / `battle_stakes`。

共享经济：主程序、菜总、对战共用同一 `players` / `user_cards`。坊巷尘的真相是 `dust`（按 POI 分账求和），碎片的真相是 `fragments`（每人一行）；两处变动都写 `economy_ledger`（来源/引用/幂等键）。`cz_saves.json` 的 `dust`/`fragments` 只是服务端钱包的镜像：读取时回写总额，PUT 时只按差分落库并截断为可用余额。重复卡可用 `POST /api/v1/collection/{id}/decompose` 的 `currency=fragment` 转碎片（N1/R1/SR2/SSR6/UR12，1 碎片 = 10 尘）；`POST /api/v1/fragments/exchange` 提供幂等双向兑换；`GET /api/v1/economy/summary` / `/ledger` 是验收对账入口。迁移标记 `economy_v1`，说明与回滚见 `docs/economy-fusion.md`。

注意：`web/src/components/scene/PackScene.tsx` 是保留的 3D 展示层（README 已知限制注明「留作后续可选展示」），当前零引用——three / @react-three/fiber / drei 三个依赖仅为它存在，不要因「无引用」误判为冗余而删除。

## 开包揭示动效

- `web/src/components/scene/PackReveal.tsx` 支持任意卡背点击与按住横扫连翻；卡牌位姿/翻转由 `useRevealSprings` 统一驱动（复用 `vendor/openpack/motion.ts` 的 `createSpring`，单 rAF + external step）。
- `web/src/components/ui/rarityFx.ts` 是稀有度反馈唯一真源：卡背光环、悬停震颤、翻牌弹簧、冲击波环数、粒子数、屏闪、震屏、横幅、和弦与特写档位都从这里取；新增/调整稀有度只改这一处。
- `CardHoloLayers`（全息 glare/clearcoat/rays）配合 `usePointerHolo` 的 `--px/--py/--hyp` 工作；卡面标题、描述、铭牌必须保持 `z-10` 以上，避免被全息层糊住。
- 手动撕卡逻辑在 `web/src/vendor/openpack/pack.ts`，不要改撕口几何、`.pack-wrap` 拖拽坐标与 `pack-fx` 粒子；`.pack-foil` 只是按 alpha 剪影叠加的视觉材质层。

## 路由与健康检查

- 健康端点统一为 `/healthz`（edge 与 engine 同名）；`/readyz` 检查 DB + 引擎就绪。
- 页面路由以 `web/src/App.tsx` 为准：`/play/map`、`/play/poi/:id`、`/play/scan/:poiId`、`/play/growth`、`/play/packs`、`/play/open/:packId`、`/play/result/:packId`、`/play/collection`、`/play/card/:cardId`、`/play/exchange`、`/play/records`、`/play/settings(/preferences)`、`/play/shop`、`/play/battle`、`/play/login`、`/play/odds`、`/play/share/:id`。
- 坐标体系：POI 围栏中心与人物校验统一使用 GCJ-02（高德）；edge-facing 用 camelCase API。地图渲染按 `GET /api/v1/config` 的 `tileCrs` 自适应：OSM/`wgs84` 瓦片把 POI 转 WGS、用户 WGS 原样；高德/`gcj02` 瓦片 POI 原样、用户转 GCJ。`FZ_TILE_UPSTREAM` 含 autonavi/amap/gaode 时自动判定，`FZ_TILE_CRS` 可显式覆盖；`MapPage`/`MapCanvas` 的距离与导航仍用 GCJ。

## 数值与概率红线

- 概率/经济/限制变更需改 `engine/crates/fz-core/src/lib.rs`（weights）+ `shared/odds.json`（唯一来源），并同步 `edge/internal/api/content/odds.json`（go:embed 实际副本）与 `web/public/odds.json`（前端兜底/字体子集输入）；`tests/unit-contract` 校验多份一致，并记录 `configVersion` + `docs/prd-deviation.md`。
- 变更后必须 `docker compose up -d --build` 重建镜像——odds.json 是构建期打包，无热更。

## 答题对战（/play/battle）

- 入口：顶部导航「对战」；需登录，未登录跳 `/play/login?return=/play/battle`。
- 规则源：`engine/crates/fz-core/src/battle.rs`（角色题库偏向、赌注表、分差档位、15 秒/10 题/3 轮）；edge 通过 `GET /battle/config` 缓存读取，不在 Go 侧复制数值。
- 赌注：`N×10 / R×5 / SR×1 = 1 注`，`SSR×1 = 2 注`（胜者抽 2 张）；UR 不可下注。低稀有度必须凑齐对应张数，赌注按 `user_cards` 副本锁定，输家副本在结算事务内删除。
- 奖励：分差 1–3→R、4–6→SR、7–8→SSR、9–10→UR；抽取张数由胜者赌注决定（SSR 2 张），与分差档位叠加。奖励卡立即入图鉴，可重复持有并累计 `count`。
- 实时：`GET /api/v1/battle/events` SSE 首帧 `snapshot`，之后 `queue / matched / state / matchEnd / error`；写接口 `POST/DELETE /battle/queue`、`POST /battle/answer`、`POST /battle/forfeit` 走现有 CSRF + Auth。双方 SSE 断开 20 秒自动判负（0 题时按取消退注）。
- 房间只在内存；进程重启把遗留 `playing` 对局标记 `abandoned` 并释放赌注（`ResetBattleSessions`）。

## 文档索引

- `DEPLOY.md` — Docker Compose 部署（Caddy HTTPS）、局域网预览、HTTPS 硬要求。
- `docs/operations.md` — 运营手册；`docs/prd-deviation.md` — PRD 偏差记录；`docs/dependency-decisions.md` — 依赖选型。
- `docs/references/` — 归档的设计参考（ui/ 设计资产、设计稿 HTML、PRD pdf、截图）。
- `docs/caizong-expansion/` — 菜总出门扩展（link.md 同源托管契约、ownership.md、ur-bridge.md）。
- `caizong/README.md` — 菜总出门模块说明。
