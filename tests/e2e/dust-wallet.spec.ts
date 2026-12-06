import { test, expect } from '@playwright/test';
import { edgeReachable } from './lib/stack';

/**
 * 坊巷尘单一钱包验收：菜总顶栏余额 = 主程序坊巷尘余额；
 * 菜总赚尘后 PUT 存档，主程序 bootstrap 看到同一份数字；碎片↔尘按 1:10 双向兑换。
 */

const MAIN = 'http://127.0.0.1:8080';

async function loginAndEnter(page) {
  await page.goto(`${MAIN}/play/growth`);
  await page.getByRole('link', { name: /登录主程序/ }).click();
  await page.getByRole('button', { name: '注册', exact: true }).waitFor({ state: 'visible', timeout: 20_000 });
  const username = `dust${Date.now().toString(36)}`;
  await page.getByRole('button', { name: '注册', exact: true }).click();
  await page.getByPlaceholder('3–32 个字符').fill(username);
  await page.getByPlaceholder('至少 8 位').fill('fzpoket123');
  await page.getByPlaceholder('再次输入密码').fill('fzpoket123');
  await page.getByRole('button', { name: '注册并绑定当前进度' }).click();
  await expect.poll(() => new URL(page.url()).pathname, { timeout: 20_000 }).toBe('/play/growth');
  await expect
    .poll(() => page.frames().some((f) => f.url().includes('/caizong')), { timeout: 20_000 })
    .toBe(true);
}

test('坊巷尘单一钱包：菜总与主程序同余额，碎片可 1:10 兑换', async ({ page }) => {
  test.setTimeout(120_000);
  test.skip(!(await edgeReachable(MAIN)), '服务未起：请先启动 edge :8080');
  await page.setViewportSize({ width: 720, height: 1280 });
  await loginAndEnter(page);

  const frame = page.frames().find((f) => f.url().includes('/caizong'));
  if (!frame) throw new Error('caizong iframe not found');
  const dismiss = page.frameLocator('iframe[title="菜总出门"]').getByRole('dialog', { name: '新人礼包' });
  await dismiss.getByRole('button', { name: /收下/ }).click().catch(() => {});

  const readDust = async () => frame.evaluate(() => {
    const pill = document.querySelector('.scene-topbar-resources .scene-res-pill b');
    return pill ? Number(pill.textContent) : null;
  });

  // 新人礼包给了 50 尘；菜总顶栏应与主程序钱包一致。
  const topbarDust = await readDust();
  expect(topbarDust).toBeGreaterThanOrEqual(50);

  // 碎片 ↔ 坊巷尘：1 碎片 = 10 坊巷尘。背包页有兑换入口。
  const bagTab = page.frameLocator('iframe[title="菜总出门"]').getByRole('button', { name: '背包', exact: true });
  await bagTab.click();
  const dustCard = page.frameLocator('iframe[title="菜总出门"]').locator('.bag-res-card').first();
  const fragmentsCard = page.frameLocator('iframe[title="菜总出门"]').locator('.bag-res-card').nth(1);
  const beforeDust = Number(await dustCard.locator('b').textContent());
  const beforeFragments = Number(await fragmentsCard.locator('b').textContent());

  const buy = page.frameLocator('iframe[title="菜总出门"]').getByRole('button', { name: /坊巷尘 → 1 碎片/ });
  await expect(buy).toBeEnabled();
  await buy.click();
  await expect(dustCard.locator('b')).toHaveText(String(beforeDust - 10));
  await expect(fragmentsCard.locator('b')).toHaveText(String(beforeFragments + 1));

  const sell = page.frameLocator('iframe[title="菜总出门"]').getByRole('button', { name: /1 碎片 → 10 坊巷尘/ });
  await sell.click();
  await expect(dustCard.locator('b')).toHaveText(String(beforeDust));
  await expect(fragmentsCard.locator('b')).toHaveText(String(beforeFragments));

  // 回首页触发存档同步，再回主程序 bootstrap：两侧余额应一致。
  const homeTab = page.frameLocator('iframe[title="菜总出门"]').getByRole('button', { name: '店铺', exact: true });
  await homeTab.click().catch(() => {});
  await page.evaluate(() => window.scrollTo(0, 0));
  await page.waitForTimeout(2500);

  const csrf = await page.evaluate(async () => {
    const res = await fetch('/api/v1/bootstrap', { credentials: 'same-origin' });
    const body = await res.json();
    return body.csrfToken;
  });
  expect(csrf).toBeTruthy();

  const mainDust = await page.evaluate(async (csrf) => {
    const res = await fetch('/api/v1/bootstrap', {
      headers: { 'x-csrf-token': csrf },
      credentials: 'same-origin',
    });
    const body = await res.json();
    const total = (body.dust ?? []).reduce((sum, d) => sum + d.amount, 0);
    return total;
  }, csrf);
  expect(mainDust).toBe(beforeDust);
});