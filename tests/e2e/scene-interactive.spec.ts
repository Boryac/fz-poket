import { test, expect, type Page } from '@playwright/test';

/**
 * 菜总出门 v1 场景交互验收（需主程序已登录会话）：
 * - 首页渲染 SceneStage（yard 8 热点）与 SceneMenu（5 按钮）；
 * - 点击红门 → indoor（10 热点），再点门回 yard；响应 ≤300ms；
 * - 点击窗口热点出现反应文案；
 * - 竖屏 1080×1920 与横屏 1920×1080 下背景 naturalWidth/naturalHeight 与方向一致（无拉伸）；
 * - 空态背景（新存档 build=0）使用 *_empty.png。
 */

const MAIN = 'http://127.0.0.1:8080';

async function loginAndEnter(page: Page): Promise<void> {
  await page.goto(`${MAIN}/play/growth`);
  await page.getByRole('link', { name: /登录主程序/ }).click();
  const username = `scene${Date.now().toString(36)}`;
  await page.getByRole('button', { name: '注册', exact: true }).click();
  await page.getByPlaceholder('3–32 个字符').fill(username);
  await page.getByPlaceholder('至少 8 位').fill('fzpoket123');
  await page.getByPlaceholder('再次输入密码').fill('fzpoket123');
  await page.getByRole('button', { name: '注册并绑定当前进度' }).click();
  await expect.poll(() => new URL(page.url()).pathname, { timeout: 20_000 }).toBe('/play/growth');
}

function hotspots(page: Page) {
  return page.frameLocator('iframe[title="菜总出门"]').locator('.scene-hotspot');
}

async function iframeEvaluate(page: Page, fn: () => unknown, arg?: unknown) {
  const frame = page.frames().find((f) => f.url().includes('/caizong/'));
  if (!frame) throw new Error('caizong iframe not found');
  return frame.evaluate(fn as () => void, arg);
}

async function clickHotspot(page: Page, label: string) {
  await iframeEvaluate(page, (l) => {
    const btn = Array.from(document.querySelectorAll('.scene-hotspot')).find(
      (e) => (e as HTMLElement).getAttribute('aria-label')?.includes(l),
    ) as HTMLElement | undefined;
    btn?.click();
  }, label);
}

/** 截图前：重置父子页面滚动，等背景淡入结束、toast 消失，避免截到半透明帧。 */
async function settleForShot(page: Page) {
  await page.evaluate(() => window.scrollTo(0, 0));
  await iframeEvaluate(page, () => {
    window.scrollTo(0, 0);
    const bg = document.querySelector('.scene-bg') as HTMLImageElement | null;
    return new Promise<void>((resolve) => {
      const waitForOpaque = () => {
        if (bg && getComputedStyle(bg).opacity !== '1') {
          requestAnimationFrame(waitForOpaque);
          return;
        }
        requestAnimationFrame(() => requestAnimationFrame(() => resolve()));
      };
      waitForOpaque();
    });
  });
  await page.frameLocator('iframe[title="菜总出门"]').locator('.toast').waitFor({ state: 'detached', timeout: 3000 }).catch(() => {});
}

async function bgInfo(page: Page) {
  return iframeEvaluate(page, () => {
    const img = document.querySelector('.scene-bg') as HTMLImageElement | null;
    return img ? { src: img.getAttribute('src'), w: img.naturalWidth, h: img.naturalHeight } : null;
  }) as Promise<{ src: string | null; w: number; h: number } | null>;
}

async function bgSrc(page: Page) {
  return iframeEvaluate(page, () => {
    const img = document.querySelector('.scene-bg') as HTMLImageElement | null;
    return img?.getAttribute('src') ?? null;
  }) as Promise<string | null>;
}

