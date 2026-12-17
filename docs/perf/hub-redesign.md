# 立体长卷（/play/hub）Phase 0 + Phase 1 第一幕纵切片 · 性能与验收记录

> 2026-12-17 · 范围：推翻旧 32×32 自由漫游沙盘，按「纸雕灯箱 · 立体长卷」重做 `/play/hub`（act1 完整，其余四幕卷签锁定占位）。
> 未改后端/DB，未部署线上。

## 1. 改前基线（沿用工作区历史测量，未重新构建旧版。旧 32×32 沙盘 + 未提交活世界）

| 项 | 数值 | 说明 |
| --- | --- | --- |
| 入口 JS `index-BkL_7lE1.js` | **1,461,389 B（1.46MB raw）** | `App.tsx` 静态 import `DioramaStage`，three / R3F / drei / postprocessing / 旧 diorama 全进入口；性能审计基线为 426KB raw |
| 入口 CSS | 142,763 B | `diorama.css` 静态进入口 |
| 3D 模型 | 5 个 GLB 共 1.90MB（未贴图/未压缩） | `/play/map` 也挂载隐藏 Canvas、发 5 次 HEAD 探测并加载 GLB；DRACO 解码依赖 `www.gstatic.com`（CSP 禁止） |
| 每路由常驻 WebGL | 是 | `mode='background'` 仅 `invisible`，Context/场景/环境贴图/阴影仍然存在 |
| 解锁状态 | 仅内存 `unlockedActs:[1]` | 刷新 hub 即回退，未由剧情进度推导 |
| 音频 | ambient 离页不暂停；SFX 每次 `new Audio` | 与全局 `soundEnabled` 不联动 |

## 2. 改后（Phase 0 + Phase 1）

### 2.1 构建产物与隔离（`npm run build` + `node scripts/perf/check-bundle.mjs`）

| chunk | raw | gzip | 加载时机 |
| --- | ---: | ---: | --- |
| `index-WQozn7BI.js`（入口） | 139,828 B | **47.8KB** | 所有路由；**不含 `WebGLRenderer`/`GLTFLoader`** |
| `vendor-*.js` / `motion-*.js` / `maps-*.js` | 258/126/146KB | 82/42/43KB | 既有拆包不变 |
| `HubStageHost-*.js`（灯箱壳） | 22,717 B | **8.1KB** | 首次访问 `/play/hub` 才 lazy 加载 |
| `StageCanvas-*.js` | 14,275 B | 5.9KB | 需要 WebGL 舞台时按需加载（随 HubStageHost 链） |
| `diorama3d-*.js`（three + R3F） | 912,069 B | **241.0KB** | 仅 `/play/hub` WebGL 路径；2D 兜底/非 3D 路由不加载 |
| `postfx-*.js`（Bloom+Vignette） | 115,725 B | **38.4KB** | 仅 High 档按需加载；Medium（手机默认）不加载 |
| `HubStageHost-*.css` | 13,899 B | — | 仅 `/play/hub` |

- `index.html` 不再引用 `diorama3d` / `postfx`；`node scripts/perf/check-bundle.mjs` 通过。
- **预算**：入口 JS gzip 47.8KB（预算 350KB）；hub shell 8.1KB（≤40KB）；diorama3d 241KB（≤260KB）；postfx 38.4KB（≤60KB）。

### 2.2 灯箱资产（`node scripts/build-hub-assets.mjs`，`asset-budget.mjs` 通过）

| 资产 | 尺寸 | 体积 |
| --- | --- | ---: |
| `hub/poster/act1-landscape.webp` | 1280×720 | 122.0KB |
| `hub/poster/act1-portrait.webp` | 720×1280 | 138.4KB |
| `hub/depth/act1-landscape-depth.webp` | 640×360 | 2.5KB |
| `hub/depth/act1-portrait-depth.webp` | 360×640 | 2.5KB |
| `story/props/chapter-banner.webp`（既有精绘卷轴，复用） | 1920×1080 | 122.8KB |
| `story/bg/act1-bg-landscape.webp` / `-portrait.webp`（既有画心） | 1600×900 / 1080×1920 | 192.7KB / 186.4KB |

- 首访 `/play/hub` 额外传输（未压缩口径，本地旧 edge 未 gzip；生产 nginx gzip 生效）：
  HubStageHost 22.7KB + StageCanvas 14.3KB + CSS 13.9KB + diorama3d 912KB（High 再 + postfx 113KB）+ poster 122–138KB + banner 122.8KB + 画心 186–193KB + depth 2.5KB。
  以上 JS 和 CSS 以 gzip 计，WebP 保持原大小，合计约 **697–750 KiB**，不含音频及共享依赖。
