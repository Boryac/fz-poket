# FZ Poket!

> 走到榕城处，拆开有福卡。

福州文旅实景收集小游戏：到场 → 停留 → 实景扫描 → 获得专属卡包 → 开包 → 图鉴，并可用图鉴卡牌进行福州文化答题对战。
卡牌价值来自亲自到达的物理门槛——到场、停留、实景扫描，三步缺一不可。

## 技术栈

- **Go 边缘层**（`edge/`）：HTTP、静态托管、匿名会话、SQLite 持久化、限流、SSR 落地/分享页。
- **Rust 引擎**（`engine/`）：定种/保底/地理围栏/停留/经济，全部业务规则，服务端权威。无状态，编译 native + WASM。
- **React 19 + TS**（`web/`）：表现层。Leaflet 地图 + 真实 GPS 定位、openpack SVG 撕包 + 3D 翻牌、card-foil 稀有卡、framer-motion 动效、自托管开源字体。
- 部署：Docker Compose（Go + Caddy 自动 HTTPS）。

## 目录结构

```
edge/        Go 边缘层（cmd/fzd + internal/{api,auth,store,engineclient,share,feed}）
engine/      Rust 工作区（fz-core 规则 / fz-service 内部服务 / fz-wasm / fz-asset 校验）
web/         React SPA（src/{pages,components,hooks,store,api,data,game,audio,lib,styles,vendor}）
shared/      OpenAPI、odds.json（概率与数值唯一来源）、shop.json
assets3d/    GLB 模型（incoming 放正式模型，placeholder 占位）+ manifest.json
scripts/     素材优化、占位 GLB 生成、集成/压测脚本、菜总素材管线
docs/        参考项目评估、依赖决策、PRD 偏差、运营手册、菜总扩展文档、设计参考
```

## 快速开始

三终端（Node/Go 在仓库根执行；cargo 命令需进入 `engine/`）：

```bash
# 1. 前端（另开终端）
cd web && npm install && npm run dev        # http://localhost:5173

# 2. Rust 引擎（另开终端）
cd engine && cargo run -p fz-service          # 127.0.0.1:8090

# 3. Go 边缘（另开终端）
go run ./edge/cmd/fzd                        # 127.0.0.1:8080
# 打开 http://localhost:8080（edge 托管 SPA 静态产物；无 web/dist 时回退占位落地页）
```

一键脚本（engine + edge 双进程起停，自动等 `/healthz` 就绪）：

```bash
node scripts/integration/run-stack.mjs up     # 启动全栈
node scripts/integration/run-stack.mjs status  # 探测健康状态
node scripts/integration/run-stack.mjs down   # 停止并清理临时 db
```

无 Docker 也能跑以上本地流程；Docker 全流程见 DEPLOY.md。

局域网预览（构建产物 + release 引擎 + Go 边缘，监听 `0.0.0.0:8080`）：

```bash
npm run lan -- --build       # 终端会打印 http://<电脑局域网 IP>:8080
npm run lan:https -- --build # 手机真机定位：https://<电脑局域网 IP>:8443（自签名证书，首次需接受警告）
```

数据持久化在 `data/fz.db`，日志在 `.lan-logs/`，`Ctrl+C` 停止；手机与电脑需在同一 Wi-Fi。浏览器要求 HTTPS 或 localhost 才允许定位/相机；HTTP 局域网可浏览地图与开包，但无法获取真实 GPS，手机真机测试请使用 `lan:https` 或 DEPLOY.md 的 Caddy HTTPS 方案。

### 菜总出门（养成页附属模块）

```bash
npm run lan -- --build       # 构建 engine + edge + 菜总前端，同源 /caizong/
npm run build:caizong        # 只重建菜总前端（产物 caizong/dist，由 edge 托管）
```

菜总出门不是独立应用：它由 edge 同源托管在 `/caizong/`，只认已登录的主程序账号。一份主程序账号对应一份小店存档，没有独立注册/登录、独立端口或独立数据库。主程序底部「养成」直接进入，支持图鉴/明信片/出行互通与每日限额兑换；兑换由服务端在单一事务内扣费发货。未登录时养成页会提示先登录主程序。详见 [`caizong/README.md`](caizong/README.md) 与 [`docs/caizong-expansion/link.md`](docs/caizong-expansion/link.md)。

## 体验动线（约 2 分钟）

准备：本地全栈 `npm run lan -- --build`（edge `:8080` + engine `:8090`），或 Docker `docker compose up -d --build` 后访问 `http://localhost:8080/play/map`。真实定位需要 HTTPS 或 localhost；HTTP 局域网仅可浏览页面与已有卡包。

1. **地图**：打开 `/play/map`，地图以当前位置为心、zoom 16；FROM 起点与 TO 目的地均可自选。
2. **景点介绍**：点地点卡进入 `/play/poi/:id`，阅读景点文化故事、到访提示与可收集卡牌。
3. **到点停留**：进入景点围栏后自动开始随机驻留计时（15–40 分钟）；保持在范围内，计时结束卡包自动出现；离开范围计时取消，可重复触发。
4. **开包**：在「开包」页按 S/A/B 三种卡包类型切换，选择待开卡包 → 拖拽封口撕开 → 卡背弹出 → 逐张点击 3D 翻牌（稀有度升序，SR+ 可「检视」看 foil）。
5. **结算**：NEW 标 → 入库 → 卡册图鉴展示舞台/筛选。
6. **卡牌故事**：图鉴选择卡牌 → 查看详情，阅读卡牌背后的福州文化故事。
7. **兑换**：坊巷尘可在兑换页换取未拥有的卡牌（120 尘/张，不限次数）。
8. **共享经济**：图鉴重复卡可分解为坊巷尘或碎片；碎片与菜总共用同一钱包（1 碎片 = 10 尘），每笔变动写入可追溯账本。验收与迁移见 [`docs/economy-fusion.md`](docs/economy-fusion.md)。

