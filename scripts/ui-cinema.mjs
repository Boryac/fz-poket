/**
 * 故事入口、点灯、续读、回看隔离。运行在使用临时库的本地栈上。
 * UI_BASE=http://127.0.0.1:8080 PW_CHANNEL=chrome node scripts/ui-cinema.mjs
 */
import { chromium, expect } from '@playwright/test';
import { spawnSync } from 'node:child_process';
import { mkdirSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { acceptPrivacy, registerTestAccount, skipStoryViaApi } from './lib/session.mjs';

const base = process.env.UI_BASE ?? 'http://127.0.0.1:8080';
const out = resolve(process.env.CINEMA_OUT ?? '.integration-logs/hub/cinema');
mkdirSync(out, { recursive: true });
const args = ['--enable-unsafe-swiftshader', '--ignore-gpu-blocklist', '--autoplay-policy=no-user-gesture-required'];
const browser = await chromium.launch({ args, channel: process.env.PW_CHANNEL }).catch((error) => {
  if (process.env.PW_CHANNEL) throw error;
  return chromium.launch({ args, channel: 'chrome' });
});
const wait = { timeout: 45000 };
const errors = [];

async function newScene(viewport) {
  const mobile = viewport.height > viewport.width;
  const context = await browser.newContext({
    viewport,
    locale: 'zh-CN',
    hasTouch: mobile,
    isMobile: mobile,
    deviceScaleFactor: 1,
    reducedMotion: 'no-preference',
  });
  await acceptPrivacy(context);
  await registerTestAccount(context.request, base);
  const response = await context.request.get(base + '/api/v1/story');
  expect(response.ok()).toBeTruthy();
  const { acts } = await response.json();
  const page = await context.newPage();
  page.setDefaultTimeout(wait.timeout);
  const writes = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('request', (req) => {
    const path = new URL(req.url()).pathname;
    if (path.startsWith('/api/v1/story') && req.method() !== 'GET') {
      writes.push({ path, method: req.method(), data: req.postDataJSON() });
    }
  });
  await page.route('**/tiles/**', (route) => route.fulfill({ status: 204 }));
  if (process.env.HUB_MOCK_DIVINATION === '1') {
    await page.route('**/api/v1/divination/status', (route) =>
      route.fulfill({
        json: {
          status: { today: new Date().toISOString().slice(0, 10), threw_today: false, streak_days: 0 },
          history: [],
        },
      }),
    );
  }
  const phase = (name) => page.locator('.hub-experience[data-phase="' + name + '"]');
  const shoot = (name) => page.screenshot({ path: resolve(out, name + '.png') });
  return { page, context, acts, writes, phase, shoot };
}

async function firstVisit() {
  const { page, context, acts, writes, phase, shoot } = await newScene({ width: 1440, height: 900 });
  await page.goto(base + '/play/map', { waitUntil: 'domcontentloaded' });
  await phase('flight').waitFor();
  await expect(page.locator('.story-box')).toHaveCount(0);
  await expect(page.locator('canvas')).toHaveCount(1, wait);
  await page.locator('.hub-canvas-wrap.is-ready').waitFor();
  console.log('首访开场可跳过、画布就绪', await page.evaluate(() => Math.round(performance.now())), 'ms');
  await page.waitForTimeout(700);
  await shoot('01-flight');
  await page.locator('.cine-skip').click();
  await phase('light').waitFor();
  await expect(page.locator('.story-box')).toHaveCount(0);
  expect(writes).toEqual([]);
  await page.waitForTimeout(1900);
  await shoot('02-await-light');
  await page.locator('.cine-light').click();
  await phase('read').waitFor();
  const line = page.locator('.story-text');
  await expect(line).toHaveText(acts[0].beats[0].text, wait);
  await page.waitForTimeout(900);
  await shoot('03-first-line');
  await page.locator('.story-box').click();
  await expect(line).toHaveText(acts[0].beats[1].text, wait);
  await expect.poll(() => writes.some(({ data }) => data?.actId === 'act1' && data.beat === 1), wait).toBeTruthy();
  await expect
    .poll(async () => {
      const res = await context.request.get(base + '/api/v1/bootstrap');
      return (await res.json()).story?.beat;
    }, wait)
    .toBe(1);
  await page.goto(base + '/play/map', { waitUntil: 'domcontentloaded' });
  await phase('read').waitFor();
  await expect(line).toHaveText(acts[0].beats[1].text, wait);
  await expect(page.locator('.cine-light')).toHaveCount(0);
  await shoot('04-resume');
  console.log('首访、跳过飞行、点灯、真实主线存盘与续读通过', JSON.stringify(writes));
  await context.close();
}

async function readToEnd(page, chapter) {
  // 用键盘事件走过全部任务。回看必须一直保留剧情且不出现强制任务交接。
  await page.evaluate(async (maxPresses) => {
    const next = () => new Promise((resolve) => requestAnimationFrame(resolve));
    for (let i = 0; i < maxPresses; i += 1) {
      if (document.querySelector('.story-box .story-btn.primary')) return;
      if (document.querySelector('.story-handoff')) throw new Error('回看出现任务交接');
      window.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true }));
      await next();
    }
    throw new Error('回看未能到达末句');
  }, chapter.beats.length * 3);
  await expect(page.locator('.story-text')).toHaveText(chapter.beats.at(-1).text, wait);
}

