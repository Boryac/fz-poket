# FZ Poket! 开发与验证

[中文主页](../README.md) · [English](../README.en.md) · [部署说明](../DEPLOY.md)

以下命令默认在仓库根目录运行。首次使用先执行 `npm ci`，工具链版本见[持续集成配置](../.github/workflows/ci.yml)。

## 选择运行方式

| 目标 | 命令 | 注意事项 |
| --- | --- | --- |
| 完整游戏 | `npm run lan -- --build` | 启动 Edge 和 Rust 引擎，构建两个游戏客户端 |
| 手机真机 | `npm run lan:https -- --build` | 需要 OpenSSL。手机与电脑连同一可信网络，使用终端打印的 HTTPS 地址，默认端口 8443 |
| 主站热更新 | `npm run dev` | Vite 默认端口 5173，联调时另行启动后端 |
| 菜总模块热更新 | `npm run dev:caizong` | Vite 端口 5174，代理到本机 Edge。完整登录流程请从主站 `/play/growth` 进入 |
| 管理端 | `npm run dev:admin` | 服务端配置与启动见[管理端说明](admin-portal-architecture.md) |

局域网脚本会监听所有网卡，使用 `data/fz.db` 持久化存档并将日志写入 `.lan-logs/`。按 Ctrl+C 停止。自签证书需要设备信任，浏览器未授予定位或相机权限时请检查安全上下文。普通局域网 HTTP 页面不适合测试这两项功能。

### 分别启动服务

先执行 `npm run build` 和 `npm run build:caizong`。在两个终端分别运行以下命令，访问 [Edge](http://localhost:8080/)。Go 的相对路径从 `edge/` 计算。

```bash
cargo run --manifest-path engine/Cargo.toml -p fz-service
```

```bash
go -C edge run ./cmd/fzd -web ../web/dist -db ../data/fz.db
```

手动运行 Go 服务前将环境变量 `CZ_WEB` 设为 `caizong/dist` 的绝对路径。使用脚本时自动设置。可用 `/healthz` 检查进程，用 `/readyz` 检查就绪状态。

### 临时集成环境

不要与上述服务同时占用 8080、8090 端口。集成脚本使用临时数据库，停止时会清理测试数据。

```bash
node scripts/integration/run-stack.mjs up
node scripts/integration/run-stack.mjs status
node scripts/integration/run-stack.mjs down
```

容器部署请先阅读 [DEPLOY.md](../DEPLOY.md)，使用 `docker compose config -q` 校验配置，再执行 `docker compose up -d --build`。

## 玩法与验收路径

| 场景 | 观察点 |
| --- | --- |
| 地图与到访 | 在 `/play/map` 选择地点，查看文化介绍。进入范围开始驻留，离开后取消。以页面倒计时和服务端校验为准。留影可选 |
| 开包和图鉴 | 在 `/play/packs` 选择 S、A 或 B 包。撕开后直接返回，检查图鉴仍保存所得卡牌。重复请求不能重复发放 |
| 收集与经济 | 查看卡面故事、分解重复卡、检查共享钱包。兑换规则与迁移见[经济说明](economy-fusion.md) |
| 故事与对战 | 检查白鹭开场、点灯、切章和回看。用两个测试账号验证匹配与答题 |
| 菜总出门 | 登录主账号，装包、出发、刷新恢复行程、接收明信片。详见[账号联动](caizong-expansion/link.md) |

完整路由见 [App.tsx](../web/src/App.tsx)。需要真实位置的测试请在目标地点进行。演示截图或内存夹具不能证明实地发包链路通过。

## 概率配置与发布

[概率表](../shared/odds.json)与 [Go 内嵌副本](../edge/internal/api/content/odds.json)、[前端副本](../web/public/odds.json)须保持一致。Rust 的抽取权重编译在 [fz-core](../engine/crates/fz-core/src/lib.rs) 的 `weights()` 中。修改权重时同步检查实现、更新 `configVersion` 和[版本记录](prd-deviation.md)，提交 PR 并运行契约测试。变更需重新构建相关产物，运行中的服务不会自动读取新配置。

## 质量检查

```bash
npm run check
npm test
npm run test:caizong
npm run check:admin
go -C edge vet ./...
go -C edge test ./...
cargo test --manifest-path engine/Cargo.toml --workspace
cargo clippy --manifest-path engine/Cargo.toml --workspace --all-targets -- -D warnings
node --test tests/unit-contract/*.test.ts
npm run build
npm run build:caizong
node scripts/perf/check-bundle.mjs
node scripts/perf/asset-budget.mjs
```

### 浏览器回归

先安装 Playwright 浏览器。完整 E2E 需要本地工具链、前端构建产物和引擎。检查输出中的跳过项，静态页面测试不能代替完整服务验证。

```bash
npx playwright install chromium
npx playwright test --config tests/e2e/playwright.config.ts
node caizong/tests/home-ui.mjs
node caizong/tests/trip-ui.mjs
```

后两项使用内存夹具。测试真实存档时，使用独立的本地临时环境，将 `UI_BASE` 设为 `http://127.0.0.1:8080`，执行 `node caizong/tests/life-integration.mjs`。该脚本会注册测试账号。设置 `CZ_SOAK=1` 可运行小屋五分钟动画采样。

<details>
<summary>更多场景回归与素材构建命令</summary>

以下按需选用。环境变量示例采用 Bash 语法。品牌图和字体脚本会重新生成文件。

```bash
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
```

</details>
