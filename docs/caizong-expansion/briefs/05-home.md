你是「菜总出门 v0.4」扩展的 **home（明信片墙 + 菜总心情）模块** 开发 agent。先读 `docs/caizong-expansion/contract.md` 与 `ownership.md`，再读 `caizong/src/game/{types,data,logic,store,featureHooks,modifiers}.ts` 与 `caizong/src/screens/HomeScreen.tsx`（只读）。

## 独占可写
`caizong/src/features/home/**`、`caizong/tests/features/home.test.ts`。其余只读。

## 交付 A：明信片墙
1. `logic.ts`：`wallBonus(wall, postcards)`：3 格中已拥有且非空数量 → 访客回礼 giftFactor 1+0.05*n；同册≥2 张额外 +0.05。`setWallSlot(save, index, postcardId|null)` 校验已拥有、去重（同一张不能占两格）。
2. `index.ts`：registerMods('home', ...) visitor.giftFactor=wallBonus；registerSlot('home', 30, WallLayer)（home-stage 场景层，绝对定位左上/右上小相框，点击 openSheet('wall')）；registerSheet({id:'wall',title:'明信片墙',wide:true})；registerHub({id:'wall',label:'明信片墙'})。
3. `WallSheet.tsx`：3 格当前陈列（缩略图+标题）；「更换」打开已拥有明信片选择列表（复用 postcard-grid 视觉，自己写样式）；点击已陈列卡看故事（POSTCARD_BY_ID.story）。空位显示「挂一张」。
4. `WallLayer.tsx`：场景里最多 3 个小相框（cz-home-frame spot-0/1/2，避开菜总/访客位置：左上、右上、左下），无陈列时不渲染。

## 交付 B：菜总心情
1. `logic.ts`：`advanceMood(mood, now, timeScale)`：每游戏小时向 60 回归 2 点（clamp 0-100）。`moodDelta(event)`：pet+3、feed+4、tripSettled+6、wallFull+2、displeased-4。`moodLabel(v)`：<30 蔫蔫的 / <55 平平的 / <80 不错 / ≥80 超开心。
2. `index.ts`：registerHook('tick') advanceMood；registerHook('settled') +6；registerHook('visitorFeed') favorite?+4:+1；registerHook('visitorLeave' reason displeased) -4；registerMods('home-mood', ...)：travel.rarityTilt = (mood-60)/200（±0.2）、tierBias[2] = (mood-60)/1000；registerSlot('home', 40, MoodBubble)（菜总附近小气泡：moodLabel + 数值仅在 clarity 时显示）；registerHub({id:'mood',label:'菜总心情'})；registerSheet({id:'mood',title:'菜总心情'})（心情条+最近变化说明+「摸摸头」按钮+3，每游戏小时限 1 次，用 mood.updatedAt 或独立字段 stats 里无则用 transact 写 mood.value 并记录 lastPetAt 到模块自己的 localStorage？——**不要新增 SaveData 字段**，用 mood.updatedAt 存 lastPet 时间即可，advanceMood 兼容）。
3. 样式 home.css（cz-home-*）。
4. 测试 home.test.ts：wallBonus、setWallSlot 校验/去重、advanceMood 回归、moodDelta、mods 方向、摸头限频。≥8 条。

## 验收
`npx vitest run tests/features/home.test.ts` 全绿；tsc 无新增错误。输出改动清单+测试结果。