async function replayEveryChapter() {
  const { page, context, acts, writes, phase } = await newScene({ width: 390, height: 844 });
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await skipStoryViaApi(context.request, base);
  await page.goto(base + '/play/hub?chapter=1');
  for (const chapter of acts) {
    await phase('hub').waitFor();
    await expect(page.locator('.hub-experience')).toHaveAttribute('data-act', String(chapter.no));
    await page.locator('.cine-face').click();
    await expect(page.locator('.story-text')).toHaveText(chapter.beats[0].text, wait);
    await readToEnd(page, chapter);
    await page.locator('.story-box .story-btn.primary').click();
    await phase('hub').waitFor();
    await expect(page.locator('canvas')).toHaveCount(0);
    await page.getByLabel('下一幕', { exact: true }).click();
  }
  expect(writes).toEqual([]);
  console.log('减少动态效果模式五幕逐句回看完成，未写入剧情');
  await context.close();
}

async function replay() {
  const { page, context, acts, writes, phase, shoot } = await newScene({ width: 390, height: 844 });
  const bookmark = {
    actId: acts[2].id,
    maxActId: acts[2].id,
    beat: 11,
    skipped: false,
    steps: acts.slice(0, 2).flatMap((a) => a.steps.map((s) => s.id)),
    unlocks: [...new Set(acts.slice(0, 3).flatMap((a) => a.unlocks))],
  };
  await page.route('**/api/v1/bootstrap', async (route) => {
    const response = await route.fetch();
    await route.fulfill({ response, json: { ...(await response.json()), story: bookmark } });
  });
  await page.goto(base + '/play/hub?chapter=1', { waitUntil: 'domcontentloaded' });
  await phase('hub').waitFor();
  await page.locator('.hub-canvas-wrap.is-ready').waitFor();
  await page.locator('.cine-face').click();
  await phase('read').waitFor();
  await expect(page.locator('.story-replay')).toContainText('第1幕', wait);
  await expect(page.locator('.story-text')).toHaveText(acts[0].beats[0].text, wait);
  await shoot('05-replay');
  await page.locator('.story-box').click();
  await page.getByRole('button', { name: '退出回看' }).click();
  await phase('hub').waitFor();
  await page.locator('.hub-canvas-wrap.is-ready').waitFor();
  await page.locator('.cine-face').click();
  await phase('read').waitFor();
  await expect(page.locator('.story-replay')).toContainText('第1幕', wait);

  await readToEnd(page, acts[0]);
  await shoot('06-replay-end');
  await page.locator('.story-box .story-btn.primary').click();
  await phase('hub').waitFor();
  await page.waitForTimeout(750);
  expect(writes, '回看时不得写入任务、书签、奖励或跳过剧情').toEqual([]);
  await page.goto(base + '/play/map', { waitUntil: 'domcontentloaded' });
  await phase('read').waitFor();
  await expect(page.locator('.story-text')).toHaveText(acts[2].beats[11].text, wait);
  await expect(page.locator('.story-replay')).toHaveCount(0);
  await shoot('07-third-act-bookmark');
  expect(writes).toEqual([]);
  console.log('模拟第三幕第 12 句书签，回看第一幕中断及完成后无剧情写入，续读位置正确');
  await context.close();
}

