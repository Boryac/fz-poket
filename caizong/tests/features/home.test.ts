// home 特性测试：明信片墙收益/摆放校验、心情回归/事件/标签、修正方向、摸头限频。
import { describe, expect, it } from 'vitest';
import {
  WALL_SLOT_COUNT,
  MOOD_MAX,
  advanceMood,
  canPetMood,
  moodDelta,
  moodLabel,
  setWallSlot,
  wallBonus,
} from '../../src/features/home/logic';
import { registerHook, resetHooksForTest, runHooks, type FeatureApi } from '../../src/game/featureHooks';
import { collectMods } from '../../src/game/modifiers';
import { createInitialSave } from '../../src/game/logic';
import type { SaveData } from '../../src/game/types';
// 触发模块入口：registerMods 在导入时注册（css 在 vitest 下被空转换）。
// 测试自行注册 hook 样本，不依赖模块入口的 hook，避免互相污染。
import '../../src/features/home';

const T0 = 1_800_000_000_000;
const HOUR = 3_600_000;

const OWNER = ['postcard-n-01-yushan-winter', 'postcard-r-02-shangxiahang-autumn', 'postcard-sr-02-yantaishan-winter'];

/** 三张同册（建筑册）样本，用于验证册别加成不叠加。 */
const POSTCARDS_SAME_ALBUM = [
  'postcard-r-02-shangxiahang-autumn',
  'postcard-sr-02-yantaishan-winter',
  'postcard-r-01-xihu-spring',
];

describe('wallBonus 明信片墙收益', () => {
  it('空墙无加成', () => {
    expect(wallBonus([null, null, null], OWNER)).toBe(1);
  });

  it('已拥有的明信片每张 +5%', () => {
    expect(wallBonus([OWNER[0], null, null], OWNER)).toBeCloseTo(1.05);
    // 3 张跨两册：1.2（5%×3 + 跨册一次 5%）。
    expect(wallBonus([OWNER[0], OWNER[1], OWNER[2]], OWNER)).toBeCloseTo(1.2);
  });

  it('同册三张不再叠加册别加成', () => {
    const sameAlbum = POSTCARDS_SAME_ALBUM;
    expect(wallBonus([sameAlbum[0], sameAlbum[1], sameAlbum[2]], sameAlbum)).toBeCloseTo(1.15);
  });

  it('未拥有的格子不计入', () => {
    expect(wallBonus([OWNER[0], 'postcard-n-99-unknown', null], OWNER)).toBeCloseTo(1.05);
  });

  it('同册两张不触发跨册加成（1.10）', () => {
    expect(wallBonus([OWNER[1], OWNER[2], null], OWNER)).toBeCloseTo(1.10);
  });

  it('跨两册再加 5%（味道册 + 建筑册）', () => {
    expect(wallBonus([OWNER[0], OWNER[1], OWNER[2]], OWNER)).toBeCloseTo(1.2);
  });
});

describe('setWallSlot 摆放校验', () => {
  it('合法放入返回新 wall', () => {
    const result = setWallSlot({ wall: [null, null, null], postcards: OWNER }, 1, OWNER[0]);
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.wall).toEqual([null, OWNER[0], null]);
  });

  it('取下返回 null 格', () => {
    const result = setWallSlot({ wall: [OWNER[0], null, null], postcards: OWNER }, 0, null);
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.wall).toEqual([null, null, null]);
  });

  it('格子下标越界拒绝', () => {
    expect(setWallSlot({ wall: [null, null, null], postcards: OWNER }, WALL_SLOT_COUNT, OWNER[0])).toEqual({
      ok: false,
      reason: '墙只有三格',
    });
    expect(setWallSlot({ wall: [null, null, null], postcards: OWNER }, -1, OWNER[0])).toEqual({
      ok: false,
      reason: '墙只有三格',
    });
  });

  it('未拥有的明信片不能上墙', () => {
    expect(setWallSlot({ wall: [null, null, null], postcards: OWNER }, 0, 'postcard-n-99-unknown')).toEqual({
      ok: false,
      reason: '还没有这张明信片',
    });
  });

  it('同一张不能占两格', () => {
    expect(setWallSlot({ wall: [OWNER[0], null, null], postcards: OWNER }, 2, OWNER[0])).toEqual({
      ok: false,
      reason: '这张已经挂在墙上啦',
    });
  });
});

