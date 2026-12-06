# 字体来源与授权

本目录为构建产物：按用途切片的 woff2 子集，由 `scripts/build-fonts.mjs` 从仓库根目录的 TTF 生成，产物随仓库提交。

| 家族 | 文件前缀 | 用途 | 来源 / 授权 |
| --- | --- | --- | --- |
| Alibaba PuHuiTi 2.0 85 Bold | `alibaba-<slice>.<hash>.woff2` | 通用正文 / UI | 阿里巴巴普惠体，官方免费商用授权；使用前请核对最新官方条款 |
| Alimama ShuHeiTi Bold | `alimama-<slice>.<hash>.woff2` | 中文标题 / 展示 | 阿里妈妈数黑体，官方免费商用授权；使用前请核对最新官方条款 |
| 演示佛系体 | `yan-shi-hand.<hash>.woff2` | 手写口号 / 印章 | keynotesart × QiuYePPT；字体元数据标注 All rights reserved，项目内按免费商用口径使用，正式商用前请向权利人复核 |

## 切片

文件名带 8 位内容哈希，`@font-face` 用 `unicode-range` 声明各片覆盖的字符，浏览器只为页面上实际出现的字下载对应的片：

| 片 | 内容 | 何时加载 |
| --- | --- | --- |
| `first` | 主程序 UI 文案、点位、概率/商店、卡名、服务端回传文案，以及基础拉丁与标点 | 首屏（两片在 `index.html` 里 preload） |
| `cards` | 卡面长文案（描述 / 故事） | 卡牌详情、开包揭示 |
| `quiz` | 题库专有字 | 对战 |
| `cz` | 菜总出门专有字 | 养成模块 |

- 字符集只取**真正会显示的文本**：TS/TSX 字符串字面量与 JSX 文本、CSS `content`、内容 JSON 的字符串、Go 非测试源码的字符串字面量。代码注释和测试文件不计入。
- 每个字符只属于一片。子集之外的字符（如用户自己起的昵称）回落到系统字体，与切片前一致。
- 主程序与菜总共用这里的同一份文件（`caizong/src/styles/fonts.css` 由同一脚本生成），不再各带一套副本。

## 产物

- `web/src/styles/fonts.css`、`caizong/src/styles/fonts.css`：同内容的 `@font-face`，分别被两个应用引入。
- `fonts.css`：供分享页（Go 模板 `/s/{id}`）直接引用，服务端以 `no-cache` 下发。
- `manifest.json`：切片清单，`web/vite.config.ts` 据此生成首屏 preload。

## 重新生成

```bash
node scripts/build-fonts.mjs   # 需要 pyftsubset（pip install fonttools brotli）
```

改了界面文案、内容 JSON、题库或服务端提示语之后都要重跑，否则新用到的字会回落到系统字体。Docker 构建不依赖 Python/fonttools。
