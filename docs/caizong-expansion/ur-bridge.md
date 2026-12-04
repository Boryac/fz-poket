# 菜总出门 × 主项目：UR 联动协议（v1.2 附属模块）

> v1.2 起，正式链路是**主程序图鉴快照**：菜总通过同源的 `/caizong/api/link/snapshot` 读取当前登录账号已拥有的卡牌 id，自动解锁 UR 对应的隐藏地点；下面的 postMessage/URL 通道保留用于实时预览与联调。详见 `link.md`。

## 1. 数据流

```text
主程序图鉴（user_cards）──► edge linkSnapshotFor（同进程）──► /caizong/api/link/snapshot
                                                              │
                                                              ▼
                                              caizong store.unlockURCard(UR id)
                                                              │
                                                              ├─ urCards: ['card-ur-02-chuanzheng-chuanzheng']
                                                              ├─ hiddenUnlocks: ['hidden-chuanzheng-night']
                                                              └─ 隐藏地点「船政旧船坞」解锁
```

实时通道（联调/演示）：

```text
主项目抽到 UR 卡 card-ur-02-chuanzheng（船政军舰）
        │
        ├─ 同文档：window.caizong.unlockURCard('card-ur-02-chuanzheng-chuanzheng')
        ├─ iframe：postMessage({ type: 'caizong:unlock-ur', cardId: 'card-ur-02-chuanzheng-chuanzheng' })
        └─ URL 预览（本机联调）：http://<host>:8080/caizong/?urCard=card-ur-02-chuanzheng
```

接口是**幂等**的：同一张卡重复送达不会重复发奖，也不会重置隐藏地点进度。解锁会随存档同步到服务端（`saves.json` 内的 `urCards` / `hiddenUnlocks`），换设备登录同一主程序账号后仍然有效。

## 2. 三种接入方式

### 2.1 同文档调用（推荐，正式合并后）

```ts
// 主项目在 UR 抽卡成功、写入收藏之后：
window.caizong?.unlockURCard('card-ur-02-chuanzheng-chuanzheng');
```

TypeScript 声明见 `src/game/urBridge.ts` 的 `Window.caizong`。

### 2.2 iframe / 父窗口 postMessage

```ts
const frame = document.querySelector<HTMLIFrameElement>('#caizong-frame');
frame?.contentWindow?.postMessage(
  { type: 'caizong:unlock-ur', cardId: 'card-ur-02-chuanzheng-chuanzheng' },
  'https://<caizong-host>',
);
```

`installURBridge` 只接受与当前模块同源的 `event.origin`，且只接受 `UR_CARDS` 目录内的 id；跨源消息直接忽略。

### 2.3 URL 预览 / 联调

```text
http://<host>:8080/caizong/?urCard=card-ur-02-chuanzheng   # 需主程序已登录
```

只适合本地联调：读取后会把 `urCard` 参数从地址栏移除；正式入口仍是主程序图鉴快照。

## 3. 当前 UR 目录

| 字段 | 值 |
|---|---|
| 卡 id | `card-ur-02-chuanzheng` |
| 卡名 | 船政军舰 |
| 稀有度 | UR |
| 主项目 POI | 马尾船政 |
| 隐藏地点 | `hidden-chuanzheng-night` 船政旧船坞 |
| 奇遇明信片 | `postcard-sp-01-chuanzheng-night`（UR）、`postcard-sp-02-chuanzheng-dock`（SSR） |
| 奇遇笔记 | `note-chuanzheng-01` / `02` / `03` |

## 4. 隐藏地点行为

- 解锁后不进入普通「散步范围」列表，也不占 13 区县护照计数。
- 每次送菜总出门先独立掷一次隐藏判定：首次 50%，之后 20%；命中则整趟前往隐藏地点，单趟约 5 小时（摇椅/便当修正仍生效）。
- 隐藏地点使用固定特殊剧情（5 段），不套用普通旅途的随机挫折/补给。
- 归来按顺序补齐：第 1 次带第一张奇遇明信片 + 第 1 篇笔记，第 2 次带第二张明信片 + 第 2 篇笔记，第 3 次带第 3 篇笔记；集齐后重复前往给额外尘/碎片。
- 奇遇明信片只出现在「奇遇」册；图鉴在拿到第一张前不显示任何奇遇卡位。

## 5. 扩展新 UR 卡

在 `src/game/data.ts` 中补四处即可：

1. `UR_CARDS` 增加 `{ id, name, rarity: 'UR', poi, desc, sceneId }`；
2. `SPECIAL_DESTINATIONS` 增加隐藏地点（`hidden: true`、`urCardId`、`regionId`、`postcardIds`）；
3. `POSTCARDS` 增加该地点的奇遇明信片（`album: 'special'`）；
4. `SPECIAL_NOTES` 与 `SPECIAL_JOURNEY_STEPS` 增加对应剧情文本。

无需改 store 或 UI：`unlockURCard`、`pickHiddenTrip`、`resolveSpecialTrip` 都是目录驱动的。
