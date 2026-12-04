# scripts/integration — 全栈集成冒烟

一键起停 FZ Poket! 全栈并跑 API 级垂直切片。

```
engine :8090 (Rust, cargo run -p fz-service)
edge   :8080 (Go,  go run ./edge/cmd/fzd)
```

## 依赖

| 工具 | 版本 | 说明 |
| --- | --- | --- |
| Go | 1.27.x | edge（`go.mod` 要求 go1.27） |
| Rust | 1.99.x | engine（edition 2024 workspace） |
| Node | 24.x | 仅用原生 `http`/`child_process`，零运行时依赖 |

首次 `up` 会编译 engine 与 edge，耗时取决于本机；之后命中 cargo/go 缓存。

## 用法

```bash
# 起栈（轮询 /healthz，30s 超时）
node scripts/integration/run-stack.mjs up

# 垂直切片：session → checkin → pack → open → settle → collection
node scripts/integration/vertical-slice.mjs

# 查健康
node scripts/integration/run-stack.mjs status

# 停栈（SIGTERM + 端口兜底清理 + 删临时 db）
node scripts/integration/run-stack.mjs down
```

环境变量（可选）：

- `FZ_INTEGRATION_READY_TIMEOUT_MS`：健康等待超时，默认 `30000`
- `FZ_INTEGRATION_LOG_DIR`：日志目录，默认 `<repo>/.integration-logs`
- `FZ_EDGE_URL` / `FZ_ENGINE_URL`：覆盖切片目标地址

产物（均不入库，`*.log`/`*.db*` 已在 `.gitignore`）：

- `.integration-logs/engine.log`、`.integration-logs/edge.log`
- `.integration-logs/fz.db`（临时 SQLite，`down` 时删除）

## 垂直切片说明

脚本按 `shared/openapi.yaml` 的字段名断言；实际响应字段不同时**按实际响应适配**并在结束时打印差异清单（不修改 openapi）。

edge 侧接口未实现（返回 `501 not_implemented`）时，相关步骤**降级直连 engine** 验证核心逻辑（围栏/停留/速度复算、开包数量区间），并在报告中注明待 W1/W2 接线，避免假绿。

采样构造：围栏中心 GCJ-02 (26.0853, 119.2964)，50 个样本，间隔 2000ms，accuracyM=10，speedKmh=0，中心 ±0.0005° 抖动（仍在 150m 围栏内）。

## 常见失败

| 现象 | 原因 | 处置 |
| --- | --- | --- |
| `engine 未在 30000ms 内就绪` | 首次编译慢，或 engine 端口被占 | 调大 `FZ_INTEGRATION_READY_TIMEOUT_MS`；`netstat -ano \| findstr :8090` 查占用 |
| `edge 未在 30000ms 内就绪` | edge 编译失败或端口被占 | 看 `.integration-logs/edge.log`；`8080` 被占时先结束占用进程 |
| `edge 编译失败：pattern all:web: no matching files found` | `edge/internal/api/web` 目录缺失（`//go:embed all:web` 无匹配文件） | 这是 edge 侧构建问题，需补 `internal/api/web` 占位目录或改 embed 路径 |
| `POST /api/v1/checkins → 501 not_implemented` | edge W1 尚未接线 | 属预期；engine 校验会通过，切片按降级路径继续 |
| `POST /api/v1/packs/{id}/open → 501 not_implemented` | edge W2 尚未接线 | 同上 |
| `GET /api/v1/collection → 404` | 图鉴路由未接线 | 属预期 |
| `down` 后端口仍占用 | Windows `kill('SIGTERM')` 等价 TerminateProcess，Go 收不到优雅信号 | 脚本已按端口兜底清理；仍占用则手动 `taskkill /PID <pid> /F` |
| 端口 8080/8090 被系统保留 | Hyper-V/WSL 保留端口段 | 换端口需同步改脚本中的 `EDGE_URL`/`ENGINE_URL`（engine 端口硬编码在 `fz-service/src/main.rs`，改端口需动 engine） |

## 当前已知差异（截至交付时）

edge 侧 W1/W2 尚未接线，以下接口为 501 桩：

- `POST /api/v1/checkins`、`POST /api/v1/checkins/{id}/complete`
- `POST /api/v1/packs/{id}/open`、`POST /api/v1/packs/{id}/settle`
- `GET /api/v1/collection`、`GET /api/v1/pois`、`GET /api/v1/records`、`GET /api/v1/leaderboard`、`GET /api/v1/odds`、`POST /api/v1/cards/{id}/dust`、`POST /api/v1/exchange`

engine 侧字段与 openapi 的差异（切片已适配）：

- engine `/checkin/validate` 响应为 snake_case（`accumulated_sec`），openapi 期望 camelCase（`accumulatedSec` 未声明，complete 响应才有）
- engine `/gacha` 入参为 snake_case（`seed_hex`/`pack_type`/`ur_unlocked`），与 openapi 的 edge 层 camelCase 不同属正常分层差异
