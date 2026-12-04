// brand.mjs — 由根目录 logo（文件名含零宽字符）生成站点图标与 OG 图。
import { readdirSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import sharp from 'sharp';

const root = path.resolve(import.meta.dirname, '..');
const outDir = path.join(root, 'web/public/brand');
mkdirSync(outDir, { recursive: true });

const logoName = readdirSync(root).find((name) => /^logo.*\.png$/i.test(name));
if (!logoName) throw new Error('根目录未找到 logo*.png');
const source = path.join(root, logoName);

const logo = await sharp(source).resize(1024, 1024, { fit: 'cover' }).png({ compressionLevel: 9 }).toBuffer();
writeFileSync(path.join(outDir, 'logo.png'), logo);

for (const [size, name] of [
  [32, 'favicon-32.png'],
  [180, 'apple-touch-icon.png'],
  [192, 'icon-192.png'],
  [512, 'icon-512.png'],
]) {
  const buf = await sharp(source).resize(size, size, { fit: 'cover' }).png({ compressionLevel: 9 }).toBuffer();
  writeFileSync(path.join(outDir, name), buf);
}

// OG：浅纸底 + 左侧文字 + 右侧角色；不依赖外部字体文件。
const ogSvg = `
<svg width="1200" height="630" xmlns="http://www.w3.org/2000/svg">
  <rect width="1200" height="630" fill="#F6F6F7"/>
  <circle cx="1010" cy="330" r="250" fill="#EFEFF1"/>
  <text x="96" y="196" font-family="'Microsoft YaHei', 'PingFang SC', sans-serif" font-size="30" letter-spacing="6" fill="#6B6B70">FZ POKET!</text>
  <text x="96" y="296" font-family="'Microsoft YaHei', 'PingFang SC', sans-serif" font-size="72" font-weight="900" fill="#0A0A0B">走到榕城处</text>
  <text x="96" y="386" font-family="'Microsoft YaHei', 'PingFang SC', sans-serif" font-size="72" font-weight="900" fill="#0A0A0B">拆开有福卡</text>
  <text x="96" y="466" font-family="'Microsoft YaHei', 'PingFang SC', sans-serif" font-size="28" fill="#6B6B70">福州文旅实景收集小游戏 · 到场 · 停留 · 实景扫描</text>
  <rect x="96" y="516" width="212" height="58" rx="29" fill="#0A0A0B"/>
  <text x="202" y="554" text-anchor="middle" font-family="'Microsoft YaHei', 'PingFang SC', sans-serif" font-size="24" font-weight="700" fill="#FFFFFF">开始探索</text>
</svg>`;
const ogBase = await sharp(Buffer.from(ogSvg)).png().toBuffer();
const mark = await sharp(source).resize(420, 420, { fit: 'cover' }).png().toBuffer();
await sharp(ogBase)
  .composite([{ input: mark, left: 800, top: 118 }])
  .png({ compressionLevel: 9 })
  .toFile(path.join(outDir, 'og-1200x630.png'));

writeFileSync(
  path.join(outDir, 'site.webmanifest'),
  JSON.stringify(
    {
      name: 'FZ Poket!',
      short_name: 'FZ Poket',
      description: '福州文旅实景收集小游戏：到场、停留、扫描，获得专属卡包。',
      start_url: '/play/map',
      display: 'standalone',
      background_color: '#F6F6F7',
      theme_color: '#F6F6F7',
      icons: [
        { src: '/brand/icon-192.png', sizes: '192x192', type: 'image/png' },
        { src: '/brand/icon-512.png', sizes: '512x512', type: 'image/png' },
      ],
    },
    null,
    2,
  ),
);

for (const temp of ['logo-src.png', 'logo-preview.webp']) {
  rmSync(path.join(outDir, temp), { force: true });
}
console.log('[brand] generated web/public/brand/*');