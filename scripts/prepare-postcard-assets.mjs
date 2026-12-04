// 把 fz-poket-postcard-assets 的原创 PNG 转成 caizong 独立版块用的 WebP。
// - 明信片 1920×1280 → 1200×800 主图 + 480×320 缩略图
// - 菜总/动物朋友 1600×1600 → 800×800，按纸色背景抠底（带羽化）
// - 店铺背景 1760×1232 → 1600×1120
// - 复制字体与两张 N 卡图
// 幂等：输出只依赖源文件内容。运行：node scripts/prepare-postcard-assets.mjs
import { copyFile, mkdir, readdir } from 'node:fs/promises';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const SRC = join(root, 'fz-poket-postcard-assets');
const OUT = join(root, 'caizong', 'public', 'assets');
const FONTS_OUT = join(root, 'caizong', 'public', 'fonts');

const POST_W = 1200, POST_H = 800;
const THUMB_W = 480, THUMB_H = 320;
const CHAR = 800;
const SHOP_W = 1600, SHOP_H = 1120;

async function ensure(dir) {
  await mkdir(dir, { recursive: true });
}

/** 纸色背景抠底：从四边泛洪移除连通的纸色区域，清理孤立噪点，边缘羽化。
 *  aggressive=true 时额外移除被深色轮廓包围的纸色口袋（如叶冠缝隙、腿间），仅用于菜总本体。 */
async function keyPaperBackground(sharp, input, aggressive = false) {
  const { data, info } = await sharp(input).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
  const { width, height, channels } = info;
  const px = data;
  const N = width * height;

  // 背景参考色：边框一圈像素的平均值
  let br = 0, bg = 0, bb = 0, n = 0;
  for (let x = 0; x < width; x += 4) {
    for (const y of [0, height - 1]) {
      const o = (y * width + x) * channels;
      br += px[o]; bg += px[o + 1]; bb += px[o + 2]; n++;
    }
  }
  for (let y = 0; y < height; y += 4) {
    for (const x of [0, width - 1]) {
      const o = (y * width + x) * channels;
      br += px[o]; bg += px[o + 1]; bb += px[o + 2]; n++;
    }
  }
  br /= n; bg /= n; bb /= n;

  const distAt = (i) => {
    const o = i * channels;
    const dr = px[o] - br, dg = px[o + 1] - bg, db = px[o + 2] - bb;
    return Math.sqrt(dr * dr + dg * dg + db * db);
  };

  const BG_TOL = 42; // 泛洪容差：纸纹/渐晕都在此范围内，深色轮廓会阻断
  const alpha = new Uint8Array(N).fill(255);
  const queued = new Uint8Array(N);
  const queue = new Int32Array(N);
  let qh = 0, qt = 0;

  const push = (i) => {
    if (!queued[i] && distAt(i) < BG_TOL) {
      queued[i] = 1;
      queue[qt++] = i;
    }
  };
  for (let x = 0; x < width; x++) { push(x); push((height - 1) * width + x); }
  for (let y = 0; y < height; y++) { push(y * width); push(y * width + width - 1); }

  while (qh < qt) {
    const i = queue[qh++];
    alpha[i] = 0;
    const x = i % width, y = (i / width) | 0;
    if (x > 0) push(i - 1);
    if (x < width - 1) push(i + 1);
    if (y > 0) push(i - width);
    if (y < height - 1) push(i + width);
  }

  // 被轮廓包围的纸色口袋：低饱和 + 高明度的像素直接透明化
  if (aggressive) {
    for (let i = 0; i < N; i++) {
      if (alpha[i] === 0) continue;
      const o = i * channels;
      const r = px[o], g = px[o + 1], b = px[o + 2];
      const mx = Math.max(r, g, b);
      const mn = Math.min(r, g, b);
      if (mn > 185 && mx - mn < 42) alpha[i] = 0;
    }
    // 去掉脚下的水彩投影（暖灰色椭圆），让 UI 的 CSS 投影来接地
    const yStart = Math.floor(height * 0.84);
    for (let y = yStart; y < height; y++) {
      for (let x = 0; x < width; x++) {
        const i = y * width + x;
        if (alpha[i] === 0) continue;
        const o = i * channels;
        const r = px[o], g = px[o + 1], b = px[o + 2];
        const mx = Math.max(r, g, b);
        const mn = Math.min(r, g, b);
        if (mx > 175 && mx - mn < 62) alpha[i] = 0;
      }
    }
  }

  // 清理孤立小噪点：只保留面积 > 400px 的不透明连通块
  const seen = new Uint8Array(N);
  const stack = new Int32Array(N);
  const comp = new Int32Array(N);
  for (let start = 0; start < N; start++) {
    if (alpha[start] === 0 || seen[start]) continue;
    let sp = 0, size = 0;
    stack[sp++] = start; seen[start] = 1;
    while (sp > 0) {
      const i = stack[--sp];
      comp[size++] = i;
      const x = i % width, y = (i / width) | 0;
      if (x > 0) { const j = i - 1; if (!seen[j] && alpha[j] !== 0) { seen[j] = 1; stack[sp++] = j; } }
      if (x < width - 1) { const j = i + 1; if (!seen[j] && alpha[j] !== 0) { seen[j] = 1; stack[sp++] = j; } }
      if (y > 0) { const j = i - width; if (!seen[j] && alpha[j] !== 0) { seen[j] = 1; stack[sp++] = j; } }
      if (y < height - 1) { const j = i + width; if (!seen[j] && alpha[j] !== 0) { seen[j] = 1; stack[sp++] = j; } }
    }
    if (size < 400) {
      for (let k = 0; k < size; k++) alpha[comp[k]] = 0;
    }
  }

  // 边缘腐蚀 1px：去掉轮廓外残留的纸色亮边
  {
    const eroded = new Uint8Array(alpha);
    for (let y = 0; y < height; y++) {
      for (let x = 0; x < width; x++) {
        const i = y * width + x;
        if (alpha[i] === 0) continue;
        let m = alpha[i];
        for (let dy = -1; dy <= 1; dy++) {
          for (let dx = -1; dx <= 1; dx++) {
            const nx = x + dx, ny = y + dy;
            if (nx < 0 || ny < 0 || nx >= width || ny >= height) continue;
            const a = alpha[ny * width + nx];
            if (a < m) m = a;
          }
        }
        eroded[i] = m;
      }
    }
    alpha.set(eroded);
  }

  // 边缘羽化：边界像素 alpha 取邻域平均，减轻锯齿
  const soft = new Uint8Array(alpha);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const i = y * width + x;
      if (alpha[i] === 0) continue;
      let sum = 0, cnt = 0;
      for (let dy = -1; dy <= 1; dy++) {
        for (let dx = -1; dx <= 1; dx++) {
          const nx = x + dx, ny = y + dy;
          if (nx < 0 || ny < 0 || nx >= width || ny >= height) continue;
          sum += alpha[ny * width + nx]; cnt++;
        }
      }
      soft[i] = Math.round(sum / cnt);
    }
  }
  for (let i = 0; i < N; i++) px[i * channels + 3] = soft[i];

  return sharp(px, { raw: { width, height, channels } }).png();
}

