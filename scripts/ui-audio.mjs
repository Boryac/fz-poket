// ui-audio.mjs — 开包 BGM 生命周期与音效状态回归（需 edge :8080）。
import { chromium } from '@playwright/test';
import { seedPack, tearPack } from './lib/seed-pack.mjs';
import { acceptPrivacy, registerTestAccount, skipStoryViaApi } from './lib/session.mjs';

const BASE = process.env.UI_BASE ?? 'http://127.0.0.1:8080';
const browser = await chromium.launch();
const ctx = await browser.newContext({
  viewport: { width: 393, height: 852 },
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

const { packId } = await seedPack(page.context().request, BASE);
await page.goto(`${BASE}/play/open/${packId}`, { waitUntil: 'domcontentloaded' });
await page.waitForTimeout(1400);
await page.screenshot({ path: '.integration-logs/ui/audio-before.png' });
await tearPack(page);
await page.waitForTimeout(900);
const afterTear = await page.evaluate(() => (globalThis.__fzsfx?.audioStatus?.()));
console.log('[afterTear]', JSON.stringify(afterTear));

for (let i = 0; i < 8; i += 1) {
  const flip = page.getByRole('button', { name: /^翻开/ }).first();
  if ((await flip.count()) === 0) break;
  await flip.click({ force: true }).catch(() => {});
  await page.waitForTimeout(900);
}
await page.waitForTimeout(900);
const afterFlip = await page.evaluate(() => (globalThis.__fzsfx?.audioStatus?.()));
console.log('[afterFlip]', JSON.stringify(afterFlip));
await page.screenshot({ path: '.integration-logs/ui/audio-after.png' });
console.log(`[errors] ${errors.length}`);
for (const error of errors.slice(0, 8)) console.log(' -', error);
await browser.close();
if (errors.length) process.exitCode = 1;
