// 称号模块测试：解锁条件 / 佩戴唯一 / insight 累计 / clarity 显示差异 / mods 只含 equipped / 护栏内。
import { describe, expect, it } from 'vitest';
import { createInitialSave } from '../../src/game/logic';
import { collectMods, resetModsForTest } from '../../src/game/modifiers';
import { resetHooksForTest, runHooks, type FeatureApi } from '../../src/game/featureHooks';
import type { SaveData, TitleId } from '../../src/game/types';
import '../../src/features/titles';
import { INSIGHT_GOAL, TITLES, TITLE_BY_ID } from '../../src/features/titles/data';
import { isRevealed, registerTitles } from '../../src/features/titles/index';

const T0 = 1_800_000_000_000;

/** 覆盖任意字段（嵌套字段也允许部分覆盖） */
function makeSave(over: Record<string, unknown> = {}): SaveData {
  return { ...createInitialSave(T0), ...over } as SaveData;
}

function equip(save: SaveData, id: TitleId): SaveData {
  return {
    ...save,
    title: { ...save.title, equipped: id, unlocked: [...(save.title?.unlocked ?? []), id], insight: { ...(save.title?.insight ?? {}) } },
  };
}

function settledTrip(reached: boolean) {
  return {
    id: 'trip-1',
    destinationId: 'gulou',
    durationMs: 3 * 3_600_000,
    departedAt: T0,
    packed: ['food'],
    loot: [],
    mail: [],
    journey: { reached, soaked: false, companionId: null, steps: [] },
  } as never;
}

describe('称号定义', () => {
  it('12 个称号，id 与 types.ts TitleId 一致', () => {
    expect(TITLES).toHaveLength(12);
    const ids = TITLES.map((t) => t.id);
    expect(new Set(ids).size).toBe(12);
    for (const t of TITLES) expect(TITLE_BY_ID.get(t.id)?.name).toBeTruthy();
  });

  it('每个称号的解锁条件逐项命中', () => {
    const cases: Array<[TitleId, Record<string, unknown>]> = [
      ['first-step', { stats: { trips: 1 } }],
      ['walker', { stats: { trips: 10 } }],
      ['veteran', { stats: { trips: 50 } }],
      ['collector', { postcards: Array.from({ length: 30 }, (_, i) => `pc-${i}`) }],
      ['gardener', { stats: { harvests: 20 } }],
      ['chef', { stats: { meals: 10 } }],
      ['host', { friends: { bee: 1, cat: 1, fox: 1, frog: 1, hamster: 1 } }],
      ['gourmand', { stats: { feeds: 10 } }],
      ['lucky', { postcards: ['postcard-ssr-01-lanyanlei-summer'] }],
      ['guide', { stamps: Object.fromEntries(Array.from({ length: 13 }, (_, i) => [`d${i}`, { firstAt: T0, count: 1 }])) }],
      ['social', { stats: { visits: 20 } }],
      ['curator', { wall: ['pc-a', 'pc-b', 'pc-c'] }],
    ];
    for (const [id, over] of cases) {
      const def = TITLE_BY_ID.get(id)!;
      expect(def.unlockCheck(makeSave(over)), id).toBe(true);
      const justBelow: Record<string, Record<string, unknown>> = {
        'first-step': { stats: { trips: 0 } },
        'walker': { stats: { trips: 9 } },
        'veteran': { stats: { trips: 49 } },
        'collector': { postcards: [] },
        'gardener': { stats: { harvests: 19 } },
        'chef': { stats: { meals: 9 } },
        'host': { friends: { bee: 1, cat: 1, fox: 1, frog: 1 } },
        'gourmand': { stats: { feeds: 9 } },
        'guide': { stamps: {} },
        'social': { stats: { visits: 19 } },
        'curator': { wall: ['pc-a', 'pc-b', null] },
      };
      if (justBelow[id]) expect(def.unlockCheck(makeSave(justBelow[id])), `${id} 应不满足`).toBe(false);
    }
  });

  it('mods 幅度在护栏内', () => {
    for (const t of TITLES) {
      const m = t.mods;
      if (m.travel) {
        if (m.travel.durationFactor !== undefined) expect(m.travel.durationFactor).toBeGreaterThanOrEqual(0.9);
        if (m.travel.rarityTilt !== undefined) expect(m.travel.rarityTilt).toBeLessThanOrEqual(0.3);
        if (m.travel.encounterDelta !== undefined) expect(m.travel.encounterDelta).toBeLessThanOrEqual(0.15);
      }
      if (m.garden) {
        if (m.garden.growFactor !== undefined) expect(m.garden.growFactor).toBeGreaterThanOrEqual(0.85);
        if (m.garden.yieldFactor !== undefined) expect(m.garden.yieldFactor).toBeLessThanOrEqual(1.2);
      }
      if (m.visitor) {
        if (m.visitor.giftFactor !== undefined) expect(m.visitor.giftFactor).toBeLessThanOrEqual(1.25);
        if (m.visitor.delayFactor !== undefined) expect(m.visitor.delayFactor).toBeGreaterThanOrEqual(0.8);
      }
    }
  });
});

