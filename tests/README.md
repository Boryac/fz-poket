# tests/

FZ Poket! 的端到端测试与跨语言契约测试。

## 目录

- `e2e/` — Playwright E2E（真实模式 UI 全链路 + 真实模式 API 契约）
- `unit-contract/` — 跨语言契约测试（Node 原生 test runner）：`odds-consistency.test.ts`、`cards-consistency.test.ts`、`shop-consistency.test.ts`

## 前置条件

| 工具 | 用途 | 检查命令 |
| --- | --- | --- |
| Node.js ≥ 20 | Playwright、契约测试 | `node --version` |
| Playwright | E2E 浏览器驱动 | `npx playwright --version` |
| Chromium | Playwright 浏览器 | `npx playwright install chromium` |
| Go ≥ 1.27 | 边缘层（edge :8080） | `go version` |
| Rust (cargo) | 引擎（engine :8090） | `cargo --version` |

`node_modules` 含 `@playwright/test`（根 package.json 无 `type: module`，安装时
加 `--legacy-peer-deps`，或用 web workspace 的锁文件）。

## 运行

```bash
# 列表（配置 OK 的判据）
npx playwright test --config tests/e2e/playwright.config.ts --list

# 真实模式 UI 全链路（桌面 + iPhone 13 两个 project）
npx playwright test --config tests/e2e/playwright.config.ts tests/e2e/real-flow.spec.ts

# 真实模式 API 契约（需 edge + engine 在线）
npx playwright test --config tests/e2e/playwright.config.ts tests/e2e/real-mode.spec.ts
```

配置自动探测运行模式：检测到 Go + Rust 工具链且 `web/dist/index.html` 存在时，
Playwright 复用或启动 edge（`go run ./edge/cmd/fzd`，`ENGINE_URL=http://127.0.0.1:8090`）。
引擎请在另一终端先跑 `cargo run -p fz-service`（:8090）；
或设 `FZ_E2E_START_ENGINE=1` 让配置串联 `cargo run -p fz-service & go run ./edge/cmd/fzd`。
未满足条件时回退到 `npm --workspace web run dev`（vite :5173），但真实模式用例会 skip。

baseURL：全栈 `http://localhost:8080`，vite `http://localhost:5173`。

E2E 覆盖：

- `real-flow.spec.ts`：地图 → 景点介绍（文化故事）→ API 造包 → `/play/packs` 三型切换
  → 拖拽撕口 → 逐张翻卡 → 结算 → 图鉴。断言页面无演示/模拟文案、无 console error
  （容忍 favicon/瓦片网络噪声）。
- `real-mode.spec.ts`：session → bootstrap → checkin（围栏内采样）→ complete
  （valid=true + packId）→ open → settle → collection，用 request context 直调 API。
  断言 S 包 cards 长度 3-5、settle newCards≥1、重复 settle 幂等（newCards=0）。
  服务未起时优雅 skip 并输出提示。
- `dust-wallet.spec.ts`、`growth-module.spec.ts`：尘钱包与养成模块流程回归。
- `scene-interactive.spec.ts`、`scene-visual.spec.ts`：菜总场景交互与横竖屏视觉回归。

### 契约测试（Node 原生 runner）

```bash
node --test tests/unit-contract/*.test.ts
```

校验概率与卡池一致性（S 72/10/12/5/1、A 78/10/9/3、B 90/6/4）：

- `shared/odds.json` ↔ `engine/crates/fz-core/src/lib.rs`（`PackType::weights`）
- `shared/openapi.yaml`（`/odds` 契约键）
- `web/public/odds.json` / `edge/internal/api/content/odds.json`（两份副本与 shared 深度一致）
- `web/src/data/cards.ts`（当前卡池覆盖 N/R/SR/SSR/UR）

失败即红，CI 门禁（`.github/workflows/ci.yml` contract job）。

## 环境阻塞记录

- 若环境无 Go/Rust：E2E 自动回退 vite，`real-mode.spec.ts` 会 skip 并提示「服务未起」。
- Playwright 配置文件是 ESM（`import.meta`），而根 package.json 无
  `type: module`，因此必须带 `--config tests/e2e/playwright.config.ts` 运行，
  否则 Node 按 CommonJS 解析报 `SyntaxError: Cannot use 'import.meta'`。
- Windows Git Bash 下 `npx playwright test --list`（不带 `--config`）会误扫
  `web/tests/unit/*.test.ts`（vitest 语法），同样报模块错；务必带 `--config`。
