# 依赖引入决策（2026-12-03）

> 注：本文为初期评估快照，部分候选项最终未落地。实际安装依赖以 `web/package.json` / `package-lock.json` 为准；`@react-three/postprocessing`、`holospot`、`howler`、`lucide-react`、`vite-plugin-pwa` 未引入。

用户提供 24 项开源清单，逐项评估。原则：MIT 优先、体积可控、与已定栈（React19+R3F+three+Leaflet+Zustand+localForage）不冲突、不重复。

## 引入/评估候选（2026-12-03 快照；实际以 package.json 为准）

| 依赖 | 用途 | 决策 |
| --- | --- | --- |
| three.js / @react-three/fiber / drei | 3D 卡包 | 已在栈中 |
| **@react-three/postprocessing** | SSR/UR 辉光、流光后期（EffectComposer+Bloom） | 新增，开包稀有演出用 |
| **holospot**（MIT，252★） | three.js 全息箔材质（Prism Rainbow/Gold Shatter 等 6 种），UR 卡面/卡包流光 | 新增，UR 演出与卡包流光；不替代 card-foil（2D 卡面仍用 card-foil） |
| **howler** | 开包音效（撕包、翻卡、爆点），体积小 | 新增，替代手写 WebAudio |
| **lucide-react** | 全站图标统一（26K，MIT） | 新增，替换手写 SVG |
| **vite-plugin-pwa** | 离线缓存已开内容 + 可安装（PRD「可离线打开已缓存内容」） | 新增，manifest 精简 |
| **@playwright/test** | E2E（开包→入图鉴全流程） | 新增，W5 用 |
| **GSAP** | 地图围栏橙色态、卡包奖励 timeline、商店购买 burst | 新增（按明确要求），常规组件动画仍用 framer-motion |
| **Quiet FX** | MIT 程序化 UI 音效（按钮/切换/面板） | 新增，vendor 到 `web/vendor/quiet-fx`，无网络运行时依赖 |
| **SFXMint / Kenney** | CC0 一次性音效与撕包/界面 foley | 采样层自托管到 `web/public/audio/sfx`，Kenney 资源复用 vendor/openpack |

## 已在栈中（3 项）

framer-motion（动效）、leaflet（地图）、zustand + localforage（状态/存储，二选一已选 localforage）。

## 仅参考不引入（11 项）

| 项目 | 不引入原因 |
| --- | --- |
| GSAP（旧评估） | 已按本轮明确要求引入；GSAP 只负责 timeline，framer-motion 负责组件/布局动画，避免同一元素双栈竞争 |
| Lottie/lottie-react | 无 Lottie 资产；framer-motion + Canvas 粒子等效；后续有设计资产再评估 |
| Swiper | 图鉴横滑/卡扇用 CSS scroll-snap + framer-motion 即可，不引 UI 库 |
| react-leaflet | 直接封装 Leaflet 已够，避免版本耦合 |
| Turf.js | 围栏/距离/防作弊全在 Rust 服务端（权威），前端不需要 |
| Dexie.js | 与 localForage 二选一，已选 localforage（更小、API 简单） |
| Tone.js | Howler 覆盖音效；合成音为可选项 |
| shadcn/ui + Radix | 设计系统是 tokens 驱动的极简自定义组件（ui/ 原语已建），引 UI 库反而冲突 |
| Capacitor | 本期交付 Web（可服务器部署），APK 为后续 |
| openpack（Luango） | 已 vendor 进 vendor/openpack 作学习参考（用户确认全量引入）；交互词汇表：手指画撕路径、稀有度分档、扇形选卡 |
| card-foil | 已引入（`card-foil@^0.1.1`，2D 卡面镭射）；holospot 未引入（3D 材质评估项） |

## 版本锁定

- three 0.185 / fiber 9 / drei 10（已装）
- holospot：three r170+ 兼容
- @react-three/postprocessing：^6（匹配 fiber 9）
- howler：^2
- lucide-react：^0.5x
- vite-plugin-pwa：^1
- @playwright/test：^1
