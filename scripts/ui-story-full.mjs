import { randomBytes } from 'node:crypto';
// 剧情模式五幕全流程 E2E：验证每一步都能确定性完成、幕与幕之间不卡教程。
// act1 走完整开包 UI；act2 起用确定性动作（API 开包/分解/兑换）+ 路由到达推进，
// 对战步真实入队（battle_queued）。最后用 bootstrap 断言全部必做步骤完成、六项解锁全开，
// 并核对每幕通关奖励三个卡包（五幕共 15 个）且重复提交最后一步不增发。
import { chromium } from '@playwright/test';
import { DatabaseSync } from 'node:sqlite';
import { tearPack } from './lib/seed-pack.mjs';
import { acceptPrivacy } from './lib/session.mjs';

const BASE = process.env.STORY_BASE ?? 'http://127.0.0.1:8080';
const OUT = process.env.CINEMA_OUT ?? '.integration-logs/ui';
const DB_PATH = process.env.FZ_DB ?? 'data/fz.db';
const PASSWORD = randomBytes(16).toString('hex');
const USERNAME = `sf${Date.now().toString().slice(-7)}`;

const REQUIRED_STEPS = [
  's1-1', 's1-2', 's1-3',
  's2-1', 's2-2', 's2-3',
  's3-1', 's3-3',
  's4-1', 's4-2', 's4-3',
  's5-1', 's5-2',
];

const browser = await chromium.launch({channel:process.env.PW_CHANNEL});
const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, locale: 'zh-CN', reducedMotion:'reduce' });
await acceptPrivacy(ctx);
const page = await ctx.newPage();

