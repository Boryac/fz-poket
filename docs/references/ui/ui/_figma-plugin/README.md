# FZ Poket 补完插件（本地运行，不消耗 MCP 配额）

Figma 的 MCP 写入被 Starter 配额拦住，这个插件让你在自己的 Figma 里把剩下的一次跑完。

## 会做什么

1. 修 B 地图页：围栏圈从黑色实心改成浅灰虚线圈、补状态栏、时间胶囊重排为 4×80。
2. 修 C 路线页：第三张卡高度 140（消除「建议出发/票价」重叠）、线路徽章顺序、最快徽章位置、补选择圆点。
3. 建 Prototype 连线：
   - 地图「开始导航」→ 路线
   - 路线「开始导航」→ 开包
   - 开包「拆开卡包」→ 已撕开
   - 开包舞台**拖拽**→ 已撕开（Smart Animate 0.4s）
   - 各屏返回键回退
   - 页面流程起点设在地图

脚本是幂等的，重复运行不会产生重复节点。

## 怎么用

1. 打开 Figma **桌面端**，进入文件 `4ML0JWaHsMc8rQYh1DPMbL`，停在 `01 Screens` 页。
2. 菜单 `Plugins → Development → Import plugin from manifest…`
3. 选择本目录的 `manifest.json`。
4. 再点 `Plugins → Development → FZ Poket 补完` 运行。
5. 左下角会弹出结果提示（列出做了哪几项）。

## 注意

- **需要对该文件有编辑权限**。如果是 View 席位，Figma 会禁止运行写操作插件 —— 那就只能升级席位，或直接用本地 SVG 包。
- 本脚本**未在 Figma 里实跑验证**（账号配额耗尽，无法测试）。若报错，把 `Plugins → Development → Open console` 里的报错发我，我改。
- 字体需要 `Inter`（Figma 自带）。中文用的是文件里已有的 `Noto Sans SC`。
- 跑之前建议先复制一份文件做备份。
