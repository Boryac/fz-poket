你是「菜总出门 v0.4」扩展的 **titles（称号）模块** 开发 agent。先读 `docs/caizong-expansion/contract.md` 与 `docs/caizong-expansion/ownership.md`，再读 `caizong/src/game/types.ts`、`modifiers.ts`、`featureHooks.ts`、`store.ts`（只读）。

## 独占可写
`caizong/src/features/titles/**`、`caizong/tests/features/titles.test.ts`。其余只读。禁止改共享层/跑 build/起服务/git。

## 交付内容
1. `data.ts`：12 个称号定义（id 用 types.ts 的 TitleId）：
   first-step 初次远行(trips≥1)、walker 熟门熟路(trips≥10)、veteran 老旅伴(trips≥50)、collector 纸上福州(postcards≥30)、gardener 会种菜的人(harvests≥20)、chef 厨房常客(meals≥10)、host 朋友很多(见过5位朋友)、gourmand 留客吃饭(feeds≥10)、lucky 稀有一页(拥有SSR/UR)、guide 榕城向导(13区县集章)、social 串门达人(社交模块暂不可用→用 visits≥20 替代)、curator 墙面 curator(wall 3格全满)。
   每个称号：name、desc、unlockCheck(save)、effectText（人话）、mods（FeatureMods 数值，幅度参考：durationFactor 0.9~1.1、rarityTilt 0~0.3、giftFactor 1~1.25、growFactor 0.85~1、yieldFactor 1~1.2、delayFactor 0.8~1、encounterDelta -0.1~0.15）。
2. `index.ts`：registerMods('titles', ...)（只算 equipped 称号；insight<3 且 clarity=false 时效果减半生效但 UI 不显示数值——"相处中"）；registerHook('settled', ...) 给 equipped 称号 insight+1（用 stats.titledTrips 或 title.insight）；registerHook('boot'/'tick') 检查 unlockCheck 解锁新称号（写 title.unlocked，notify「获得称号：xx」）；registerSlot('achievements', 10, TitlesPanel)；registerSheet({id:'titles',title:'称号',wide:true,...})；registerHub({id:'titles',label:'称号'})。
3. `TitlesPanel.tsx`（成就 Sheet 内插槽）：已解锁数/12 + 「管理称号」按钮 openSheet('titles')。
4. `TitlesSheet.tsx`：列表 12 行（锁定灰显+解锁条件；已解锁可佩戴/卸下，equipped 高亮）。每行显示 effectText：clarity=true 或 insight≥3 → 完整数值文案；否则显示「相处中 · 再出行 N 次领悟」（insight 进度）。佩戴唯一。
5. 样式 `titles.css`（类名 cz-titles-*），复用 global.css 的 achievement-row 视觉语言但自己写。
6. 测试 `tests/features/titles.test.ts`：解锁条件、佩戴唯一、insight 累计、clarity 开关显示差异、mods 只含 equipped、护栏内。≥8 条。

## 验收
在 caizong/ 下 `npx vitest run tests/features/titles.test.ts` 全绿；`npx tsc --noEmit` 无新增错误（只允许既有错误，当前为 0）。完成后输出：改动文件清单 + 测试结果。