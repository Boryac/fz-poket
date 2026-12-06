// 从菜总伙伴立绘裁切 256×256 头像，供主程序「我的」页选择使用。
import { mkdir } from 'node:fs/promises';
import path from 'node:path';
import sharp from 'sharp';

const ROOT = path.resolve(import.meta.dirname, '..');
const SRC = path.join(ROOT, 'caizong/public/assets/caizong-v1/friends');
const OUT = path.join(ROOT, 'web/public/assets/avatars');
const FRIENDS = ['bee', 'bird', 'butterfly', 'crab', 'frog', 'mouse', 'snail', 'turtle'];

await mkdir(OUT, { recursive: true });
for (const id of FRIENDS) {
  const input = path.join(SRC, `friend_${id}.webp`);
  const output = path.join(OUT, `${id}.webp`);
  await sharp(input)
    .trim({ threshold: 1 })
    .resize(256, 256, { fit: 'contain', background: { r: 0, g: 0, b: 0, alpha: 0 } })
    .webp({ quality: 88 })
    .toFile(output);
  console.log(`avatar ${id} -> ${path.relative(ROOT, output)}`);
}
