# 主副玩法经济融合：验收、迁移与回滚

本阶段把「主程序抽卡/图鉴」「菜总出门」「答题对战」收敛到同一名玩家、同一份 SQLite 数据与同一套经济事实源。首版不新增付费点，不改抽卡概率、线下打卡发卡规则。

## 1. 单一事实源

| 数据 | 唯一写入源 | 读取/镜像 |
| --- | --- | --- |
| 玩家与账号 | `players` / `accounts` / `sessions` | 主程序与 `/caizong/` 共用同一 `fz_session` |
| 卡片副本 | `user_cards`（每张副本一行） | 图鉴、菜总 UR 联动、对战赌注全部读这一张表 |
| 坊巷尘 | `dust`（按 POI 分账，`SUM` 为主钱包） | `cz_saves.json.dust`、`/api/v1/dust` 是镜像 |
| 碎片 | `fragments`（每人一行） | `cz_saves.json.fragments`、`/api/v1/dust` 是镜像 |
| 经济流水 | `economy_ledger` | `/api/v1/economy/summary`、`/api/v1/economy/ledger` |
| 菜总进度/资产 | `cz_saves`（JSON） | 主程序 bootstrap 的 `caizong` 摘要、图鉴「菜总旅途」带 |
| 对战战绩 | `battle_matches` / `battle_stakes` | `/api/v1/economy/summary` 计数、对战结算页 |

镜像不会形成第二套余额：`CZSaveView` 在返回存档前把服务端钱包总额写回 JSON；`CZSavePutMerged` 只接受客户端相对上次镜像的差分，负差分会按可用余额截断，并在同一事务里回写权威总额。

### 数据表（增量迁移，幂等）

```sql
fragments(player_id PRIMARY KEY, amount)
economy_ledger(
  id, player_id, currency, delta, balance_after,
  source, ref_type, ref_id, idem_key UNIQUE, created_at
)
```

启动时 `migrateEconomyV1` 在 `schema_meta` 写入 `economy_v1` 标记，只执行一次：

1. 为已有 `dust` 钱包写开账流水（`source=migration`）。
2. 把 `cz_saves.json` 里已有的 `fragments` 并入 `fragments` 钱包，写开账流水，并在存档里补 `fragmentsMerged=true`，避免二次合并。
3. 旧存档没有 `fragments` 字段时按 0 处理并补标记。

## 2. 闭环与规则

```
抽卡/对战奖励 ──► user_cards ──► 图鉴点亮
                      │
                      └─ 重复卡 ──► 分解为 尘 或 碎片（同一张副本只能处理一次）
                                      │
                                      ▼
                             fragments 共享钱包
                                      │
                         菜总：种子/家具/建设/出行/订单
                                      │
                      ┌───────────────┴───────────────┐
                      ▼                               ▼
              cz_saves 进度/资产              图鉴「菜总旅途」进度带
                      │                               │
                      └─ 里程碑/每日出行 ──► 坊巷尘（反哺主钱包）
```

- 重复卡分解：`POST /api/v1/collection/{cardDefId}/decompose`，请求体
  `{"count": N, "currency": "dust" | "fragment"}`。默认 `dust`。
- 尘/碎片奖励：`dustPerDuplicate` = N2/R6/SR20/SSR60/UR120；
  `fragmentsPerDuplicate` = N1/R1/SR2/SSR6/UR12。
- 固定汇率：`1 fragment = 10 dust`，服务端幂等兑换
  `POST /api/v1/fragments/exchange`
  `{"direction":"dust-to-fragments"|"fragments-to-dust","count":N,"requestId":"..."}`。
- 幂等：分解以 `user_cards.decomposed` + 账本 `decompose:<user_card_id>` 双保险；
  兑换以 `economy_ledger.idem_key`；菜总存档以 `cz_sync:<version>:currency`。
- 每日分解上限继续使用 `card_decompose_log` 的「尘等值」预算，碎片转换不能绕过上限。

## 3. 验收清单

