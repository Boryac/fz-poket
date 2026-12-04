// 生成开包撕纸所需的带透明通道卡包剪影 + 光泽遮罩，并复制 BGM。
// 运行: node scripts/make-pack-alpha.mjs
// 输入: web/public/assets/packs/pack-{s,a,b}.webp (720x960, 无 alpha)
// 输出: web/public/assets/packs/pack-{s,a,b}-alpha.webp (剪影 alpha)
//       web/public/assets/packs/pack-s-gloss.webp       (白色剪影, CSS mask 用)
//       web/public/audio/bgm-open.mp3 / bgm-carousel.mp3
// 轮廓: 上下锯齿压封边 + 侧边枕形微鼓 + 顶部挂孔镂空。
import { copyFile, mkdir } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import sharp from 'sharp';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const W = 720;
const H = 960;

// 锯齿边：沿 x 每 period 一齿，depth 为齿深
function zigzag(x0, x1, y, depth, period, up) {
  const pts = [];
  const n = Math.round(Math.abs(x1 - x0) / period);
  for (let i = 0; i <= n; i++) {
    const x = x0 + ((x1 - x0) * i) / n;
    const yOff = i % 2 === 0 ? (up ? -depth : depth) : 0;
    pts.push(`${x.toFixed(1)},${(y + yOff).toFixed(1)}`);
  }
  return pts;
}

function silhouettePath(inset = 0) {
  const x0 = 6 + inset;
  const x1 = W - 6 - inset;
  const y0 = 6 + inset;
  const y1 = H - 6 - inset;
  const tooth = 14;
  const period = 36;
  // 顶部锯齿（齿朝上）+ 侧边微鼓 + 底部锯齿
  const top = zigzag(x0, x1, y0 + tooth, tooth, period, true);
  const bottom = zigzag(x1, x0, y1 - tooth, tooth, period, false);
  const bulge = 8;
  return [
    `M ${top.join(' L ')}`,
    `C ${x1 + bulge},${H * 0.3} ${x1 + bulge},${H * 0.7} ${x1},${y1 - tooth}`,
    `L ${bottom.join(' L ')}`,
    `C ${x0 - bulge},${H * 0.7} ${x0 - bulge},${H * 0.3} ${x0},${y0 + tooth}`,
    'Z',
  ].join(' ');
}

// 挂孔：段首中央圆角长孔
const HOLE = { x: W / 2 - 44, y: 30, w: 88, h: 26, r: 13 };
const holePath = `M ${HOLE.x + HOLE.r},${HOLE.y} h ${HOLE.w - HOLE.r * 2} a ${HOLE.r},${HOLE.r} 0 0 1 0,${HOLE.h} h ${-(HOLE.w - HOLE.r * 2)} a ${HOLE.r},${HOLE.r} 0 0 1 0,${-HOLE.h} Z`;

function maskSvg(inset = 0, withHole = true) {
  const d = withHole ? `${silhouettePath(inset)} ${holePath}` : silhouettePath(inset);
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}">
    <path d="${d}" fill="#fff" fill-rule="evenodd"/>
  </svg>`;
}

async function main() {
  const packsDir = resolve(root, 'web/public/assets/packs');
  const audioDir = resolve(root, 'web/public/audio');
  await mkdir(audioDir, { recursive: true });

  const mask = await sharp(Buffer.from(maskSvg())).png().toBuffer();

  // 剪影 alpha：三种卡包共用同一轮廓，分别套 dest-in 遮罩。
  for (const type of ['s', 'a', 'b']) {
    await sharp(resolve(packsDir, `pack-${type}.webp`))
      .resize(W, H, { fit: 'fill' })
      .composite([{ input: mask, blend: 'dest-in' }])
      .webp({ quality: 92 })
      .toFile(resolve(packsDir, `pack-${type}-alpha.webp`));
  }

  // gloss：白色剪影（无挂孔，供 CSS mask 提亮）
  await sharp(Buffer.from(maskSvg(0, false))).webp({ quality: 90 }).toFile(resolve(packsDir, 'pack-s-gloss.webp'));

  // BGM
  await copyFile(resolve(root, 'vendor/openpack/assets/bgm-starlight-symphony.mp3'), resolve(audioDir, 'bgm-open.mp3'));
  await copyFile(resolve(root, 'vendor/openpack/assets/bgm-moonlit-drift.mp3'), resolve(audioDir, 'bgm-carousel.mp3'));

  console.log('pack-{s,a,b}-alpha.webp / pack-s-gloss.webp / bgm-open.mp3 / bgm-carousel.mp3 written');
}

await main();