页面路径以 `web/src/App.tsx` 路由为准（当前路由已实现）：`/play/map`、`/play/poi/:id`、`/play/scan/:poiId`、`/play/growth`（养成）、`/play/packs`、`/play/open/:packId`、`/play/result/:packId`、`/play/collection`、`/play/card/:cardId`、`/play/exchange`、`/play/records`、`/play/settings`（我的）、`/play/settings/preferences`（设置子页）、`/play/shop`（商店）、`/play/login`、`/play/odds`、`/play/share/:id`。

## 概率热更口径（无真正热更）

引擎权重硬编码于 `engine/crates/fz-core/src/lib.rs` 的 `weights()`；`shared/odds.json` 是唯一配置源，`edge/internal/api/content/odds.json` 是 `go:embed` 实际打包副本，`web/public/odds.json` 供前端兜底与字体子集提取，三份必须一致（契约测试校验）。变更（哪怕文案）均需 `docker compose up -d --build` 重建镜像；概率/经济/限制属数值红线，走 PR + 文档版本记录（`configVersion` + `docs/prd-deviation.md`），无运行时热更。详见 DEPLOY.md 第 4 节与 docs/operations.md。

## 已知限制（详见 docs/）

- 视觉全浅色（按设计稿 tokens，未采用 PRD 第 8 章深色液态玻璃）。
- 当前卡池 63 张（60 张 PRD 卡 + 3 张扩展卡，全部 unlocked 可抽取；含 R 卡，R 权重独立配置）；PRD 目标 60 张。
- 轻 3D 保留在资产层：`assets3d/pack-s.glb`（143 KB / 35k tris，PackFront 平面 UV + 卡包美术贴图）已接入并被校验；按产品要求，开包首屏**不展示 3D 模型**，直接进入 openpack SVG 撕包 + 卡牌 3D 翻面，`PackScene.tsx` 留作后续可选展示。
- 实景扫描为可选的到访留影，不作为卡包发放条件；卡包由真实 GPS 围栏与停留时长触发。
- 真实 GPS / 相机需要 HTTPS（Geolocation/Camera secure context）；局域网 HTTP 仅可浏览页面与使用已有卡包。
- 账号体系：邮箱/用户名 + 密码（Argon2id）已接入；未登录仍可用匿名会话，登录后跨设备恢复同一进度。无邮件验证/找回密码，提供恢复码与登录后改密。
- 导航「开始导航」跳转高德 URI（GCJ-02），不内置高德 SDK；地图页「商店」是唯一的商店入口，进入独立商店子页。
- ScanPage 保留直达路由，但不再由「开始导航」进入；停留发奖链路不变。
- 健康端点统一为 `/healthz`（edge 与 engine 同名；compose 内网 `http://localhost:8080/healthz`，engine 直连 `http://127.0.0.1:8090/healthz`）。

## 验收命令

```bash
# Rust 引擎（工作目录 engine/）
cargo test --workspace
cargo clippy --workspace --all-targets -- -D warnings   # CI 门禁

# Go 边缘（工作目录 edge/）
go vet ./...
go test ./...

# 前端（工作目录 web/，或仓库根 npm --workspace web）
npm install && npm run check     # tsc -b && eslint . --max-warnings=0
npm test                          # vitest run（jsdom）

# 跨语言契约（仓库根，Node 原生 test runner）
node --test tests/unit-contract/*.test.ts

# E2E（仓库根；全栈模式自动起 edge，engine 需先起或设 FZ_E2E_START_ENGINE=1）
npx playwright test --config tests/e2e/playwright.config.ts

# 一键起停全栈（engine + edge）
node scripts/integration/run-stack.mjs up && node scripts/integration/run-stack.mjs status

# UI 截图/交互回归（独立 Chromium，不依赖本机浏览器）
node scripts/ui-shots.mjs            # 默认 vite :5173
UI_BASE=http://127.0.0.1:8080 node scripts/ui-shots.mjs
node scripts/ui-shot-torn.mjs        # 拖拽撕包，截 A2
node scripts/ui-audio.mjs            # BGM 生命周期回归
node scripts/ui-desktop.mjs          # 横版布局回归
node scripts/ui-empty-packs.mjs      # 空态截图
node scripts/ui-gps-dwell.mjs        # 真实定位驻留回归
node scripts/ui-shop.mjs             # 商店页回归
node scripts/ui-flow.mjs             # 全链路 UI 冒烟（地图→地点卡→停留→撕包→翻牌→结算）
node scripts/ui-map-flow.mjs         # 地图展开/复位、起点候选、高德外链、地点卡
node scripts/ui-reveal.mjs           # 撕包后逐张翻牌 + 稀有卡检视
node scripts/ui-auth-flow.mjs        # 真实模式注册/登录/退出/刷新（需 edge :8080）
node scripts/brand.mjs               # 生成 favicon/OG/manifest（logo 仅站点信息使用）
node scripts/build-fonts.mjs         # 字体子集化 woff2（需 fonttools）

# Docker（本机无 Docker 时跳过，本地三终端流程等价）
docker compose config -q
docker compose up -d --build
curl -fsS http://localhost:8080/healthz   # {"status":"ok"}
curl -fsS http://localhost:8080/readyz    # DB + 引擎就绪
```

E2E 无 Go/Rust 工具链或未构建 `web/dist` 时，playwright.config.ts 自动降级为 Vite 静态页模式（`:5173`）；real-mode 项目需全栈服务可达，否则自动 skip。

本项目依据 [Prosperity Public License 3.0](LICENSE) 开源。
