// 故事模式端到端：自动入场 → 对白推进 → 跳过本幕交接 → 教练出现 → 开包结算后教练前进
// → 门禁断言 → 跳过路径全解锁。
import { chromium } from '@playwright/test';
import { tearPack } from './lib/seed-pack.mjs';
import { acceptPrivacy } from './lib/session.mjs';

const BASE = process.env.STORY_BASE ?? 'http://127.0.0.1:8080';
const OUT = '.integration-logs/ui';
const browser = await chromium.launch();

async function register(ctx) {
  await acceptPrivacy(ctx);
  const page = await ctx.newPage();
  const username = `st${Date.now().toString().slice(-7)}`;
  await page.goto(`${BASE}/play/settings`, { waitUntil: 'domcontentloaded' });
  await page.waitForTimeout(1100);
  await page.getByRole('link', { name: /登录/ }).first().click();
  await page.waitForTimeout(400);
  await page.getByRole('button', { name: '注册', exact: true }).click();
  await page.getByPlaceholder('3–32 个字符').fill(username);
  await page.getByPlaceholder('至少 8 位').fill('fzpoket2026');
  await page.getByPlaceholder('再次输入密码').fill('fzpoket2026');
  await page.getByRole('button', { name: /注册并绑定当前进度/ }).click();
  await page.waitForTimeout(2200);
  return { page, username };
}

// ---------- 账号 A：完整走一遍开场 ----------
const ctxA = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, locale: 'zh-CN' });
const A = await register(ctxA);
const page = A.page;

await page.goto(`${BASE}/play/map`, { waitUntil: 'domcontentloaded' });
await page.waitForTimeout(2500);
const entered = new URL(page.url()).pathname + new URL(page.url()).search;
console.log('A 自动入场:', entered);

await page.screenshot({ path: `${OUT}/story-act1-portrait.png` });

// 推进几句对白（验证打字机与点击推进）
const box = page.locator('.story-box');
await box.click();
await page.waitForTimeout(200);
await box.click();
await page.waitForTimeout(200);
await box.click();
await page.waitForTimeout(200);
const textAfter = (await page.locator('.story-text').innerText()).slice(0, 40);
console.log('A 对白推进后:', JSON.stringify(textAfter));
await page.screenshot({ path: `${OUT}/story-act1-dialogue.png` });

// 跳过本幕 → 交给第一个任务（开第一包 → /play/packs）
await page.getByRole('button', { name: '跳过本幕' }).click();
await page.waitForTimeout(300);
await page.getByRole('button', { name: '跳过', exact: true }).click();
await page.waitForTimeout(1800);
const afterSkip = new URL(page.url()).pathname;
console.log('A 跳过本幕后路由:', afterSkip);

// 教练应出现，且开包页有入场奖励的卡包
const coach = await page.locator('.story-coach').count();
const coachTitle = coach ? await page.locator('.story-coach-title').innerText() : '';
const packLink = page.locator('[data-story-anchor="open.pack"]');
const packCount = await packLink.count();
console.log('A 教练:', coach, JSON.stringify(coachTitle), '待开包按钮:', packCount);
await page.screenshot({ path: `${OUT}/story-coach-packs.png` });

// 打开第一个卡包 → 撕包 → 全翻 → 结算
const packHref = await packLink.first().getAttribute('href');
await page.goto(`${BASE}${packHref}`, { waitUntil: 'domcontentloaded' });
await page.waitForSelector('.pack-wrap', { timeout: 20000 });
await tearPack(page);
await page.waitForTimeout(2000);
const dumpButtons = () =>
  page.evaluate(() =>
    [...document.querySelectorAll('button, a')]
      .filter((el) => el.offsetParent !== null)
      .map((el) => (el.textContent || '').trim().replace(/\s+/g, ' ').slice(0, 24)),
  );
