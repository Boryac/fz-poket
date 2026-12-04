# 外部参考项目评估

## card-foil — 引入

- 仓库：https://github.com/sawyerWeld/card-foil
- npm：`card-foil@0.1.1`，MIT，~3KB gzipped，TypeScript 声明
- 适配点：
  - `finish` 四种质感（foil/etched/galaxy/oil-slick）→ 映射 N/R/SR/SSR/UR
  - `shimmer` 流光动画，可独立开关；`shimmer=false` 时仍响应鼠标倾斜与高光
  - 指针 3D 倾斜 ±15°、specular 高光、mouseleave 自动回正
  - 尊重 `prefers-reduced-motion`，React 封装 `FoilOverlay`
- 引入方式：`npm i card-foil`（W3 接入，W4 卡详情复用）
- 风险控制：0.1.1 预发布、star 少 → 锁版本、视觉测试覆盖 5 种稀有度；不可用时内联 ~3KB 实现作为 fallback
- PRD 对齐：SR 镭射视差、SSR 流光边框、UR 用更强演出叠加

## openpack（Luango）— 全量引入（vendor）

- 仓库：https://github.com/Luango/openpack
- **决策（2026-12-03 用户确认）**：全量引入到 `vendor/openpack/` 作学习参考与交互参考，同样开源，署名保留。
- 学习价值：手指画撕路径撕包、卡背朝上逐张翻（稀有度升序、最高最后）、可拖拽扇形选卡、指针倾斜镭射卡面、WebAudio 合成音效随速度/稀有度变化、稀有度 tier 映射同时驱动筛选/发光/特效。
- 我们的原创约束：福州地标剪影、榕纹卡背、坊巷金/闽江青配色，不使用任何 Pokémon/IP 资产。

## holospot（dmitrykurash）— 引入（3D 全息材质）

- 仓库：https://github.com/dmitrykurash/holospot
- MIT，252★，three.js r170+ 全息箔材质（Prism Rainbow / Gold Shatter / Nebula Glitter / Sky Sparkle / Gilded Vortex / Volume Hologram / Foil Emboss）
- 用途：UR 卡面/卡包流光（3D 场景材质），与 card-foil（2D 卡面）分工
- GPU 较重，移动端需实测；降级路径：card-foil CSS 镭射

## 决策记录

- 2026-12-03：card-foil 引入为依赖；openpack 全量 vendor 进 vendor/openpack（用户确认，同样开源）；holospot 引入为 3D 材质参考/依赖。
- 2026-12-03（晚，用户决定"直接采用 openpack 方案"）：撕包/揭示/声音按原版采用——
  - 撕包：`vendor/openpack/src/pack.js` 移植为 `web/src/vendor/openpack/pack.ts`（描路径撕纸、指尖捏合、转向无效愈合、跨边分两半、exit 轴向），React 宿主 `PackTearSVG`，样式 `web/src/styles/pack.css`。
  - 资产：`scripts/make-pack-alpha.mjs` 由 `pack-s.webp` 生成 alpha 剪影与 gloss 遮罩；两首 BGM 复制到 `web/public/audio/`。
  - 揭示：`PackReveal` 改为 openpack 序列（卡背堆叠→逐张翻、最高最后→可拖拽扇形）。
  - 3D 白模保留为撕前悬浮展示，开始撕时交叉溶解到 SVG 撕包；WebGL 不可用/加载失败直接进 SVG。
  - 声音：合成 SFX + 原生 `<audio>` 双 BGM bed（intro-hold/交叉淡化），不引 Pokémon 音频。

## 对账注记（与 dependency-decisions.md 交叉引用）

- 本文「引入」项（card-foil、holospot）与 `docs/dependency-decisions.md`「引入（6 项新增）」表一致；`docs/dependency-decisions.md`「仅参考不引入」表中 openpack/card-foil 两行已标注各自去向（vendor / W3 接入），与本文「决策（2026-12-03 用户确认）」口径一致，无冲突。
- openpack vendor 位置为仓库根 `vendor/openpack/`（非 web 内）；DEPLOY/CI 不引用 vendor 路径，无部署影响。
- 两份文档均不与 DEPLOY.md 第 4 节（配置热更口径）冲突：依赖引入与概率数值变更是两条独立流程，前者走 npm 依赖锁版本，后者走一 PR 四改。
