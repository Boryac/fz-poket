// ui-shot-torn.mjs — 真实卡包撕开后的页面截图与动作检查（需 edge :8080）。
import { chromium } from '@playwright/test';
import { seedPack, tearPack } from './lib/seed-pack.mjs';
import { acceptPrivacy, registerTestAccount, skipStoryViaApi } from './lib/session.mjs';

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

const { packId } = await seedPack(page.context().request, BASE);
await page.goto(`${BASE}/play/open/${packId}`, { waitUntil: 'domcontentloaded' });
await page.waitForTimeout(2200);
await tearPack(page);
await page.screenshot({ path: '.integration-logs/ui/a2-torn.png' });
console.log('[shot] a2-torn -> .integration-logs/ui/a2-torn.png');
const actions = await page.locator('div.flex.gap-3').last().innerText().catch(() => '');
console.log('[actions]', actions.replace(/\n/g, ' | '));
if (errors.length) console.log('[console errors]', errors.slice(0, 10));
await browser.close();
