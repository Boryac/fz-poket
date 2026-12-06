# 菜总出门 × 主项目：UR 联动协议（v1.2 附属模块）

> 正式链路是**服务端按主程序图鉴计算**：菜总不再接受 URL、postMessage 或 `window.caizong` 的客户端解锁。
> edge 在每次 session / save 时用主程序 `user_cards` 覆盖菜总存档的 `urCards` / `hiddenUnlocks`。

## 1. 数据流

```text
主程序图鉴（user_cards）──► edge normalizeCZUR（同进程，同一 SQLite）
                                │
                                ├─ POST /caizong/api/session 返回的 save
                                └─ PUT  /caizong/api/save 落库前覆盖
                                           │
                                           ▼
                             urCards: ['card-ur-02-chuanzheng']
                             hiddenUnlocks: ['hidden-chuanzheng-night']
                             隐藏地点「船政旧船坞」解锁
```

服务端映射见 `edge/internal/api/caizong.go` 的 `czURScenes`（2026-12-05 口径：5 张 UR 各配一个独特特殊事件）：

| 主程序 UR 卡 id（卡名） | 菜总隐藏地点（特殊事件） |
|---|---|
| `card-ur-02-chuanzheng`（船政军舰） | `hidden-chuanzheng-night`（船政旧船坞） |
| `card-ur-01-sanfang-qixiang-night`（三坊七巷灯会） | `hidden-sanfang-lantern`（三坊七巷灯会巷） |
| `card-ur-02-min-river-light-show`（闽江两岸灯光秀） | `hidden-minjiang-lights`（闽江灯光秀夜航） |
| `card-ur-03-twin-pagodas`（双塔同框） | `hidden-twin-pagodas`（双塔月夜） |
| `card-ur-04`（闽安古镇） | `hidden-minan-ancient`（闽安古镇夜） |

## 2. 规则

- 客户端字段 `urCards` / `hiddenUnlocks` 只作为展示，PUT 后会被服务端覆盖，伪造无效。
- 重复拥有/重复下发不会重复解锁；隐藏地点进度保存在服务端存档。
- 菜总 UR 目录 id 必须存在于主程序 63 张卡池，契约测试：`tests/unit-contract/ur-bridge.test.ts`。
- 5 张 UR 的事件叙事、触发条件、奖励、进度字段各不相同，禁止同模板换皮；触发条件统一为「用户拥有该 UR 卡」，由服务端按 `OwnedCardDefs` 判定。

## 3. 当前 UR 目录（5 张）

### 3.1 船政军舰 → 船政旧船坞（既有，行为不变）

| 字段 | 值 |
|---|---|
| 卡 id | `card-ur-02-chuanzheng` |
| 卡名 | 船政军舰 |
| 稀有度 | UR |
| 主项目 POI | 马尾船政 |
| 隐藏地点 | `hidden-chuanzheng-night` 船政旧船坞 |
| 奇遇明信片 | `postcard-sp-01-chuanzheng-night`（UR）、`postcard-sp-02-chuanzheng-dock`（SSR） |
| 奇遇笔记 | `note-chuanzheng-01` / `02` / `03` |
| 奖励额度（`rewardDust`/`rewardFragments`） | 55 / 20 |
| 集齐后重复额度（`repeatDust`/`repeatFragments`） | 40 / 18 |

### 3.2 其余 4 张 UR（2026-12-05 新增）

| 卡 id（卡名） | 隐藏地点 | 奖励额度 dust/fragments | 重复额度 dust/fragments | 笔记 |
|---|---|---|---|---|
| `card-ur-01-sanfang-qixiang-night`（三坊七巷灯会） | `hidden-sanfang-lantern` 灯会巷 | 60 / 24 | 45 / 18 | `note-sanfang-01`/`02`/`03` |
| `card-ur-02-min-river-light-show`（闽江两岸灯光秀） | `hidden-minjiang-lights` 灯光秀夜航 | 80 / 30 | 60 / 22 | `note-minjiang-01`/`02`/`03` |
| `card-ur-03-twin-pagodas`（双塔同框） | `hidden-twin-pagodas` 双塔月夜 | 55 / 20 | 40 / 15 | `note-pagodas-01`/`02`/`03` |
| `card-ur-04`（闽安古镇） | `hidden-minan-ancient` 古镇夜 | 70 / 26 | 50 / 19 | `note-minan-01`/`02`/`03` |

- 奖励类型限于既有经济与收藏体系（明信片/印章/碎片/尘/笔记/成就），不产生第二钱包、不引入新货币、不绕过每日分解上限。
- 奖励额度在 `caizong/src/game/data.ts` 的 `SPECIAL_DESTINATIONS` 中按事件配置（`rewardDust`/`rewardFragments`/`repeatDust`/`repeatFragments`），由 `resolveSpecialTrip` 消费。
- 进度字段：解锁态 `hiddenUnlocks`（服务端覆写）、出行计数 `stats.hiddenTrips`、各事件出行次数 `specialVisits[sceneId]`（随存档持久化）。

## 4. 隐藏地点行为

- 解锁后不进入普通「散步范围」列表，也不占 13 区县护照计数。
- 每次送菜总出门先独立掷一次隐藏判定：首次 50%，之后 20%；命中则整趟前往隐藏地点，单趟约 5 小时（摇椅/便当修正仍生效）。
- 隐藏地点使用固定特殊剧情（5 段），不套用普通旅途的随机挫折/补给。
- 归来按顺序补齐：第 1 次带第一张奇遇明信片 + 第 1 篇笔记，第 2 次带第二张明信片 + 第 2 篇笔记，第 3 次带第 3 篇笔记；集齐后重复前往给额外尘/碎片。
- 奇遇明信片只出现在「奇遇」册；图鉴在拿到第一张前不显示任何奇遇卡位。
