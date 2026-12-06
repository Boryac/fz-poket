#!/usr/bin/env node
// measure-traffic.mjs — 冷缓存下测量 FZ Poket 各页面/分类的真实传输字节。
//
// 用法：
//   node scripts/perf/measure-traffic.mjs
//   MEASURE_BASE=https://fzpkt.boryac.me MEASURE_USER=<账号> MEASURE_PASS=<口令> node scripts/perf/measure-traffic.mjs
//
// 依赖：npm i（根目录已含 playwright）。输出为 request/response body + headers 总和，
// 用于发版前后对比：登录 → 地图 → 图鉴 → 开包 → 对战 → 养成 → 记录 → 商店 → 兑换。
import { chromium } from 'playwright';

const BASE = (process.env.MEASURE_BASE ?? 'http://127.0.0.1:8080').replace(/\/$/, '');
const USER = process.env.MEASURE_USER ?? '';
const PASS = process.env.MEASURE_PASS ?? '';
const IDLE_SEC = Number(process.env.MEASURE_IDLE_SEC ?? 15);

if (!USER || !PASS) {
  console.error('需要 MEASURE_USER / MEASURE_PASS 环境变量（凭据不内置在脚本中）');
  process.exit(1);
}

const fmt = (b) => (b >= 1048576 ? (b / 1048576).toFixed(2) + ' MB' : (b / 1024).toFixed(1) + ' KB');

function category(url) {
  const u = new URL(url);
  if (u.origin !== BASE) return 'other-origin';
  const p = u.pathname;
  if (p.startsWith('/tiles/')) return 'tiles';
  if (p.startsWith('/caizong/api/')) return 'caizong-api';
  if (p.startsWith('/caizong/')) return 'caizong-assets';
  if (p.startsWith('/api/')) return 'main-api';
  if (p.startsWith('/assets/cards/')) return 'card-images';
  if (p.startsWith('/audio/')) return 'audio';
  if (p.startsWith('/fonts/')) return 'fonts';
  if (p.startsWith('/assets/')) return 'web-assets';
  return 'html-other';
}

const browser = await chromium.launch();
const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, deviceScaleFactor: 3 });
const page = await ctx.newPage();
let section = 'boot';
const totals = {};
const cats = {};
const pending = new Set();
const owner = new WeakMap();
const add = (bucket, up, down) => {
  const t = (totals[bucket] ??= { up: 0, down: 0, n: 0 });
  t.up += up; t.down += down; t.n += 1;
};
page.on('request', (req) => owner.set(req, section));
page.on('requestfinished', (req) => {
  const p = (async () => {
    try {
      const s = await req.sizes();
      const at = owner.get(req) || 'boot';
      const up = s.requestBodySize + s.requestHeadersSize;
      const down = s.responseBodySize + s.responseHeadersSize;
      add(at, up, down);
      const c = (cats[category(req.url())] ??= { up: 0, down: 0, n: 0 });
      c.up += up; c.down += down; c.n += 1;
    } catch { /* aborted streams have no sizes */ }
  })();
  pending.add(p); p.finally(() => pending.delete(p));
});
const settle = async (ms) => { await page.waitForTimeout(ms); await Promise.all([...pending]); };

section = '1 first open';
await page.goto(BASE + '/', { waitUntil: 'load', timeout: 60000 });
await settle(4000);

section = '2 login';
await page.goto(BASE + '/play/login', { waitUntil: 'load', timeout: 60000 });
await page.getByPlaceholder('3–32 个字符').fill(USER);
await page.getByPlaceholder('至少 8 位').fill(PASS);
await page.getByRole('button', { name: '登录', exact: true }).last().click();
await page.waitForURL((u) => /\/play\/(settings|map)/.test(u.pathname), { timeout: 30000 });
await settle(3000);

for (const [name, path] of [
  ['map', '/play/map'], ['collection', '/play/collection'], ['packs', '/play/packs'],
  ['battle', '/play/battle'], ['growth', '/play/growth'], ['records', '/play/records'],
  ['shop', '/play/shop'], ['exchange', '/play/exchange'], ['card detail', '/play/card/card-ur-01'],
]) {
  section = 'page: ' + name;
  await page.goto(BASE + path, { waitUntil: 'load', timeout: 60000 });
  await settle(name === 'growth' ? 6000 : 4000);
}

for (const name of ['map', 'growth']) {
  await page.goto(BASE + '/play/' + name, { waitUntil: 'load', timeout: 60000 });
  await settle(5000);
  section = 'IDLE on ' + name;
  await settle(IDLE_SEC * 1000);
}

console.log('== per section ==');
for (const [k, v] of Object.entries(totals)) {
  console.log(k.padEnd(26), String(v.n).padStart(4), 'req  down', fmt(v.down).padStart(9), ' up', fmt(v.up).padStart(8));
}
console.log('== by category ==');
for (const [k, v] of Object.entries(cats).sort((a, b) => b[1].down - a[1].down)) {
  console.log(k.padEnd(16), String(v.n).padStart(4), 'req  down', fmt(v.down).padStart(9), ' up', fmt(v.up).padStart(8));
}
await browser.close();
