#!/usr/bin/env node
// 灯箱舞台离线资产：由现有 5 幕国风插画生成 poster、灰度 Depth Map 与 manifest。
//
// 运行：node scripts/build-hub-assets.mjs
// 输出：
//   web/public/assets/hub/poster/act[1-5]-{landscape,portrait}.webp
//   web/public/assets/hub/depth/act[1-5]-{landscape,portrait}-depth.webp
//   web/public/assets/hub/manifest.json
//   .integration-logs/hub/depth-act[1-5]-{landscape,portrait}.png  （审稿预览）
//
// Depth Map 约定：白 = 近（靠近相机，+Z），黑 = 远；供顶点着色器沿 Z 做 2.5D 位移。
// 深度不是纯算法估计：以“竖向先验 + 细节量 + 每个画心的手工区域权重”合成后平滑，
// 保证每幕的构图语义（天空远、牌坊/榕树/近景近、门洞内巷子远）正确且过渡柔和。

import sharp from 'sharp';
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = fileURLToPath(new URL('..', import.meta.url));
const BG_DIR = join(ROOT, 'web/public/assets/story/bg');
const HUB_DIR = join(ROOT, 'web/public/assets/hub');
const POSTER_DIR = join(HUB_DIR, 'poster');
const DEPTH_DIR = join(HUB_DIR, 'depth');
const PREVIEW_DIR = join(ROOT, '.integration-logs/hub');

const KB = 1024;

/** smoothstep，输入需单调。 */
function smoothstep(a, b, x) {
  if (a === b) return x < a ? 0 : 1;
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
}

function rectMask(u, v, x0, x1, y0, y1, soft) {
  const sx = smoothstep(x0 - soft, x0 + soft, u) * (1 - smoothstep(x1 - soft, x1 + soft, u));
  const sy = smoothstep(y0 - soft, y0 + soft, v) * (1 - smoothstep(y1 - soft, y1 + soft, v));
  return sx * sy;
}

function ellipseMask(u, v, cx, cy, rx, ry, soft) {
  const dx = (u - cx) / rx;
  const dy = (v - cy) / ry;
  const d = Math.sqrt(dx * dx + dy * dy);
  return 1 - smoothstep(1 - soft, 1 + soft, d);
}

function mix(a, b, t) {
  return a + (b - a) * t;
}

/** 可分离盒式模糊（两遍 ≈ 高斯），在 Float32Array 上原地处理。 */
function boxBlur(src, width, height, radius, passes = 2) {
  let cur = src;
  let next = new Float32Array(src.length);
  const r = Math.max(1, Math.round(radius));
  for (let pass = 0; pass < passes; pass += 1) {
    // horizontal
    for (let y = 0; y < height; y += 1) {
      let sum = 0;
      const row = y * width;
      for (let x = -r; x <= r; x += 1) sum += cur[row + Math.min(width - 1, Math.max(0, x))];
      for (let x = 0; x < width; x += 1) {
        next[row + x] = sum / (2 * r + 1);
        const outIdx = Math.min(width - 1, Math.max(0, x - r));
        const inIdx = Math.min(width - 1, Math.max(0, x + r + 1));
        sum += cur[row + inIdx] - cur[row + outIdx];
      }
    }
    [cur, next] = [next, cur];
    // vertical
    for (let x = 0; x < width; x += 1) {
      let sum = 0;
      for (let y = -r; y <= r; y += 1) sum += cur[Math.min(height - 1, Math.max(0, y)) * width + x];
      for (let y = 0; y < height; y += 1) {
        next[y * width + x] = sum / (2 * r + 1);
        const outIdx = Math.min(height - 1, Math.max(0, y - r));
        const inIdx = Math.min(height - 1, Math.max(0, y + r + 1));
        sum += cur[inIdx * width + x] - cur[outIdx * width + x];
      }
    }
    [cur, next] = [next, cur];
  }
  return cur;
}

