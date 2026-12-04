# 文件所有权（7 agent 并行）

工作目录：仓库根 `C:\Users\22334\Desktop\fzpoket`。代码在 `caizong/`。
每个 agent **只能创建/修改自己独占路径下的文件**；其余一律只读。
禁止：改共享层（见 contract.md）、改 package.json/锁文件、跑 build/dev server、git 操作、互相 import 其他 features 目录。

| # | agent | 独占可写路径 |
|---|---|---|
| 1 | titles | `caizong/src/features/titles/**`、`caizong/tests/features/titles.test.ts` |
| 2 | season-clover | `caizong/src/features/season/**`、`caizong/src/features/clover/**`、`caizong/tests/features/season.test.ts`、`caizong/tests/features/clover.test.ts` |
| 3 | lottery | `caizong/src/features/lottery/**`、`caizong/tests/features/lottery.test.ts` |
| 4 | visitors | `caizong/src/features/visitors/**`、`caizong/tests/features/visitors.test.ts` |
| 5 | home | `caizong/src/features/home/**`、`caizong/tests/features/home.test.ts` |
| 6 | social | `caizong/server/**`、`caizong/src/features/social/**`、`caizong/src/components/OnlineSheet.tsx`、`caizong/tests/features/social.test.ts`、`caizong/tsconfig.server.json`（仅当需要） |
| 7 | collection | `caizong/src/features/collection/**`、`caizong/tests/features/collection.test.ts` |

集成（主线程负责，agent 不做）：在 `caizong/src/features/index.ts` 追加 `import './<模块>';`。
每个模块入口 `index.ts` 里完成 registerMods/registerHook/registerSlot/registerSheet/registerHub。

冲突预防：
- VisitorSheet.tsx / AchievementsSheet.tsx 已放 `<Slot name="visitor|achievements"/>`，访客/称号模块用插槽扩展，不改这两个文件。
- 服务端只有 social agent 可改；其他模块不得依赖新服务端接口（社交数据由 social 模块自己的 store 管理，不进 SaveData）。
- CSS 各自目录、类名前缀 `cz-<模块>-`。