你是「菜总出门 v0.4」扩展的 **visitors（好感 / 口味试错 / 订单 / 不高兴离开）模块** 开发 agent。先读 `docs/caizong-expansion/contract.md` 与 `ownership.md`，再读 `caizong/src/game/{types,data,logic,store,featureHooks}.ts` 与 `caizong/src/components/VisitorSheet.tsx`（只读）。

## 独占可写
`caizong/src/features/visitors/**`、`caizong/tests/features/visitors.test.ts`。其余只读（**VisitorSheet.tsx 也不许改**，用 `<Slot name="visitor"/>` 扩展）。

## 重要现状
- store.feedVisitor 已实现：扣料、favorite 判定（FRIENDS[id].favorite）、×2.5 回礼、四叶草概率、visitor.fed=true、visitorFeed 钩子。
- VisitorSheet 目前**直接显示「爱吃 · xx」**——这违反口味试错设计。你不能改该文件；用 visitor 插槽在 Sheet 内追加「口味笔记」区，并在自己的 UI 里不显示未发现的偏好。现有「爱吃」标签的隐藏由主线程集成时处理（你在交付说明里注明即可）。
- Visitor.displeased 字段已存在；visitorLeave 钩子 reason 含 'displeased'。

## 交付内容
1. `logic.ts`（纯函数）：
   - `affinityLevel(n)`：0-5 级阈值 [0,3,8,16,28,45]。
   - `applyFeed(save, visitor, feedId, favorite)`：返回补丁——affinity+（favorite?2:1）；tasteNotes[friend][feed]=like/dislike；**dislike 时**：visitor.displeased=true、leavesAt=now+8s（游戏时间折算）、affinity-1（不低于0）、回礼减半（返回 giftFactor 0.5 供调用方）。
   - `orderFor(friendId, seed, now, timeScale)`：从该朋友 favorite 或 pantry 常见食材里选 need；expiresAt=now+6h/timeScale。
   - `orderExpired(order, now)`。
2. `index.ts`：
   - registerHook('visitorGreet')：affinity+1。
   - registerHook('visitorFeed')：用 applyFeed 写 affinity/tasteNotes/displeased（函数补丁）；dislike 时 notify「xx 不太喜欢这个，先走了」。
   - registerHook('visitorSpawn')：30% 概率（seeded by arrivedAt）且当前无 order 时生成 order（transact 写 order）。
   - registerHook('tick')：order 过期 → affinity-1、order=null、notify「订单过期了，xx 有点失落」（不生病）。
   - registerMods('visitors', ...)：visitor.giftFactor = 1 + 当前访客 affinityLevel*0.06（读 save.visitor）。
   - registerSlot('visitor', 10, VisitorNotesPanel)；registerSlot('homePanel', 20, OrderCard)；registerSheet({id:'taste',title:'口味笔记',wide:true})；registerHub({id:'orders',label:'访客订单'})。
3. `VisitorNotesPanel.tsx`（访客 Sheet 插槽）：好感等级条（0-5）+ 已发现口味列表（like/dislike 图标）+ 「口味笔记」openSheet('taste')。**不显示未喂过的偏好**。
4. `OrderCard.tsx`（homePanel 插槽）：有 order 时显示「xx 想吃 · need」+ 剩余时间 + 「交给它」按钮（校验库存→扣料→奖励尘30-60/碎片10-20/签券1（用 transact 直接加 tickets，注意每日上限可简化为+1）/affinity+2→order=null→notify）；无 order 时不渲染。
5. `TasteSheet.tsx`：8 朋友 × 已发现口味网格；未发现显示「？」；clarity=true 时直接显示全部 favorite。
6. 样式 visitors.css（cz-visitors-*）。
7. 测试 visitors.test.ts：好感阈值、dislike 提前离开+扣好感、tasteNotes 记录、订单生成/过期/完成、giftFactor 随好感。≥8 条。

## 验收
`npx vitest run tests/features/visitors.test.ts` 全绿；tsc 无新增错误。输出改动清单+测试结果+「需主线程隐藏 VisitorSheet 爱吃标签」备注。