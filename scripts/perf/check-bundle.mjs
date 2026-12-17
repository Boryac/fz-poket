#!/usr/bin/env node
// FZ Poket! 首屏 JS 预算检查：
//   - 入口 index-*.js gzip ≤ 350KB，且绝不含 three/WebGLRenderer（非 3D 路由零加载）
//   - 灯箱 3D chunk：diorama3d-*.js gzip ≤ 260KB，postfx-*.js gzip ≤ 60KB，HubStageHost-*.js gzip ≤ 40KB
//   - index.html 不直接引用 diorama3d（只有 /play/hub 或 /play/story 首次进入才按需加载）
//
// 运行：node scripts/perf/check-bundle.mjs
// 退出码：0 = 通过；1 = 超标或违反隔离（dist 缺失时仅提示，不算失败）。

import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { gzipSync } from 'node:zlib';

const root = fileURLToPath(new URL('../../', import.meta.url));
const distDir = join(root, 'web/dist');
const budgetKB = 350;
const HUB_BUDGETS = {
  hubShell: { pattern: /^HubStageHost-.*\.js$/, kb: 40, label: 'HubStageHost' },
  diorama3d: { pattern: /^diorama3d-.*\.js$/, kb: 260, label: 'diorama3d' },
  postfx: { pattern: /^postfx-.*\.js$/, kb: 60, label: 'postfx' },
};

if (!existsSync(distDir)) {
  console.log('web/dist 不存在：请先执行 npm run build 再运行本脚本。');
  process.exit(0); // 未构建不算失败，仅提示。
}

const assetsDir = join(distDir, 'assets');
const chunks = existsSync(assetsDir)
  ? readdirSync(assetsDir).filter((f) => f.endsWith('.js'))
  : [];

if (chunks.length === 0) {
  console.log('web/dist/assets 下没有 JS chunk：请先执行 npm run build。');
  process.exit(0);
}

const KB = 1024;
let total = 0;
const failures = [];
const lines = [];
const gzByFile = new Map();
for (const f of chunks) {
  const buf = readFileSync(join(assetsDir, f));
  const gz = gzipSync(buf);
  gzByFile.set(f, { gz: gz.length, raw: buf.length });
  total += gz.length;
  lines.push(`  ${f}  raw=${(buf.length / KB).toFixed(1)}KB  gzip=${(gz.length / KB).toFixed(1)}KB`);
}

const indexChunk = chunks.find((f) => /^index-.*\.js$/.test(f));
const indexGz = indexChunk ? gzByFile.get(indexChunk).gz : null;
const indexText = indexChunk ? readFileSync(join(assetsDir, indexChunk), 'utf8') : '';

console.log('首屏 JS（入口 chunk gzip ≤ ' + budgetKB + 'KB，且不含 three）：');
if (indexChunk) {
  const over = indexGz > budgetKB * KB;
  console.log(`  ${indexChunk}  gzip=${(indexGz / KB).toFixed(1)}KB  ${over ? '[OVER]' : '[ok]'}`);
  if (over) failures.push(`首屏 JS 超标: ${(indexGz / KB).toFixed(1)}KB > ${budgetKB}KB`);
  if (indexText.includes('WebGLRenderer') || indexText.includes('GLTFLoader')) {
    failures.push('入口 chunk 包含 three/WebGLRenderer：非 3D 路由被拖入 3D 运行时');
    console.log('  [OVER] 入口 chunk 含 WebGLRenderer/GLTFLoader');
  } else {
    console.log('  [ok]   入口 chunk 不含 three/WebGLRenderer');
  }
} else {
  console.log('  未找到 index-*.js，改为统计全部 chunk 总量');
}
console.log(`  全部 JS chunk gzip 总量: ${(total / KB).toFixed(1)}KB（${chunks.length} 个）`);
for (const l of lines) console.log(l);

const measured = indexGz ?? total;
if (!indexChunk && measured > budgetKB * KB) {
  failures.push(`首屏 JS 超标: ${(measured / KB).toFixed(1)}KB > ${budgetKB}KB`);
}

// 灯箱 chunk 预算（仅报告存在的 chunk）
console.log('\n灯箱 3D chunk（按需加载）：');
for (const [key, spec] of Object.entries(HUB_BUDGETS)) {
  const file = chunks.find((f) => spec.pattern.test(f));
  if (!file) {
    console.log(`  ${spec.label}: （未产出，跳过）`);
    continue;
  }
  const { gz } = gzByFile.get(file);
  const over = gz > spec.kb * KB;
  console.log(`  ${file}  gzip=${(gz / KB).toFixed(1)}KB  ${over ? '[OVER]' : '[ok]'}（≤ ${spec.kb}KB）`);
  if (over) failures.push(`${key} chunk 超标: ${(gz / KB).toFixed(1)}KB > ${spec.kb}KB`);
}

// index.html 不得直接引用 diorama3d / postfx
const htmlPath = join(distDir, 'index.html');
if (existsSync(htmlPath)) {
  const html = readFileSync(htmlPath, 'utf8');
  if (/diorama3d-|postfx-/.test(html)) {
    failures.push('index.html 直接引用了 diorama3d/postfx：非 3D 路由会预加载 3D 运行时');
    console.log('  [OVER] index.html 引用了 diorama3d/postfx');
  } else {
    console.log('  [ok]   index.html 未引用 diorama3d/postfx');
  }
}

if (failures.length === 0) {
  console.log('\n首屏 JS 预算: 通过');
  process.exit(0);
}
console.log('\n首屏 JS 预算: 未通过');
for (const f of failures) console.log(`  ✗ ${f}`);
process.exit(1);
