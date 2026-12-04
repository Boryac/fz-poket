#!/usr/bin/env node
// FZ Poket! 简化首屏审计（无第三方依赖）。
//
// 优先 chrome-launcher（若 node_modules 存在），否则回退到本机 Chrome/Edge
// 的 --dump-dom 首屏计时：headless 浏览器请求目标页并 dump DOM，
// 以 chrome 进程退出耗时近似首屏渲染完成时间（冷启动缓存）。
//
// 运行：node scripts/perf/lighthouse-audit.mjs
// 可选环境变量：
//   AUDIT_URL   被测地址（默认 http://127.0.0.1:8080/）
//   AUDIT_BUDGET_MS  首屏预算（默认 3000ms）
//   AUDIT_REPEAT   重复次数取中位数（默认 1）
//
// 退出码：0 = 首屏达标；1 = 超标或浏览器不可用（仅提示）。

import { existsSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../../', import.meta.url));
const target = process.env.AUDIT_URL || 'http://127.0.0.1:8080/';
const budgetMs = Number(process.env.AUDIT_BUDGET_MS || '3000');
const repeat = Math.max(1, Number(process.env.AUDIT_REPEAT || '1'));

const CANDIDATES = [
  process.env.CHROME_PATH,
  'C:/Program Files/Google/Chrome/Application/chrome.exe',
  'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
  '/usr/bin/google-chrome',
  '/usr/bin/chromium',
  '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
].filter(Boolean);

function findChrome() {
  for (const c of CANDIDATES) {
    if (existsSync(c)) return c;
  }
  // PATH 探测
  for (const name of ['chrome', 'chromium', 'msedge']) {
    try {
      execFileSync(name, ['--version'], { stdio: 'ignore' });
      return name;
    } catch {
      /* continue */
    }
  }
  return null;
}

function measureOnce(chrome) {
  const t0 = process.hrtime.bigint();
  try {
    execFileSync(
      chrome,
      [
        '--headless=new',
        '--disable-gpu',
        '--no-sandbox',
        '--disable-dev-shm-usage',
        '--virtual-time-budget=10000',
        '--run-all-compositor-stages-before-draw',
        '--dump-dom',
        target,
      ],
      { stdio: ['ignore', 'ignore', 'ignore'], timeout: 20000 },
    );
  } catch {
    return null; // 浏览器启动失败或页面超时
  }
  const ms = Number(process.hrtime.bigint() - t0) / 1e6;
  return ms;
}

const chrome = findChrome();
if (!chrome) {
  console.log('未找到可用浏览器（Chrome/Edge）。请安装 Chrome 后重试，或手动跑 lighthouse。');
  process.exit(1);
}

console.log(`浏览器: ${chrome}`);
console.log(`目标: ${target}  预算: ${budgetMs}ms  重复: ${repeat}`);

const samples = [];
for (let i = 0; i < repeat; i++) {
  const ms = measureOnce(chrome);
  if (ms === null) {
    console.log(`第 ${i + 1} 次测量失败（浏览器启动或页面超时）`);
    process.exit(1);
  }
  samples.push(ms);
  console.log(`  #${i + 1}: ${ms.toFixed(0)}ms`);
}

samples.sort((a, b) => a - b);
const median = samples[Math.floor(samples.length / 2)];
console.log(`\n首屏（中位数）: ${median.toFixed(0)}ms`);
if (median <= budgetMs) {
  console.log(`首屏预算: 通过（≤ ${budgetMs}ms）`);
  process.exit(0);
}
console.log(`首屏预算: 超标（${median.toFixed(0)}ms > ${budgetMs}ms）`);
process.exit(1);
