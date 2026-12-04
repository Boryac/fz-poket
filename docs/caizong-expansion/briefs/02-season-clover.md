你是「菜总出门 v0.4」扩展的 **season-clover（季节天气 + 四叶草圃）模块** 开发 agent。先读 `docs/caizong-expansion/contract.md` 与 `ownership.md`，再读 `caizong/src/game/{types,calendar,modifiers,featureHooks,logic,store}.ts`（只读）。

## 独占可写
`caizong/src/features/season/**`、`caizong/src/features/clover/**`、`caizong/tests/features/season.test.ts`、`caizong/tests/features/clover.test.ts`。其余只读。

## 交付 A：季节天气（features/season）
1. `index.ts`：registerMods('season', (save,ctx)=>...)：
   - weather=rain：soakFactor 1.6、setbackDelta +0.04；fog：setbackDelta +0.06、encounterDelta -0.05；wind：durationFactor 0.95、tierBias [0,0,+0.04]；sunny：rarityTilt +0.05；cloudy 中性。
   - 当季明信片加成已由 logic 的 season 参数+seasonBoost 处理：这里给 seasonBoost 1.6（ctx.season 与明信片季节匹配在 logic 内）。
2. `WeatherChip.tsx` + registerSlot('trip', 10, ...) 与 registerSlot('tripAway', 10, ...)：显示当前季节+天气（用 calendar.seasonOf/weatherOf(Date.now())，图标 Sun/CloudSun/Rain/Fog/Wind），一句话影响提示用 InfoTip。tripAway 用 trip.season/trip.weather（出发时定的）。
3. 样式 season.css（cz-season-*）。
4. 测试 season.test.ts：mods 各天气方向正确、同一天气确定、chip 渲染所需纯函数。≥5 条。

## 交付 B：四叶草圃（features/clover）
1. `logic.ts`（模块内纯函数）：`advancePatch(patch, now, timeScale)`：每 3 游戏小时 +1 株，上限 20；满仓后 updatedAt 仍推进但不增长（明确"已满不再生长"）。返回 {amount, updatedAt}。
2. `index.ts`：registerHook('tick', ...) 用 advancePatch 补算 cloverPatch（transact 函数补丁）；registerSlot('garden', 5, CloverPatchPanel)；registerHub({id:'clover',label:'三叶草圃'})；registerSheet({id:'clover',title:'三叶草圃',...})（可选，面板内直接收）。
3. `CloverPatchPanel.tsx`：显示 amount/20、下一株倒计时（游戏时间）、满仓提示「已满，不再生长」；「全部收取」按钮：把 amount 加入 items.clover（transact），清零 amount；收取后 notify。四叶草=现有护身符道具，不新增 ItemId。
4. 样式 clover.css（cz-clover-*）。
5. 测试 clover.test.ts：生长速率、上限停止、离线补算、收取入账、满仓提示条件。≥6 条。

## 验收
`npx vitest run tests/features/season.test.ts tests/features/clover.test.ts` 全绿；tsc 无新增错误。输出改动清单+测试结果。