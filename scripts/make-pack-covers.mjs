// 生成 A/B 卡包包面（720×960）及其小图（360×480），源图为同一插画风格生成的原始大图。
// 运行: node scripts/make-pack-covers.mjs
// 输入: fz-poket-assets/pack-a-raw.png / pack-b-raw.png（768×1024，底部含生成器水印，裁掉后使用）
// 输出: web/public/assets/packs/pack-{a,b}.webp / pack-{a,b}-thumb.webp
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import sharp from 'sharp';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const W = 720;
const H = 960;

const jobs = [
  ['fz-poket-assets/pack-a-raw.png', 'web/public/assets/packs/pack-a'],
  ['fz-poket-assets/pack-b-raw.png', 'web/public/assets/packs/pack-b'],
];

for (const [src, out] of jobs) {
  const meta = await sharp(resolve(root, src)).metadata();
  const base = sharp(resolve(root, src))
    .extract({ left: 0, top: 0, width: meta.width, height: meta.height - 100 })
    .resize(W, H, { fit: 'cover' });
  await base.clone().webp({ quality: 92 }).toFile(resolve(root, `${out}.webp`));
  await base.clone().resize(W / 2, H / 2).webp({ quality: 70 }).toFile(resolve(root, `${out}-thumb.webp`));
  console.log(`written ${out}.webp + thumb`);
}
