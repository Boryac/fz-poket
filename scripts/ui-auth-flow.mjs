// ui-auth-flow.mjs — 真实账号注册/退出/登录/刷新回归（需 edge :8080）。
import { chromium } from '@playwright/test';
import { acceptPrivacy, skipStoryViaApi } from './lib/session.mjs';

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
const errors = [];
page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
page.on('pageerror', (e) => errors.push(`pageerror: ${e.message}`));

const username = `tester${Date.now().toString().slice(-8)}`;
// 测试夹具口令：走环境变量 UI_TEST_PASSWORD，避免凭据字面量进入仓库；缺省随机生成。
const password = process.env.UI_TEST_PASSWORD ?? `pw${Math.random().toString(36).slice(2, 10)}`;

await page.goto(`${BASE}/play/settings`, { waitUntil: 'domcontentloaded' });
await page.waitForTimeout(1800);
console.log('[visitorChip]', await page.getByText('访客', { exact: true }).count());

await page.getByRole('link', { name: /登录/ }).first().click();
await page.waitForTimeout(600);
console.log('[loginPath]', new URL(page.url()).pathname);

await page.getByRole('button', { name: '注册', exact: true }).click();
await page.getByPlaceholder('3–32 个字符').fill(username);
await page.getByPlaceholder('至少 8 位').fill(password);
await page.getByPlaceholder('再次输入密码').fill(password);
await page.getByRole('button', { name: /注册并绑定当前进度/ }).click();
await page.waitForTimeout(2500);
await skipStoryViaApi(page.context().request, BASE);
await page.goto(`${BASE}/play/settings`, { waitUntil: 'domcontentloaded' });
await page.waitForTimeout(1200);
console.log('[afterRegister]', new URL(page.url()).pathname, await page.getByText(username).count());
await page.screenshot({ path: `${OUT}/auth-profile.png` });

// 退出 → 访客（账号与安全位于设置子页）
await page.goto(`${BASE}/play/settings/preferences`, { waitUntil: 'domcontentloaded' });
await page.waitForTimeout(1200);
await page.getByRole('button', { name: /退出/ }).click();
await page.getByRole('button', { name: '确认退出' }).click();
await page.waitForTimeout(2200);
await page.goto(`${BASE}/play/settings`, { waitUntil: 'domcontentloaded' });
await page.waitForTimeout(1000);
console.log('[afterLogout]', await page.getByText('未登录的旅人').count());

// 重新登录
await page.getByRole('link', { name: /登录/ }).first().click();
await page.waitForTimeout(500);
await page.getByPlaceholder('3–32 个字符').fill(username);
await page.getByPlaceholder('至少 8 位').fill(password);
await page.locator('form').getByRole('button', { name: '登录', exact: true }).click();
await page.waitForTimeout(2500);
console.log('[afterLogin]', new URL(page.url()).pathname, await page.getByText(username).count());

await page.reload({ waitUntil: 'domcontentloaded' });
await page.waitForTimeout(2200);
console.log('[afterReload]', await page.getByText(username).count());

console.log(`[errors] ${errors.length}`);
for (const error of errors.slice(0, 8)) console.log(' -', error);
await browser.close();
if (errors.length) process.exitCode = 1;
