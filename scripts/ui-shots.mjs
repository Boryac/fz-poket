// ui-shots.mjs — 真实模式 393×852 / 1440×900 页面截图（独立 Chromium，需 edge :8080）。
import { chromium } from '@playwright/test';
import { mkdirSync } from 'node:fs';
import { resolve } from 'node:path';
import { seedPack } from './lib/seed-pack.mjs';
import { acceptPrivacy, registerTestAccount, skipStoryViaApi } from './lib/session.mjs';

const BASE = process.env.UI_BASE ?? 'http://127.0.0.1:8080';
const OUT = resolve('.integration-logs/ui');
mkdirSync(OUT, { recursive: true });

const browser = await chromium.launch();
const errors = [];

async function run(viewport, mobile, shots, suffix = '') {
  const ctx = await browser.newContext({
    viewport,
    deviceScaleFactor: 2,
    isMobile: mobile,
    hasTouch: mobile,
    locale: 'zh-CN',
  });
  const page = await ctx.newPage();
  await acceptPrivacy(ctx);
  await registerTestAccount(page.context().request, BASE);
  await skipStoryViaApi(page.context().request, BASE);
  page.on('console', (msg) => {
    if (msg.type() === 'error') errors.push(`${suffix || 'mobile'}: ${msg.text()}`);
  });
  page.on('pageerror', (err) => errors.push(`${suffix || 'mobile'}: pageerror ${err.message}`));

  const { packId } = await seedPack(page.context().request, BASE);
  console.log(`[seed${suffix}] ${packId}`);

  for (const [name, rawPath] of shots) {
    const path = rawPath.replace('{packId}', packId);
    await page.goto(`${BASE}${path}`, { waitUntil: 'domcontentloaded', timeout: 30_000 });
    await page.waitForTimeout(1800);
    await page.screenshot({ path: `${OUT}/${name}${suffix}.png` });
    console.log(`[shot] ${name}${suffix} -> ${OUT}/${name}${suffix}.png`);
  }
  await ctx.close();
}

const mobileShots = [
  ['map', '/play/map'],
  ['poi', '/play/poi/poi-sanfang'],
  ['packs', '/play/packs'],
  ['open', '/play/open/{packId}'],
  ['card-detail', '/play/card/card-n-01'],
  ['collection', '/play/collection'],
  ['growth', '/play/growth'],
  ['settings', '/play/settings'],
  ['preferences', '/play/settings/preferences'],
  ['shop', '/play/shop'],
  ['login', '/play/login'],
  ['odds', '/play/odds'],
  ['records', '/play/records'],
];

const wideShots = [
  ['map', '/play/map'],
  ['poi', '/play/poi/poi-sanfang'],
  ['packs', '/play/packs'],
  ['open', '/play/open/{packId}'],
  ['collection', '/play/collection'],
  ['settings', '/play/settings'],
  ['shop', '/play/shop'],
];

await run({ width: 393, height: 852 }, true, mobileShots);
await run({ width: 1440, height: 900 }, false, wideShots, '-wide');

console.log(`[errors] ${errors.length}`);
if (errors.length) {
  for (const line of errors.slice(0, 20)) console.log(' -', line);
}
await browser.close();
if (errors.length) process.exitCode = 1;