| # | 验收项 | 证据 |
| --- | --- | --- |
| 1 | 主/副玩法看到同一份卡片、尘、碎片 | `GET /api/v1/economy/summary` 同时返回 `cards`、`dust`、`fragments`、`caizong`；图鉴页头显示尘/碎片，正文显示「菜总旅途」；菜总顶栏读 `cz_saves.json.fragments` 镜像，镜像由服务端钱包回写 |
| 2 | 重复卡可转碎片，且同一张不能重复转 | `TestDecomposeToFragmentsIdempotent`（store）、`TestDecomposeToFragmentsEndpointIdempotent`（API） |
| 3 | 碎片可在副玩法消耗，主侧余额同步，账本可追溯 | 菜总本地 `transact` → `/caizong/api/save` 差分落 `fragments`；`GET /api/v1/economy/ledger?currency=fragment` 返回 `cz_sync`/`decompose`/`fragment_exchange` 流水 |
| 4 | 副玩法进度反哺主玩法展示且不绕规则 | 主程序 bootstrap `caizong` 摘要 + 图鉴进度带；菜总里程碑/每日出行只通过 `cz_milestones` / `cz_daily` 账本入尘，不直接写 `user_cards` |
| 5 | 刷新/重登/重启后一致；旧档迁移可对账 | `TestEconomyPersistsAcrossReopen`、`TestMigrateEconomyAdoptsLegacyData`、`TestCZSaveLegacyFragmentsMergedOnce`；真实库启动后 `economy_v1` 标记与开账流水 |
| 6 | 自动化测试覆盖关键流程 | `cd edge && go test ./...`；`cd engine && cargo test --workspace`；`cd web && npm test`；`cd caizong && npm test` |
| 7 | 验收文档与回滚说明 | 本文件；构建门禁 `go vet ./...`、`npm run check`、`npm run build` |

### 演示路线

1. 用已注册账号登录（本地真实库示例：`<REDACTED>`）。
2. 打开 `/play/collection` → 选一张持有 `×2` 以上的卡 → 点「转 +N 碎片」。
3. 页头碎片数立即变化；打开 `GET /api/v1/economy/ledger?currency=fragment` 可见 `source=decompose`。
4. 进入 `/play/growth`，在菜总里消耗碎片（种子/家具/建设/出行），顶栏碎片立即扣减。
5. 返回主程序图鉴：页头碎片与菜总顶栏一致；刷新页面仍一致。
6. 重启 edge 后重复第 5 步；`economy_ledger` 仍有完整来源/去向。
7. 用两个浏览器登录两个账号进 `/play/battle` 打一局：胜者奖励卡进入同一 `user_cards`，图鉴计数增加。

## 4. 迁移步骤（线上/本地）

1. 停 edge 进程（避免迁移中并发写）。
2. 备份数据库：
   ```bash
   sqlite3 data/fz.db ".backup 'data/fz-backup-<日期>.db'"
   ```
3. 部署新 edge 二进制并启动。迁移是纯增量：
   - 新表 `fragments`、`economy_ledger`；
   - 不改现有表结构，不删数据；
   - 首次启动写 `economy_v1` 并将旧存档碎片并入钱包。
4. 核对：
   ```sql
   SELECT COUNT(*) FROM economy_ledger WHERE source = 'migration';
   SELECT player_id, amount FROM fragments;
   ```
   对每个有旧档的玩家，`fragments.amount` 应等于迁移前 `cz_saves.json.fragments`（无旧档则为 0）。
5. 抽查主程序 `GET /api/v1/economy/summary` 与菜总顶栏尘/碎片一致。

## 5. 回滚

- **数据回滚**：停服务，恢复迁移前备份覆盖 `data/fz.db`（连同 `-wal`/`-shm` 一并移走），再启动旧版本二进制。新表是附加表，旧代码不读取，理论上可直接回退代码而保留新表；若要彻底干净，回滚后删除 `fragments`、`economy_ledger` 并删除 `schema_meta` 的 `economy_v1`。
- **代码回滚**：本次改动集中在 `edge/internal/store/{economy.go,cz_dust.go,settle.go,shop.go,exchange.go}`、`edge/internal/api/{economy.go,handlers.go,caizong.go,link.go,api.go}`、`web/src/{pages/CollectionPage.tsx,store/useGameStore.ts,api/*}`、`caizong/src/game/online.ts` 与三份 `odds.json`。按文件回退即可；数据库保留新表不影响旧逻辑。
- **注意**：迁移已经改写旧 `cz_saves.json`（补 `fragmentsMerged` 并把 `fragments` 写为钱包值、版本 +1）。若回滚到不识别 `fragmentsMerged` 的旧客户端，字段会被忽略，余额仍以 JSON 中的数值显示，不会丢失。

## 6. 已知边界

- 菜总客户端仍是本地预测 + 存档差分的既有模型；服务端负责权威余额、负差截断与账本。若需要完全禁止客户端伪造收入，应把菜总每个奖励动作改为服务端结算，属下一阶段。
- 进行中的对战房间仍在内存；进程重启后未结算对局标记 `abandoned` 并释放赌注，这是既有行为。
- 本阶段不做支付、运营后台、跨实例账本；SQLite 单写者与单实例假设不变。