// Use a disposable local edge with built web and caizong directories.
import { chromium, expect } from '@playwright/test';
import { mkdir } from 'node:fs/promises';
import { acceptPrivacy, registerTestAccount, skipStoryViaApi } from '../../scripts/lib/session.mjs';
const base = process.env.UI_BASE;
if (!base || new URL(base).hostname !== '127.0.0.1') throw Error('需要本地测试服务');
const out = '.integration-logs/caizong/';
await mkdir(out, { recursive: true });
const browser = await chromium.launch({ channel: process.env.BROWSER_CHANNEL });
try {
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 }, locale: 'zh-CN' });
  await acceptPrivacy(ctx);
  await registerTestAccount(ctx.request, base);
  await skipStoryViaApi(ctx.request, base);
  const page = await ctx.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('response', (r) => {
    if (r.url().includes('/caizong/') && r.status() >= 400) errors.push([r.status(), r.url()]);
  });
  page.setDefaultTimeout(10000);
  await page.goto(base + '/play/growth');
  const f = page.frameLocator('iframe[src*="caizong"]');
  const shot = async (name) => {
    await page.waitForTimeout(580);
    await page.screenshot({ path: out + 'live-' + name + '.png' });
  };
  try {
    await f.getByRole('button', { name: '收下', exact: true }).click();
    await f.locator('.cz-actor[style]').waitFor();
    await page.waitForTimeout(2700);
    await shot('home');
    await f.locator('.hotspot-pack').click();
    await shot('pack');
    await f.locator('.cz-pack-controls button').click();
    await shot('leaving');
    await f.locator('.cz-atlas').waitFor();
    await page.waitForTimeout(1700);
    await shot('map');
    await page.reload();
    await f.locator('.life-indoor').waitFor();
    await expect(f.locator('.cz-actor')).toHaveCount(0);
    await f.locator('.hotspot-pack').click();
    await f.locator('.cz-atlas').waitFor();
    await f.getByLabel('返回场景').click();
    await page.setViewportSize({ width: 390, height: 844 });
    await f.locator('.hotspot-door').click();
    await shot('yard');
    await f.getByLabel('返回 FZ Poket 主页面').click();
    await expect(f.locator('html')).toHaveClass(/cz-paused/);
    await page.goBack();
    await expect(f.locator('html')).not.toHaveClass(/cz-paused/);
    await expect(f.locator('.life-yard')).toBeVisible();
    expect(errors).toEqual([]);
    console.log('Local account, departure, save reload, scene freeze and resume OK');
  } catch (e) {
    console.log(
      errors,
      page.url(),
      page.frames().map((x) => x.url()),
    );
    await shot('failure');
    throw e;
  }
} finally {
  await browser.close();
}
