#!/usr/bin/env node
// FZ Poket! 首屏 JS 预算检查：index.js gzip ≤ 350KB。
//
// 运行：node scripts/perf/check-bundle.mjs
// 退出码：0 = 通过；1 = 超标或 dist 缺失（CI 视 dist 缺失为提示，不算失败）。
//
// 说明：Vite 构建产物 web/dist/assets/*.js，本脚本统计入口 chunk
// （index-*.js）gzip 后体积；dist 不存在时提示先 npm run build。

import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';
import { gzipSync } from 'node:zlib';

const root = fileURLToPath(new URL('../../', import.meta.url));
const distDir = join(root, 'web/dist');
const budgetKB = 350;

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
const lines = [];
for (const f of chunks) {
  const buf = readFileSync(join(assetsDir, f));
  const gz = gzipSync(buf);
  total += gz.length;
  lines.push(`  ${f}  raw=${(buf.length / KB).toFixed(1)}KB  gzip=${(gz.length / KB).toFixed(1)}KB`);
}

const indexChunk = chunks.find((f) => /^index-.*\.js$/.test(f));
const indexGz = indexChunk
  ? gzipSync(readFileSync(join(assetsDir, indexChunk))).length
  : null;

console.log('首屏 JS（入口 chunk gzip ≤ ' + budgetKB + 'KB）：');
if (indexChunk) {
  console.log(`  ${indexChunk}  gzip=${(indexGz / KB).toFixed(1)}KB  ${indexGz <= budgetKB * KB ? '[ok]' : '[OVER]'}`);
} else {
  console.log('  未找到 index-*.js，改为统计全部 chunk 总量');
}
console.log(`  全部 JS chunk gzip 总量: ${(total / KB).toFixed(1)}KB（${chunks.length} 个）`);
for (const l of lines) console.log(l);

const measured = indexGz ?? total;
if (measured > budgetKB * KB) {
  console.log(`\n首屏 JS 超标: ${(measured / KB).toFixed(1)}KB > ${budgetKB}KB`);
  process.exit(1);
}
console.log('\n首屏 JS 预算: 通过');
process.exit(0);
