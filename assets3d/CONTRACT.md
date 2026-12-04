# FZ Poket! 卡包 GLB 交付契约（CONTRACT）

本文件是正式卡包模型（`assets3d/incoming/`）的交付契约，供模型提供者（建模方）对照。
占位模型由 `scripts/make-placeholder-glb.mjs` 生成（`assets3d/placeholder/pack-s.glb`），
正式模型放入 `assets3d/incoming/` 后经校验替换占位模型并更新 `manifest.json`。

## 1. 场景与单位

- 单位：米。包身参考尺寸：宽 0.222 × 高 0.296 × 厚 0.012（3:4 卡比例，圆角 8mm）。
- up 轴：Y；front face：+Z（包正面朝向相机/+Z）。
- 原点：bounds-center（包身几何中心在场景原点）。

## 2. 节点命名（前端硬依赖）

| 节点名 | 说明 | 前端用法 |
| --- | --- | --- |
| `PackBody` | 包身主体（含正面贴图） | 旋转展示 |
| `SealStrip` | 封口条，独立 mesh，**pivot 在右边缘**（撕开动画的旋转/位移参考点） | `PackScene.tsx` 按 `progress` 驱动 `position.x = -progress*0.18`、`rotation.z = progress*0.08` |

- 节点必须存在于场景图中且名字精确匹配（大小写敏感）。
- 撕开动画只驱动 `SealStrip` 一个节点；其他节点（如 `Pack_Seal_Bottom`、`Pack_Fin_*`）可由提供者自行命名，但不得与 `PackBody`/`SealStrip` 冲突。
- 正式模型（`3d/build_pack.py` 产物）当前节点名为 `Pack_Body` / `Pack_Seal_*` / `Pack_Fin_*`，与本契约的 `PackBody`/`SealStrip` 不一致——**替换占位模型前必须重命名节点**，或提供映射表。

## 3. 材质

| 材质名 | 用途 | 要求 |
| --- | --- | --- |
| `PackFront` | 包正面（`PackBody` 正面 primitive） | 必须带 `baseColorTexture`（pack-s.webp 贴图）；metallic 0.2–0.5，roughness 0.4–0.7 |
| `PackEdge` | 侧边/封边（`SealStrip` 与边缘 primitive） | 金色系 `baseColorFactor`（参考 [0.79, 0.64, 0.15, 1]）；metallic ≥ 0.6 |

- 材质名必须精确匹配；`PackFront` 的纹理建议 512×512 或 1024×1024，JPEG/PNG 内嵌（GLB 单文件）。
- 正式模型当前只有单一 `ClayWhite` 材质，替换前需拆分为上述命名材质。

## 4. 几何与预算

- 顶点数 < 500（占位模型 128）；三角形数 ≤ 50000（manifest contract 限制）。
- 文件 < 100 KB（占位模型 91 KB；正式模型上限 300 KB，见 manifest contract `maxBytes`）。
- 纹理 ≤ 2048（manifest contract `maxTexture`）。
- 无动画轨道要求（撕开动画由前端代码驱动，不依赖 GLB 内嵌 animation）。

## 5. 文件与校验

- 交付路径：`assets3d/incoming/pack-s.glb`（单文件 GLB，glTF 2.0，二进制）。
- 生成后运行 `node scripts/make-placeholder-glb.mjs` 之外需人工校验：
  - `magic` = `glTF`，`len` < 102400（占位）或 ≤ manifest `maxBytes`（正式）。
  - `manifest.json` 的 `sha256`/`bytes`/`triangles`/`vertices` 必须与实际文件一致。
- 授权：正式模型须标注 `license`（占位为 `original-placeholder`；正式模型建议 `original` 或提供授权来源），并在 manifest `packs.S.license` 字段记录。

## 6. manifest 字段（`assets3d/manifest.json`）

```jsonc
{
  "packs": {
    "S": {
      "file": "placeholder/pack-s.glb",       // 或 incoming/pack-s.glb
      "sha256": "…",                            // 必须与实际文件一致
      "bytes": 91160,                           // 实际字节数
      "triangles": 256,                         // 实际三角形数
      "vertices": 128,                          // 实际顶点数
      "bounds": { "width": 0.222, "height": 0.296, "depth": 0.012 },
      "sealNode": "SealStrip",                  // 撕开动画驱动节点
      "frontMaterial": "PackFront",
      "backMaterial": "PackBack",               // 可选，背面材质
      "edgeMaterial": "PackEdge",
      "tearAnimation": null,                    // 前端驱动，GLB 无需内嵌
      "license": "original-placeholder",
      "notes": "…"
    }
  },
  "contract": {                                  // 交付硬限制
    "upAxis": "Y", "frontFace": "+Z", "origin": "bounds-center",
    "units": "meters", "maxBytes": 307200, "maxTriangles": 50000, "maxTexture": 2048
  }
}
```

## 7. 前端加载说明

- 加载路径：`/assets3d/placeholder/pack-s.glb`（或正式模型替换后的路径）。
- drei `useGLTF` 默认从 Google CDN 加载 Draco decoder；本项目已自托管到 `/draco/`（`web/public/draco/`），
  启用 Draco 压缩的正式模型需在前端调用 `useGLTF.setDecoderPath('/draco/')`（web/src 改动需另行授权）。

## 8. 验收清单

- [ ] GLB magic = `glTF`，文件 ≤ manifest `maxBytes`
- [ ] 节点 `PackBody`、`SealStrip` 存在，`SealStrip` pivot 在右边缘
- [ ] 材质 `PackFront`（带纹理）、`PackEdge` 存在
- [ ] 顶点 < 500（占位）/ ≤ manifest 限制；三角形 ≤ 50000
- [ ] `manifest.json` 的 sha256/bytes/triangles/vertices 与实际一致
- [ ] `license` 字段已填写
