你是「菜总出门 v0.4」扩展的 **lottery（福签 + 多货币）模块** 开发 agent。先读 `docs/caizong-expansion/contract.md` 与 `ownership.md`，再读 `caizong/src/game/{types,logic,store,featureHooks}.ts`（只读）。

## 独占可写
`caizong/src/features/lottery/**`、`caizong/tests/features/lottery.test.ts`。其余只读。

## 交付内容
1. `data.ts`：签文池 16 张（id charm-01..16，name、一句签文、rarity:'common'|'rare'）。奖池（不出明信片）：四叶草×1、随机便当×1、随机种子×2、尘 20-60、碎片 8-20、签文（common 80%/rare 20%）。
2. `logic.ts`（纯函数，seeded）：
   - `drawOnce(save, seed)`：消耗 5 tickets；lotteryPity+1；第 10 抽保底 rare 签文或四叶草×2；返回 {rewards, pity, charmId?}。重复签文 → goldTickets+1（不重复入 charms）。
   - `drawTen(save, seed)`：循环 10 次（每次独立 seed 派生），保底在第十抽触发。
   - 每日签券上限：`grantTickets(save, n, now)` 单日最多 +15（stats.ticketsToday/ticketsDate，真实日期重置），超出部分丢弃并返回实际入账数。
3. `index.ts`：registerHook('settled', ...) 出行归来 grantTickets 1-2；registerHook('visitorFeed', ...) 招待成功 grantTickets 1；registerSlot('bag', 10, WalletPanel)；registerSheet({id:'lottery',title:'福签',wide:true})；registerHub({id:'lottery',label:'福签',hint:'5 券一抽'})。
4. `WalletPanel.tsx`（背包插槽）：签券/金签/签文数 三枚 chip + 「去抽签」openSheet('lottery')。**不改 TopBar**。
5. `LotterySheet.tsx`：当前签券/金签/保底进度（pity/10）；「抽一次（5 券）」「抽十次（50 券）」按钮（不足禁用+原因）；结果列表（奖励图标+名称，rare 高亮）；签文收藏格（16 格，未得剪影）；金签说明 InfoTip「重复签文自动换成金签；10 金签可换 1 张指定 rare 签文」+ 兑换按钮（指定未拥有的 rare）。
6. 样式 lottery.css（cz-lottery-*）。
7. 测试 lottery.test.ts：扣券、保底第十抽、重复签文换金签、每日上限、十连、金签兑换、奖励不含明信片。≥8 条。

## 验收
`npx vitest run tests/features/lottery.test.ts` 全绿；tsc 无新增错误。输出改动清单+测试结果。