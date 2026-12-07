// ui-shop.mjs — 地图商店入口与商店页内容回归（需 edge :8080）。
import { chromium } from '@playwright/test';
import { acceptPrivacy, registerTestAccount, skipStoryViaApi } from './lib/session.mjs';

const BASE = process.env.UI_BASE ?? 'http://127.0.0.1:8080';
const OUT = '.integration-logs/ui';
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

await page.goto(`${BASE}/play/map`, { waitUntil: 'domcontentloaded' });
await page.waitForTimeout(1800);
await page.getByRole('link', { name: '商店' }).click();
await page.waitForTimeout(900);
console.log('[shopRoute]', new URL(page.url()).pathname);
const items = page.locator('main article');
console.log('[shopItems]', await items.count());
console.log('[shopHeading]', await page.getByRole('heading', { name: '商店' }).isVisible());
console.log('[dust]', await page.getByText(/^\d+$/).last().innerText().catch(() => '?'));
await page.screenshot({ path: `${OUT}/shop.png` });
console.log(`[errors] ${errors.length}`);
for (const error of errors.slice(0, 8)) console.log(' -', error);
await browser.close();
if (errors.length) process.exitCode = 1;
