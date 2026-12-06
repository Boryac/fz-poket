import { test, expect, type Page, type ConsoleMessage } from '@playwright/test';
import { readFileSync } from 'node:fs';
import { edgeReachable } from './lib/stack';

/**
 * Real-mode full loop: map -> attraction intro -> seeded pack -> open ->
 * flip -> settle -> collection. The pack is seeded through the same API
 * contract the GPS dwell flow uses, so the UI path is deterministic.
 */

// POI 数据唯一来源：edge/internal/api/content/pois.json（GCJ-02）。
const POI_DATA = JSON.parse(
  readFileSync(new URL('../../edge/internal/api/content/pois.json', import.meta.url), 'utf8'),
) as { id: string; lat: number; lng: number }[];
const sanfang = POI_DATA.find((poi) => poi.id === 'poi-sanfang');
if (!sanfang) throw new Error('poi-sanfang missing from pois.json');
const POI_CENTER = { lat: sanfang.lat, lng: sanfang.lng };

/** Generate enough fenced samples for the server-selected stay target. */
function fencedSamples(seconds: number) {
  const start = Date.now() - (seconds + 2) * 1000;
  return Array.from({ length: seconds + 1 }, (_, i) => ({
    lat: POI_CENTER.lat + (i % 2 === 0 ? 0.000005 : -0.000005),
    lng: POI_CENTER.lng + (i % 3 === 0 ? 0.000003 : -0.000003),
    accuracyM: 12,
    speedKmh: 0.4,
    tMs: start + i * 1000,
  }));
}

async function seedPack(page: Page): Promise<string> {
  const bootstrap = await (await page.context().request.get('/api/v1/bootstrap')).json();
  const csrf = bootstrap.csrfToken as string;
  expect(csrf).toBeTruthy();
  const headers = { 'x-csrf-token': csrf };
  const start = await page.context().request.post('/api/v1/checkins', {
    headers,
    data: { poiId: 'poi-sanfang' },
  });
  expect(start.ok()).toBeTruthy();
  const checkin = await start.json();
  const staySec = Number(checkin.stay_sec ?? 900);
  expect(staySec).toBeGreaterThanOrEqual(3);
  const complete = await page.context().request.post(`/api/v1/checkins/${checkin.id}/complete`, {
    headers,
    data: { samples: fencedSamples(staySec + 2) },
  });
  expect(complete.ok()).toBeTruthy();
  const result = await complete.json();
  expect(result.result).toBe('success');
  expect(result.packId).toBeTruthy();
  return result.packId as string;
}

/** Console noise we tolerate: favicon 404s and third-party tile messages. */
const IGNORED_CONSOLE_ERROR = /favicon|tile\.openstreetmap\.org|net::ERR|Failed to load resource/i;

test.beforeEach(async ({ page }) => {
  test.setTimeout(120_000);
  const errors: string[] = [];
  page.on('console', (msg: ConsoleMessage) => {
    if (msg.type() === 'error') errors.push(msg.text());
  });
  (page as Page & { __consoleErrors?: string[] }).__consoleErrors = errors;
});

test.afterEach(async ({ page }) => {
  const errors = (page as Page & { __consoleErrors?: string[] }).__consoleErrors ?? [];
  const blocking = errors.filter((e) => !IGNORED_CONSOLE_ERROR.test(e));
  expect(blocking, `console errors: ${blocking.join(' | ')}`).toEqual([]);
});

