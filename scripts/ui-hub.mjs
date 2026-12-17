// ui-hub.mjs — 「榕城灯箱 · 立体长卷」纵切片验收（独立 Chromium，需已起本地/预览服务）。
//
// 用法：
//   UI_BASE=http://127.0.0.1:8080 node scripts/ui-hub.mjs
//   PW_CHANNEL=chrome HUB_MOCK_DIVINATION=1 node scripts/ui-hub.mjs   # 无内置 Playwright 浏览器/本地 edge 较旧时
//
// 检查：
//   - /play/map 零 diorama 请求（非 3D 路由不加载 three/HubStageHost）
//   - /play/hub 4 种视口（1440×900 / 390×844 / 844×390 / 2560×1080）下热点全部在视口内、随相机投影
//   - 交互：聚焦卡片 / 藏卡浮层（不跳页）/ 圣杯模态（不跳页）/ 3 盏点灯持久化 / 锁定卷签 toast
//   - 保活：Hub → 开包页（冻结、Canvas 同一节点、hidden）→ 地图 → Hub（恢复，不重建 Context）
//   - reduced-motion → 纯 2D 兜底且不加载 diorama3d
// 截图输出到 .integration-logs/hub/，退出码非 0 表示有断言失败。

import { chromium } from '@playwright/test';
import { mkdirSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { acceptPrivacy, registerTestAccount, skipStoryViaApi } from './lib/session.mjs';

const BASE = process.env.UI_BASE ?? 'http://127.0.0.1:8080';
const OUT = resolve('.integration-logs/hub');
const MOCK_DIVINATION = process.env.HUB_MOCK_DIVINATION === '1';
mkdirSync(OUT, { recursive: true });

const privacySrc = readFileSync(resolve('web/src/game/privacy.ts'), 'utf8');
const PRIVACY_KEY = privacySrc.match(/STORAGE_KEY = '([^']+)'/)?.[1] ?? 'fz-privacy-consent';
const PRIVACY_VERSION = '2026-12-07';

async function launchBrowser() {
  const args = ['--enable-unsafe-swiftshader', '--ignore-gpu-blocklist', '--autoplay-policy=no-user-gesture-required'];
  const channel = process.env.PW_CHANNEL;
  if (channel) return chromium.launch({ channel, args });
  try {
    return await chromium.launch({ args });
  } catch {
    return chromium.launch({ channel: 'chrome', args });
  }
}

const browser = await launchBrowser();
const results = [];
const failures = [];

function assert(condition, message, label) {
  if (!condition) {
    failures.push(`[${label}] ${message}`);
    console.log(`  ✗ ${message}`);
  }
  return condition;
}

async function makeContext(viewport, mobile, opts = {}) {
  const ctx = await browser.newContext({
    viewport,
    deviceScaleFactor: opts.dpr ?? 1,
    isMobile: mobile,
    hasTouch: mobile,
    locale: 'zh-CN',
    reducedMotion: opts.reducedMotion ?? 'no-preference',
  });
  // 兼容两种隐私标记写法：正式 key + 记录 JSON；同时写入旧 key 以兼容旧测试夹具。
  await ctx.addInitScript(
    ({ key, legacyKey, value }) => {
      try {
        const record = JSON.stringify({ version: value, acceptedAt: new Date().toISOString() });
        window.localStorage.setItem(key, record);
        window.localStorage.setItem(legacyKey, record);
      } catch {
        /* ignore */
      }
    },
    { key: PRIVACY_KEY, legacyKey: 'fz-privacy-consent', value: PRIVACY_VERSION },
  );
  if (opts.disableWebGL) {
    await ctx.addInitScript(() => {
      const original = HTMLCanvasElement.prototype.getContext;
      HTMLCanvasElement.prototype.getContext = function (kind, ...args) {
        return kind.includes('webgl') ? null : original.call(this, kind, ...args);
      };
    });
  }
  return ctx;
}

