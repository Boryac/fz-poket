import { test, expect, type BrowserContext } from '@playwright/test';
import { edgeReachable } from './lib/stack';

/**
 * 答题对战端到端：双浏览器上下文各登录一个账号，匹配 → 答题 → 认输 → 结算 → 奖励入册。
 * 依赖全栈（edge :8080 + engine :8090）与预置账号（scripts/seed-full-collection.mjs
 * 通过环境变量指定两个测试账号）；服务未起时自动跳过。
 */

const MAIN = process.env.FZ_E2E_BASE_URL ?? 'http://127.0.0.1:8080';
const PASSWORD = process.env.FZ_E2E_BATTLE_PASSWORD ?? '';
const ACCOUNT_A = process.env.FZ_E2E_BATTLE_ACCOUNT_A ?? '';
const ACCOUNT_B = process.env.FZ_E2E_BATTLE_ACCOUNT_B ?? '';

async function loginApi(context: BrowserContext, username: string): Promise<void> {
  const session = await context.request.post(`${MAIN}/api/v1/session`);
  expect(session.ok()).toBeTruthy();
  const boot = await (await context.request.get(`${MAIN}/api/v1/bootstrap`)).json();
  const csrf = boot.csrfToken as string;
  expect(csrf).toBeTruthy();
  const login = await context.request.post(`${MAIN}/api/v1/auth/login`, {
    headers: { 'x-csrf-token': csrf },
    data: { username, password: PASSWORD },
  });
  expect(login.ok()).toBeTruthy();
}

/** 选好角色与 SR 赌注并开始匹配。 */
async function joinBattle(page: import('@playwright/test').Page): Promise<void> {
  await page.goto(`${MAIN}/play/battle`);
  await page.locator('.battle-char-card').first().click();
  // 赌注 tab 顺序：SSR / SR / R / N，SR 是第二个。
  await page.locator('.battle-stake-tabs button').nth(1).click();
  await page.locator('.battle-stake-card').first().click();
  await page.getByRole('button', { name: '确认并开始匹配' }).click();
}

test.describe('答题对战端到端', () => {
  test('双上下文：匹配 → 答题 → 认输 → 结算 → 奖励入册', async ({ browser }) => {
    test.skip(!ACCOUNT_A || !ACCOUNT_B || !PASSWORD, '请设置 FZ_E2E_BATTLE_ACCOUNT_A、FZ_E2E_BATTLE_ACCOUNT_B 和 FZ_E2E_BATTLE_PASSWORD');
    test.skip(!(await edgeReachable(MAIN)), '服务未起：请先启动 engine :8090 与 edge :8080，并预置 两个测试 账号');
    test.setTimeout(120_000);

    const contextA = await browser.newContext();
    const contextB = await browser.newContext();
    const pageA = await contextA.newPage();
    const pageB = await contextB.newPage();
    try {
      await loginApi(contextA, ACCOUNT_A);
      await loginApi(contextB, ACCOUNT_B);

      await joinBattle(pageA);
      await joinBattle(pageB);

      // 双方都进入对局：题目出现即匹配成功。
      await expect(pageA.locator('.battle-question-card')).toBeVisible({ timeout: 30_000 });
      await expect(pageB.locator('.battle-question-card')).toBeVisible({ timeout: 30_000 });

      // A 先答一题（任意选项，保证有答题记录），B 认输 → A 胜。
      await pageA.locator('.battle-opt').first().click({ timeout: 15_000 });
      await pageB.locator('.battle-forfeit').click({ timeout: 15_000 });

      // A 结算为胜利，B 结算为惜败。
      await expect(pageA.locator('.battle-result-mark')).toContainText('胜利', { timeout: 30_000 });
      await expect(pageB.locator('.battle-result-mark')).toContainText('惜败', { timeout: 30_000 });

      // 奖励入册：A 的结算页展示奖励卡，回图鉴可见。
      await expect(pageA.locator('.battle-reward-card').first()).toBeVisible({ timeout: 10_000 });
      await pageA.getByRole('button', { name: '回图鉴' }).click();
      await expect(pageA).toHaveURL(/\/play\/collection/, { timeout: 15_000 });
    } finally {
      await contextA.close();
      await contextB.close();
    }
  });
});
