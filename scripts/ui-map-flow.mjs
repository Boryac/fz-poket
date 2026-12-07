// ui-map-flow.mjs — 首页地图交互回归（展开/复位、起终点 select、高德外链）。
import { chromium } from '@playwright/test';
import { acceptPrivacy, registerTestAccount, skipStoryViaApi } from './lib/session.mjs';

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
await registerTestAccount(page.context().request, BASE);
await skipStoryViaApi(page.context().request, BASE);
const errors = [];
page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
page.on('pageerror', (e) => errors.push(`pageerror: ${e.message}`));

await page.goto(`${BASE}/play/map`, { waitUntil: 'domcontentloaded' });
await page.waitForTimeout(2000);

console.log('[backButtons]', await page.locator('a[aria-label="返回"]').count());
console.log('[modeWords]', await page.getByText(/演示|模拟/).count());

const navHref = await page.getByRole('link', { name: /开始导航/ }).getAttribute('href');
console.log('[navHref]', navHref);

// 展开地图 → 全屏并出现复位入口
await page.getByRole('button', { name: '展开地图' }).click();
await page.waitForTimeout(600);
await page.screenshot({ path: `${OUT}/map-full.png` });
console.log('[restoreVisible]', await page.getByRole('button', { name: /查看/ }).isVisible());
await page.getByRole('button', { name: /查看/ }).click();
await page.waitForTimeout(600);
console.log('[sheetRestored]', await page.getByRole('link', { name: /开始导航/ }).isVisible());

// 起点 select / 循环切换
const fromSection = page.getByText('FROM · 起点').locator('xpath=ancestor::section[1]');
const startSelect = fromSection.getByRole('combobox', { name: '选择起点' });
await startSelect.click();
const startList = page.getByRole('listbox', { name: '选择起点' });
console.log('[startOptions]', await startList.getByRole('option').count());
// 起点候选会按设备位置排序，不依赖具体点位名，取第一个非“当前位置”的候选。
await startList.getByRole('option').nth(1).click();
await page.waitForTimeout(300);
console.log('[fromPicked]', await startSelect.innerText());
await page.getByRole('button', { name: '切换下一个起点' }).click();
await page.waitForTimeout(200);
console.log('[cycled]', await startSelect.innerText());

// 目的地 select / 循环切换
const destSection = page.getByText(/TO · 目的地/).locator('xpath=ancestor::section[1]');
const destSelect = destSection.getByRole('combobox', { name: '选择目的地' });
await destSelect.click();
const destList = page.getByRole('listbox', { name: '选择目的地' });
await destList.getByRole('option', { name: /^上下杭/ }).click();
await page.waitForTimeout(350);
console.log('[toShangxiahang]', await destSelect.innerText());
await page.getByRole('button', { name: '切换下一个目的地' }).click();
await page.waitForTimeout(300);
console.log('[toCycled]', await destSelect.innerText());

// 商店入口：地图页唯一入口，跳转到独立子页
await page.getByRole('link', { name: '商店' }).click();
await page.waitForTimeout(700);
console.log('[shopRoute]', new URL(page.url()).pathname);
const shopItems = await page.locator('main article').count();
console.log('[shopItems]', shopItems);
await page.screenshot({ path: `${OUT}/map-shop.png` });
await page.goto(`${BASE}/play/map`, { waitUntil: 'domcontentloaded' });
await page.waitForTimeout(1200);

// 地点卡进入详情
await page.getByRole('link', { name: /景点详情/ }).click();
await page.waitForTimeout(800);
console.log('[cardToDetail]', new URL(page.url()).pathname);
await page.screenshot({ path: `${OUT}/map-card-detail.png` });

console.log(`[errors] ${errors.length}`);
for (const error of errors.slice(0, 8)) console.log(' -', error);
await browser.close();
if (errors.length) process.exitCode = 1;