async function attachRoutes(page) {
  await page.route('**/tiles/**', (route) => route.fulfill({ status: 204, body: '' }));
  if (MOCK_DIVINATION) {
    await page.route('**/api/v1/divination/status', (route) =>
      route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          status: {
            today: '2026-12-17',
            threw_today: false,
            streak_days: 0,
            pack_boost_active: false,
            battle_boost_active: false,
            easter_egg_triggered_today: false,
          },
          history: [],
        }),
      }),
    );
  }
}

async function measurePins(page) {
  return page.evaluate(() => {
    const pins = [...document.querySelectorAll('[data-pin]')].map((el) => {
      const r = el.getBoundingClientRect();
      return {
        id: el.getAttribute('data-pin'),
        x: Math.round(r.x + r.width / 2),
        y: Math.round(r.y + r.height / 2),
        w: Math.round(r.width),
        transform: el.style.transform,
      };
    });
    const canvas = document.querySelector('canvas');
    return {
      pins,
      rootClass: document.querySelector('.hub-root')?.className ?? '',
      canvas: Boolean(canvas),
      canvasSize: canvas ? { w: canvas.width, h: canvas.height } : null,
      posterVisible: Boolean(document.querySelector('.hub-poster.is-visible')),
      fallback: Boolean(document.querySelector('.hub-experience.is-2d')),
      scrollTabs: document.querySelectorAll('.hub-scroll-tab').length,
    };
  });
}

