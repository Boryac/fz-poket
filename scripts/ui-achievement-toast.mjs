// A3 验证：成就解锁 toast 只在首次获取后弹一次。
// 场景：每次进入 /play/growth 都会重建菜总 iframe、重新 hydration 服务端成就列表。
// 修复前：空档基线 → 全量成就都被判为新解锁 → 每次进入都弹。
// 修复后：localStorage 公告标记记录已弹过的成就 → 仅首次弹，重进不再弹。
import { chromium } from '@playwright/test';
import { acceptPrivacy } from './lib/session.mjs';

const BASE = process.env.STORY_BASE ?? 'http://127.0.0.1:8080';
const USER = process.env.CZ_USER;
const PASS = process.env.CZ_PASS;

if (!USER || !PASS) {
  console.error('需要 CZ_USER 和 CZ_PASS 环境变量');
  process.exit(2);
}

const browser = await chromium.launch();
const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, locale: 'zh-CN' });
const page = await ctx.newPage();
await acceptPrivacy(ctx);

await page.goto(`${BASE}/play/settings`, { waitUntil: 'domcontentloaded' });
await page.waitForTimeout(900);
await page.getByRole('link', { name: /登录/ }).first().click();
await page.waitForTimeout(400);
await page.getByPlaceholder('3–32 个字符').fill(USER);
await page.getByPlaceholder('至少 8 位').fill(PASS);
await page.locator('button[type="submit"]').click();
await page.waitForTimeout(2400);
console.log('登录完成');

/** 在菜总 iframe 内轮询成就 toast（文案含「解锁成就」）。 */
async function pollAchToast(seconds) {
  const deadline = Date.now() + seconds * 1000;
  while (Date.now() < deadline) {
    const frame = page.frames().find((f) => f.url().includes('/caizong/'));
    if (frame) {
      const text = await frame.locator('.toast').first().innerText().catch(() => '');
      if (/解锁成就/.test(text)) return text;
    }
    await page.waitForTimeout(300);
  }
  return '';
}

// 第 1 次进入成长页：应弹一次（此前未公告过任何成就）。
await page.goto(`${BASE}/play/growth`, { waitUntil: 'domcontentloaded' });
const first = await pollAchToast(6);
console.log('第1次进入成长页:', first ? `弹了 → ${first}` : '未弹');
if (!first) {
  console.error('FAIL: 首次进入应弹出成就 toast');
  await browser.close();
  process.exit(1);
}
await page.waitForTimeout(2600); // 等 toast 自动消失

// 第 2 次进入（离开再回来，iframe 重建、重新 hydration）：不应再弹。
await page.goto(`${BASE}/play/map`, { waitUntil: 'domcontentloaded' });
await page.waitForTimeout(1200);
await page.goto(`${BASE}/play/growth`, { waitUntil: 'domcontentloaded' });
const second = await pollAchToast(6);
console.log('第2次进入成长页:', second ? `又弹了 → ${second}` : '未弹（正确）');

// 第 3 次进入：仍不应弹。
await page.goto(`${BASE}/play/map`, { waitUntil: 'domcontentloaded' });
await page.waitForTimeout(800);
await page.goto(`${BASE}/play/growth`, { waitUntil: 'domcontentloaded' });
const third = await pollAchToast(6);
console.log('第3次进入成长页:', third ? `又弹了 → ${third}` : '未弹（正确）');

await browser.close();
if (second || third) {
  console.error('FAIL: 重进后成就 toast 重复弹出');
  process.exit(1);
}
console.log('PASS: 成就 toast 仅首次弹出，重进不再弹');