/** 在同源页面上下文里调 API（自带会话 cookie 与 CSRF）。 */
async function api(method, path, body) {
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

async function progress() {
  const boot = await api('GET', '/api/v1/bootstrap');
  return boot.data?.story ?? null;
}

async function arrive(route, wait = 1700) {
  await page.goto(`${BASE}${route}`, { waitUntil: 'domcontentloaded' });
  await page.waitForTimeout(wait);
}

/** 进幕 → 跳过本幕 → 落到本幕第一个任务页。 */
async function skipAct(actId) {
  await page.goto(`${BASE}/play/story?act=${actId}`, { waitUntil: 'domcontentloaded' });
  if (actId === 'act1') await page.locator('.cine-light').click();
  await page.locator('.story-text').waitFor();
  if (new URL(page.url()).searchParams.get('act') !== actId) throw new Error('目标章节未解锁 '+actId);
  await page.waitForTimeout(750);
  await page.getByRole('button', { name: '跳过本幕' }).click({ timeout: 8000 });
  await page.waitForTimeout(350);
  await page.getByRole('button', { name: '跳过', exact: true }).click({ timeout: 8000 });
  await page.locator('.story-handoff .story-btn.primary').click();
  await page.waitForTimeout(1600);
  console.log(`  ${actId} 跳过后路由:`, new URL(page.url()).pathname);
}

/** 打开并结算第一个可开的包（完整 UI：撕包 → 全翻 → 查看结算 → 确认入库）。 */
async function openFirstPackUI() {
  let href = null;
  for (let i = 0; i < 4 && !href; i += 1) {
    await page.goto(`${BASE}/play/packs`, { waitUntil: 'domcontentloaded' });
    await page.waitForTimeout(1800 + i * 800);
    const link = page.locator('[data-story-anchor="open.pack"]').first();
    href = await link.getAttribute('href', { timeout: 6000 }).catch(() => null);
    if (!href) {
      const text = await page.locator('body').innerText().catch(() => '');
      console.log(`  第 ${i + 1} 次未找到开包链接，页面片段: ${text.replace(/\s+/g, ' ').slice(0, 120)}`);
    }
  }
  if (!href) throw new Error('没有可开的卡包');
  await page.goto(`${BASE}${href}`, { waitUntil: 'domcontentloaded' });
  await page.waitForSelector('.pack-wrap', { timeout: 20000 });
  await tearPack(page);
  await page.waitForTimeout(1800);
  const flipAll = page.getByRole('button', { name: /一键全部翻开/ }).first();
  if (await flipAll.count()) {
    await flipAll.click({ timeout: 8000 }).catch(() => {});
    await page.waitForTimeout(1600);
  }
  const viewSettle = page.getByRole('link', { name: /查看结算/ }).first();
  if (await viewSettle.count()) {
    await viewSettle.click({ timeout: 8000 }).catch(() => {});
    await page.waitForTimeout(1600);
  }
  const settle = page.getByRole('button', { name: /确认入库|已入库/ }).first();
  if (await settle.count()) {
    await settle.click({ timeout: 8000 }).catch(() => {});
    await page.waitForTimeout(1800);
  }
}

/** 服务端直接开包+结算（确定性动作，用于 act2 及以后）。 */
async function openSettleViaAPI() {
  const boot = await api('GET', '/api/v1/bootstrap');
  const list = boot.data?.packs ?? [];
  const pack = list.find((p) => p.status === 'unopened' || p.status === 'granted');
  if (!pack) throw new Error(`没有未开包: ${JSON.stringify(list.map((p) => p.status)).slice(0, 200)}`);
  const id = pack.pack_id ?? pack.id;
  const opened = await api('POST', `/api/v1/packs/${id}/open`);
  const settled = await api('POST', `/api/v1/packs/${id}/settle`);
  console.log(`  API 开包 ${id}: open=${opened.status} settle=${settled.status}`);
}

function seedDust(amount) {
  const db = new DatabaseSync(DB_PATH);
  const row = db.prepare('SELECT player_id FROM accounts WHERE username = ?').get(USERNAME);
  if (!row) throw new Error('账号不存在');
  db.prepare(
    `INSERT INTO dust (player_id, poi_id, amount) VALUES (?, 'poi-sanfang', ?)
     ON CONFLICT(player_id, poi_id) DO UPDATE SET amount = amount + ?`,
  ).run(row.player_id, amount, amount);
  db.close();
  console.log(`  已为 ${USERNAME} 补充 ${amount} 尘`);
}

function assertStepVisible(story, stepId, label) {
  const ok = story?.steps?.includes(stepId);
  console.log(`  ${label || stepId}: ${ok ? '✓' : '✗ 未完成'}`);
  return ok;
}

// ---------- 注册（自动入场 act1） ----------
await page.goto(`${BASE}/play/settings`, { waitUntil: 'domcontentloaded' });
await page.waitForTimeout(900);
await page.getByRole('link', { name: /登录/ }).first().click();
await page.waitForTimeout(400);
await page.getByRole('button', { name: '注册', exact: true }).click();
await page.getByPlaceholder('3–32 个字符').fill(USERNAME);
await page.getByPlaceholder('至少 8 位').fill(PASSWORD);
await page.getByPlaceholder('再次输入密码').fill(PASSWORD);
await page.getByRole('button', { name: /注册并绑定当前进度/ }).click();
await page.waitForTimeout(2600);
console.log('注册账号:', USERNAME);

// ---------- 第一幕：完整 UI ----------
console.log('[act1]');
await skipAct('act1');
await openFirstPackUI();
await arrive('/play/collection');
await arrive('/play/map?from=story');
let story = await progress();
const a1 = ['s1-1', 's1-2', 's1-3'].map((id) => assertStepVisible(story, id));
await page.screenshot({ path: `${OUT}/full-act1.png` });

// ---------- 第二幕：开包 / 分解 / 兑换 ----------
console.log('[act2]');
await skipAct('act2');
// 入场奖励包：API 开+结算（同一份服务端流程，信号由到达重试收尾）
await openSettleViaAPI();
await arrive('/play/map?from=story');
await arrive('/play/packs'); // s2-1 到达推进
// 分解一张重复卡：act1 + act2 两包都含 card-n-01
const dec = await api('POST', '/api/v1/collection/card-n-01/decompose', { count: 1, currency: 'dust' });
console.log('  分解 card-n-01:', dec.status);
await arrive('/play/collection'); // s2-2 到达推进
seedDust(600);
const ex = await api('POST', '/api/v1/exchange', { pack_type: 'B', poi_id: 'poi-sanfang' });
console.log('  兑换 B 包:', ex.status);
await arrive('/play/exchange'); // s2-3 到达推进
story = await progress();
const a2 = ['s2-1', 's2-2', 's2-3'].map((id) => assertStepVisible(story, id));
await page.screenshot({ path: `${OUT}/full-act2.png` });

// ---------- 第三幕：两个到达即完成 ----------
console.log('[act3]');
await skipAct('act3');
await arrive('/play/map?from=story'); // s3-1
await skipAct('act3'); // s3-3（s3-2 可选，不阻塞）
story = await progress();
const a3 = ['s3-1', 's3-3'].map((id) => assertStepVisible(story, id));

// ---------- 第四幕：清点 / 对战入队 / 收胜负 ----------
console.log('[act4]');
await skipAct('act4');
await arrive('/play/collection'); // s4-1：入场奖励已发 6 张卡
await arrive('/play/battle', 2800); // s4-2：真实入队
{
  await page.getByRole('tab', { name: /3 赌注/ }).click();
  await page.getByRole('group', { name: '赌注稀有度' }).getByRole('button', { name: 'SR', exact: true }).click();
  await page.locator('.battle-card-tile').first().click();
  await page.getByRole('button', { name: '确认并开始匹配' }).click({ timeout: 6000 });
  await page.locator('.battle-queue').waitFor({ timeout: 8000 });
  console.log('  入队状态: 已入队');
  await page.screenshot({ path: `${OUT}/full-act4-battle.png` });
  await page.getByRole('button', { name: '取消匹配' }).click();
  await page.locator('.battle-queue').waitFor({ state: 'hidden', timeout: 6000 });
}
await arrive('/play/collection'); // s4-3
story = await progress();
const a4 = ['s4-1', 's4-2', 's4-3'].map((id) => assertStepVisible(story, id));

// ---------- 第五幕：养成 / 落定 ----------
console.log('[act5]');
await skipAct('act5');
await arrive('/play/growth', 2200); // s5-1
await skipAct('act5'); // s5-2
story = await progress();
const a5 = ['s5-1', 's5-2'].map((id) => assertStepVisible(story, id));

// ---------- 终局断言 ----------
console.log('[final]');
console.log('  解锁:', JSON.stringify(story?.unlocks ?? []));
const missing = REQUIRED_STEPS.filter((id) => !story?.steps?.includes(id));
const allOk = [a1, a2, a3, a4, a5].flat().every(Boolean) && missing.length === 0;
console.log(`  必做步骤 ${REQUIRED_STEPS.length} 个，完成 ${REQUIRED_STEPS.length - missing.length} 个`);
if (missing.length) console.log('  未完成:', missing.join(', '));
const unlocksOk = ['open', 'collection', 'shop', 'exchange', 'battle', 'growth'].every((k) => story?.unlocks?.includes(k));
console.log('  六项解锁:', unlocksOk ? '全开' : '缺失');

// ---------- 幕通关奖励：每幕三包、重复提交不增发 ----------
const db = new DatabaseSync(DB_PATH);
const row = db.prepare('SELECT player_id FROM accounts WHERE username = ?').get(USERNAME);
const completionPackCount = () =>
  db
    .prepare(
      `SELECT COUNT(1) AS n FROM packs
       WHERE player_id = ? AND idempotency_key LIKE 'story:%:act%-complete-pack-%'`,
    )
    .get(row.player_id).n;
const packsBefore = completionPackCount();
const again = await api('POST', '/api/v1/story/steps/s5-2/complete');
const packsAfter = completionPackCount();
db.close();
console.log(`  通关奖励包: ${packsBefore} 个（重复提交后 ${packsAfter} 个），重复返回: already=${again.data?.already} granted=${JSON.stringify(again.data?.granted ?? [])}`);
const rewardsOk = packsBefore === 15 && packsAfter === 15 && again.data?.already === true && (again.data?.granted ?? []).length === 0;

await page.screenshot({ path: `${OUT}/full-final.png` });

await browser.close();
if (!allOk || !unlocksOk || !rewardsOk) {
  console.error('FAIL: 五幕流程存在未完成步骤或通关奖励异常');
  process.exit(1);
}
console.log('PASS: 五幕全流程无硬限制，必做步骤全完成，每幕三个通关卡包且不重复发放');