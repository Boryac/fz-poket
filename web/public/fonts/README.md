# 字体来源与授权

本目录为构建产物（woff2 子集），由 `scripts/build-fonts.mjs` 从仓库根目录的 TTF 生成。

| 文件 | 字体 | 用途 | 来源 / 授权 |
| --- | --- | --- | --- |
| `alibaba-puhuiti-2-85-bold.woff2` | Alibaba PuHuiTi 2.0 85 Bold | 通用正文 / UI | 阿里巴巴普惠体，官方免费商用授权；使用前请核对最新官方条款 |
| `alimama-shuheiti-bold.woff2` | Alimama ShuHeiTi Bold | 中文标题 / 展示 | 阿里妈妈数黑体，官方免费商用授权；使用前请核对最新官方条款 |
| `yan-shi-fo-xi-ti.woff2` | 演示佛系体 | 手写口号 / 印章 | keynotesart × QiuYePPT；字体元数据标注 All rights reserved，项目内按免费商用口径使用，正式商用前请向权利人复核 |

- 运行时不请求 Google Fonts；所有字形自托管，CSP 仅允许 `font-src 'self'`。
- 修改 TTF 后执行 `node scripts/build-fonts.mjs` 重新生成，产物需随仓库提交，Docker 构建不依赖 Python/fonttools。