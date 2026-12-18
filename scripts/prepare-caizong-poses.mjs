import sharp from 'sharp';
import { fileURLToPath } from 'node:url';

const directory = fileURLToPath(new URL('../caizong/public/assets/caizong-v1/character/', import.meta.url));
// Frames in the original loops often depict unrelated moments (e.g. two beds).
// Pick compatible key poses only. The output order matches characterMotion.ts.
const poses = [
  ['idle', 0],
  ['eat', 0],
  ['read', 0],
  ['write', 0],
  ['wash', 1],
  ['water_plant', 1],
  ['groom', 0],
  ['collect_clover', 1],
  ['pack', 1],
  ['pond', 0],
  ['sleep', 1],
  ['wait_stove', 0],
  ['walk_front', 0],
  ['walk_side', 0],
  ['walk_out', 3],
  ['walk_out', 0],
  ['eat', 1],
  ['walk_side', 1],
  ['wait_stove', 1],
  ['walk_back', 0],
];
const size = 320;
const cells = await Promise.all(
  poses.map(async ([name, index], i) => {
    const input = await sharp(directory + 'caizong_' + name + '.webp', { page: index })
      .extract({ left: 0, top: 0, width: size, height: size })
      .png()
      .toBuffer();
    return { input, left: (i % 5) * size, top: Math.floor(i / 5) * size };
  }),
);
await sharp({ create: { width: size * 5, height: size * 4, channels: 4, background: '#00000000' } })
  .composite(cells)
  .webp({ quality: 95 })
  .toFile(directory + 'poses.webp');
