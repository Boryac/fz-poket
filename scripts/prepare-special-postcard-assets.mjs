// 生成两张「船政夜航」奇遇明信片：复用船政文化原画做夜景调色与船坞裁切。
// 输出到 caizong/public/assets/postcards 与 thumbs，幂等。
// 运行：node scripts/prepare-special-postcard-assets.mjs
import { mkdir } from 'node:fs/promises';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const SRC = join(root, 'fz-poket-postcard-assets', 'postcard-sr-04-chuanzheng-winter.png');
const OUT = join(root, 'caizong', 'public', 'assets', 'postcards');

const W = 1200;
const H = 800;
const THUMB_W = 480;
const THUMB_H = 320;

function glowSvg(points) {
  const circles = points
    .map((p) => `<circle cx="${p[0]}" cy="${p[1]}" r="${p[2]}" fill="url(#g)" />`)
    .join('');
  return Buffer.from(
    `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}">
      <defs>
        <radialGradient id="g">
          <stop offset="0" stop-color="#ffd98a" stop-opacity="0.75"/>
          <stop offset="0.45" stop-color="#ffc86a" stop-opacity="0.28"/>
          <stop offset="1" stop-color="#ffc86a" stop-opacity="0"/>
        </radialGradient>
      </defs>
      ${circles}
    </svg>`,
  );
}

const vignette = Buffer.from(
  `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}">
    <defs>
      <radialGradient id="v" cx="0.5" cy="0.44" r="0.78">
        <stop offset="0.55" stop-color="#ffffff"/>
        <stop offset="1" stop-color="#3a4a68"/>
      </radialGradient>
    </defs>
    <rect width="${W}" height="${H}" fill="url(#v)"/>
  </svg>`,
);

async function render(sharp, { crop, glows, name }) {
  let img = sharp(SRC);
  if (crop) img = img.extract(crop);
  const graded = await img
    .resize(W, H, { fit: 'cover' })
    .recomb([
      [0.7, 0.02, 0.02],
      [0.02, 0.82, 0.02],
      [0.04, 0.06, 1.06],
    ])
    .modulate({ brightness: 0.78, saturation: 0.82 })
    .composite([
      { input: glowSvg(glows), blend: 'screen' },
      { input: vignette, blend: 'multiply' },
    ])
    .png()
    .toBuffer();

  await sharp(graded).webp({ quality: 84 }).toFile(join(OUT, `${name}.webp`));
  await sharp(graded)
    .resize(THUMB_W, THUMB_H, { fit: 'cover' })
    .webp({ quality: 72 })
    .toFile(join(OUT, 'thumbs', `${name}.webp`));
  console.log(`generated ${name}`);
}

async function main() {
  const sharp = (await import('sharp')).default;
  await mkdir(join(OUT, 'thumbs'), { recursive: true });

  // 船坞全景夜景
  await render(sharp, {
    name: 'postcard-sp-01-chuanzheng-night',
    glows: [
      [806, 292, 78],
      [968, 388, 92],
      [690, 478, 54],
      [1090, 120, 90],
    ],
  });

  // 船体与吊机特写：原图右侧裁切
  await render(sharp, {
    name: 'postcard-sp-02-chuanzheng-dock',
    crop: { left: 680, top: 120, width: 1240, height: 827 },
    glows: [
      [720, 330, 90],
      [950, 420, 100],
      [470, 500, 60],
    ],
  });
}

main().catch((err) => {
  console.error(err);
  process.exitCode = 1;
});
