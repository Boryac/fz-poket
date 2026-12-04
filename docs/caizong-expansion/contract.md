# 菜总出门 v0.4 扩展契约（已冻结）

> 共享层由主线程实现并冻结。**功能 agent 禁止修改**以下文件：
> `src/game/{types,data,logic,store,online,modifiers,featureHooks,calendar}.ts`、
> `src/App.tsx`、`src/screens/*`、`src/components/{Icons,Slot,FeatureSheetHost,Sheet,InfoTip,TopBar,BottomNav,AchievementsSheet,SettingsSheet}.tsx`、
> `src/styles/global.css`、`src/features/{index,slots}.ts`、`package.json`、锁文件、README、`tests/logic.test.ts`、`tests/features/contract.test.ts`。
> 唯一例外见 ownership.md 的「独占可改」列。

## 你能用的 API（全部已实现并通过 45 条测试）

### 1. 状态读写：`useGame.getState().transact(fn)`
```ts
import { useGame } from '../../game/store';
useGame.getState().transact((s) => ({ tickets: (s.tickets ?? 0) + 1 }));
// 钩子链里推荐函数补丁（拿最新状态，避免覆盖别的特性）：
api.transact((s) => (cur) => ({ tickets: (cur.tickets ?? 0) + 1 }));
```
transact 自动结算成就。读状态用 `useGame((s) => s.xxx)`（组件）或 `useGame.getState()`（逻辑）。

### 2. 数值修正：`registerMods(name, fn)`（src/game/modifiers.ts）
```ts
registerMods('titles', (save, ctx) => ({
  travel: { rarityTilt: 0.2, durationFactor: 0.95, tierBias: [0,0,0.05], seasonBoost: 1, encounterDelta: 0, soakFactor: 1, setbackDelta: 0 },
  garden: { growFactor: 1, yieldFactor: 1.1 },
  visitor: { giftFactor: 1.1, delayFactor: 0.9 },
}));
```
- 只返回你需要的字段；缺省=中性。合并规则：加法项相加、乘法项相乘，最后统一 clamp（护栏见 modifiers.ts）。
- `ctx = { now, season, weather }`，season/weather 来自真实日期（calendar.ts）。
- 出行/菜园/访客回礼与间隔都会吃到这些修正。**不要**直接改 logic.ts。

### 3. 事件钩子：`registerHook(event, name, fn)`（src/game/featureHooks.ts）
事件与 payload：
- `boot {now}` / `tick {now}`（App 每 4s 调 featureTick；离线补算也走 boot+tick）
- `depart {trip}`（trip 含 season/weather）
- `settled {trip, loot}`（claimTrip 入账后；trip.journey.reached 判断是否到达）
- `visitorSpawn {visitor}` / `visitorGreet {visitor,dust,fragments}`
- `visitorFeed {visitor,feedId,favorite,dust,fragments,clover}`
- `visitorLeave {visitor, reason:'timeout'|'dismiss'|'displeased'}`
fn 签名 `(api: FeatureApi, payload) => void`；api.get()/transact()/notify()。钩子抛错会被捕获，不影响其他特性。

### 4. UI：插槽 + Sheet（src/features/slots.ts）
```ts
registerSlot('garden', 20, MyGardenPanel);      // SlotName: home|homePanel|trip|tripAway|garden|bag|album|achievements|visitor
registerSheet({ id: 'lottery', title: '福签', wide: true, component: MyLotterySheet });
registerHub({ id: 'lottery', label: '福签', hint: '5 券一抽' });
```
- 插槽组件 props：`{ notify(msg), openSheet(id) }`。屏幕已放好 `<Slot name=.../>`，你不用改屏幕。
- Sheet 组件 props：`{ notify(msg), close() }`；由 App 层 FeatureSheetHost 统一挂载（同一时刻只开一个）。
- `home` 插槽渲染在 home-stage 内（绝对定位场景层），`homePanel` 在右侧信息面板按钮区；其余在对应屏幕内容流里。
- 打开方式：`openSheet('你的id')` 或 Hub（首页「小院」按钮）。
- **样式写在自己目录的 .css 并 import**；类名加特性前缀（如 `.cz-lottery-*`）；禁止改 global.css。
- 图标只用 `components/Icons.tsx` 现有导出（含 Ticket/Sun/Rain/Fog/Wind/CloudSun/PassportStamp/Mood/Receipt/Star/Calendar/Pin/Users/Clover）。

### 5. 存档字段（types.ts SaveData，全部已进 saveOf/normalizeSave）
`title{equipped,unlocked[],insight{}}`、`tickets`、`goldTickets`、`lotteryPity`、`charms[]`、
`cloverPatch{amount,updatedAt}`、`affinity:Record<FriendId,number>`、`tasteNotes:Partial<Record<FriendId,Partial<Record<FeedId,'like'|'dislike'>>>>`、
`mood{value,updatedAt}`、`wall:(string|null)[3]`、`order:VisitorOrder|null`、
`stamps:Record<destId,{firstAt,count}>`、`monthly/monthlyArchive:MonthlySummary`、`settings{clarity}`、
`stats.{orders,lottery,stamps,titledTrips,ticketsToday,ticketsDate}`（可选，读时 `?? 0`）。
v0.5：`urCards[]`、`hiddenUnlocks[]`、`specialNotes[]`、`specialVisits{}`。
v1.1：`link{mainPlayerId,mainName,linkedAt,lastSyncAt,claimed[],dailyDate,exchanges[]}`（可选）。
`Trip.season/weather` 出发时已写入。`Visitor.displeased` 由访客模块设置。
月度统计用 `useGame.getState().bumpMonthly({trips?,postcards?,meals?,visits?,tickets?,dust?}, region?)`。

### 6. 时间语义
- 季节/天气/每日上限/月度：真实日期（`localDateKey`/`monthKey`，不受 timeScale 影响）。
- 草圃生长/订单倒计时/访客停留：游戏时间 = 真实经过 × timeScale；存 `updatedAt`，tick 里补算。
- 随机一律用 `hashSeed + mulberry32`（logic.ts 导出），禁止 Math.random 进纯逻辑。

### 7. 测试
- 放 `tests/features/<模块>.test.ts`，导入路径 `../../src/...`。
- 只跑自己的：`npx vitest run tests/features/<模块>.test.ts`（在 caizong/ 目录）。
- 不要跑 `npm run build` / 起 dev server / 动 dist。

## 硬性设计约束
- 无生病/死亡；错误招待=不高兴离开+好感-1；订单过期=好感-1。
- 隐藏机制必须可发现：称号效果佩戴出行 3 次后展开（insight 计数），口味喂过记笔记；`settings.clarity=true` 时直接显示全部。
- 顶部栏不加新货币胶囊；签券/金签放钱包 Sheet。
- 底部导航保持 5 tab；新入口走 Hub/插槽/现有 Sheet。
- 说明文字用 InfoTip，不写教程段落；危险操作保留后果提示。