describe('advanceMood 心情回归', () => {
  it('每游戏小时向 60 回归 2 点', () => {
    const mood = { value: 80, updatedAt: T0 };
    expect(advanceMood(mood, T0 + HOUR, 1).value).toBe(78);
    expect(advanceMood(mood, T0 + 2 * HOUR, 1).value).toBe(76);
  });

  it('回归方向：低于基准会回升', () => {
    expect(advanceMood({ value: 40, updatedAt: T0 }, T0 + HOUR, 1).value).toBe(42);
  });

  it('clamp 在 0-100', () => {
    expect(advanceMood({ value: 100, updatedAt: T0 }, T0 + HOUR, 1).value).toBe(98);
    expect(advanceMood({ value: 0, updatedAt: T0 }, T0 + HOUR, 1).value).toBe(2);
    expect(advanceMood({ value: 120, updatedAt: T0 }, T0 + HOUR, 1).value).toBe(100);
    expect(advanceMood({ value: 100, updatedAt: T0 }, T0 + 24 * HOUR, 1).value).toBe(60);
  });

  it('timeScale 放大游戏时间', () => {
    expect(advanceMood({ value: 80, updatedAt: T0 }, T0 + HOUR, 60).value).toBe(60);
  });

  it('undefined 心情按基准 60 起算', () => {
    expect(advanceMood(undefined, T0 + HOUR, 1).value).toBe(60);
  });
});

describe('moodDelta / moodLabel', () => {
  it('事件增量', () => {
    expect(moodDelta('pet')).toBe(3);
    expect(moodDelta('feed')).toBe(4);
    expect(moodDelta('tripSettled')).toBe(6);
    expect(moodDelta('wallFull')).toBe(2);
    expect(moodDelta('displeased')).toBe(-4);
  });

  it('档位文案边界', () => {
    expect(moodLabel(0)).toBe('蔫蔫的');
    expect(moodLabel(29)).toBe('蔫蔫的');
    expect(moodLabel(30)).toBe('平平的');
    expect(moodLabel(54)).toBe('平平的');
    expect(moodLabel(55)).toBe('不错');
    expect(moodLabel(79)).toBe('不错');
    expect(moodLabel(80)).toBe('超开心');
    expect(moodLabel(100)).toBe('超开心');
  });
});

describe('canPetMood 摸头限频', () => {
  it('距上次不足一个游戏小时不可摸', () => {
    expect(canPetMood({ value: 60, updatedAt: T0 }, T0 + HOUR - 1, 1)).toBe(false);
  });

  it('满一个游戏小时可摸', () => {
    expect(canPetMood({ value: 60, updatedAt: T0 }, T0 + HOUR, 1)).toBe(true);
  });

  it('timeScale 放大冷却', () => {
    expect(canPetMood({ value: 60, updatedAt: T0 }, T0 + HOUR, 60)).toBe(true);
  });
});

describe('心情修正方向', () => {
  it('心情高于基准：rarityTilt 正向、tierBias[2] 正向', () => {
    const save: SaveData = { ...createInitialSave(T0), mood: { value: 100, updatedAt: T0 } } as SaveData;
    const mods = collectMods(save, { now: T0, season: '春', weather: 'sunny' });
    expect(mods.travel.rarityTilt).toBeCloseTo(0.2);
    expect(mods.travel.tierBias[2]).toBeCloseTo(0.08);
  });

  it('心情低于基准：rarityTilt 负向', () => {
    const save: SaveData = { ...createInitialSave(T0), mood: { value: 20, updatedAt: T0 } } as SaveData;
    const mods = collectMods(save, { now: T0, season: '春', weather: 'sunny' });
    expect(mods.travel.rarityTilt).toBeCloseTo(-0.2);
    expect(mods.travel.tierBias[2]).toBeCloseTo(-0.08);
  });

  it('基准心情：修正为 0', () => {
    const save = createInitialSave(T0);
    const mods = collectMods(save, { now: T0, season: '春', weather: 'sunny' });
    expect(mods.travel.rarityTilt).toBe(0);
    expect(mods.travel.tierBias[2]).toBe(0);
  });

  it('wallBonus 接入 visitor.giftFactor', () => {
    const save: SaveData = {
      ...createInitialSave(T0),
      wall: [OWNER[0], OWNER[1], OWNER[2]],
      postcards: OWNER,
    } as SaveData;
    const mods = collectMods(save, { now: T0, season: '春', weather: 'sunny' });
    expect(mods.visitor.giftFactor).toBeCloseTo(1.2);
  });
});

describe('钩子链', () => {
  it('settled 钩子给心情 +6（上限 100）', () => {
    resetHooksForTest();
    let state: SaveData = { ...createInitialSave(T0), mood: { value: MOOD_MAX, updatedAt: T0 } } as SaveData;
    const api: FeatureApi = {
      get: () => state,
      transact: (fn) => {
        const p = fn(state);
        const resolved = typeof p === 'function' ? p(state) : p;
        if (resolved) state = { ...state, ...resolved };
      },
      notify: () => {},
    };
    registerHook('settled', 'home-mood-test', (a) => {
      a.transact((cur) => ({
        mood: {
          value: Math.min(MOOD_MAX, Math.max(0, (cur.mood?.value ?? 60) + moodDelta('tripSettled'))),
          updatedAt: T0,
        },
      }));
    });
    runHooks('settled', api, { trip: {} as never, loot: [] });
    expect(state.mood?.value).toBe(MOOD_MAX);
    resetHooksForTest();
  });
});