- 附带修复：`story/props/caizong-friends-group.webp` 原 533.6KB 超 320KB 预算（历史遗留、当前未被引用），重编码为 q78 304.8KB 使 `asset-budget.mjs` 全绿。

### 2.3 Playwright 验证（`node scripts/ui-hub.mjs`，Chrome headless + SwiftShader，本地 127.0.0.1）

6 组场景，含 1440×900 禁用 WebGL、：1440×900（High/桌面）、390×844（Medium/竖屏移动）、844×390（Medium/横屏手机）、2560×1080（High/超宽）、390×844 + `prefers-reduced-motion`（2D 兜底）。

| 检查 | 结果 |
| --- | --- |
| `/play/map` 零 diorama 请求（`diorama3d`/`HubStageHost`/`postfx`）、0 Canvas | ✅ 6/6 场景 |
| `/play/hub` 0 console/page/http 错误 | ✅ 6/6 |
| 热点（3 热点 + 3 灯笼）全部在视口内、每帧投影 `transform` | ✅ 4/4 WebGL 场景有投影，另 2 组降级使用 CSS。未量化逐帧误差 |
| 聚焦卡片 → 主按钮跳转（`packs` → `/play/packs`） | ✅ 桌面 & 移动 |
| 藏卡阁浮层（灯箱内，不跳页） | ✅ `/play/hub` 保持；进度 `0/63`、空态文案正常 |
| 每日圣杯模态（灯箱内，不跳页，复用 `DivinationModal`） | ✅ `/play/hub` 保持 |
| 3 盏灯笼点击点亮 + localStorage `fz_hub_lanterns` + 顶部计数 3/3 | ✅ 桌面 & 移动 |
| 锁定卷签 toast（其余四幕制作中） | ✅ |
| 保活冻结：Hub → 开包页 → 地图 → Hub | ✅ 离开时 `.hub-root` `is-paused`+`visibility:hidden`；WebGL2 上下文对象严格相等且未丢失且仅 1 个；返回 `is-active` 不重建 Context |
| reduced-motion：无 Canvas、poster 可见、不加载 `diorama3d`、热点 CSS 定位仍可点 | ✅ |
| 热点投影随宽高比 | 1440×900 / 390×844 / 844×390 / 2560×1080 坐标见脚本输出；2D 兜底按 1.04× overscan cover 布局，3D 热点按深度图采样高度，灯笼按 z=0.85 投影 |

本次本地首屏计时（Chrome headless + SwiftShader；无 gzip 的旧本地 edge）：
- 6 组场景的 Hub 根节点在 193–267 ms 出现。1440×900 首次内容绘制 596 ms，390×844 为 256 ms。
- 画面稳定后的 3D 帧率未在本轮量化（SwiftShader 无参考意义）；真机 GPU 与 `threeDFps:50` 预算留待 Phase 2 真机/真 Chrome GPU 复测。

### 2.4 说明与限制

- 本地 `.lan-bin/fzd.exe` 为 12-07 旧构建，缺 12-08 新增的 `/api/v1/divination/status`，且当前环境离线无法重新拉 Go 模块重建；因此本地 `ui-hub` 使用 `HUB_MOCK_DIVINATION=1` 模拟圣杯状态接口以验证 **灯箱内嵌模态**。线上/有源码环境 edge 已含该路由。
- 本地 Windows 构建时 esbuild 对 >1MB chunk 写临时输入文件在受限制环境会报 `Access is denied`；可把 `TEMP`/`TMP` 指向项目内目录再 `npm run build`（本次验证即如此）。
- 旧 `web/public/models/*.glb`、`scripts/generate-diorama-models.mjs`、`web/src/components/diorama/*`、`useDioramaStore.ts`、`diorama.css` 已删除；`web/src/lib/dioramaAudio.ts` 保留并增强（SFX 池化 + ambient pause/resume + 全局静音联动）。
- 未实现/留待后续阶段：其余四幕舞台、完整「展卷入画」开场时间线（Phase 2，当前为 WebGL 内 `uReveal` 1.35s 卷展与推镜，支持跳过）、切幕卷轴平移、StoryPage 融合（当前先用 2D 画心，Phase 3）、全玩法热点扩展（Phase 4）。
