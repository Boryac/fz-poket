你是「菜总出门 v0.4」扩展的 **social（在线社交：好友串门 / 互寄明信片 / 全服明信片墙）模块** 开发 agent。先读 `docs/caizong-expansion/contract.md` 与 `ownership.md`，再读 `caizong/server/index.ts`、`caizong/src/game/online.ts`、`caizong/src/components/OnlineSheet.tsx`（只读，OnlineSheet 你可改）。

## 独占可写
`caizong/server/**`、`caizong/src/features/social/**`、`caizong/src/components/OnlineSheet.tsx`、`caizong/tests/features/social.test.ts`。其余只读。**社交数据不进 SaveData**（独立服务端表 + 模块内 zustand store）。

## 服务端（server/index.ts 内扩展，保持现有接口不变）
新表（CREATE TABLE IF NOT EXISTS，启动即建）：
- `friends(player_id, friend_id, created_at, PRIMARY KEY(player_id,friend_id))`
- `friend_codes(player_id PK, code UNIQUE)`：8 位独立好友码，**绝不复用 recovery_code**；session 时懒生成。
- `visits(id, host_id, guest_id, message, created_at)`：留言脚印，message≤60 字。
- `postcard_mail(id, from_id, to_id, postcard_id, text, created_at, claimed_at)`：text≤60；每人每日发送≤3（按 created_at 真实日期计）。
- `wall_posts(id, player_id, player_name, postcard_id, text, created_at, hidden INTEGER DEFAULT 0)`：text≤80；每人每日 1 条。
- `wall_likes(post_id, player_id, PRIMARY KEY(post_id,player_id))`
- `wall_comments(id, post_id, player_id, player_name, text, created_at)`：text≤80；每帖≤50。
- `wall_reports(post_id, player_id, PRIMARY KEY(post_id,player_id))`：≥3 条自动 hidden=1。
接口（cookie 鉴权，沿用现有 session 机制；全部 JSON；错误 {error}）：
- `GET /api/friends` → {code, friends:[{id,name,shopLevel,postcards,wall,mood,lastSeenAt}]}（好友公开快照：等级/墙/心情值/收藏数，**不含存档**）
- `POST /api/friends {code}` 加好友（双向；不能加自己；上限 20）
- `DELETE /api/friends {id}`
- `POST /api/visits {hostId, message}` 留言（每日≤5）
- `GET /api/visits?host=me` → 收到的脚印
- `POST /api/postcard-mail {toId, postcardId, text}`（校验发送者拥有该卡：读其 saves.json.postcards；每日≤3）
- `GET /api/postcard-mail` → 收件箱（未领取+已领取）
- `POST /api/postcard-mail/:id/claim` → 标记 claimed（客户端负责入图鉴/重复转碎片）
- `GET /api/wall` → 最新 30 条未隐藏（含 likes 数、comments 数、likedByMe）
- `POST /api/wall {postcardId, text}`（校验拥有；每日 1）
- `POST /api/wall/:id/like` / `DELETE /api/wall/:id/like`
- `POST /api/wall/:id/comments {text}`
- `GET /api/wall/:id/comments`
- `POST /api/wall/:id/report`
- `DELETE /api/save` 时同时清理该玩家的 friends/visits/mail/wall/likes/comments/reports/friend_codes。
限流：每玩家每接口简单内存计数（如 10 次/分钟），超出 429。文本统一 trim+截断。

## 客户端（features/social）
1. `store.ts`：独立 zustand（friends/code/inbox/wall/visits/loading/error），fetch 封装复用 online.ts 的 api 模式（自己写，credentials same-origin）。
2. `index.ts`：registerHub({id:'social',label:'好友串门'})；registerSheet({id:'social',title:'好友串门',wide:true})；registerSlot('home', 50, VisitBadge)（有未读脚印/未领明信片时首页小角标，可选）。
3. `SocialSheet.tsx`：我的好友码（复制）+ 输入好友码添加；好友列表（名字/等级/收藏数）→「串门」打开只读小院视图（等级/墙 3 格/心情/收藏数）+ 留言框；互寄：选已拥有明信片+短文字→发送；收件箱列表→领取（重复卡转 10 碎片，用 useGame.transact 入 postcards/fragments）。
4. `WallTab.tsx`：全服墙 feed 流（卡缩略图+文字+作者+赞/评论/举报按钮）；发布框（选已拥有卡+≤80 字）；评论展开。
5. 改 `OnlineSheet.tsx`：在现有 状态/排行/动态 之外加「好友」「全服墙」两个 seg-tab，渲染 SocialSheet 内容组件与 WallTab（保持原有在线功能不变）。
6. 样式 social.css（cz-social-*）。
7. 测试 social.test.ts：纯函数部分（文本截断、每日限额判断、重复卡转碎片逻辑、好友码格式≠恢复码）。服务端接口用 node:test 或 vitest 起临时 server（CZ_PORT=6459 CZ_DB=内存/临时文件）做 2-3 条冒烟（可选，若环境不允许则只测纯函数并注明）。≥6 条。

## 验收
`npx vitest run tests/features/social.test.ts` 全绿；`npx tsc --noEmit` 与 `npx tsc -p tsconfig.server.json` 无新增错误。**不要跑 vite build/起 6447**。输出改动清单+测试结果。