describe('修正管线（仅佩戴中 + 领悟减半）', () => {
  it('无佩戴时全中性', () => {
    resetModsForTest();
    registerTitles();
    const mods = collectMods(makeSave(), { now: T0, season: '冬', weather: 'sunny' });
    expect(mods.travel.durationFactor).toBe(1);
    expect(mods.travel.rarityTilt).toBe(0);
    expect(mods.visitor.giftFactor).toBe(1);
    resetModsForTest();
  });

  it('佩戴且已领悟：效果全额（数值等于定义）', () => {
    resetModsForTest();
    registerTitles();
    const save = equip(makeSave({ settings: { clarity: true } }), 'first-step');
    const mods = collectMods(save, { now: T0, season: '冬', weather: 'sunny' });
    expect(mods.travel.durationFactor).toBeCloseTo(0.95);
    resetModsForTest();
  });

  it('佩戴但未领悟（insight<3 且 clarity=false）：效果减半生效', () => {
    resetModsForTest();
    registerTitles();
    const save = equip(makeSave(), 'first-step');
    const mods = collectMods(save, { now: T0, season: '冬', weather: 'sunny' });
    expect(mods.travel.durationFactor).toBeCloseTo(0.975); // 0.95 → 1+(0.95-1)*0.5
    resetModsForTest();
  });

  it('insight 满 INSIGHT_GOAL 后全额生效', () => {
    resetModsForTest();
    registerTitles();
    const save = equip(makeSave(), 'first-step');
    const withInsight = { ...save, title: { ...save.title!, insight: { 'first-step': INSIGHT_GOAL } } };
    const mods = collectMods(withInsight, { now: T0, season: '冬', weather: 'sunny' });
    expect(mods.travel.durationFactor).toBeCloseTo(0.95);
    resetModsForTest();
  });

  it('只计算佩戴中的称号：摘下后回到中性', () => {
    resetModsForTest();
    registerTitles();
    const save = equip(makeSave({ settings: { clarity: true } }), 'gourmand');
    expect(collectMods(save, { now: T0, season: '冬', weather: 'sunny' }).visitor.giftFactor).toBeCloseTo(1.25);
    const unequipped = { ...save, title: { ...save.title!, equipped: null } };
    expect(collectMods(unequipped, { now: T0, season: '冬', weather: 'sunny' }).visitor.giftFactor).toBe(1);
    resetModsForTest();
  });

  it('isRevealed：clarity 直接 true，insight 达标 true，否则 false', () => {
    expect(isRevealed(makeSave({ settings: { clarity: true } }), 'first-step')).toBe(true);
    expect(isRevealed(makeSave(), 'first-step')).toBe(false);
    const insight3 = makeSave({ title: { equipped: null, unlocked: [], insight: { 'first-step': 3 } } });
    expect(isRevealed(insight3, 'first-step')).toBe(true);
    const insight2 = makeSave({ title: { equipped: null, unlocked: [], insight: { 'first-step': 2 } } });
    expect(isRevealed(insight2, 'first-step')).toBe(false);
  });
});

describe('钩子：领悟与解锁', () => {
  function makeApi(save: SaveData, notifications: string[] = []): { api: FeatureApi; get: () => SaveData } {
    let state = save;
    const api: FeatureApi = {
      get: () => state,
      transact: (fn) => {
        const p = fn(state);
        const resolved = typeof p === 'function' ? p(state) : p;
        if (resolved) state = { ...state, ...resolved };
      },
      notify: (m) => notifications.push(m),
    };
    return { api, get: () => state };
  }

  /** reset 后重新注册（模块注册与测试隔离）。 */
  function setup(): void {
    resetHooksForTest();
    resetModsForTest();
    registerTitles();
  }

  it('settled 且到达：佩戴称号 insight+1；未到达不加', () => {
    setup();
    const equipped = equip(makeSave(), 'walker');
    const { api, get } = makeApi(equipped);
    runHooks('settled', api, { trip: settledTrip(true), loot: [] });
    expect(get().title?.insight?.walker).toBe(1);
    const { api: api2, get: get2 } = makeApi(equipped);
    runHooks('settled', api2, { trip: settledTrip(false), loot: [] });
    expect(get2().title?.insight?.walker).toBeUndefined();
  });

  it('settled 未佩戴：不写 insight', () => {
    setup();
    const { api, get } = makeApi(makeSave());
    runHooks('settled', api, { trip: settledTrip(true), loot: [] });
    expect(get().title?.insight).toEqual({});
  });

  it('boot：满足条件的新称号写入 unlocked 并 notify', () => {
    setup();
    const notifications: string[] = [];
    const { api, get } = makeApi(makeSave({ stats: { trips: 1 } }), notifications);
    runHooks('boot', api, { now: T0 });
    expect(get().title?.unlocked).toContain('first-step');
    expect(notifications.some((m) => m.includes('初次远行'))).toBe(true);
  });

  it('tick：重复检查不重复解锁', () => {
    setup();
    const save = makeSave({ stats: { trips: 1 }, title: { equipped: null, unlocked: ['first-step'], insight: {} } });
    const { api, get } = makeApi(save);
    runHooks('tick', api, { now: T0 });
    runHooks('tick', api, { now: T0 });
    expect(get().title?.unlocked.filter((id) => id === 'first-step')).toHaveLength(1);
  });
});
