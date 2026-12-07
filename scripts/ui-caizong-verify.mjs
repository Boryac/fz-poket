// 菜总出行 + 剧情模式几何验证：
// 1) 多屏幕比例下测量明信片墙相框与 UI 元素是否重叠；
// 2) 室内场景确认院子道具层不再渲染；
// 3) 剧情页确认背景可加载、立绘与对白框不重叠。
// 用法：先注册账号并让菜总首次 boot 落档，再执行 `python 补丁`（见 README 步骤），然后 node 本脚本。
import { chromium } from '@playwright/test';
import { acceptPrivacy } from './lib/session.mjs';

const BASE = process.env.STORY_BASE ?? 'http://127.0.0.1:8080';
const USER = process.env.CZ_USER;
const PASS = process.env.CZ_PASS ?? 'fzpoket2026';
const OUT = '.integration-logs/ui';

if (!USER) {
  console.error('需要 CZ_USER 环境变量（注册的账号名）');
  process.exit(2);
}

const browser = await chromium.launch();
const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, locale: 'zh-CN' });
const page = await ctx.newPage();
await acceptPrivacy(ctx);

// ---------- 登录 ----------
await page.goto(`${BASE}/play/settings`, { waitUntil: 'domcontentloaded' });
await page.waitForTimeout(900);
await page.getByRole('link', { name: /登录/ }).first().click();
await page.waitForTimeout(400);
await page.getByPlaceholder('3–32 个字符').fill(USER);
await page.getByPlaceholder('至少 8 位').fill(PASS);
await page.locator('button[type="submit"]').click();
await page.waitForTimeout(2500);
console.log('登录完成, url:', page.url());

// ---------- 菜总院子：几何测量 ----------
const VIEWPORTS = [
  { w: 390, h: 844, name: 'portrait-9-16' },
  { w: 360, h: 640, name: 'short-portrait' },
  { w: 820, h: 1180, name: 'tablet-portrait' },
  { w: 1440, h: 900, name: 'landscape-16-9' },
  { w: 1920, h: 1080, name: 'desktop-16-9' },
  { w: 2560, h: 1080, name: 'ultrawide' },
];

async function czFrame(page) {
  for (const f of page.frames()) {
    if (f.url().includes('/caizong/')) return f;
  }
  return null;
}

async function measure(frame) {
  return frame.evaluate(() => {
    const box = (sel) => {
      const el = document.querySelector(sel);
      if (!el) return null;
      const r = el.getBoundingClientRect();
      return { x: r.x, y: r.y, w: r.width, h: r.height };
    };
    const frames = [...document.querySelectorAll('.cz-home-frame')].map((el, i) => {
      const r = el.getBoundingClientRect();
      return { i, x: r.x, y: r.y, w: r.width, h: r.height };
    });
    const ui = {
      topbar: box('.scene-topbar'),
      bottomNav: box('.bottom-nav'),
      dock: box('.scene-dock'),
      menu: box('.scene-menu'),
      cta: box('.scene-cta'),
      stage: box('.scene-frame'),
    };
    const overlap = (a, b) =>
      a && b && a.x < b.x + b.w && a.x + a.w > b.x && a.y < b.y + b.h && a.y + a.h > b.y;
    const hits = [];
    for (const fr of frames) {
      for (const [name, ub] of Object.entries(ui)) {
        if (name === 'stage') continue;
        if (overlap(fr, ub)) hits.push(`frame${fr.i}×${name}: [${fr.x.toFixed(0)},${fr.y.toFixed(0)} ${fr.w.toFixed(0)}×${fr.h.toFixed(0)}] vs [${ub.x.toFixed(0)},${ub.y.toFixed(0)} ${ub.w.toFixed(0)}×${ub.h.toFixed(0)}]`);
      }
    }
    return { frames, ui, hits, frameCount: frames.length };
  });
}

