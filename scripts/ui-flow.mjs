// ui-flow.mjs — 真实模式全链路 UI 冒烟 + 截图（独立 Chromium，需 edge :8080）。
import { chromium } from '@playwright/test';
import { mkdirSync } from 'node:fs';
import { POI_CENTER as CENTER } from './lib/seed-pack.mjs';
import { acceptPrivacy, registerTestAccount, skipStoryViaApi } from './lib/session.mjs';

const OUT = '.integration-logs/ui';
mkdirSync(OUT, { recursive: true });

const BASE = process.env.UI_BASE ?? 'http://127.0.0.1:8080';
const browser = await chromium.launch();
const ctx = await browser.newContext({
  viewport: { width: 393, height: 852 },
  deviceScaleFactor: 2,
  isMobile: true,
  hasTouch: true,
  locale: 'zh-CN',
});
const page = await ctx.newPage();
await acceptPrivacy(ctx);
await registerTestAccount(page.context().request, BASE);
await skipStoryViaApi(page.context().request, BASE);
const errors = [];
page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
page.on('pageerror', (e) => errors.push(`pageerror: ${e.message}`));

const shot = async (name) => {
  await page.waitForTimeout(700);
  await page.screenshot({ path: `${OUT}/${name}.png` });
  console.log(`[shot] ${name}`);
};

function fencedSamples(seconds) {
  const start = Date.now() - (seconds + 2) * 1000;
  return Array.from({ length: seconds + 1 }, (_, i) => ({
    lat: CENTER.lat + (i % 2 === 0 ? 0.000005 : -0.000005),
    lng: CENTER.lng + (i % 3 === 0 ? 0.000003 : -0.000003),
    accuracyM: 12,
    speedKmh: 0.4,
    tMs: start + i * 1000,
  }));
}

async function seedPack() {
  const boot = await (await page.context().request.get(`${BASE}/api/v1/bootstrap`)).json();
  const headers = { 'x-csrf-token': boot.csrfToken };
  const start = await page.context().request.post(`${BASE}/api/v1/checkins`, { headers, data: { poiId: 'poi-sanfang' } });
  if (!start.ok()) throw new Error(`start checkin ${start.status()}`);
  const checkin = await start.json();
  const staySec = Number(checkin.stay_sec ?? 900);
  const complete = await page.context().request.post(`${BASE}/api/v1/checkins/${checkin.id}/complete`, {
    headers,
    data: { samples: fencedSamples(staySec + 2) },
  });
  if (!complete.ok()) throw new Error(`complete checkin ${complete.status()}`);
  const result = await complete.json();
  if (!result.packId) throw new Error(`seed pack failed: ${JSON.stringify(result)}`);
  console.log('[seed] pack', result.packId, 'stay', checkin.stay_sec);
}

await page.goto(`${BASE}/play/map`, { waitUntil: 'networkidle' });
await page.waitForTimeout(1200);
const place = page.getByRole('link', { name: /景点详情/ });
await place.click();
await page.waitForTimeout(600);
console.log('[hop] 景点详情 ->', new URL(page.url()).pathname);
await shot('flow-route');
await seedPack();

await page.goto(`${BASE}/play/packs`, { waitUntil: 'domcontentloaded' });
await page.waitForTimeout(1200);
await shot('flow-packs');
await page.getByRole('link', { name: /撕开卡包/ }).first().click();
await page.waitForTimeout(1200);
await shot('flow-open');

const box = await page.locator('.pack-wrap').boundingBox();
if (!box) throw new Error('pack-wrap missing');
const y = box.y + 9;
const x0 = box.x + box.width - 7;
const x1 = box.x + 3;
await page.mouse.move(x0, y);
await page.mouse.down();
for (let i = 1; i <= 28; i += 1) {
  await page.mouse.move(x0 + ((x1 - x0) * i) / 28, y + (i % 3), { steps: 1 });
  await page.waitForTimeout(16);
}
await page.mouse.up();
await page.waitForTimeout(1500);
for (let i = 0; i < 5; i += 1) {
  const flip = page.getByRole('button', { name: /^翻开/ }).first();
  if ((await flip.count()) === 0) break;
  await flip.click({ force: true }).catch(() => {});
  await page.waitForTimeout(800);
}
await shot('flow-reveal');
await page.getByRole('link', { name: /查看结算/ }).click();
await page.waitForTimeout(700);
await shot('flow-result');

for (const [path, name] of [
  ['/play/collection', 'flow-collection'],
  ['/play/records', 'flow-records'],
  ['/play/settings', 'flow-settings'],
  ['/play/odds', 'flow-odds'],
]) {
  await page.goto(`${BASE}${path}`, { waitUntil: 'domcontentloaded' });
  await shot(name);
}

console.log(`[errors] ${errors.length}`);
for (const e of errors.slice(0, 12)) console.log(' -', e);
await browser.close();
if (errors.length) process.exitCode = 1;