// Record the actual browser viewport, preserving elapsed frame timings on software renderers.
async function record(name, page, actions) {
  const frames = [];
  const dir = resolve(out, name);
  mkdirSync(dir, { recursive: true });
  let done = false;
  const capture = async () => {
    while (!done && frames.length < 750) {
      const filename = 'frame-' + frames.length + '.jpg';
      await page.screenshot({ path: resolve(dir, filename), type: 'jpeg', quality: 88 });
      frames.push({ filename, at: performance.now() });
    }
  };
  const recording = capture();
  try {
    await actions();
  } finally {
    done = true;
    await recording;
  }
  const manifest = frames
    .map(({ filename, at }, i) => 'file ' + filename + '\nduration ' + ((frames[i + 1]?.at ?? at + 100) - at) / 1000)
    .join('\n');
  writeFileSync(resolve(dir, 'frames.txt'), manifest);
  const result = spawnSync(
    'ffmpeg',
    [
      '-v',
      'error',
      '-y',
      '-f',
      'concat',
      '-safe',
      '1',
      '-i',
      'frames.txt',
      '-vf',
      'fps=24',
      '-an',
      '-pix_fmt',
      'yuv420p',
      '-c:v',
      'libx264',
      '-crf',
      '18',
      '-movflags',
      '+faststart',
      resolve(out, name + '.mp4'),
    ],
    { cwd: dir, windowsHide: true, encoding: 'utf8' },
  );
  if (result.status !== 0) throw new Error(result.error?.message || result.stderr);
  console.log(name, frames.length, 'frames captured');
}

async function walkthrough() {
  const { page, context, phase, shoot } = await newScene({ width: 960, height: 540 });
  await page.goto(base + '/play/map', { waitUntil: 'domcontentloaded' });
  await phase('flight').waitFor();
  await page.locator('.hub-canvas-wrap.is-ready').waitFor();
  await record('flight-to-story', page, async () => {
    const start = performance.now();
    await phase('light').waitFor({ timeout: 90000 });
    console.log('实录飞行耗时', Math.round(performance.now() - start), 'ms');
    await page.waitForTimeout(1800);
    await shoot('08-light');
    await page.locator('.cine-light').click();
    await phase('read').waitFor();
    await expect(page.locator('.story-text')).toBeVisible(wait);
    await page.waitForTimeout(2900);
    await shoot('09-first-act');
  });
  await skipStoryViaApi(context.request, base);
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto(base + '/play/hub?chapter=1', { waitUntil: 'domcontentloaded' });
  await page.locator('.hub-canvas-wrap.is-ready').waitFor();
  await page.waitForTimeout(1000);
  await record('portrait-lantern', page, async () => {
    await page.waitForTimeout(800);
    await page.locator('.cine-switch').click();
    await page.waitForTimeout(1400);
    await page.locator('[data-pin="collection"]').click();
    await page.waitForTimeout(1200);
    await page.keyboard.press('Escape');
    await page.waitForTimeout(1200);
    await page.locator('.cine-switch').click();
    await page.waitForTimeout(1200);
    await page.getByLabel('下一幕', { exact: true }).click();
    await page.waitForTimeout(1700);
    await page.locator('.cine-face').click();
    await phase('read').waitFor();
    await expect(page.locator('.story-text')).toBeVisible(wait);
    await page.waitForTimeout(2700);
    await shoot('10-act2');
  });
  for (const i of [3, 4, 5]) {
    await page.goto(base + '/play/story?act=act' + i + '&replay=1');
    await page.locator('.story-text').waitFor();
    await page.waitForTimeout(3100);
    await shoot('10-act' + i);
    await page.setViewportSize({ width: 1056, height: 594 });
    await page.waitForTimeout(850);
    await shoot('11-wide-act' + i);
    await page.setViewportSize({ width: 390, height: 844 });
  }
  await context.close();
}

try {
  await firstVisit();
  await replay();
  await replayEveryChapter();
  if (process.env.CINEMA_RECORD !== '0' && spawnSync('ffmpeg', ['-version'], { windowsHide: true }).status === 0)
    await walkthrough();
  expect(errors).toEqual([]);
  console.log('剧情验证通过，截图保存至', out);
} catch (error) {
  for (const context of browser.contexts()) {
    for (const page of context.pages()) {
      console.error(
        '失败页面',
        page.url(),
        await page
          .locator('.hub-experience')
          .getAttribute('data-phase', { timeout: 500 })
          .catch(() => null),
        errors,
      );
      await page.screenshot({ path: resolve(out, 'failure.png') }).catch(() => {});
    }
  }
  throw error;
} finally {
  await browser.close();
}