for (const vp of VIEWPORTS) {
  await page.setViewportSize({ width: vp.w, height: vp.h });
  await page.goto(`${BASE}/play/growth`, { waitUntil: 'domcontentloaded' });
  await page.waitForTimeout(3200);
  const frame = await czFrame(page);
  if (!frame) {
    console.log(`${vp.name}: 菜总 iframe 未加载`);
    continue;
  }
  await frame.waitForSelector('.scene-stage', { timeout: 10000 }).catch(() => {});
  const m = await measure(frame);
  console.log(`${vp.name}: 相框 ${m.frameCount} 个, 重叠 ${m.hits.length}`);
  for (const h of m.hits) console.log('   ✗', h);
  await page.screenshot({ path: `${OUT}/caizong-yard-${vp.name}.png` });
}

// ---------- 室内场景：院子道具不应渲染 ----------
await page.setViewportSize({ width: 390, height: 844 });
await page.goto(`${BASE}/play/growth`, { waitUntil: 'domcontentloaded' });
await page.waitForTimeout(3200);
{
  const frame = await czFrame(page);
  if (frame) {
    // yard 状态先确认道具层存在，再点门切室内（先关掉新手礼包等弹层）
    const closeBtn = frame.locator('button[aria-label="关闭"]').first();
    if (await closeBtn.count()) {
      await closeBtn.click({ timeout: 4000 }).catch(() => {});
      await page.waitForTimeout(600);
    }
    const sheetLeft = await frame.locator('.sheet-mask').count();
    if (sheetLeft > 0) {
      await frame.locator('.sheet-mask').first().click({ position: { x: 12, y: 12 }, timeout: 4000 }).catch(() => {});
      await page.waitForTimeout(600);
    }
    const yardFurniture = await frame.locator('.scene-furniture').count();
    const door = frame.getByRole('button', { name: /红门 · 进屋/ }).first();
    await door.click({ timeout: 8000 }).catch((e) => console.log('点门失败:', e.message));
    await page.waitForTimeout(1200);
    // 确认场景已切到室内（室内热点为「红门 · 出院子」）
    const switched = (await frame.getByRole('button', { name: /红门 · 出院子/ }).count()) > 0;
    const indoorFurniture = switched ? await frame.locator('.scene-furniture').count() : -1;
    const indoorForeground = switched ? await frame.locator('.scene-foreground').count() : -1;
    console.log(`室内场景: 已切换=${switched}, 道具层 yard=${yardFurniture} indoor=${indoorFurniture}, 前景层 indoor=${indoorForeground}`);
    await page.screenshot({ path: `${OUT}/caizong-indoor-portrait.png` });
    // 切回院子
    await frame.getByRole('button', { name: /红门 · 出院子/ }).first().click({ timeout: 8000 }).catch(() => {});
    await page.waitForTimeout(800);
  }
}

// ---------- 剧情页：背景加载 + 立绘不与对白框重叠 ----------
async function storyCheck(w, h, name) {
  await page.setViewportSize({ width: w, height: h });
  await page.goto(`${BASE}/play/story?act=act1`, { waitUntil: 'domcontentloaded' });
  await page.waitForTimeout(2200);
  // 推进对白直到出现立绘（act1 开头是旁白）
  for (let i = 0; i < 24; i += 1) {
    if (await page.locator('.story-char').count()) break;
    await page.locator('.story-box').click({ timeout: 4000 }).catch(() => {});
    await page.waitForTimeout(320);
  }
  await page.waitForTimeout(400);
  const info = await page.evaluate(() => {
    const bg = document.querySelector('.story-bg');
    const char = document.querySelector('.story-char');
    const box = document.querySelector('.story-box, .story-handoff');
    const nat = bg ? bg.naturalWidth : 0;
    const charBox = char ? char.getBoundingClientRect() : null;
    const boxRect = box ? box.getBoundingClientRect() : null;
    let overlap = 'n/a';
    if (charBox && boxRect) {
      overlap = charBox.y + charBox.height <= boxRect.y + 1 ? 'none' : 'OVERLAP';
    }
    return { bgNatural: nat, char: charBox ? { y: charBox.y, h: charBox.height } : null, box: boxRect ? { y: boxRect.y } : null, overlap };
  });
  console.log(`${name}: 背景 naturalWidth=${info.bgNatural}, 立绘/对白重叠=${info.overlap}`);
  await page.screenshot({ path: `${OUT}/story-${name}.png` });
}

await storyCheck(390, 844, 'portrait');
await storyCheck(1440, 900, 'landscape');

await browser.close();
console.log('done');
