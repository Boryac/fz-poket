# 主程序 ↔ 菜总出门联动（v1.2 附属模块）

## 目标与边界

菜总出门是主程序 FZ Poket 的**附属模块（Module）**，不是独立应用：
没有独立注册/登录、独立服务、独立端口或独立玩家库。它由 edge 同源托管，
与主程序共用 `fz_session`、`accounts` 与 `data/fz.db`；云存档、社交、排行榜和联动兑换
都在 edge 进程内直接读写同一个 SQLite。

主程序「养成」栏是唯一入口；菜总顶栏与设置里都能返回主页面。
联动不复制密码，也不把主程序卡牌数据写进菜总存档。

## 同源宿主

```
浏览器
  /play/growth        GrowthPage：全屏 iframe /caizong/?embed=fz（未登录先提示登录）
  /caizong/*          edge 静态托管 caizong/dist（CZ_WEB）
  /caizong/api/*      edge 内 Go handler：校验 fz_session + accounts
  /api/v1/*           主程序 API
```

- 同源后只需主程序 `fz_session`；本模块不再有 `cz_session`，也没有跨进程内部接口或互信 secret。
- `/caizong/` 响应由 edge 单独放行同源 iframe：
  `X-Frame-Options: SAMEORIGIN`、CSP `frame-ancestors 'self'`；其他页面仍 `DENY/none`。
- 菜总前端使用相对资源（Vite `base: './'`）与相对 API（`src/game/apiBase.ts`），
  同一份构建既由 edge 挂在 `/caizong/`，也能用 Vite 5174 做前端开发（`/api` 代理到 edge）。
- **没有独立游戏端口**：旧 :6447 服务、`server-dist`、`cz_session` 均已删除；
  直开 `/caizong/` 只显示当前主程序账号的店，未登录则提示登录。

## 账号与存档

- `cz_saves.player_id` 直接引用主程序 `players.id`；社交表（`cz_friends`、`cz_visits`、
  `cz_mail`、`cz_wall_*`、`cz_feed`）同样只用主程序 playerId 作为主键，不复制账号。
- 进入 `/caizong/api/*` 时：无会话返回 401 `login_required`；有会话但 `accounts` 无记录
  返回 403 `login_required`。匿名主程序玩家不能创建菜总存档。
- **一个已登录主程序账号 = 一家店 = 一份服务端存档**。没有绑定表、没有匿名迁移、
  没有「属于另一个账号」的 409：登录哪个账号，就进哪个账号的店。
- 多设备登录同一主账号直接读同一份 `cz_saves`，不再有会话互顶。
- 服务端存档是唯一来源；客户端不写 localStorage，也没有重置存档接口。旧版本地缓存（`qfxfsuk-jkpm-k3`）不再读取。

## 数据流与奖励

主程序侧所有数字都读同一份服务端存档；两侧用消息握手对齐时序：

```
菜总 `initOnline → POST /caizong/api/session`（一次返回 save + linkSnapshot + catalog）→ 落地快照 → flushNow() → post `caizong:ready`
主程序收到 ready → growthSync 拉菜总快照并入账
退出：主程序发 caizong:sync-request → 菜总 flush → 回 caizong:synced → 主程序再 growthSync
```

主程序快照不再缓存，兑换后立即 `syncMain()`；切后台/关页面前也会 `keepalive` flush，
避免「菜总面板已加、主程序卡片还没变」的滞后。

**主程序 → 菜总**（菜总客户端按快照幂等应用，`save.link.claimed` 去重）

| 条件 | 奖励 |
|---|---|
| 主程序图鉴 1 张 | 坊巷尘 +10 |
| 主程序图鉴 3 张 | 坊巷尘 +30 |
| 主程序图鉴 6 张 | 坊巷尘 +60 |
| 主程序今日完成停留 | 四叶草 +2（每日一次） |
| 主程序拥有 UR《船政军舰》 | 自动解锁船政夜航隐藏地点 |

**菜总 → 主程序**（`growth/sync` 读菜总快照后自动入账，按主程序 playerId 去重）

| 条件 | 奖励（坊巷尘） |
|---|---|
| 出行 5 / 15 / 30 次 | +20 / +60 / +120 |
| 明信片 5 / 10 / 20 / 36 张 | +20 / +40 / +100 / +240 |
| 集齐 13 区县 | +150 |
| 首张奇遇明信片 | +50 |
| 菜总今日有出行 | +10（每日一次） |

**互通商店**（在菜总联动页操作；汇率与上限由 edge 唯一配置）

| 方向 | 花费 | 获得 | 上限 |
|---|---|---|---|
| 主→菜 | 20 坊巷尘 | 锅边糊便当 ×1 | 主→菜合计 80 坊巷尘/日 |
| 主→菜 | 50 坊巷尘 | 四叶草 ×2 | 同上 |
| 菜→主 | 60 坊巷尘 | 幸运符 ×1 | 1 次/日 |
| 菜→主 | 3 四叶草 | 坊巷尘 ×30 | 1 次/日 |