console.log('A 撕包后按钮:', JSON.stringify(await dumpButtons()));
const flipAll = page.getByRole('button', { name: /一键全部翻开/ }).first();
await flipAll.waitFor({ state: 'visible', timeout: 10000 }).catch(() => {});
if (await flipAll.count()) {
  await flipAll.click({ timeout: 8000 }).catch(() => {});
  await page.waitForTimeout(2000);
}
console.log('A 翻完后按钮:', JSON.stringify(await dumpButtons()));
// 查看结算（Link）→ 确认入库
const viewSettle = page.getByRole('link', { name: /查看结算/ }).first();
await viewSettle.waitFor({ state: 'visible', timeout: 10000 }).catch(() => {});
if (await viewSettle.count()) {
  await viewSettle.click({ timeout: 8000 }).catch(() => {});
  await page.waitForTimeout(1800);
}
const settle = page.getByRole('button', { name: /确认入库|已入库/ }).first();
if (await settle.count()) {
  await settle.click({ timeout: 8000 }).catch(() => {});
  await page.waitForTimeout(2000);
}
console.log('A 开包结算后路由:', new URL(page.url()).pathname);
await page.screenshot({ path: `${OUT}/story-after-settle.png` });

// 回开包页看教练是否前进到下一步（s1-2 收进图鉴 → s1-3 让残页落定）
await page.goto(`${BASE}/play/collection`, { waitUntil: 'domcontentloaded' });
await page.waitForTimeout(1500);
const coach2 = await page.locator('.story-coach').count();
const coachTitle2 = coach2 ? await page.locator('.story-coach-title').innerText() : '';
console.log('A 结算后教练:', coach2, JSON.stringify(coachTitle2));
await page.screenshot({ path: `${OUT}/story-coach-collection.png` });

// 门禁断言：对战/养成尚未解锁
const navText = await page.locator('nav').first().innerText().catch(() => '');
console.log('A 导航文案:', JSON.stringify(navText.replace(/\s+/g, ' ').trim()));
await page.goto(`${BASE}/play/battle`, { waitUntil: 'domcontentloaded' });
await page.waitForTimeout(1200);
const gateText = await page.locator('.story-gate-title').innerText().catch(() => '');
console.log('A 直访对战门禁:', JSON.stringify(gateText));
await page.screenshot({ path: `${OUT}/story-gate-battle.png` });

// 横屏再验一次剧情页
await page.goto(`${BASE}/play/story?act=act1`, { waitUntil: 'domcontentloaded' });
await page.waitForTimeout(1800);
await page.setViewportSize({ width: 1440, height: 900 });
await page.waitForTimeout(900);
await page.screenshot({ path: `${OUT}/story-act1-landscape.png` });
console.log('A 横屏剧情页已截图');

await ctxA.close();

// ---------- 账号 B：跳过剧情 ----------
const ctxB = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, locale: 'zh-CN' });
const B = await register(ctxB);
const pageB = B.page;
await pageB.goto(`${BASE}/play/settings`, { waitUntil: 'domcontentloaded' });
await pageB.waitForTimeout(2000);
// 全局跳过剧情（无论是否已被自动入场）
const skipBtn = pageB.getByRole('button', { name: '跳过剧情' }).first();
await skipBtn.waitFor({ state: 'visible', timeout: 10000 }).catch(() => {});
if (await skipBtn.count()) {
  await skipBtn.click({ timeout: 8000 }).catch(() => {});
  await pageB.waitForTimeout(2000);
}
await pageB.goto(`${BASE}/play/map`, { waitUntil: 'domcontentloaded' });
await pageB.waitForTimeout(2200);
const mapPath = new URL(pageB.url()).pathname;
const navB = await pageB.locator('nav').first().innerText().catch(() => '');
console.log('B 跳过后地图路由:', mapPath, '导航:', JSON.stringify(navB.replace(/\s+/g, ' ').trim()));
await pageB.screenshot({ path: `${OUT}/story-skip-map.png` });
await ctxB.close();

await browser.close();
console.log('done');
