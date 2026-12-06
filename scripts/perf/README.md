# 性能与负载（W7）

本目录与 `scripts/load/` 提供 FZ Poket! 的性能预算校验与负载测试。
预算声明见 `web/public/perf-budget.json`。

## 脚本

| 脚本 | 作用 |
| --- | --- |
| `scripts/perf/asset-budget.mjs` | 审计 GLB / WebP 资产体积（单文件 + 总量） |
| `scripts/perf/check-bundle.mjs` | 校验首屏 JS（index chunk）gzip ≤ 350KB |
| `scripts/perf/lighthouse-audit.mjs` | 简化首屏计时（headless Chrome `--dump-dom`） |
| `scripts/load/k6.js` | k6 负载测试：读 200 RPS / 写 50 flows/s，30s |

## 安装

```bash
# macOS
brew install k6

# Windows（管理员 PowerShell）
choco install k6

# 或直接下载二进制：https://k6.io/docs/getting-started/installation/
```

## 运行

```bash
# 1) 资产审计（无需服务端）
node scripts/perf/asset-budget.mjs

# 2) 首屏 JS 预算（需先构建）
npm run build
node scripts/perf/check-bundle.mjs

# 3) 首屏计时（需 edge 已启动）
npm run serve   # 另一个终端
node scripts/perf/lighthouse-audit.mjs

# 4) 负载测试（需 edge 已启动）
k6 run scripts/load/k6.js
```

k6 可选环境变量：

| 变量 | 默认 | 说明 |
| --- | --- | --- |
| `K6_BASE_URL` | `http://127.0.0.1:8080` | 目标地址 |
| `K6_DURATION` | `30` | 持续秒数 |
| `K6_READ_RPS` | `200` | 读 RPS |
| `K6_WRITE_RPS` | `50` | 写 flows/s |
| `K6_POI_ID` / `K6_PACK_ID` | `poi-sanfang` / `pack-s` | 写流程业务 ID |

## 解读 summary

k6 输出形如：

```
=== FZ Poket! 负载摘要 ===
读接口 (阈值 p95 < 300ms):
  avg=... p90=... p95=... p99=... max=...
写接口 (阈值 p95 < 500ms):
  avg=... p90=... p95=... p99=... max=...
未实现端点响应（已排除出阈值）: N
阈值: 全部通过
```

- `p95` 即第 95 百分位延迟；阈值 `p(95)<300`（读）/ `p(95)<500`（写）。
- `read_error_rate` / `write_error_rate` 为每请求 0/1 写入的 gauge，阈值 `avg<0.01` 即错误率 < 1%。
- 404/501 响应（接口尚未实现，如 W1/W2 落地前）计入 `responses_not_implemented`，**不**计入错误率，避免假失败。
- k6 退出码非 0 表示有阈值失败，CI 可据此阻断。

## 当前资产审计结果（2026-12-05 复核）

- GLB：`web/public/assets3d/placeholder/pack-s.glb` 91,160B（约 89KB），符合契约；`assets3d/placeholder/pack-s.glb` 已同步为同一文件。
- WebP：143 个文件中 67 个超过 150KB 预算；`card-back.webp` 249,960B、`card-sr-03` 156,770B、`pack-s` 197,892B 仍超标，需后续压缩或调整预算口径。
