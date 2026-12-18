import { randomBytes } from 'node:crypto';
// 启动门禁 E2E：隐私 → 登录 → 剧情 → 逐步开启 → 完全自由。
// 覆盖首次启动、再次打开、已同意/已登录/已完成后不重复展示，以及跳过剧情后的自由态。
import { chromium } from '@playwright/test';

const BASE = process.env.ONBOARD_BASE ?? 'http://127.0.0.1:8080';
const OUT = '.integration-logs/ui';
const PASSWORD = randomBytes(16).toString('hex');
const USERNAME = `ob${Date.now().toString().slice(-7)}`;

const browser = await chromium.launch();
const ctx = await browser.newContext({
  viewport: { width: 390, height: 844 },
  isMobile: true,
  hasTouch: true,
  locale: 'zh-CN',
});
const page = await ctx.newPage();
const errors = [];
page.on('console', (m) => {
  if (m.type() === 'error') errors.push(m.text());
});
page.on('pageerror', (e) => errors.push(`pageerror: ${e.message}`));

const at = () => new URL(page.url()).pathname + new URL(page.url()).search;
const checks = [];
function check(label, ok, detail = '') {
  checks.push({ label, ok });
  console.log(`${ok ? 'PASS' : 'FAIL'} ${label}${detail ? ` · ${detail}` : ''}`);
}

// ---------- 1. 首次打开：隐私政策最先出现 ----------
await page.goto(`${BASE}/`, { waitUntil: 'domcontentloaded' });
await page.getByRole('button', { name: '我已阅读并同意' }).waitFor({ timeout: 20000 });
check('首次打开进入隐私政策', at() === '/play/privacy', at());
check('隐私页有标题', (await page.getByRole('heading', { name: '隐私政策' }).count()) > 0);

// ---------- 2. 同意后自动进入登录 ----------
await page.getByRole('button', { name: '我已阅读并同意' }).click();
await page.getByRole('button', { name: '注册', exact: true }).waitFor({ timeout: 15000 });
check('同意后进入登录/注册页', at() === '/play/login', at());

// ---------- 3. 注册后自动进入剧情 ----------
await page.getByRole('button', { name: '注册', exact: true }).click();
await page.getByPlaceholder('3–32 个字符').fill(USERNAME);
await page.getByPlaceholder('至少 8 位').fill(PASSWORD);
await page.getByPlaceholder('再次输入密码').fill(PASSWORD);
await page.getByRole('button', { name: /注册并绑定当前进度/ }).click();
await page.waitForSelector('.story-box', { timeout: 25000 });
check('注册后直接进入剧情流程', at().startsWith('/play/story'), at());
check('剧情从第一幕开始', at().includes('act=act1'), at());
await page.screenshot({ path: `${OUT}/onboarding-story.png` });

// ---------- 3.5 读几句后再次打开：回到剧情并恢复阅读位置 ----------
const box = page.locator('.story-box');
for (let i = 0; i < 6; i += 1) {
  await box.click();
  await page.waitForTimeout(300);
}
await page.waitForTimeout(1300);
const lineBefore = (await page.locator('.story-text').innerText()).replace(/\s+/g, ' ').slice(0, 30);

// ---------- 4. 再次打开入口：已同意/已登录，直接回剧情 ----------
await page.goto(`${BASE}/`, { waitUntil: 'domcontentloaded' });
await page.waitForTimeout(2600);
check('再次打开跳过隐私与登录，回到剧情', at().startsWith('/play/story'), at());
check('再次打开恢复阅读位置（resume=1）', at().includes('resume=1'), at());
const lineAfter = (await page.locator('.story-text').innerText().catch(() => '')).replace(/\s+/g, ' ').slice(0, 30);
check('恢复后仍停在离开时那句对白', lineAfter === lineBefore, `${JSON.stringify(lineBefore)} → ${JSON.stringify(lineAfter)}`);
check('页面上没有重复的隐私同意按钮', (await page.getByRole('button', { name: '我已阅读并同意' }).count()) === 0);

// ---------- 5. 刷新当前页：隐私/登录仍不重复 ----------
await page.reload({ waitUntil: 'domcontentloaded' });
await page.waitForTimeout(2200);
check('刷新不重复展示隐私/登录', at().startsWith('/play/story') || at() === '/play/map', at());

// ---------- 6. 跳过剧情：进入完全自由态 ----------
await page.goto(`${BASE}/play/settings`, { waitUntil: 'domcontentloaded' });
await page.waitForTimeout(1400);
await page.getByRole('button', { name: '跳过剧情' }).first().click();
await page.waitForTimeout(2200);
check('跳过剧情后落到地图（完全自由）', at() === '/play/map', at());

// ---------- 7. 再次打开入口：直接地图，不再出现任何门禁 ----------
await page.goto(`${BASE}/`, { waitUntil: 'domcontentloaded' });
await page.waitForTimeout(2400);
check('已完成后再次打开直接进入自由态', at() === '/play/map', at());
check('不再出现隐私同意', (await page.getByRole('button', { name: '我已阅读并同意' }).count()) === 0);

// ---------- 8. 深链直接可用（完全自由） ----------
await page.goto(`${BASE}/play/packs`, { waitUntil: 'domcontentloaded' });
await page.waitForTimeout(1800);
check('自由态深链不被重定向', at() === '/play/packs', at());

// ---------- 9. 隐私政策可从设置回看，回看后不阻塞 ----------
await page.goto(`${BASE}/play/settings`, { waitUntil: 'domcontentloaded' });
await page.waitForTimeout(1200);
await page.getByRole('link', { name: /隐私政策/ }).first().click();
await page.waitForTimeout(600);
check('设置页可回看隐私政策', at() === '/play/privacy', at());
await page.getByRole('button', { name: '我已阅读并同意' }).click();
await page.waitForTimeout(1200);
check('回看后返回地图', at() === '/play/map', at());

// ---------- 10. 新浏览器（无本机同意）仍从隐私开始一次 ----------
const ctx2 = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, locale: 'zh-CN' });
const page2 = await ctx2.newPage();
await page2.goto(`${BASE}/`, { waitUntil: 'domcontentloaded' });
await page2.getByRole('button', { name: '我已阅读并同意' }).waitFor({ timeout: 20000 });
check('新设备/新浏览器首次仍需同意一次隐私', new URL(page2.url()).pathname === '/play/privacy');
await ctx2.close();

await page.screenshot({ path: `${OUT}/onboarding-final.png` });
console.log('账号:', USERNAME, '页面错误:', errors.length);
if (errors.length) console.log(errors.slice(0, 5).join('\n'));
await browser.close();

const failed = checks.filter((item) => !item.ok);
if (failed.length) {
  console.error(`FAIL: ${failed.length} 项未通过`);
  process.exit(1);
}
console.log('PASS: 启动门禁顺序、自动推进与不重复展示全部通过');