坊巷尘是单一钱包：菜总与主程序共用同一余额，`cz_saves` 里的 `dust` 只是同步镜像。
碎片与坊巷尘固定 1 碎片 = 10 坊巷尘，双向兑换无手续费；尘→尘兑换已移除。
主程序奖励统一入 `poi-sanfang` 尘账。

## 兑换事务与幂等

兑换不再由客户端本地扣款/回滚，全部在 edge 的单一 SQLite 事务里完成：

- **主→菜**：`SpendDustTx`（扣坊巷尘）→ `LinkDailyAddTx`（每日额度）→ `link_exchanges`
  台账 → `CZCreditRewardTx`（把尘/四叶草/便当写进 `cz_saves` JSON）→ commit；返回更新后的存档。
- **菜→主**：`CZSpendTx`（扣坊巷尘/四叶草）→ `applyLinkRewardTx`（发幸运符/坊巷尘）
  → 每日额度 → 台账 → commit；返回更新后的存档。
- 存档落库走 `CZSavePutMerged`：按 `incoming.dust - stored.dust` 差分更新主钱包，
  旧档首次读取时把 `dustMerged=false` 的尘并入钱包，服务端回传权威余额。
- 按 `requestId` 幂等：超时重试返回 `already:true` 与当前存档，不会重复扣费或发奖。
- 客户端兑换前先 `ensureSynced()` 把最新进度推到服务端，成功后就地 hydrate 服务端返回的
  `save`，再 `syncMain()` 刷新主程序余额。

## 接口

主程序（edge）：

- `GET /api/v1/growth/config`：公开；`{url:"/caizong/", available}`，
  `available` 取决于 `CZ_WEB/index.html` 是否存在。
- `GET /api/v1/growth/status`：登录；返回菜总摘要与 `url`。
- `POST /api/v1/growth/sync`：登录 + CSRF；读 `cz_saves` 快照、发放菜总→主程序奖励，返回更新后的尘。

菜总模块（edge，全部要求已注册主程序账号）：

- `POST /api/session`（save + linkSnapshot + catalog 一次返回）、`PUT /api/save`；不提供 DELETE 重置接口
- 好友 `GET/POST/DELETE /api/friends`；串门 `/api/visits`；互寄 `/api/postcard-mail`；
  全服墙 `/api/wall` 与点赞/评论/举报；`/api/leaderboard`、`/api/feed`
- `GET /api/link/snapshot`：同进程返回主程序 profile、图鉴、尘、停留、幸运符与 `catalog`
- `POST /api/link/main-to-cz`、`POST /api/link/cz-to-main`：见上节事务
- `/caizong/*` 静态：HTML `no-cache`，assets `max-age`，webp/woff2 MIME，SPA 深链回退

已删除：`/internal/link/*`、`cz_session`、独立玩家表、存档码恢复、解绑/改绑、
小院改名接口。社交仍保留 10 次/分钟/玩家限流与每日上限。

## 配置

| 环境变量 | 作用 |
|---|---|
| `CZ_WEB`（edge） | 菜总前端目录，默认 `caizong/dist`；缺失时 `growth/config.available=false` |

不再需要 `CZ_INTERNAL_URL`、`CZ_LINK_SECRET`、`CZ_EDGE_INTERNAL_URL`、`CZ_PORT`、
`CZ_DB`、`CZ_MAIN_URL/PORT/PROTO` 或 `CZ_ALLOW_STANDALONE`。
`npm run lan` 只启动 engine + edge；Docker 只构建 engine、edge、caddy 三个服务，
菜总前端在 edge 镜像的 `/srv/caizong/dist`。

## 存档兼容

菜总 `SaveData.link`（可选）：

```ts
link?: {
  mainPlayerId?: string;
  mainName?: string;
  linkedAt?: number;
  lastSyncAt?: number;
  claimed?: string[];    // 主程序→菜总里程碑
  dailyDate?: string;    // 今日主程序停留奖励日期
  exchanges?: string[];  // 旧版主→菜 requestId，仅作历史保留
}
```

`normalizeSave` 给旧档补 `claimed/exchanges`；`saveOf` 全量带出；`progressScore` 计入领取数。
`version` 仍为 1。服务端 `cz_saves` 是新表，旧 `caizong.db` 数据不会迁移。

## 失败与降级

- 菜总前端未构建（`CZ_WEB` 缺失）：`growth/config` 返回 `available:false`，养成页显示可重试错误。
- 未登录/匿名主程序账号：养成页直接显示登录提示，不加载 iframe；直开 `/caizong/` 显示登录门禁。
- 主程序会话失效：`/caizong/api/*` 返回 401 `login_required`，菜总显示登录入口，不回退到本地分叉存档。
- 后台同步失败只显示状态条提示，不锁界面；重试沿用同一 `requestId`，兑换不会重复扣费。
- 旧版 :6447 标签页/书签与旧 `k2` 本地存档都不再有效，需从主程序「养成」重新进入。