async function runViewport(label, viewport, mobile, opts = {}) {
  const ctx = await makeContext(viewport, mobile, opts);
  await acceptPrivacy(ctx, PRIVACY_VERSION);
  await registerTestAccount(ctx.request, BASE);
  await skipStoryViaApi(ctx.request, BASE);

  // 1) 非 3D 路由零加载
  const mapPage = await ctx.newPage();
  await attachRoutes(mapPage);
  const mapRequests = [];
  mapPage.on('request', (req) => mapRequests.push(req.url()));
  await mapPage.goto(`${BASE}/play/map`, { waitUntil: 'domcontentloaded' });
  await mapPage.waitForTimeout(800);
  const mapLoadedDiorama = mapRequests.some((u) => /diorama3d|HubStageHost|postfx/.test(u));
  const mapCanvas = await mapPage.locator('canvas').count();
  await mapPage.close();

  // 2) 全新页面直达 Hub
  const page = await ctx.newPage();
  await attachRoutes(page);
  const errors = [];
  page.on('console', (msg) => {
    if (msg.type() === 'error') errors.push(`console: ${msg.text()}`);
  });
  page.on('pageerror', (err) => errors.push(`pageerror: ${err.message}`));
  page.on('response', (res) => {
    if (res.status() >= 400) errors.push(`http ${res.status()}: ${res.url()}`);
  });
  const requests = [];
  page.on('request', (req) => requests.push(req.url()));

  const t0 = Date.now();
  await page.goto(`${BASE}/play/hub`, { waitUntil: 'domcontentloaded' });
  await page.waitForSelector('.hub-root.is-active', { timeout: 30000 });
  const readyAt = Date.now() - t0;
  const expectFallback = opts.disableWebGL || opts.reducedMotion === 'reduce';
  if (!expectFallback) {
    await page.waitForFunction(() => !document.querySelector('.hub-poster.is-visible'), null, { timeout: 30000 }).catch(() => {});
  }
  await page.waitForTimeout(opts.wait ?? 1400);
  const info = await measurePins(page);
  await page.screenshot({ path: `${OUT}/${label}.png` });

  const dioramaRequests = [...new Set(requests.filter((u) => /diorama3d|postfx|HubStageHost/.test(u)).map((u) => u.split('/').pop()))];
  const perf = await page.evaluate(() => {
    const nav = performance.getEntriesByType('navigation')[0];
    const fcp = performance.getEntriesByName('first-contentful-paint')[0];
    return {
      domContentLoaded: nav ? Math.round(nav.domContentLoadedEventEnd) : null,
      load: nav ? Math.round(nav.loadEventEnd) : null,
      fcp: fcp ? Math.round(fcp.startTime) : null,
      hubResources: performance
        .getEntriesByType('resource')
        .filter((r) => /diorama3d|postfx|HubStageHost|assets\/hub\//.test(r.name))
        .map((r) => ({ name: r.name.split('/').pop(), transfer: Math.round(r.transferSize || 0) })),
    };
  });

  const pinsInView = info.pins.every(
    (p) => p.x > 8 && p.x < viewport.width - 8 && p.y > 8 && p.y < viewport.height - 8,
  );
  console.log(`\n=== ${label} (${viewport.width}x${viewport.height}) ===`);
  console.log('  hub ready ms:', readyAt, '| map zero-load:', !mapLoadedDiorama && mapCanvas === 0);
  console.log('  root:', info.rootClass, '| canvas:', info.canvas, info.canvasSize, '| poster:', info.posterVisible, '| fallback:', info.fallback);
  console.log('  chunks:', dioramaRequests.join(', ') || '(none)');
  for (const p of info.pins) console.log(`    ${p.id.padEnd(10)} (${p.x},${p.y}) w=${p.w} ${p.transform ? 'projected' : 'css'}`);
  console.log('  perf:', JSON.stringify(perf));
  if (errors.length) console.log('  errors:', errors.slice(0, 6));

  assert(!mapLoadedDiorama && mapCanvas === 0, '非 3D 路由加载了 diorama/HubStageHost', label);
  assert(info.pins.length === 6 && pinsInView, '存在出视口的热点', label);
  assert(info.scrollTabs === 5, '五幕卷签数量不为 5', label);
  assert(errors.length === 0, `存在页面错误：${errors.slice(0, 2).join(' | ')}`, label);
  if (expectFallback) {
    assert(info.fallback && !info.canvas, '未降级为 2D', label);
    assert(!dioramaRequests.some((n) => /diorama3d/.test(n)), '2D 仍加载了 diorama3d', label);
  } else {
    assert(info.canvas && !info.fallback, '正常路径未挂载 3D 舞台', label);
    assert(dioramaRequests.some((n) => /diorama3d/.test(n)), '未加载 diorama3d chunk', label);
    assert(info.pins.every((p) => p.transform), '存在未投影（无 transform）的热点', label);
  }

  results.push({ label, readyAt, mapZeroLoad: !mapLoadedDiorama && mapCanvas === 0, pinsInView, errors: errors.length });

  if (opts.interact) await opts.interact(page, ctx, label);
  await ctx.close();
}

async function closeModalIfOpen(page) {
  const close = page.locator('.divin-circle-btn[aria-label="关闭"]:visible').first();
  if (await close.count()) {
    await close.click({ force: true }).catch(() => {});
    await page.waitForTimeout(500);
  }
}

await runViewport('act1-landscape-1440x900', { width: 1440, height: 900 }, false, {
  wait: 2400,
  interact: async (page, _ctx, label) => {
    await page.evaluate(() => {
      const c = document.querySelector('canvas');
      window.hubContext = c?.getContext('webgl2');
    });

    // 聚焦卡片
    await page.click('[data-pin="packs"]');
    await page.waitForTimeout(800);
    await page.screenshot({ path: `${OUT}/act1-landscape-focus-packs.png` });
    const card = await page.evaluate(() => ({
      title: document.querySelector('.hub-card-title')?.textContent,
      btn: document.querySelector('.hub-card-actions .hub-btn.primary')?.textContent,
    }));
    console.log('  focus card:', JSON.stringify(card));
    assert(Boolean(card.title && card.btn), '热点聚焦卡片未出现', label);
    await page.keyboard.press('Escape');
    await page.waitForTimeout(350);

    // 藏卡浮层（不跳页）
    await page.click('[data-pin="collection"]');
    await page.waitForTimeout(700);
    await page.click('.hub-card-actions .hub-btn.primary');
    await page.waitForTimeout(500);
    await page.screenshot({ path: `${OUT}/act1-landscape-collection-sheet.png` });
    const sheet = await page.evaluate(() => ({
      open: Boolean(document.querySelector('.hub-sheet')),
      progress: document.querySelector('.hub-sheet-progress-text')?.textContent,
      path: location.pathname,
    }));
    console.log('  collection sheet:', JSON.stringify(sheet));
    assert(sheet.open && sheet.path === '/play/hub', '藏卡浮层未在灯箱内打开', label);
    await page.keyboard.press('Escape');
    await page.waitForTimeout(350);

    // 圣杯模态（不跳页）
    await page.click('[data-pin="divination"]');
    await page.waitForTimeout(700);
    await page.click('.hub-card-actions .hub-btn.primary');
    await page.waitForTimeout(1400);
    await page.screenshot({ path: `${OUT}/act1-landscape-divination-modal.png` });
    const div = await page.evaluate(() => ({
      modal: Boolean(document.querySelector('[class*="divin"]')),
      path: location.pathname,
    }));
    console.log('  divination modal:', JSON.stringify(div));
    assert(div.modal && div.path === '/play/hub', '圣杯模态未在灯箱内打开', label);
    await closeModalIfOpen(page);

    // 点灯（3 盏）+ 持久化
    for (const id of ['lantern-1', 'lantern-2', 'lantern-3']) {
      await page.click(`[data-pin="${id}"]`, { force: true });
      await page.waitForTimeout(220);
    }
    const lanterns = await page.evaluate(() => ({
      stored: localStorage.getItem('fz_hub_lanterns'),
      chip: [...document.querySelectorAll('.hub-chip')].map((el) => el.textContent),
    }));
    console.log('  lanterns:', JSON.stringify(lanterns));
    assert(lanterns.stored?.includes('lantern-3') && lanterns.chip?.[0]?.includes('3/3'), '点灯未持久化或计数未更新', label);
    await page.screenshot({ path: `${OUT}/act1-landscape-lanterns-lit.png` });

    // 锁定卷签 toast
    await page.click('.hub-scroll-tab:nth-child(2)');
    await page.waitForTimeout(220);
    const toast = await page.evaluate(() => document.querySelector('.hub-toast')?.textContent ?? '');
    console.log('  locked tab toast:', toast);
    assert(toast.includes('制作中'), '锁定卷签缺少提示', label);

    // 保活：SPA 导航去开包页 → 地图 → 返回 Hub
    await page.click('[data-pin="packs"]', { force: true });
    await page.waitForTimeout(600);
    await page.click('.hub-card-actions .hub-btn.primary');
    await page.waitForTimeout(1300);
    const afterNav = await page.evaluate(() => ({
      path: location.pathname,
      rootClass: document.querySelector('.hub-root')?.className ?? '',
      canvasSame: Boolean(window.hubContext && !window.hubContext.isContextLost() &&
        document.querySelector('canvas')?.getContext('webgl2') === window.hubContext),
      canvasCount: document.querySelectorAll('canvas').length,
      visibility: getComputedStyle(document.querySelector('.hub-root')).visibility,
    }));
    console.log('  after nav to packs:', JSON.stringify(afterNav));
    await page.screenshot({ path: `${OUT}/keepalive-packs-paused.png` });
    assert(afterNav.path === '/play/packs' && afterNav.rootClass.includes('is-paused') && afterNav.canvasSame, '离开 Hub 时未正确冻结保活', label);
    await closeModalIfOpen(page);

    await page.locator('a[href="/play/map"]:visible, button:has-text("地图"):visible').first().click();
    await page.waitForTimeout(800);
    await page.locator('a[href="/play/hub"]:visible').first().click();
    await page.waitForTimeout(1100);
    const afterBack = await page.evaluate(() => ({
      path: location.pathname,
      rootClass: document.querySelector('.hub-root')?.className ?? '',
      canvasSame: Boolean(window.hubContext && !window.hubContext.isContextLost() &&
        document.querySelector('canvas')?.getContext('webgl2') === window.hubContext),
      canvasCount: document.querySelectorAll('canvas').length,
    }));
    console.log('  after back to hub (SPA):', JSON.stringify(afterBack));
    assert(afterBack.path === '/play/hub' && afterBack.rootClass.includes('is-active') && afterBack.canvasSame && afterBack.canvasCount === 1, '返回 Hub 未复用同一 WebGL Context', label);
    await page.waitForTimeout(500);
    await page.screenshot({ path: `${OUT}/act1-landscape-after-keepalive.png` });
  },
});

await runViewport('act1-portrait-390x844', { width: 390, height: 844 }, true, {
  dpr: 2,
  wait: 1600,
  interact: async (page, _ctx, label) => {
    await page.click('[data-pin="packs"]');
    await page.waitForTimeout(800);
    await page.screenshot({ path: `${OUT}/act1-portrait-focus-packs.png` });
    const card = await page.evaluate(() => document.querySelector('.hub-card-title')?.textContent ?? '');
    assert(Boolean(card), '移动端聚焦卡片未出现', label);
    await page.click('[data-pin="collection"]', { force: true });
    await page.waitForTimeout(600);
    await page.screenshot({ path: `${OUT}/act1-portrait-focus-collection.png` });
    await page.keyboard.press('Escape');
    await page.waitForTimeout(250);
    await page.click('[data-pin="lantern-1"]', { force: true });
    await page.waitForTimeout(250);
    const lantern = await page.evaluate(() => localStorage.getItem('fz_hub_lanterns') ?? '');
    console.log('  mobile lantern:', lantern);
    assert(lantern.includes('lantern-1'), '移动端点灯未生效', label);
    await page.click('[data-pin="packs"]', { force: true });
    await page.waitForTimeout(600);
    await page.click('.hub-card-actions .hub-btn.primary');
    await page.waitForTimeout(900);
    const path = await page.evaluate(() => location.pathname);
    console.log('  mobile packs navigate ->', path);
    assert(path === '/play/packs', '移动端主按钮未跳转开包页', label);
  },
});

await runViewport('act1-landscape-844x390', { width: 844, height: 390 }, true, { wait: 1600 });
await runViewport('act1-landscape-2560x1080', { width: 2560, height: 1080 }, false, { wait: 1600 });

await runViewport('act1-webgl-disabled-2d', { width: 1440, height: 900 }, false, {
  disableWebGL: true,
  interact: async (page) => {
    await page.click('[data-pin="collection"]');
    await page.waitForSelector('.hub-card-title', { timeout: 3000 });
  },
});

// 降级：reduced-motion → 2D 静态且不加载 diorama3d
await runViewport('act1-reduced-motion-2d', { width: 390, height: 844 }, true, {
  reducedMotion: 'reduce',
  wait: 1000,
  interact: async (page, _ctx, label) => {
    await page.click('[data-pin="packs"]');
    await page.waitForTimeout(450);
    const state = await page.evaluate(() => ({
      card: document.querySelector('.hub-card-title')?.textContent ?? '',
      canvas: document.querySelectorAll('canvas').length,
      poster: Boolean(document.querySelector('.hub-poster.is-visible')),
    }));
    console.log('  reduced-motion state:', JSON.stringify(state));
    assert(state.card.length > 0 && state.canvas === 0 && state.poster, '2D 兜底热点不可用', label);
  },
});

console.log('\nSUMMARY:', JSON.stringify(results));
await browser.close();
if (failures.length > 0) {
  console.log(`\nFAILED (${failures.length}):`);
  for (const f of failures) console.log(' -', f);
  process.exit(1);
}
console.log('\n全部检查通过');
