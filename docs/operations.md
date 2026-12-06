# 运营手册（最小集）

面向运营/值守角色。本期无后台管理系统，所有运营动作基于 CLI + SQLite + 配置文件。

## 1. 每周看板（北极星）

**北极星指标：周活跃收集者数**（本周内至少完成 1 次「到场→停留→入账」闭环的去重匿名会话数；实景扫描为可选留影，不参与发卡）。

每周一拉一次：

```bash
docker compose exec edge sh -c 'sqlite3 /srv/data/fz.db "
  SELECT COUNT(DISTINCT player_id) FROM checkins
  WHERE completed_at > strftime(\"%s\", \"now\", \"-7 days\");"'
```

辅助指标（同一查询思路，按需加 WHERE）：

| 指标 | SQL 思路 | 健康区间（示例） |
| --- | --- | --- |
| 打卡转化率 | 完成打卡数 / 开始打卡数（checkins.result='success' vs 'pending'） | ≥ 60% |
| 打卡失败 Top 点位 | `SELECT poi_id, COUNT(*) FROM checkins WHERE result = 'failed' GROUP BY poi_id ORDER BY 2 DESC LIMIT 5` | 失败集中在 1-2 个点位属正常；分布散说明围栏/停留参数问题 |
| 风控触发分布 | 失败原因 fail_reason 聚合（围栏外/速度超限/精度不足/停留不足） | 围栏外占多数属正常；速度/精度类突增说明有脚本化作弊 |
| 开包率 | packs.opened_at 非空 / packs.granted_at 总数 | ≥ 70% |
| 尘经济水位 | SUM(dust.amount) 总量 / 周兑换次数 | 兑换过频说明 SR 投放不足 |

看板结论三选一：**加点位**（Top 失败点位移出围栏）、**调参数**（围栏/停留，见 odds.json limits）、**加内容**（卡池扩充）。

## 2. 配置版本化

- 唯一配置源：`shared/odds.json`（`configVersion` 形如 `2026-12-04.1`）。
- 任何变更（哪怕文案）都 bump `configVersion`，并在 `docs/prd-deviation.md` 数值红线段保留一行记录（日期 + 变更项 + 新值）。
- 概率表（weights）、经济（economy）、限制（limits）属于**数值红线**，变更必须同时改 `engine/crates/fz-core/src/lib.rs` 的 `weights()`（引擎硬编码，无运行时配置文件）——这是代码变更，走 PR + CI，不是运维热更。
- `edge/internal/api/content/odds.json`（API `go:embed` 实际副本）与 `web/public/odds.json`（前端兜底/字体子集输入）均必须与 `shared/odds.json` 逐数一致，契约测试覆盖。

## 3. 概率变更流程（正式）

1. 运营提出变更（例：S 包 SR 12% → 10%，SSR 5% → 7%）。
2. PRD 合规审查：对照 `docs/prd-deviation.md` 数值红线与公示口径，不得单方改概率而公示页不动。
3. 一 PR 五改：`shared/odds.json`、`engine/crates/fz-core/src/lib.rs`、`edge/internal/api/content/odds.json`、`web/public/odds.json`、`docs/prd-deviation.md`。
4. CI 全绿（engine test + clippy、web contract）。
5. 合并后 `docker compose up -d --build` 生效（构建期内化，无热更）。
6. 回滚：`git revert` + 重新构建（数据卷不动，玩家档不受影响）。

## 4. 值守速查

| 场景 | 命令 |
| --- | --- |
| 服务状态 | `docker compose ps` |
| 边缘日志 | `docker compose logs -f edge` |
| 引擎日志 | `docker compose logs -f engine` |
| 健康检查 | `curl -fsS http://localhost:8080/healthz` |
| 数据备份 | `docker run --rm -v fz-data:/data alpine tar czf - -C /data fz.db > fz-$(date +%F).tar.gz` |
| 停机维护 | `docker compose stop`（卷保留）→ 修完 `docker compose start` |
| 彻底下线 | `docker compose down`（保留卷）；`-v` 删卷（清库，慎用） |

## 4b. 健康端点对账注记

健康端点统一为 `/healthz`（edge `edge/internal/api/api.go` 与 engine `engine/crates/fz-service/src/main.rs` 同名同形，均返回 `{"status":"ok"}`）。compose 内网探活 `http://localhost:8080/healthz`，engine 直连 `http://127.0.0.1:8090/healthz`（`scripts/integration/run-stack.mjs` 同口径）。edge 的 `/readyz` 会同时检查 SQLite 与 Rust 引擎，可直接用于运维探活；`/metrics` 尚未实现。

地图瓦片基准由 `FZ_TILE_UPSTREAM` 自动判定（含 autonavi/amap/gaode → `gcj02`，其余 → `wgs84`），可用 `FZ_TILE_CRS=gcj02|wgs84` 显式覆盖；`GET /api/v1/config` 会把 `tileCrs` 与 attribution 下发给前端。

## 5. 风控口径（服务端权威）

围栏（S/A/B 级 150/300/500m）、随机驻留时长（统一 15–40 分钟，可用 FZ_STAY_MIN_SEC/FZ_STAY_MAX_SEC 覆盖）、速度（≤15km/h）、精度（≤65m）全部由 Rust 引擎裁决，前端只展示。运营侧不干预单次判定；发现批量异常（同一 IP 段高频打卡）才在 Caddy/系统层处理；账号体系（邮箱/用户名 + 密码）已接入，但本期无后台管理与封禁体系。

## 6. 已知限制

- 无后台管理界面，报表靠 SQL；后续可加 `edge` 内置 admin API（不在本期范围）。
- 匿名会话无封禁维度，风控仅到参数层。
- 看板数据依赖 checkins 表完整性；迁移/回滚期间数据冻结。