/** 每个画心的手工深度配方：按顺序 lerp 到目标深度，先远景后近景。 */
const RECIPES = {
  landscape: [
    // 天空（左上）
    (d, u, v) => mix(d, 0.06, ellipseMask(u, v, 0.16, 0.14, 0.36, 0.30, 0.35) * 0.95),
    // 左侧院墙
    (d, u, v) => mix(d, 0.58, rectMask(u, v, 0.04, 0.35, 0.36, 0.86, 0.05) * 0.55),
    // 右侧院墙
    (d, u, v) => mix(d, 0.62, rectMask(u, v, 0.69, 0.96, 0.44, 0.86, 0.05) * 0.55),
    // 牌坊主体
    (d, u, v) => mix(d, 0.74, rectMask(u, v, 0.34, 0.66, 0.29, 0.83, 0.045) * 0.9),
    // 牌坊门洞内的巷子（远）
    (d, u, v) => mix(d, 0.26, rectMask(u, v, 0.435, 0.565, 0.53, 0.81, 0.04) * 0.92),
    // 大榕树（右，最靠近的树冠与气根）
    (d, u, v) => mix(d, 0.86, ellipseMask(u, v, 0.72, 0.40, 0.31, 0.43, 0.28) * 0.85),
    (d, u, v) => mix(d, 0.80, ellipseMask(u, v, 0.66, 0.16, 0.42, 0.24, 0.30) * 0.65),
    // 近景地面/石阶
    (d, u, v) => mix(d, 0.92, smoothstep(0.84, 0.98, v) * 0.9),
  ],
  portrait: [
    // 左上天空留白
    (d, u, v) => mix(d, 0.08, ellipseMask(u, v, 0.10, 0.22, 0.22, 0.22, 0.35) * 0.9),
    // 两侧院墙
    (d, u, v) => mix(d, 0.60, rectMask(u, v, -0.02, 0.14, 0.55, 0.88, 0.04) * 0.6),
    (d, u, v) => mix(d, 0.62, rectMask(u, v, 0.86, 1.02, 0.55, 0.88, 0.04) * 0.6),
    // 牌坊主体
    (d, u, v) => mix(d, 0.74, rectMask(u, v, 0.13, 0.87, 0.30, 0.84, 0.04) * 0.9),
    // 门洞内的巷道（远）
    (d, u, v) => mix(d, 0.28, rectMask(u, v, 0.285, 0.715, 0.51, 0.86, 0.045) * 0.92),
    // 顶部榕树冠与垂根（近）
    (d, u, v) => mix(d, 0.84, ellipseMask(u, v, 0.58, 0.10, 0.50, 0.28, 0.30) * 0.85),
    (d, u, v) => mix(d, 0.78, ellipseMask(u, v, 0.86, 0.28, 0.18, 0.26, 0.28) * 0.7),
    // 悬灯略近
    (d, u, v) => mix(d, 0.9, ellipseMask(u, v, 0.735, 0.30, 0.055, 0.055, 0.5) * 0.9),
    (d, u, v) => mix(d, 0.9, ellipseMask(u, v, 0.835, 0.34, 0.055, 0.055, 0.5) * 0.9),
    // 近景石板路
    (d, u, v) => mix(d, 0.93, smoothstep(0.84, 0.98, v) * 0.9),
  ],
};

// 按画中消失点与遮挡关系划分区域，坐标是各画幅内的归一化位置。
function chapterLayers(act, portrait) {
  const rect = (z, x0, x1, y0, y1) => (d, u, v) =>
    mix(d, z, rectMask(u, v, x0, x1, y0, y1, 0.04) * 0.94);
  const oval = (z, x, y, w, h) => (d, u, v) =>
    mix(d, z, ellipseMask(u, v, x, y, w, h, 0.16) * 0.95);
  switch (act) {
    case 2: // 骑楼从左向右退远，水面向观察者延伸
      return [rect(0.3, 0.48, 1, 0.24, 0.58),
        rect(0.68, 0, portrait ? 0.47 : 0.51, 0.15, 0.65),
        (d, u, v) => mix(d, 0.94, smoothstep(0.65, 1, v))];
    case 3: // 石阶、洋楼和榕树
      return [rect(0.43, 0, 0.35, 0.19, 0.76),
        oval(0.79, 0.8, 0.1, 0.45, 0.27),
        rect(0.82, 0.74, 1, 0.45, 1),
        (d, u, v) => mix(d, 0.9, smoothstep(0.65, 1, v))];
    case 4: // 远塔、近窗和砚台
      return [rect(0.18, portrait ? 0.29 : 0.48, 0.8, 0, 0.66),
        ...(portrait ? [oval(0.67, 0.99, 0.36, 0.18, 0.46)] : [rect(0.77, 0, 0.41, 0, 0.78)]),
        rect(0.88, 0, portrait ? 1 : 0.59, 0.77, 1),
        oval(0.91, portrait ? 0.73 : 0.42, portrait ? 0.77 : 0.64, 0.063, 0.11)];
    case 5: // 江心岛、榕树及沿岸小店
      return [rect(0.5, 0.02, 0.81, 0.43, 0.72),
        oval(0.72, portrait ? 0.25 : 0.56, 0.37, 0.29, 0.34),
        rect(0.76, 0, 0.84, 0.64, 0.76),
        (d, u, v) => mix(d, 0.95, smoothstep(0.74, 1, v))];
    default: return RECIPES[portrait ? 'portrait' : 'landscape'];
  }
}

