#!/usr/bin/env node
// FZ Poket! 资产预算审计：GLB 与 WebP 体积断言。
//
// 预算（与 web/public/perf-budget.json 一致）：
//   assets3d/**/*.glb           单文件 ≤ 300KB，总量 ≤ 1MB
//   web/public/assets/**/*.webp  卡面主图 ≤ 320KB；*-thumb.webp ≤ 80KB；其余 WebP ≤ 320KB
//
// 运行：node scripts/perf/asset-budget.mjs
// 退出码：0 = 全部通过；1 = 存在超标项（CI 可据此阻断）。

import { existsSync, readdirSync, statSync, readFileSync } from 'node:fs';
import { join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';
import { gzipSync } from 'node:zlib';

const root = fileURLToPath(new URL('../../', import.meta.url));
const BUDGETS = {
  glb: { dir: 'assets3d', pattern: '**/*.glb', maxSingleKB: 300, maxTotalMB: 1 },
  webp: { dir: 'web/public/assets', maxSingleKB: 320, thumbMaxSingleKB: 80, maxTotalMB: Infinity },
};

const KB = 1024;
const failures = [];
const summary = [];

function walkGlb(dir) {
  const out = [];
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const p = join(dir, entry.name);
    if (entry.isDirectory()) out.push(...walkGlb(p));
    else if (entry.name.toLowerCase().endsWith('.glb')) out.push(p);
  }
  return out;
}

function walkWebp(dir) {
  const out = [];
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const p = join(dir, entry.name);
    if (entry.isDirectory()) out.push(...walkWebp(p));
    else if (entry.name.toLowerCase().endsWith('.webp')) out.push(p);
  }
  return out;
}

function walk(dir, kind) {
  return kind === 'glb' ? walkGlb(dir) : walkWebp(dir);
}

function human(kb) {
  if (kb >= 1024) return `${(kb / 1024).toFixed(2)}MB`;
  return `${kb.toFixed(1)}KB`;
}

function auditGlb() {
  const { dir, maxSingleKB, maxTotalMB } = BUDGETS.glb;
  const files = [join(root, dir), join(root, 'web/public')]
    .filter(existsSync).flatMap(path => walk(path, 'glb'));
  const maxTotalBytes = maxTotalMB * 1024 * KB;
  summary.push(`\nGLB（assets3d + web/public，单文件 ≤ ${maxSingleKB}KB，总量 ≤ ${maxTotalMB}MB）`);
  if (files.length === 0) {
    summary.push('  （无 GLB 资产，跳过）');
    return;
  }
  let total = 0;
  for (const f of files) {
    const size = statSync(f).size;
    total += size;
    const rel = relative(root, f).replace(/\\/g, '/');
    const flag = size > maxSingleKB * KB ? 'OVER' : 'ok';
    summary.push(`  [${flag}] ${rel}  ${(size / KB).toFixed(1)}KB`);
    if (size > maxSingleKB * KB) {
      failures.push(`GLB 单文件超标: ${rel} ${(size / KB).toFixed(1)}KB > ${maxSingleKB}KB`);
    }
  }
  const totalKB = total / KB;
  const flag = total > maxTotalBytes ? 'OVER' : 'ok';
  summary.push(`  [${flag}] 总量  ${human(totalKB)}`);
  if (total > maxTotalBytes) {
    failures.push(`GLB 总量超标: ${human(totalKB)} > ${maxTotalMB}MB`);
  }
}

function auditWebp() {
  const { dir, maxSingleKB, thumbMaxSingleKB } = BUDGETS.webp;
  const files = walk(dir, 'webp');
  summary.push(`\nWebP（web/public/assets，主图 ≤ ${maxSingleKB}KB，缩略图 ≤ ${thumbMaxSingleKB}KB）`);
  if (files.length === 0) {
    summary.push('  （无 WebP 资产，跳过）');
    return;
  }
  let over = 0;
  let total = 0;
  for (const f of files) {
    const size = statSync(f).size;
    total += size;
    const rel = relative(root, f).replace(/\\/g, '/');
    const limit = f.endsWith('-thumb.webp') ? thumbMaxSingleKB : maxSingleKB;
    if (size > limit * KB) {
      over += 1;
      summary.push(`  [OVER] ${rel}  ${(size / KB).toFixed(1)}KB`);
      failures.push(`WebP 超标: ${rel} ${(size / KB).toFixed(1)}KB > ${limit}KB`);
    } else {
      summary.push(`  [ok]   ${rel}  ${(size / KB).toFixed(1)}KB`);
    }
  }
  summary.push(`  共 ${files.length} 张，超标 ${over} 张，总量 ${human(total / KB)}`);
}

function auditHub() {
  const hubDir = join(root, 'web/public/assets/hub');
  if (!existsSync(hubDir)) return;
  const limits = { poster: 150, depth: 90 };
  summary.push('\n灯箱资产（web/public/assets/hub，poster ≤ 150KB，depth ≤ 90KB）');
  for (const sub of ['poster', 'depth']) {
    const dir = join(hubDir, sub);
    if (!existsSync(dir)) continue;
    for (const f of walkWebp(dir)) {
      const size = statSync(f).size;
      const rel = relative(root, f).replace(/\\/g, '/');
      const limitKB = limits[sub];
      if (size > limitKB * KB) {
        failures.push(`灯箱资产超标: ${rel} ${(size / KB).toFixed(1)}KB > ${limitKB}KB`);
        summary.push(`  [OVER] ${rel}  ${(size / KB).toFixed(1)}KB`);
      } else {
        summary.push(`  [ok]   ${rel}  ${(size / KB).toFixed(1)}KB`);
      }
    }
  }
  const manifestPath = join(hubDir, 'manifest.json');
  if (!existsSync(manifestPath)) {
    failures.push('灯箱资产缺少 manifest.json');
    summary.push('  [OVER] manifest.json 缺失');
    return;
  }
  try {
    const manifest = JSON.parse(readFileSync(manifestPath, 'utf8'));
    const entries = Array.isArray(manifest.entries) ? manifest.entries : [];
    for (let n = 1; n <= 5; n++) {
      for (const orientation of ['landscape', 'portrait']) {
        for (const kind of ['depth', 'poster']) {
          const id = `act${n}-${orientation}`;
          if (!entries.some(e => e.id === id && e.kind === kind)) failures.push(`缺少 ${id} ${kind}`);
        }
      }
    }
    for (const entry of entries) {
      const relPath = String(entry.url ?? '').replace(/^\//, '');
      const file = join(root, 'web/public', relPath);
      if (!existsSync(file)) {
        failures.push(`灯箱 manifest 指向不存在的文件: ${entry.url}`);
        continue;
      }
      const actual = statSync(file).size;
      if (entry.bytes !== actual) {
        failures.push(`灯箱 manifest 体积不一致: ${entry.url} ${entry.bytes} != ${actual}`);
      }
    }
    summary.push(`  [ok]   manifest.json  ${entries.length} 条`);
  } catch (error) {
    failures.push(`灯箱 manifest.json 解析失败: ${error instanceof Error ? error.message : String(error)}`);
  }
}

auditGlb();
auditWebp();
auditHub();

console.log(summary.join('\n'));
if (failures.length === 0) {
  console.log('\n资产预算: 全部通过');
  process.exit(0);
}
console.log('\n资产预算: 存在超标项');
for (const f of failures) console.log(`  ✗ ${f}`);
process.exit(1);
