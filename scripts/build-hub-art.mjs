// Run with node scripts/build-hub-art.mjs. All maps use original story and card artwork.
import sharp from 'sharp';
import { mkdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { join } from 'node:path';

const assets = fileURLToPath(new URL('../web/public/assets/', import.meta.url));
const out = join(assets, 'hub/art');
mkdirSync(out, { recursive: true });
let seed = 349;
const random = () => (seed = (Math.imul(1664525, seed) + 1013904223) >>> 0) / 4294967296;
const clip = (n) => Math.max(0, Math.min(255, Math.round(n)));
const raw = (data, width, height) => sharp(data, { raw: { width, height, channels: 3 } });
const save = (im, name) => im.webp({ quality: 74, effort: 6 }).toFile(join(out, name + '.webp'));

const size = 512;
const images = [];
for (let i = 1; i <= 5; i++) {
  const data = await sharp(join(assets, 'story/bg', 'act' + i + '-bg-landscape.webp'))
    .resize(size, size)
    .removeAlpha()
    .toColourspace('srgb')
    .raw()
    .toBuffer();
  for (let y = 0, p = 0; y < size; y++) {
    for (let x = 0; x < size; x++, p += 3) {
      const u = x / size,
        v = y / size;
      const edge = Math.min(u, v, 1 - u, 1 - v);
      const falloff = 1 - Math.min(1, Math.hypot(u - 0.5, v - 0.54) * 1.55);
      const light = 0.82 + 0.31 * falloff - 0.47 * Math.exp(-edge * 45);
      const grain = random() * 16 - 8;
      const r = data[p],
        g = data[p + 1],
        b = data[p + 2];
      data[p] = clip((r + 14) * light + grain);
      data[p + 1] = clip((g + 2) * light * (0.79 + 0.15 * falloff) + grain);
      data[p + 2] = clip(b * light * (0.59 + 0.26 * falloff) + grain);
    }
  }
  images.push({
    input: await raw(data, size, size).png().toBuffer(),
    left: ((i - 1) % 3) * size,
    top: Math.floor((i - 1) / 3) * size,
  });
}
await save(
  sharp({ create: { width: 1536, height: 1024, channels: 3, background: '#442711' } }).composite(images),
  'silk',
);

const grain = Buffer.alloc(1024 * 512 * 3);
const noise = Array.from({ length: 8192 }, () => random() - 0.5);
function value(x) {
  const a = Math.floor(x),
    f = x - a;
  return noise[a & 8191] * (1 - f) + noise[(a + 1) & 8191] * f;
}
for (let y = 0, p = 0; y < 512; y++) {
  for (let x = 0; x < 1024; x++, p += 3) {
    const knot = Math.hypot((x - 728) * 0.23, (y - 157) * 0.72);
    const z = y + 5 * Math.sin(x * 0.009 + y * 0.03) + 18 * Math.exp(-knot / 31) * Math.sin(y * 0.1);
    const g =
      1 +
      0.29 * value(z * 0.075) +
      0.43 * value(z * 0.71) +
      0.19 * value(z * 1.45 + x * 0.025) +
      0.12 * value(z * 3.64 + x * 0.047) +
      0.3 * value(Math.floor(y / 85) * 39) +
      0.05 * Math.sin(knot * 2) * Math.exp(-knot / 30) +
      0.19 * (random() - 0.5) -
      0.54 * Math.exp(-(y % 85) / 1.15);
    grain[p] = clip(161 * g);
    grain[p + 1] = clip(89 * g);
    grain[p + 2] = clip(47 * g);
  }
}
await save(raw(grain, 1024, 512), 'timber');

const corner =
  '<path d="M18 101V18H101 M26 88V26H88 M20 20Q78 22 41 43Q26 50 32 33 C52 21 66 63 50 65 S49 51 65 58 M20 20Q22 78 43 41 M48 24C65 45 98 42 74 22Q64 32 78 31 M23 48C45 65 42 98 22 74Q32 64 31 78" />';
const petals = Array.from(
  { length: 8 },
  (_, i) => '<path transform="rotate(' + i * 45 + ')" d="M0 -12Q-30 -35 0 -60Q30 -35 0 -12M0 -20L0 -46"/>',
).join('');
const covers = [];
for (const [i, color] of ['#9b2120', '#183434'].entries()) {
  const paper = Buffer.alloc(384 * 512 * 3);
  for (let y = 0, p = 0; y < 512; y++)
    for (let x = 0; x < 384; x++, p += 3) {
      const g = 1 + 0.18 * (random() - 0.5) + 0.03 * ((x % 2) + (y % 2)) + 0.05 * Math.sin(x * 0.2 + y * 0.23);
      for (let c = 0; c < 3; c++) paper[p + c] = clip(parseInt(color.slice(1 + c * 2, 3 + c * 2), 16) * g);
    }
  const svg =
    '<svg xmlns="http://www.w3.org/2000/svg" width="384" height="512"><g stroke="#edbb66" stroke-width="2.3" fill="none"><rect x="13" y="13" width="358" height="486" rx="9"/>' +
    [1, -1]
      .flatMap((sx) =>
        [1, -1].map(
          (sy) =>
            '<g transform="translate(' +
            (sx === 1 ? 0 : 384) +
            ',' +
            (sy === 1 ? 0 : 512) +
            ') scale(' +
            sx +
            ',' +
            sy +
            ')">' +
            corner +
            '</g>',
        ),
      )
      .join('') +
    '<g transform="translate(192,256)"><circle r="72"/><circle r="66"/>' +
    petals +
    '</g></g></svg>';
  covers.push({
    input: await raw(paper, 384, 512)
      .composite([{ input: Buffer.from(svg) }])
      .png()
      .toBuffer(),
    left: i * 384,
    top: 0,
  });
}
covers.push({
  input: await sharp(join(assets, 'cards/card-ssr-01-sanfang-qixiang-thumb.webp'))
    .resize(384, 512)
    .png()
    .toBuffer(),
  left: 768,
  top: 0,
});
await save(
  sharp({ create: { width: 1152, height: 512, channels: 3, background: '#fae3be' } }).composite(covers),
  'covers',
);
