# FZ Poket! 音效来源与替换说明

所有运行时音效均自托管，不依赖 CDN，符合 CSP `media-src 'self' blob:`。

## 目录

- `bgm-open.mp3`：开包背景音乐（296.5 秒；已按 128kbps MP3 重编码，原 193.8kbps / 6.9MB → 4.9MB）。
- `bgm-carousel.mp3`：已删除（旧流程遗留，代码无调用点；如需轮播再恢复）。
- `sfx/`：一次性音效与 UI cue，`manifest.json` 是采样层索引；运行时只预载实际使用的 8 个 cue。

## 来源与授权

- **Quiet FX**（MIT，`web/vendor/quiet-fx`）：程序化 UI cue，用于按钮、切换、面板吸附等轻柔反馈；保留 `web/vendor/quiet-fx/LICENSE`。
- **Kenney**（CC0，https://kenney.nl）：Casino Audio / Impact Sounds / Interface Sounds，提供撕包、卡片、界面与冲击类采样。
- **OpenGameArt**（CC0）：Various Paper Sound Effects、100 CC0 SFX，提供纸张/金属/玻璃等环境质地。
- 上述文件已复制到 `sfx/`，`manifest.json` 中保留了 cue 到文件的映射；合成代码是加载失败时的 fallback。

## SFXMint 角色映射

商店/地图 cue 使用 SFXMint 的角色词汇命名（`ui_tap`、`ui_toggle`、`shop_buy`、`reward_burst`、`fence_enter`），当前以 Kenney/OpenGameArt CC0 采样作为自托管实现。若后续获得 SFXMint CC0 下载额度，可替换对应文件并保留 manifest key，无需改代码；不要把 `SFXMINT_API_KEY` 写入仓库。

## 维护

- 更换资源：修改 `scripts/audio-assets.mjs` 或直接替换 `sfx/` 文件，再运行 `node scripts/audio-assets.mjs`。
- 开包 BGM 只在 OpenPage 撕包至全部翻牌期间播放，最后一张翻完立即停止；其他页面只播放一次性音效。
- 不用 `sparkle.wav`（上游包内含 CC-BY 3.0 资源）；当前 `shop_buy` 使用 CC0 `spark.wav`。