async function buildDepth(orientation, act) {
  const recipe = chapterLayers(act, orientation === 'portrait');
  if (!recipe) return null;
  const src = join(BG_DIR, `act${act}-bg-${orientation}.webp`);
  const landscape = orientation === 'landscape';
  const width = landscape ? 640 : 360;
  const height = landscape ? 360 : 640;

  const { data, info } = await sharp(src)
    .resize(width, height, { fit: 'fill' })
    .removeAlpha()
    .raw()
    .toBuffer({ resolveWithObject: true });
  const channels = info.channels;
  const lum = new Float32Array(width * height);
  for (let i = 0; i < width * height; i += 1) {
    const o = i * channels;
    lum[i] = (data[o] * 0.299 + data[o + 1] * 0.587 + data[o + 2] * 0.114) / 255;
  }
  // 细节量：与平滑亮度之差（结构密集处更近）
  const softLum = boxBlur(new Float32Array(lum), width, height, 3, 2);
  const detail = new Float32Array(width * height);
  for (let i = 0; i < width * height; i += 1) detail[i] = Math.min(1, Math.abs(lum[i] - softLum[i]) * 4.5);

  const depth = new Float32Array(width * height);
  for (let y = 0; y < height; y += 1) {
    const v = (y + 0.5) / height;
    for (let x = 0; x < width; x += 1) {
      const u = (x + 0.5) / width;
      const i = y * width + x;
      // 竖向先验：上远下近
      let d = 0.16 + 0.56 * v;
      // 细节量加成（中下部更明显）
      d += detail[i] * 0.16 * (0.35 + 0.65 * v);
      for (const step of recipe) d = step(d, u, v);
      // 纸边略近（像卷轴纸边微微翘起）
      const edge = Math.min(u, 1 - u, v, 1 - v);
      d = mix(d, 0.45, (1 - smoothstep(0.0, 0.035, edge)) * 0.25);
      depth[i] = Math.min(1, Math.max(0, d));
    }
  }
  const smooth = boxBlur(depth, width, height, landscape ? 6 : 5, 3);

  // 归一化到 0..1（保留些许对比）
  let min = 1;
  let max = 0;
  for (const value of smooth) {
    if (value < min) min = value;
    if (value > max) max = value;
  }
  const span = Math.max(0.001, max - min);
  const gray = Buffer.alloc(width * height);
  for (let i = 0; i < width * height; i += 1) {
    const n = (smooth[i] - min) / span;
    gray[i] = Math.round(Math.min(1, Math.max(0, 0.06 + n * 0.9)) * 255);
  }

  mkdirSync(DEPTH_DIR, { recursive: true });
  mkdirSync(PREVIEW_DIR, { recursive: true });
  const outWebp = join(DEPTH_DIR, `act${act}-${orientation}-depth.webp`);
  await sharp(gray, { raw: { width, height, channels: 1 } })
    .webp({ quality: 86, effort: 5 })
    .toFile(outWebp);
  const outPng = join(PREVIEW_DIR, `depth-act${act}-${orientation}.png`);
  await sharp(gray, { raw: { width, height, channels: 1 } })
    .png({ compressionLevel: 9 })
    .toFile(outPng);
  return { url: `/assets/hub/depth/act${act}-${orientation}-depth.webp`, width, height, file: outWebp, preview: outPng };
}

async function buildPoster(orientation, act) {
  const src = join(BG_DIR, `act${act}-bg-${orientation}.webp`);
  const landscape = orientation === 'landscape';
  mkdirSync(POSTER_DIR, { recursive: true });
  const out = join(POSTER_DIR, `act${act}-${orientation}.webp`);
  for (const quality of [74, 65, 56, 45]) {
    const info = await sharp(src)
      .resize({ width: landscape ? 1280 : 720, withoutEnlargement: true })
      .webp({ quality, effort: 5 })
      .toFile(out);
    if (info.size <= 150 * KB) break;
  }
  const meta = await sharp(out).metadata();
  return { url: `/assets/hub/poster/act${act}-${orientation}.webp`, width: meta.width ?? 0, height: meta.height ?? 0, file: out };
}

function sha256(file) {
  return createHash('sha256').update(readFileSync(file)).digest('hex');
}

async function main() {
  mkdirSync(HUB_DIR, { recursive: true });
  const entries = [];
  for (const act of [1, 2, 3, 4, 5]) for (const orientation of ['landscape', 'portrait']) {
    const poster = await buildPoster(orientation, act);
    const depth = await buildDepth(orientation, act);
    entries.push({
      id: `act${act}-${orientation}`,
      kind: 'poster',
      url: poster.url,
      width: poster.width,
      height: poster.height,
      bytes: statSync(poster.file).size,
      sha256: sha256(poster.file),
    });
    if (depth) {
      entries.push({
        id: `act${act}-${orientation}`,
        kind: 'depth',
        url: depth.url,
        width: depth.width,
        height: depth.height,
        bytes: statSync(depth.file).size,
        sha256: sha256(depth.file),
      });
    }
  }
  const manifest = { version: 2, entries };
  writeFileSync(join(HUB_DIR, 'manifest.json'), `${JSON.stringify(manifest, null, 2)}\n`);

  let total = 0;
  for (const e of entries) {
    total += e.bytes;
    const kb = (e.bytes / KB).toFixed(1);
    const flag = e.kind === 'poster' ? (e.bytes <= 150 * KB ? 'ok' : 'OVER') : (e.bytes <= 90 * KB ? 'ok' : 'OVER');
    console.log(`[${flag}] ${e.kind.padEnd(6)} ${e.url}  ${e.width}x${e.height}  ${kb}KB`);
  }
  console.log(`总量 ${(total / KB).toFixed(1)}KB，manifest 已写入 web/public/assets/hub/manifest.json`);
  console.log('审稿预览：.integration-logs/hub/depth-act[1-5]-{landscape,portrait}.png');
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
