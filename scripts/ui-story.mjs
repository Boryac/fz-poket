import { randomBytes } from 'node:crypto';
// 故事模式端到端：自动入场 → 对白推进 → 跳过本幕交接 → 教练出现 → 开包结算后教练前进
// → 门禁断言 → 第二幕解锁 shop/exchange → 1440×900 自动入场 → 跳过路径全解锁。
import { chromium } from '@playwright/test';
import { DatabaseSync } from 'node:sqlite';
import { tearPack } from './lib/seed-pack.mjs';
import { acceptPrivacy } from './lib/session.mjs';

const BASE = process.env.STORY_BASE ?? 'http://127.0.0.1:8080';
const OUT = '.integration-logs/ui';
const DB_PATH = process.env.FZ_DB ?? 'data/fz.db';
const browser = await chromium.launch();

async function register(ctx) {
  await acceptPrivacy(ctx);
  const page = await ctx.newPage();
  const password = randomBytes(16).toString('hex');
  const username = `st${Date.now().toString().slice(-7)}`;
  await page.goto(`${BASE}/play/settings`, { waitUntil: 'domcontentloaded' });
  await page.waitForTimeout(1100);
  await page.getByRole('link', { name: /登录/ }).first().click();
  await page.waitForTimeout(400);
  await page.getByRole('button', { name: '注册', exact: true }).click();
  await page.getByPlaceholder('3–32 个字符').fill(username);
  await page.getByPlaceholder('至少 8 位').fill(password);
  await page.getByPlaceholder('再次输入密码').fill(password);
  await page.getByRole('button', { name: /注册并绑定当前进度/ }).click();
  await page.waitForTimeout(2200);
  return { page, username };
}

/** 同源 API（自带会话 cookie 与 CSRF），用于确定性完成第二幕动作。 */
async function api(page, method, path, body) {
  return page.evaluate(async ({ method, path, body }) => {
    const boot = await (await fetch('/api/v1/bootstrap')).json();
    const res = await fetch(path, {
      method,
      headers: { 'content-type': 'application/json', 'x-csrf-token': boot.csrfToken },
      body: body ? JSON.stringify(body) : undefined,
    });
    let data = null;
    try { data = await res.json(); } catch { /* 空响应 */ }
    return { status: res.status, data };
  }, { method, path, body });
}

async function progress(page) {
  const boot = await api(page, 'GET', '/api/v1/bootstrap');
  return boot.data?.story ?? null;
}

