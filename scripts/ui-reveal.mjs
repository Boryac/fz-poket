// ui-reveal.mjs — 撕包后逐张翻牌与稀有检视截图（独立 Chromium，需 edge :8080）。
import { chromium } from '@playwright/test';
import { seedPack, tearPack } from './lib/seed-pack.mjs';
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

const { packId } = await seedPack(page.context().request, BASE);
await page.goto(`${BASE}/play/open/${packId}`, { waitUntil: 'domcontentloaded' });
await page.waitForTimeout(1600);
await tearPack(page);

// 自由翻牌：先点最后一张（不按顺序），再用横扫翻过剩余卡。
const cards = page.locator('[data-card-id]');
const cardCount = await cards.count();
if (cardCount > 1) {
  const target = page.getByRole('button', { name: /^翻开/ }).last();
  await target.click({ force: true }).catch(() => {});
  await page.waitForTimeout(900);
}

const boxes = await cards.evaluateAll((els) =>
  els.map((el) => {
    const r = el.getBoundingClientRect();
    return { x: r.x, y: r.y, w: r.width, h: r.height };
  }),
);
if (boxes.length > 1) {
  const first = boxes[0];
  const last = boxes[boxes.length - 1];
  const y = first.y + first.h * 0.55;
  await page.mouse.move(first.x + first.w / 2, y);
  await page.mouse.down();
  await page.mouse.move(last.x + last.w / 2, y, { steps: 28 });
  await page.mouse.up();
  await page.waitForTimeout(900);
}

for (let i = 0; i < 8; i += 1) {
  const flip = page.getByRole('button', { name: /^翻开/ }).first();
  if ((await flip.count()) === 0) break;
  await flip.click({ force: true }).catch(() => {});
  await page.waitForTimeout(760);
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
