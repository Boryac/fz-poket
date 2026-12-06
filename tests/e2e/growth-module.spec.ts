import { test, expect, type Page } from '@playwright/test';
import { edgeReachable } from './lib/stack';

/**
 * 菜总出门 · 主程序附属模块 E2E：
 * - 未登录不能进模块；
 * - 注册后同一账号直接进入，小店随账号同步；
 * - 出行一次后主程序「我的」卡片与模块存档数字一致；
 * - 第二个账号是另一家空店；
 * - 旧独立端口 :6447 不再存在。
 */

function uniqueName(prefix: string): string {
  return `${prefix}${Date.now().toString(36)}`;
}

async function registerThroughUi(page: Page, username: string): Promise<void> {
  await page.getByRole('button', { name: '注册', exact: true }).click();
  await page.getByPlaceholder('3–32 个字符').fill(username);
  await page.getByPlaceholder('至少 8 位').fill('fzpoket123');
  await page.getByPlaceholder('再次输入密码').fill('fzpoket123');
  await page.getByRole('button', { name: '注册并绑定当前进度' }).click();
}

test('未登录：养成页提示登录，模块 API 拒绝匿名', async ({ page }) => {
  test.skip(!(await edgeReachable()), '服务未起：请先启动 edge :8080');
  await page.goto('/play/growth');
  await expect(page.getByText('登录后和菜总一起出门')).toBeVisible({ timeout: 20_000 });
  await expect(page.getByRole('link', { name: /登录主程序/ })).toHaveAttribute(
    'href',
    '/play/login?return=/play/growth',
  );
  await expect(page.locator('iframe[title="菜总出门"]')).toHaveCount(0);

  // 匿名主程序会话也不能读写模块存档。
  const status = await page.evaluate(async () => {
    const res = await fetch('/caizong/api/session', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: '{}',
    });
    return { status: res.status, body: await res.json() };
  });
  expect(status.status).toBe(403);
  expect(status.body.code).toBe('login_required');

  // 旧独立端口已删除：连接应被拒绝而不是起第二个应用。
  let reachable = false;
  try {
    const res = await page.request.get('http://127.0.0.1:6447/', { timeout: 2000 });
    reachable = res.ok();
  } catch {
    reachable = false;
  }
  expect(reachable).toBe(false);
});

test('注册账号：进入模块、出行一次、主程序卡片数字一致', async ({ page }) => {
  test.setTimeout(180_000);
  test.skip(!(await edgeReachable()), '服务未起：请先启动 edge :8080');
  await page.goto('/play/growth');
  await page.getByRole('link', { name: /登录主程序/ }).click();
  await expect(page).toHaveURL(/\/play\/login\?return=/);
  await registerThroughUi(page, uniqueName('cz'));
  await expect.poll(() => new URL(page.url()).pathname, { timeout: 20_000 }).toBe('/play/growth');

  const frame = page.frameLocator('iframe[title="菜总出门"]');
  await expect(frame.getByRole('dialog', { name: '新人礼包' })).toBeVisible({ timeout: 30_000 });
  await frame.getByRole('button', { name: /收下/ }).click();

  // 线上没有时间加速：在 iframe 内推进 Date.now，让已出发的行程立即到期。
  await frame.getByRole('button', { name: '出行', exact: true }).click();
  await frame.getByRole('button', { name: '送菜总出门' }).click();
  const caizongFrame = page.frames().find((f) => f.url().includes('/caizong/'));
  await caizongFrame?.evaluate(() => {
    const realNow = Date.now;
    const offset = 6 * 60 * 60 * 1000;
    Date.now = () => realNow() + offset;
  });
  await page.waitForTimeout(1500);
  await frame.getByRole('button', { name: /菜总回来啦/ }).click({ timeout: 15_000 });
  await frame.getByRole('button', { name: '收下', exact: true }).click();

  // 从模块内返回主程序，走出行后的同步握手。
  await page.frames()
    .find((f) => f.url().includes('/caizong/'))
    ?.evaluate(() => {
      const btn = Array.from(document.querySelectorAll('button')).find((b) =>
        b.getAttribute('aria-label')?.includes('返回 FZ Poket'),
      );
      btn?.click();
    });
  await expect(page).toHaveURL(/\/play\/map$/, { timeout: 30_000 });

  // 服务端是唯一真相：模块存档与主程序快照必须同一组数字。
  const data = await page.evaluate(async () => {
    const session = await (
      await fetch('/caizong/api/session', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: '{}',
      })
    ).json();
    const growth = await (await fetch('/api/v1/growth/status')).json();
    const boot = await (await fetch('/api/v1/bootstrap')).json();
    return { session, growth, playerId: boot.playerId };
  });
  expect(data.session.player.id).toBe(data.playerId);
  expect(data.session.save.stats.trips).toBe(1);
  expect(data.growth.linked).toBe(true);
  expect(data.growth.caizong.trips).toBe(1);
  expect(data.growth.caizong.postcards).toBe(data.session.save.postcards.length);

  await page.getByRole('link', { name: '我的' }).first().click();
  await expect(page).toHaveURL(/\/play\/settings$/);
  const card = page.getByRole('link', { name: /菜总出门/ });
  await expect(card).toContainText('出行 1', { timeout: 20_000 });
  await expect(card).toContainText(`明信片 ${data.session.save.postcards.length}`);
});

test('第二个账号：各自一份空店，不串上一个账号的数字', async ({ page }) => {
  test.skip(!(await edgeReachable()), '服务未起：请先启动 edge :8080');
  await page.goto('/play/growth');
  await page.getByRole('link', { name: /登录主程序/ }).click();
  await registerThroughUi(page, uniqueName('czb'));
  await expect.poll(() => new URL(page.url()).pathname, { timeout: 20_000 }).toBe('/play/growth');

  const frame = page.frameLocator('iframe[title="菜总出门"]');
  await expect(frame.getByRole('dialog', { name: '新人礼包' })).toBeVisible({ timeout: 30_000 });

  // 新人礼包还没收：这家店必须是零进度，不能出现上一个账号的出行/明信片。
  const data = await page.evaluate(async () => {
    const session = await (
      await fetch('/caizong/api/session', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: '{}',
      })
    ).json();
    const growth = await (await fetch('/api/v1/growth/status')).json();
    return { session, growth };
  });
  expect(data.session.save.stats.trips).toBe(0);
  expect(data.session.save.postcards).toEqual([]);
  expect(data.session.save.dust).toBe(0);
  expect(data.growth.caizong.trips).toBe(0);
  expect(data.growth.caizong.postcards).toBe(0);
});