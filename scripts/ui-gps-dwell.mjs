// ui-gps-dwell.mjs — 真实定位 → 围栏停留 → 自动发卡回归（需 edge :8080）。
import { chromium } from '@playwright/test';
import { POI_CENTER } from './lib/seed-pack.mjs';
import { acceptPrivacy, registerTestAccount, skipStoryViaApi } from './lib/session.mjs';

const BASE = process.env.UI_BASE ?? 'http://127.0.0.1:8080';
const OUT = '.integration-logs/ui';

// POI coordinates are GCJ-02; browser geolocation expects WGS-84.
const GCJ_POI = POI_CENTER;

function gcjToWgs(point) {
  const PI = Math.PI;
  const A = 6378245.0;
  const EE = 0.006693421622965943;
  const rad = (v) => (v * PI) / 180;
  function transformLat(x, y) {
    let ret = -100 + 2 * x + 3 * y + 0.2 * y * y + 0.1 * x * y + 0.2 * Math.sqrt(Math.abs(x));
    ret += ((20 * Math.sin(6 * x * PI) + 20 * Math.sin(2 * x * PI)) * 2) / 3;
    ret += ((20 * Math.sin(y * PI) + 40 * Math.sin((y / 3) * PI)) * 2) / 3;
    ret += ((160 * Math.sin((y / 12) * PI) + 320 * Math.sin((y * PI) / 30)) * 2) / 3;
    return ret;
  }
  function transformLng(x, y) {
    let ret = 300 + x + 2 * y + 0.1 * x * x + 0.1 * x * y + 0.1 * Math.sqrt(Math.abs(x));
    ret += ((20 * Math.sin(6 * x * PI) + 20 * Math.sin(2 * x * PI)) * 2) / 3;
    ret += ((20 * Math.sin(x * PI) + 40 * Math.sin((x / 3) * PI)) * 2) / 3;
    ret += ((150 * Math.sin((x / 12) * PI) + 300 * Math.sin((x / 30) * PI)) * 2) / 3;
    return ret;
  }
  const dLat = transformLat(point.lng - 105, point.lat - 35);
  const dLng = transformLng(point.lng - 105, point.lat - 35);
  const radLat = rad(point.lat);
  let magic = Math.sin(radLat);
  magic = 1 - EE * magic * magic;
  const sqrtMagic = Math.sqrt(magic);
  const deltaLat = (dLat * 180) / (((A * (1 - EE)) / (magic * sqrtMagic)) * PI);
  const deltaLng = (dLng * 180) / ((A / sqrtMagic) * Math.cos(radLat) * PI);
  return { lat: point.lat * 2 - (point.lat + deltaLat), lng: point.lng * 2 - (point.lng + deltaLng) };
}

const WGS = gcjToWgs(GCJ_POI);
const browser = await chromium.launch();
const ctx = await browser.newContext({
  viewport: { width: 393, height: 852 },
  deviceScaleFactor: 2,
  isMobile: true,
  hasTouch: true,
  locale: 'zh-CN',
  ignoreHTTPSErrors: true,
  geolocation: { latitude: WGS.lat, longitude: WGS.lng, accuracy: 8 },
  permissions: ['geolocation'],
});
const page = await ctx.newPage();
await acceptPrivacy(ctx);
await registerTestAccount(page.context().request, BASE);
await skipStoryViaApi(page.context().request, BASE);
const errors = [];
page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
page.on('pageerror', (e) => errors.push(`pageerror: ${e.message}`));

await page.goto(`${BASE}/play/map`, { waitUntil: 'domcontentloaded' });
await page.waitForTimeout(2500);
console.log('[secureContext]', await page.evaluate(() => window.isSecureContext));
console.log('[label]', await page.getByText('我的位置', { exact: true }).count());
await page.screenshot({ path: `${OUT}/gps-inside.png` });

const started = await page
  .getByText(/已进入三坊七巷范围|正在 三坊七巷 停留/)
  .first()
  .waitFor({ state: 'visible', timeout: 20_000 })
  .then(() => true)
  .catch(() => false);
console.log('[autoStarted]', started);
if (!started) throw new Error('auto dwell did not start');
await page.screenshot({ path: `${OUT}/gps-dwell.png` });
console.log('[fenceActive]', await page.locator('[data-fence-active="true"]').count());

const CYCLES = Number(process.env.GPS_CYCLES ?? '2');
const reward = page.getByText('获得 S 级卡包', { exact: true }).first();
const dwellText = page.getByText(/正在 三坊七巷 停留/).first();
for (let cycle = 1; cycle <= CYCLES; cycle += 1) {
  await reward.waitFor({ state: 'visible', timeout: 180_000 });
  console.log(`[reward ${cycle}]`, await reward.innerText());
  await page.screenshot({ path: `${OUT}/gps-reward-${cycle}.png` });
  if (cycle < CYCLES) {
    await reward.waitFor({ state: 'hidden', timeout: 45_000 });
    await dwellText.waitFor({ state: 'visible', timeout: 45_000 });
    console.log(`[repeat ${cycle + 1}] dwell restarted`);
  }
}

await page.goto(`${BASE}/play/packs`, { waitUntil: 'domcontentloaded' });
await page.waitForTimeout(1800);
const badge = await page.getByText(/待开 \d+/).first().innerText();
console.log('[packsBadge]', badge);
await page.screenshot({ path: `${OUT}/gps-packs.png` });

console.log(`[errors] ${errors.length}`);
for (const error of errors.slice(0, 8)) console.log(' -', error);
await browser.close();
if (errors.length) process.exitCode = 1;