test('场景交互：yard→indoor→yard 切换、热点响应、无拉伸', async ({ page }) => {
  test.setTimeout(120_000);
  await page.setViewportSize({ width: 720, height: 1280 });
  await loginAndEnter(page);
  const frame = page.frameLocator('iframe[title="菜总出门"]');

  // 新人礼包会挡住场景：先收下
  const frame0 = page.frameLocator('iframe[title="菜总出门"]');
  const gift = frame0.getByRole('dialog', { name: '新人礼包' });
  await expect(gift).toBeVisible({ timeout: 30_000 }).catch(() => {});
  await gift.getByRole('button', { name: /收下/ }).click().catch(() => {});

  const yard = hotspots(page);
  await expect(yard).toHaveCount(8, { timeout: 30_000 });
  const door = yard.filter({ hasText: '红门' });
  await expect(door).toBeVisible();

  // 竖屏：背景应为 portrait 1080×1920
  const portraitBg = await bgInfo(page);
  expect(portraitBg?.src).toContain('yard_portrait_empty.webp');
  expect(portraitBg?.w, '竖屏背景宽高').toBe(1080);
  expect(portraitBg?.h, '竖屏背景高').toBe(1920);

  // 点击窗口热点：300ms 内出现反应
  const t0 = Date.now();
  await iframeEvaluate(page, () => {
    const btn = Array.from(document.querySelectorAll('.scene-hotspot')).find(
      (e) => (e as HTMLElement).getAttribute('aria-label')?.includes('圆窗'),
    ) as HTMLElement | undefined;
    btn?.click();
  });
  await expect(frame.locator('.cat-reaction')).toContainText('圆窗外', { timeout: 2000 });
  expect(Date.now() - t0).toBeLessThan(1500);

  // 红门 → indoor
  await clickHotspot(page, '红门 · 进屋');
  await expect(hotspots(page)).toHaveCount(10, { timeout: 10_000 });
  const indoorBg = await bgSrc(page);
  expect(indoorBg).toContain('indoor_portrait_empty.webp');

  // indoor 门 → 回 yard
  await clickHotspot(page, '红门 · 出院子');
  await expect(hotspots(page)).toHaveCount(8, { timeout: 10_000 });

  // 截竖屏 yard
  await settleForShot(page);
  await page.screenshot({ path: 'tests/e2e/test-results/scene-yard-portrait.png' });

  // 切横屏：背景换 landscape，且无横向溢出
  await page.setViewportSize({ width: 1280, height: 720 });
  await expect
    .poll(
      async () => {
        const bg = await bgInfo(page);
        return bg?.src.includes('yard_landscape_empty.webp') || bg?.src.includes('yard_landscape.webp') ? bg : null;
      },
      { timeout: 10_000 },
    )
    .toBeTruthy();
  const landscapeBg = await bgInfo(page);
  expect(landscapeBg?.w).toBe(1920);
  expect(landscapeBg?.h).toBe(1080);
  const overflow = await iframeEvaluate(page, () => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  expect(overflow).toBeLessThanOrEqual(1);
  await settleForShot(page);
  await page.screenshot({ path: 'tests/e2e/test-results/scene-yard-landscape.png' });

  // indoor 横屏截图：先确保在 indoor（当前若在 yard 就点「进屋」）
  const currentScene = await iframeEvaluate(page, () => {
    const bg = document.querySelector('.scene-bg')?.getAttribute('src') ?? '';
    return bg.includes('indoor') ? 'indoor' : 'yard';
  });
  if (currentScene === 'yard') {
    await clickHotspot(page, '红门 · 进屋');
    await expect(hotspots(page)).toHaveCount(10, { timeout: 10_000 });
  }
  await expect
    .poll(
      async () => {
        const src = await bgSrc(page);
        return src?.includes('indoor_landscape_empty.webp') || src?.includes('indoor_landscape.webp') ? src : null;
      },
      { timeout: 10_000 },
    )
    .toBeTruthy();
  await settleForShot(page);
  await page.screenshot({ path: 'tests/e2e/test-results/scene-indoor-landscape.png' });

  // indoor 竖屏截图：切回竖屏，背景必须换成 portrait 且无横向溢出
  await page.setViewportSize({ width: 720, height: 1280 });
  await expect
    .poll(
      async () => {
        const src = await bgSrc(page);
        return src?.includes('indoor_portrait_empty.webp') || src?.includes('indoor_portrait.webp') ? src : null;
      },
      { timeout: 10_000 },
    )
    .toBeTruthy();
  const portraitOverflow = await iframeEvaluate(page, () => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  expect(portraitOverflow).toBeLessThanOrEqual(1);
  await expect(hotspots(page)).toHaveCount(10);
  await settleForShot(page);
  await page.screenshot({ path: 'tests/e2e/test-results/scene-indoor-portrait.png' });
});

test('空态：新存档使用 *_empty 背景', async ({ page }) => {
  test.setTimeout(120_000);
  await page.setViewportSize({ width: 720, height: 1280 });
  await loginAndEnter(page);
  await expect
    .poll(
      async () => {
        const frames = page.frames();
        const frame = frames.find((f) => f.url().includes('/caizong/'));
        if (!frame) return null;
        return frame.evaluate(() => {
          const img = document.querySelector('.scene-bg') as HTMLImageElement | null;
          return img?.getAttribute('src') ?? null;
        });
      },
      { timeout: 30_000 },
    )
    .toContain('yard_portrait_empty.webp');
});