async function main() {
  const sharp = (await import('sharp')).default;
  await ensure(join(OUT, 'postcards', 'thumbs'));
  await ensure(join(OUT, 'characters'));
  await ensure(join(OUT, 'shop'));
  await ensure(join(OUT, 'cards'));
  await ensure(FONTS_OUT);

  const files = await readdir(SRC);

  // 1) 明信片
  let nPost = 0;
  for (const f of files) {
    if (!/^postcard-.*\.png$/i.test(f)) continue;
    const stem = f.replace(/\.png$/i, '');
    const src = join(SRC, f);
    await sharp(src)
      .resize(POST_W, POST_H, { fit: 'cover', position: 'centre' })
      .webp({ quality: 80 })
      .toFile(join(OUT, 'postcards', `${stem}.webp`));
    await sharp(src)
      .resize(THUMB_W, THUMB_H, { fit: 'cover', position: 'centre' })
      .webp({ quality: 70 })
      .toFile(join(OUT, 'postcards', 'thumbs', `${stem}.webp`));
    nPost++;
  }
  console.log(`postcards: ${nPost}`);

  // 2) 角色（菜总 + 朋友）
  let nChar = 0;
  for (const f of files) {
    if (!/^(caizong|friend)-.*\.png$/i.test(f)) continue;
    const stem = f.replace(/\.png$/i, '');
    const src = join(SRC, f);
    const keyed = await keyPaperBackground(sharp, src, /^caizong-/i.test(f));
    await keyed
      .resize(CHAR, CHAR, { fit: 'contain', background: { r: 0, g: 0, b: 0, alpha: 0 } })
      .webp({ quality: 82, alphaQuality: 90 })
      .toFile(join(OUT, 'characters', `${stem}.webp`));
    nChar++;
  }
  console.log(`characters: ${nChar}`);

  // 3) 店铺背景
  let nShop = 0;
  for (const f of files) {
    if (!/^shop-.*\.png$/i.test(f)) continue;
    const stem = f.replace(/\.png$/i, '');
    await sharp(join(SRC, f))
      .resize(SHOP_W, SHOP_H, { fit: 'cover', position: 'centre' })
      .webp({ quality: 82 })
      .toFile(join(OUT, 'shop', `${stem}.webp`));
    nShop++;
  }
  console.log(`shop: ${nShop}`);

  // 4) 两张普通卡（菜总只带普通档）
  const cardDir = join(root, 'web', 'public', 'assets', 'cards');
  for (const f of ['card-n-01-yuwan.webp', 'card-n-02-rouyan.webp']) {
    await copyFile(join(cardDir, f), join(OUT, 'cards', f));
  }
  console.log('cards: 2');

  // 5) 字体
  const fontDir = join(root, 'web', 'public', 'fonts');
  for (const f of ['alibaba-puhuiti-2-85-bold.woff2', 'alimama-shuheiti-bold.woff2', 'yan-shi-fo-xi-ti.woff2']) {
    await copyFile(join(fontDir, f), join(FONTS_OUT, f));
  }
  console.log('fonts: 3');
}

main().catch((err) => {
  console.error(err);
  process.exitCode = 1;
});
