// ui-empty-packs.mjs — 截取“从未获得”与“这一型已开完”两种空态（需 edge :8080）。
import { chromium } from '@playwright/test';
import { openAndSettlePack, seedPack } from './lib/seed-pack.mjs';
import { acceptPrivacy, registerTestAccount, skipStoryViaApi } from './lib/session.mjs';

const BASE = process.env.UI_BASE ?? 'http://127.0.0.1:8080';
const browser = await chromium.launch();
const errors = [];

async function newPage() {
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
  page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
  page.on('pageerror', (e) => errors.push(`pageerror: ${e.message}`));
  return { ctx, page };
}

// 1. Fresh anonymous player: never had a pack.
{
  const { ctx, page } = await newPage();
  await page.goto(`${BASE}/play/packs`, { waitUntil: 'domcontentloaded' });
  await page.waitForTimeout(1500);
  await page.screenshot({ path: '.integration-logs/ui/packs-never.png' });
  console.log('[neverCopy]', await page.getByText('还没有这种卡包').count());
  await ctx.close();
}

// 2. Open and settle one pack: that type is now in the "all opened" state.
{
  const { ctx, page } = await newPage();
  const { packId } = await seedPack(page.context().request, BASE);
  await openAndSettlePack(page.context().request, BASE, packId);
  await page.goto(`${BASE}/play/packs`, { waitUntil: 'domcontentloaded' });
  await page.waitForTimeout(1500);
  await page.screenshot({ path: '.integration-logs/ui/packs-empty.png' });
  console.log('[emptyCopy]', await page.getByText('这一型卡包已开完').count());
  await ctx.close();
}

console.log(`[errors] ${errors.length}`);
for (const error of errors.slice(0, 8)) console.log(' -', error);
await browser.close();
if (errors.length) process.exitCode = 1;
