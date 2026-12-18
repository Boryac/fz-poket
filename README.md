<p align="center"><a href="https://fzpkt.boryac.me/"><img src="docs/assets/readme/hero.webp" width="100%" alt="FZ Poket! 福州实景图鉴，人物与菜总在卡牌间穿行"></a></p>

# FZ Poket!

**走到榕城处，拆开有福卡。** 一款把城市漫游、卡牌收集和文化答题连在一起的浏览器游戏。

**[在线试玩 ↗](https://fzpkt.boryac.me/)** · 简体中文 · [English](README.en.md) · [实机画廊](#gallery) · [技术架构](#architecture) · [本地运行](#start) · [贡献指南](#contribute)

[![React 19](https://img.shields.io/badge/React-19-20242a?logo=react)](web/package.json)
[![Go](https://img.shields.io/badge/Go-1.27-087b91?logo=go&logoColor=white)](edge/go.mod)
[![Rust](https://img.shields.io/badge/Rust-stable-85482e?logo=rust)](engine/Cargo.toml)
[![AGPL v3](https://img.shields.io/badge/license-AGPL_v3-486532)](LICENSE)

第一次来，可以跟随白鹭飞过榕城，在走马灯前点亮第一幕。人在福州时，打开地图选一处想去的街巷。回家后，还能给室友菜总备好便当，等他寄回下一张旅行自拍。

| [收藏卡牌](edge/internal/api/content/cards.json) | [文化题库](edge/internal/battle/content/questions.json) | [旅行区域](caizong/src/game/data.ts) | [剧情长卷](shared/story.json) | [UR 联动](docs/caizong-expansion/ur-bridge.md) |
| :---: | :---: | :---: | :---: | :---: |
| **63** 张 | **600** 题 · 6 类 | **13** 个区域 | **5** 幕 | **5** 个隐藏事件 |

## 从一条街巷到一张卡

| 城市探索 | 文化对战 |
| --- | --- |
| [![实景驻留与撕包玩法海报](docs/assets/readme/exploration.webp)](docs/assets/readme/exploration.webp) | [![卡组与答题对战海报](docs/assets/readme/battle.webp)](docs/assets/readme/battle.webp) |
| 在地图查看景点故事。进入围栏并完成驻留后，系统自动发包。撕开封口，翻牌查看插画与典故。 | 从图鉴挑选卡牌组队，与对手比拼福州历史、人物、地标、非遗、美食和民俗知识。 |
| **菜总出门** | **立体长卷** |
| [![菜总的小院与旅行明信片海报](docs/assets/readme/companion.webp)](docs/assets/readme/companion.webp) | [![白鹭与走马灯海报](docs/assets/readme/story.webp)](docs/assets/readme/story.webp) |
| 登录后进入「养成」，种菜、做饭、装行囊。小屋升级会扩大旅行范围，指定 UR 卡还能解锁奇遇。 | 转动走马灯选择章节，穿过画卷走进福州故事。已通关章节支持完整回看。 |

> 实地奖励需要定位权限。相机用于可选的到访留影。开包成功时卡牌已入库，中途退出不会丢卡，结算页可继续开下一包。

<a id="gallery"></a>

## 实机画廊

左起为地图、翻牌、稀有卡检视和对战准备。点击图片查看大图。

<p><a href="docs/assets/readme/screenshots/map.webp"><img src="docs/assets/readme/screenshots/map.webp" width="24%" alt="三坊七巷地图"></a> <a href="docs/assets/readme/screenshots/reveal.webp"><img src="docs/assets/readme/screenshots/reveal.webp" width="24%" alt="翻牌"></a> <a href="docs/assets/readme/screenshots/card.webp"><img src="docs/assets/readme/screenshots/card.webp" width="24%" alt="水榭戏台"></a> <a href="docs/assets/readme/screenshots/quiz.webp"><img src="docs/assets/readme/screenshots/quiz.webp" width="24%" alt="对战准备"></a></p>


<details>
<summary>展开查看剧情、旅行与收藏画面</summary>

<p><a href="docs/assets/readme/screenshots/lantern.webp"><img src="docs/assets/readme/screenshots/lantern.webp" width="49%" alt="点亮走马灯"></a> <a href="docs/assets/readme/screenshots/chapter.webp"><img src="docs/assets/readme/screenshots/chapter.webp" width="49%" alt="第一幕"></a></p>

<p><a href="docs/assets/readme/screenshots/home.webp"><img src="docs/assets/readme/screenshots/home.webp" width="49%" alt="布置小屋"></a> <a href="docs/assets/readme/screenshots/departure.webp"><img src="docs/assets/readme/screenshots/departure.webp" width="49%" alt="背包出门"></a></p>

<p><a href="docs/assets/readme/screenshots/yard.webp"><img src="docs/assets/readme/screenshots/yard.webp" width="32%" alt="庭院"></a> <a href="docs/assets/readme/screenshots/travel.webp"><img src="docs/assets/readme/screenshots/travel.webp" width="32%" alt="旅行地图"></a> <a href="docs/assets/readme/screenshots/album.webp"><img src="docs/assets/readme/screenshots/album.webp" width="32%" alt="明信片相册"></a></p>


</details>

<details>
<summary>收藏宣传海报</summary>

<p align="center"><img src="docs/assets/readme/poster.webp" width="440" alt="穿街走巷，撕开榕城"></p>

</details>

<a id="architecture"></a>

## 技术架构

```mermaid
flowchart LR
    Web["React · TypeScript"] -->|iframe| CZ["Caizong · Canvas 2D"]
    Web -->|HTTP / SSE| Edge["Go · Edge"]
    CZ -->|HTTP| Edge
    Edge -->|HTTP| Engine["Rust · fz-service"]
    Edge --> DB[(SQLite)]
    Admin["Admin UI"] --> API["Admin server"]
    API -->|Internal API| Edge
```

| 模块 | 职责与实现 |
| --- | --- |
| [web](web/) · [assets3d](assets3d/) | React 19、TypeScript 和 Vite 构建游戏界面。Three.js 与 React Three Fiber 按需加载，深度图驱动画面网格位移。离开舞台时暂停渲染，缺少 WebGL 时显示 2D 场景。 |
| [caizong](caizong/) | 同源 iframe 复用主账号。Canvas 2D 精灵图集负责角色动画，场景坐标统一家具、角色和触控热点的位置。 |
| [edge](edge/) | Go 服务托管前端，处理会话、对战与存档。[开包事务](edge/internal/store/settle.go)一次写入整包卡牌，失败回滚，重试同一包不会重复发卡。 |
| [engine](engine/) · [shared](shared/) | Rust 引擎执行抽卡、保底及地理规则。共享目录包含 [API 契约](shared/openapi.yaml)、[概率表](shared/odds.json)与剧情配置。 |
| [admin-web](admin-web/) · [admin-server](admin-server/) | 管理端通过独立服务访问 Edge 内部接口，游戏数据由 Edge 写入。 |

<a id="start"></a>

## 本地运行

按仓库 CI 环境准备 Git、Node.js 24（含 npm）、Go 1.27 和稳定版 Rust（含 Cargo）。在可信网络中执行以下命令。

```bash
git clone https://github.com/Boryac/fz-poket.git
cd fz-poket
npm ci
npm run lan -- --build
```

打开 [本地游戏](http://localhost:8080/)。[启动脚本](scripts/serve-lan.mjs)构建主站和养成模块，启动 Go 与 Rust 服务。默认监听 `0.0.0.0:8080`，引擎位于 `127.0.0.1:8090`。存档保存在 `data/fz.db`，按 Ctrl+C 停止。

手机定位和拍照需要浏览器信任的 HTTPS 环境。局域网测试可用 `npm run lan:https -- --build`，详见[开发指南](docs/development.md)。

<a id="contribute"></a>

## 开发与贡献

```bash
npm run check
npm test
npm run test:caizong
go -C edge test ./...
cargo test --manifest-path engine/Cargo.toml --workspace
```

请在 [Issues](https://github.com/Boryac/fz-poket/issues) 附上复现步骤、设备与浏览器版本。提交 PR 时说明变更动机和测试结果，界面调整请附横竖屏截图。请隐去账号、精确位置和凭据。

- [开发与测试](docs/development.md) · [自动化脚本](scripts/) · [契约与端到端测试](tests/)
- [部署](DEPLOY.md) · [运维](docs/operations.md) · [管理端架构](docs/admin-portal-architecture.md)
- [共享经济](docs/economy-fusion.md) · [养成模块](caizong/README.md) · [长卷渲染](docs/perf/lantern-cinema.md)
- [技术选型](docs/dependency-decisions.md) · [实现差异与限制](docs/prd-deviation.md)

## 许可

项目采用 [GNU AGPL v3](LICENSE)。复用字体、插画、音频或第三方资源前，请核对对应的来源和授权说明。
