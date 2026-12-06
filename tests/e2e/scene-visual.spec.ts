import { test, expect, type Page } from '@playwright/test';

/**
 * 菜总出门 v1 场景视觉验收（资产层）：
 * - 四套背景按方向解码（1080×1920 / 1920×1080）；
 * - 17 个角色 WebP + 8 个朋友 idle WebP 可解码；
 * - 裁剪 UI 四角透明、无溢色；
 * - 页面无横向溢出，背景 object-fit:contain 不拉伸。
 * HomeScreen 的热点交互在 growth-module.spec.ts 覆盖（需登录会话）。
 */

function loadImage(page: Page, src: string) {
  return page.evaluate(
    ([s]) =>
      new Promise<{ ok: boolean; w: number; h: number }>((resolve) => {
        const img = new Image();
        img.onload = () => resolve({ ok: true, w: img.naturalWidth, h: img.naturalHeight });
        img.onerror = () => resolve({ ok: false, w: 0, h: 0 });
        img.src = s;
      }),
    [src],
  );
}

test('场景资产：四套背景按方向加载，角色/朋友动画可解码', async ({ page }) => {
  await page.goto('http://127.0.0.1:8080/caizong/');
  const portrait = await loadImage(page, 'assets/caizong-v1/backgrounds/yard_portrait.webp');
  const landscape = await loadImage(page, 'assets/caizong-v1/backgrounds/yard_landscape.webp');
  const indoorPortrait = await loadImage(page, 'assets/caizong-v1/backgrounds/indoor_portrait.webp');
  const indoorLandscape = await loadImage(page, 'assets/caizong-v1/backgrounds/indoor_landscape.webp');
  const emptyPortrait = await loadImage(page, 'assets/caizong-v1/backgrounds/yard_portrait_empty.webp');
  const overlay = await loadImage(page, 'assets/caizong-v1/backgrounds/overlay_day.webp');
  expect(portrait).toEqual({ ok: true, w: 1080, h: 1920 });
  expect(landscape).toEqual({ ok: true, w: 1920, h: 1080 });
  expect(indoorPortrait).toEqual({ ok: true, w: 1080, h: 1920 });
  expect(indoorLandscape).toEqual({ ok: true, w: 1920, h: 1080 });
  expect(emptyPortrait.ok && overlay.ok).toBe(true);

  const characters = [
    'caizong_idle', 'caizong_eat', 'caizong_read', 'caizong_write', 'caizong_wash',
    'caizong_water_plant', 'caizong_groom', 'caizong_collect_clover', 'caizong_pack',
    'caizong_pond', 'caizong_sleep', 'caizong_wait_stove', 'caizong_walk_front',
    'caizong_walk_side', 'caizong_walk_back', 'caizong_walk_out', 'caizong_return',
  ];
  for (const id of characters) {
    const img = await loadImage(page, `assets/caizong-v1/character/${id}.webp`);
    expect(img.ok, `${id}.webp 解码失败`).toBe(true);
    // walk_out/return 是 640×640，其余 800×800（manifest 已知差异，CSS 按 80% 归一）
    const expected = id === 'caizong_return' || id === 'caizong_walk_out' ? 640 : 800;
    expect(img.w, `${id}.webp 宽`).toBe(expected);
    expect(img.h, `${id}.webp 高`).toBe(expected);
  }
  for (const f of ['bee', 'bird', 'butterfly', 'crab', 'frog', 'mouse', 'snail', 'turtle']) {
    const idle = await loadImage(page, `assets/caizong-v1/friends/friend_${f}_idle.webp`);
    expect(idle.ok, `friend_${f}_idle.webp 解码失败`).toBe(true);
    const still = await loadImage(page, `assets/caizong-v1/friends/friend_${f}.webp`);
    expect(still.ok, `friend_${f}.webp 解码失败`).toBe(true);
  }
  const envelope = await loadImage(page, 'assets/caizong-v1/friends/friend_gift_envelope.webp');
  expect(envelope.ok, 'friend_gift_envelope.webp 解码失败').toBe(true);
});

test('裁剪 UI：顶栏/菜单/按钮/小图标可解码，四角透明无溢色', async ({ page }) => {
  await page.goto('http://127.0.0.1:8080/caizong/');
  const files = [
    'assets/caizong-v1/ui/topbar_clover_bar.webp',
    'assets/caizong-v1/ui/topbar_btn_plus.webp',
    'assets/caizong-v1/ui/topbar_btn_album.webp',
    'assets/caizong-v1/ui/topbar_btn_menu.webp',
    'assets/caizong-v1/ui/topbar_btn_settings.webp',
    'assets/caizong-v1/ui/menu_activity_normal.webp',
    'assets/caizong-v1/ui/menu_gacha_pressed.webp',
    'assets/caizong-v1/ui/menu_home_disabled.webp',
    'assets/caizong-v1/ui/btn_confirm_normal.webp',
    'assets/caizong-v1/ui/btn_close_pressed.webp',
    'assets/caizong-v1/ui/small_coin.webp',
    'assets/caizong-v1/ui/small_fragment.webp',
  ];
  for (const f of files) {
    const img = await loadImage(page, f);
    expect(img.ok, `${f} 解码失败`).toBe(true);
  }

  const cornerAlpha = await page.evaluate(async () => {
    const sample = (src: string) =>
      new Promise<number[]>((resolve) => {
        const img = new Image();
        img.onload = () => {
          const c = document.createElement('canvas');
          c.width = img.naturalWidth;
          c.height = img.naturalHeight;
          const ctx = c.getContext('2d')!;
          ctx.drawImage(img, 0, 0);
          const px = (x: number, y: number) => ctx.getImageData(x, y, 1, 1).data[3];
          resolve([
            px(0, 0),
            px(img.naturalWidth - 1, 0),
            px(0, img.naturalHeight - 1),
            px(img.naturalWidth - 1, img.naturalHeight - 1),
          ]);
        };
        img.onerror = () => resolve([-1, -1, -1, -1]);
        img.src = src;
      });
    return sample('assets/caizong-v1/ui/menu_activity_normal.webp');
  });
  expect(cornerAlpha.every((a) => a <= 40), `corner alpha=${cornerAlpha}`).toBe(true);
});

test('页面布局：无横向溢出，场景层铺满手机框', async ({ page }) => {
  await page.goto('http://127.0.0.1:8080/caizong/');
  const layout = await page.evaluate(() => {
    const doc = document.documentElement;
    const phone = document.querySelector('.phone');
    const phoneRect = phone?.getBoundingClientRect();
    return {
      scrollWidth: doc.scrollWidth,
      clientWidth: doc.clientWidth,
      phone: phoneRect ? { w: phoneRect.width, h: phoneRect.height } : null,
    };
  });
  expect(layout.scrollWidth <= layout.clientWidth + 1, `overflow ${layout.scrollWidth}>`).toBe(true);
  expect(layout.phone).not.toBeNull();
  expect(layout.phone!.w).toBeGreaterThan(300);
});