test('real flow: map -> intro -> pack -> open -> flip -> settle -> collection', async ({ page }) => {
  test.skip(!(await edgeReachable()), '服务未起：请先启动 edge :8080');
  await page.goto('/play/map');
  await expect(page.getByText(/演示|模拟/)).toHaveCount(0);
  const place = page.getByRole('link', { name: /景点详情/ });
  await expect(place).toBeVisible({ timeout: 20_000 });
  await expect(page.getByRole('link', { name: /开始导航/ })).toHaveAttribute('href', /uri\.amap\.com/);

  await place.click();
  await expect(page).toHaveURL(/\/play\/poi\/poi-sanfang/);
  await expect(page.getByText('文化故事')).toBeVisible();
  await expect(page.getByText('这里能收集到的卡牌')).toBeVisible();

  await seedPack(page);
  await page.goto('/play/packs');
  await expect(page.getByRole('heading', { name: '开包' })).toBeVisible();
  await expect(page.getByRole('button', { name: /S · 坊巷珍匣/ })).toBeVisible();
  await expect(page.getByRole('button', { name: /A · 闽都匣/ })).toBeVisible();
  await expect(page.getByRole('button', { name: /B · 榕城囊/ })).toBeVisible();

  await page.getByRole('link', { name: /撕开卡包/ }).first().click();
  await expect(page).toHaveURL(/\/play\/open\//);

  const pack = page.locator('.pack-wrap');
  const box = await pack.boundingBox();
  expect(box, 'pack should be visible').not.toBeNull();
  if (box) {
    const startX = box.x + box.width - 7;
    const endX = box.x + 3;
    const y = box.y + 9;
    await page.mouse.move(startX, y);
    await page.mouse.down();
    for (let i = 1; i <= 28; i++) {
      await page.mouse.move(startX + ((endX - startX) * i) / 28, y + (i % 3));
      await page.waitForTimeout(18);
    }
    await page.mouse.up();
  }

  await page.getByRole('button', { name: /^翻开/ }).first().waitFor({ state: 'visible', timeout: 15_000 });
  const settleLink = page.getByRole('link', { name: /查看结算/ });

  // 自由翻牌：先点最后一张，确认不是只能按顺序翻。
  const initialFlips = page.getByRole('button', { name: /^翻开/ });
  const initialCount = await initialFlips.count();
  if (initialCount > 1) {
    const target = initialFlips.nth(initialCount - 1);
    const targetId = await target.getAttribute('data-card-id');
    await target.click({ force: true });
    await expect(page.locator(`[data-card-id="${targetId}"]`)).toHaveAttribute('aria-label', /已翻开/, {
      timeout: 3_000,
    });
  }

  // 横扫连翻：从最左卡拖到最右卡，应连续翻开多张。
  const cardEls = page.locator('[data-card-id]');
  const cardCount = await cardEls.count();
  if (cardCount > 1) {
    const firstBox = await cardEls.first().boundingBox();
    const lastBox = await cardEls.last().boundingBox();
    if (firstBox && lastBox) {
      const startX = firstBox.x + firstBox.width / 2;
      const endX = lastBox.x + lastBox.width / 2;
      const y = firstBox.y + firstBox.height * 0.55;
      await page.mouse.move(startX, y);
      await page.mouse.down();
      await page.mouse.move(endX, y, { steps: 28 });
      await page.mouse.up();
      await page.waitForTimeout(1_000);
    }
  }

  // 剩余卡逐张点掉；若因扇形叠压点不到，退化为“一键全部翻开”收尾。
  const flipAllBtn = page.getByRole('button', { name: /一键全部翻开/ });
  for (let i = 0; i < 8; i++) {
    if (await settleLink.isVisible().catch(() => false)) break;
    const flip = page.getByRole('button', { name: /^翻开/ }).first();
    if ((await flip.count()) === 0) break;
    await flip.click({ force: true, timeout: 1_500 }).catch(() => {});
    await page.waitForTimeout(850);
  }
  if (!(await settleLink.isVisible().catch(() => false)) && (await flipAllBtn.isVisible().catch(() => false))) {
    await flipAllBtn.click({ force: true }).catch(() => {});
  }
  await expect(settleLink).toBeVisible({ timeout: 15_000 });
  await settleLink.click();
  await expect(page).toHaveURL(/\/play\/result\//);
  await expect(page.getByText(/获得 \d+ 张卡/)).toBeVisible();

  await page.getByRole('button', { name: /确认入库/ }).click();
  await page.getByRole('link', { name: /查看图鉴/ }).click();
  await expect(page).toHaveURL(/\/play\/collection/);
  await expect(page.getByText('已收集', { exact: true })).toBeVisible();
});

test('profile status lives on the profile page, settings on its own sub-page', async ({ page }) => {
  test.skip(!(await edgeReachable()), '服务未起：请先启动 edge :8080');
  await page.goto('/play/map');
  await expect(page.getByText(/演示|模拟/)).toHaveCount(0);
  await page.goto('/play/settings');
  await expect(page.getByText(/访客|已登录/).first()).toBeVisible({ timeout: 20_000 });
  await page.getByRole('link', { name: /设置/ }).click();
  await expect(page).toHaveURL(/\/play\/settings\/preferences/);
  await expect(page.getByRole('switch', { name: '音效' })).toBeVisible();
});

test('bottom nav keeps six tabs and collection unlock opens the map destination', async ({ page }) => {
  await page.goto('/play/map');
  const nav = page.getByRole('navigation', { name: '主导航' });
  await expect(nav.getByRole('link')).toHaveCount(6);
  await expect(nav.getByRole('link', { name: '养成' })).toBeVisible();
  await expect(nav.getByRole('link', { name: '对战' })).toBeVisible();

  await page.goto('/play/collection');
  const unlock = page.getByRole('link', { name: /解锁/ }).first();
  await expect(unlock).toBeVisible();
  await unlock.click();
  await expect(page).toHaveURL(/\/play\/map\?poi=/, { timeout: 15_000 });
  await expect(page.getByText('FROM · 起点')).toBeVisible({ timeout: 20_000 });
  await expect(page.getByText(/TO · 目的地/)).toBeVisible({ timeout: 20_000 });
});
