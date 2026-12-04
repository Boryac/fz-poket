// ui-reveal.mjs — 撕包后逐张翻牌与稀有检视截图（独立 Chromium，需 edge :8080）。
import { chromium } from '@playwright/test';
import { seedPack, tearPack } from './lib/seed-pack.mjs';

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
const errors = [];
page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
page.on('pageerror', (e) => errors.push(`pageerror: ${e.message}`));

const { packId } = await seedPack(page.context().request, BASE);
await page.goto(`${BASE}/play/open/${packId}`, { waitUntil: 'domcontentloaded' });
await page.waitForTimeout(1600);
await tearPack(page);

for (let i = 0; i < 3; i += 1) {
  await page.getByRole('button', { name: /翻开/ }).first().click({ force: true }).catch(() => {});
  await page.waitForTimeout(900);
  await page.screenshot({ path: `${OUT}/reveal-${i + 1}.png` });
  console.log(`[shot] reveal-${i + 1}`);
  const inspect = page.getByRole('button', { name: /检视/ }).first();
  if (await inspect.isVisible().catch(() => false)) {
    await inspect.click();
    await page.waitForTimeout(700);
    await page.screenshot({ path: `${OUT}/reveal-inspect.png` });
    console.log('[shot] reveal-inspect');
    await page.getByRole('button', { name: /收下这张卡/ }).click().catch(() => {});
    await page.waitForTimeout(400);
  }
}

await page.screenshot({ path: `${OUT}/reveal-done.png` });
console.log('[actions]', (await page.locator('body').innerText()).includes('查看结算') ? '查看结算 ready' : 'no result CTA');
console.log(`[errors] ${errors.length}`);
for (const error of errors.slice(0, 8)) console.log(' -', error);
await browser.close();
if (errors.length) process.exitCode = 1;