/** 本机库里给测试账号补尘，让“用尘换一张卡”的步骤可确定性完成。 */
function seedDust(username, amount) {
  const db = new DatabaseSync(DB_PATH);
  const row = db.prepare('SELECT player_id FROM accounts WHERE username = ?').get(username);
  if (!row) throw new Error(`账号不存在: ${username}`);
  db.prepare(
    `INSERT INTO dust (player_id, poi_id, amount) VALUES (?, 'poi-sanfang', ?)
     ON CONFLICT(player_id, poi_id) DO UPDATE SET amount = amount + ?`,
  ).run(row.player_id, amount, amount);
  db.close();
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
await page.screenshot({ path: `${OUT}/story-auto-entry-390x844.png` });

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

// 第一幕：地图尚无商店入口（shop 未解锁）
// 用带 poi 参数的深链进入，避免入口门禁把新账号再送回剧情。
await page.goto(`${BASE}/play/map?poi=poi-sanfang`, { waitUntil: 'domcontentloaded' });
await page.waitForTimeout(2200);
const shopBefore = await page.getByRole('link', { name: '商店', exact: true }).count();
console.log('A 第一幕地图商店入口:', shopBefore);

// ---------- 第二幕：开包 / 分解 / 兑换，解锁 shop/exchange ----------
console.log('[act2]');
await page.goto(`${BASE}/play/story?act=act2`, { waitUntil: 'domcontentloaded' });
await page.waitForTimeout(1900);
await page.getByRole('button', { name: '跳过本幕' }).click({ timeout: 8000 });
await page.waitForTimeout(350);
await page.getByRole('button', { name: '跳过', exact: true }).click({ timeout: 8000 });
await page.waitForTimeout(1600);
const boot2 = await api(page, 'GET', '/api/v1/bootstrap');
const pack2 = (boot2.data?.packs ?? []).find((p) => p.status === 'unopened' || p.status === 'granted');
if (!pack2) throw new Error('第二幕没有可开的入场包');
const pack2Id = pack2.pack_id ?? pack2.id;
const open2 = await api(page, 'POST', `/api/v1/packs/${pack2Id}/open`);
const settle2 = await api(page, 'POST', `/api/v1/packs/${pack2Id}/settle`);
console.log('A 第二幕开包:', pack2Id, open2.status, settle2.status);
await page.goto(`${BASE}/play/map`, { waitUntil: 'domcontentloaded' });
await page.waitForTimeout(1600);
await page.goto(`${BASE}/play/packs`, { waitUntil: 'domcontentloaded' });
await page.waitForTimeout(1600);
const dec = await api(page, 'POST', '/api/v1/collection/card-n-01/decompose', { count: 1, currency: 'dust' });
console.log('A 分解 card-n-01:', dec.status);
await page.goto(`${BASE}/play/collection`, { waitUntil: 'domcontentloaded' });
await page.waitForTimeout(1600);
seedDust(A.username, 600);
const ex = await api(page, 'POST', '/api/v1/exchange', { pack_type: 'B', poi_id: 'poi-sanfang' });
console.log('A 兑换 B 包:', ex.status);
await page.goto(`${BASE}/play/exchange`, { waitUntil: 'domcontentloaded' });
await page.waitForTimeout(1800);

const story2 = await progress(page);
const act2Steps = ['s2-1', 's2-2', 's2-3'].filter((id) => (story2?.steps ?? []).includes(id));
const unlocks2 = story2?.unlocks ?? [];
console.log('A 第二幕步骤:', act2Steps, '解锁:', unlocks2);

// 商店门控：解锁后地图出现商店入口（同样用深链避开入口门禁）
await page.goto(`${BASE}/play/map?poi=poi-sanfang`, { waitUntil: 'domcontentloaded' });
await page.waitForTimeout(2200);
const shopAfter = await page.getByRole('link', { name: '商店', exact: true }).count();
console.log('A 第二幕地图商店入口:', shopAfter);

// 地图剧情入口：MapSheet 幕横幅（在 PlaceCard 上方）+ chrome「卷」按钮
const bannerCount = await page.getByText('STORY · 剧情').count();
const volCount = await page.getByRole('link', { name: '剧情', exact: true }).count();
const bannerBox = bannerCount
  ? await page.getByText('STORY · 剧情').locator('xpath=ancestor::a[1]').boundingBox()
  : null;
const placeBox = await page.locator('a[href^="/play/poi/"]').first().boundingBox();
const bannerAbove = Boolean(bannerBox && placeBox && bannerBox.y + bannerBox.height <= placeBox.y + 2);
console.log('A 幕横幅:', bannerCount, '「卷」按钮:', volCount, '横幅在卡片上方:', bannerAbove);

// 桌面宽度：DesktopNav 出现兑换入口，shop/exchange 直访不再被门禁拦
await page.setViewportSize({ width: 1440, height: 900 });
await page.waitForTimeout(900);
const exchangeLink = await page.locator('a[href="/play/exchange"]:visible').count();
const navMapAnchor = await page.locator('[data-story-anchor="nav.map"]').count();
await page.screenshot({ path: `${OUT}/story-act2-desktop-1440x900.png` });
await page.goto(`${BASE}/play/shop`, { waitUntil: 'domcontentloaded' });
await page.waitForTimeout(1400);
const shopGate = await page.locator('.story-gate-title').count();
await page.goto(`${BASE}/play/exchange`, { waitUntil: 'domcontentloaded' });
await page.waitForTimeout(1400);
const exchangeGate = await page.locator('.story-gate-title').count();
console.log('A 第二幕桌面兑换入口:', exchangeLink, '商店门禁:', shopGate, '兑换门禁:', exchangeGate);

// 横屏再验一次剧情页（保持 1440×900）
await page.goto(`${BASE}/play/story?act=act1`, { waitUntil: 'domcontentloaded' });
await page.waitForTimeout(1800);
await page.screenshot({ path: `${OUT}/story-act1-landscape.png` });
console.log('A 横屏剧情页已截图');

// 显式断言：自动入场、门禁、第二幕解锁与商店门控
const failsA = [];
if (!entered.startsWith('/play/story?act=act1')) failsA.push(`自动入场异常: ${entered}`);
if (navText.includes('对战') || navText.includes('养成')) failsA.push(`第一幕导航不应出现对战/养成: ${navText}`);
if (!/尚未解锁/.test(gateText)) failsA.push(`对战门禁未生效: ${gateText}`);
if (shopBefore !== 0) failsA.push(`第一幕商店入口应隐藏: ${shopBefore}`);
if (act2Steps.length !== 3) failsA.push(`第二幕步骤未完成: ${act2Steps}`);
if (!unlocks2.includes('shop') || !unlocks2.includes('exchange')) failsA.push(`第二幕未解锁 shop/exchange: ${unlocks2}`);
if (shopAfter < 1) failsA.push(`解锁后地图无商店入口: ${shopAfter}`);
if (bannerCount < 1) failsA.push('地图无幕横幅');
if (volCount < 1) failsA.push('地图无「卷」按钮');
if (!bannerAbove) failsA.push('幕横幅不在 PlaceCard 上方');
if (exchangeLink < 1) failsA.push('桌面导航无兑换入口');
if (navMapAnchor < 1) failsA.push('导航缺 data-story-anchor');
if (shopGate !== 0 || exchangeGate !== 0) failsA.push(`shop/exchange 直访被门禁拦: ${shopGate}/${exchangeGate}`);
if (failsA.length) throw new Error(failsA.join('；'));
console.log('A 断言全过');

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

const failsB = [];
if (mapPath !== '/play/map') failsB.push(`跳过后未落地图: ${mapPath}`);
if (!navB.includes('对战') || !navB.includes('养成')) failsB.push(`跳过路径未全解锁: ${navB}`);
if (failsB.length) throw new Error(failsB.join('；'));
console.log('B 断言全过');

// ---------- 账号 C：1440×900 首次打开自动入场截图 ----------
const ctxC = await browser.newContext({
  viewport: { width: 1440, height: 900 },
  isMobile: false,
  hasTouch: false,
  locale: 'zh-CN',
});
const C = await register(ctxC);
await C.page.waitForTimeout(1800);
const enteredC = new URL(C.page.url()).pathname + new URL(C.page.url()).search;
await C.page.screenshot({ path: `${OUT}/story-auto-entry-1440x900.png` });
console.log('C 桌面自动入场:', enteredC);
await ctxC.close();
if (!enteredC.startsWith('/play/story?act=act1')) throw new Error(`1440×900 自动入场异常: ${enteredC}`);

await browser.close();
console.log('PASS: 剧情端到端全链路（含第二幕 shop/exchange、1440×900 截图）');
