你是「菜总出门 v0.4」扩展的 **collection（集章护照 + 月度回顾）模块** 开发 agent。先读 `docs/caizong-expansion/contract.md` 与 `ownership.md`，再读 `caizong/src/game/{types,data,logic,store,featureHooks}.ts` 与 `caizong/src/screens/AlbumScreen.tsx`（只读）。

## 独占可写
`caizong/src/features/collection/**`、`caizong/tests/features/collection.test.ts`。其余只读。

## 现状
- claimTrip 已写 stamps（到达才盖章，含 firstAt/count）；checkMail 已 bumpMonthly postcards；depart bumpMonthly trips+region；cookMeal meals；greet visits；bumpMonthly 可用。
- AlbumScreen 已放 `<Slot name="album"/>`（在 seg-tabs 下方）。

## 交付 A：集章护照
1. `logic.ts`：`passportProgress(stamps)`：13 区县（DESTINATIONS）已盖/总数、是否集齐；`stampList(stamps)` 按 tier 排序返回 {dest, firstAt, count} | null。
2. `index.ts`：registerSlot('album', 10, PassportPanel)；registerSheet({id:'passport',title:'集章护照',wide:true})；registerHub({id:'passport',label:'集章护照'})；registerHook('settled')：若 stamps 集齐 13 且 title.unlocked 不含 'guide' → 加入（称号定义归 titles 模块，这里只写 id，notify「集齐十三区县，获得称号：榕城向导」）。
3. `PassportPanel.tsx`（图鉴插槽）：进度 x/13 + 「翻开护照」openSheet('passport')。
4. `PassportSheet.tsx`：13 区县卡片网格（已盖：章印+首次日期+次数；未盖：剪影+区县名+tier）；集齐横幅「长卷《榕城风物》已展开」。
5. 样式 collection.css（cz-collection-*）。

## 交付 B：月度回顾
1. `logic.ts`：`reviewSummary(monthly)` 生成展示行（出行/明信片/新区县/便当/访客/签券/尘）；`shareText(summary)` 生成 ≤80 字分享文案。
2. `index.ts`：registerSlot('album', 20, ReviewPanel)；registerSheet({id:'review',title:'月度回顾',wide:true})；registerHub({id:'review',label:'月度回顾'})。
3. `ReviewPanel.tsx`：本月出行/明信片两数字 + 「看回顾」openSheet('review')。
4. `ReviewSheet.tsx`：月份切换（本月 + monthlyArchive 最多 12）；统计行；「分享到全服动态」按钮 → 调用 online.postFeedEvent('review', shareText)（import { postFeedEvent } from '../../game/online'，只读使用）；离线时按钮禁用+提示。
5. 测试 collection.test.ts：passportProgress/集齐、stampList 排序、reviewSummary、shareText 长度、guide 解锁条件。≥6 条。

## 验收
`npx vitest run tests/features/collection.test.ts` 全绿；tsc 无新增错误。输出改动清单+测试结果。