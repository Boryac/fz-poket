// ui-desktop.mjs — 横版大屏布局回归：导航、横向溢出、截图（需 edge :8080）。
import { chromium } from '@playwright/test';
import { seedPack } from './lib/seed-pack.mjs';
import { acceptPrivacy, registerTestAccount, skipStoryViaApi } from './lib/session.mjs';

const BASE = process.env.UI_BASE ?? 'http://127.0.0.1:8080';
const OUT = '.integration-logs/ui';
const browser = await chromium.launch();
const errors = [];

async function run(viewport, suffix) {
  const ctx = await browser.newContext({
    viewport,
    deviceScaleFactor: 1,
    locale: 'zh-CN',
  });
  const page = await ctx.newPage();
  await acceptPrivacy(ctx);
  await registerTestAccount(page.context().request, BASE);
  await skipStoryViaApi(page.context().request, BASE);
  page.on('console', (msg) => {
    if (msg.type() === 'error') errors.push(`${suffix}: ${msg.text()}`);
  });
  page.on('pageerror', (err) => errors.push(`${suffix}: pageerror ${err.message}`));

  const { packId } = await seedPack(page.context().request, BASE);
  const pages = [
    ['map', '/play/map', true],
    ['packs', '/play/packs', true],
    ['collection', '/play/collection', true],
    ['settings', '/play/settings', true],
    ['poi', '/play/poi/poi-sanfang', false],
    ['open', `/play/open/${packId}`, false],
    ['shop', '/play/shop', false],
    ['preferences', '/play/settings/preferences', false],
    ['records', '/play/records', true],
    ['odds', '/play/odds', true],
    ['exchange', '/play/exchange', true],
    ['card-detail', '/play/card/card-n-01', true],
    ['login', '/play/login', false],
    ['result', `/play/result/${packId}`, false],
  ];

  for (const [name, path, hasNav] of pages) {
    await page.goto(`${BASE}${path}`, { waitUntil: 'domcontentloaded', timeout: 30_000 });
    await page.waitForTimeout(1000);
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth + 1);
    if (overflow) errors.push(`${suffix}/${name}: horizontal overflow`);
    if (hasNav) {
      const nav = page.getByRole('navigation', { name: '主导航' });
      const visible = await nav.count();
      if (visible !== 1) errors.push(`${suffix}/${name}: desktop nav count ${visible}`);
      if ((await nav.getByRole('link').count()) !== 6) errors.push(`${suffix}/${name}: nav link count`);
    }
    await page.screenshot({ path: `${OUT}/desktop-${name}-${suffix}.png` });
    console.log(`[${suffix}] ${name} overflow=${overflow}`);
  }
  await ctx.close();
}

await run({ width: 1024, height: 768 }, '1024');
await run({ width: 1440, height: 900 }, '1440');
await run({ width: 1920, height: 1080 }, '1920');

console.log(`[errors] ${errors.length}`);
for (const error of errors.slice(0, 20)) console.log(' -', error);
await browser.close();
if (errors.length) process.exitCode = 1;
