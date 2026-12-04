// collection 模块测试：集章护照进度/排序、月度回顾行/分享文案、guide 解锁条件、settled 钩子。
import { describe, expect, it } from 'vitest';
import { DESTINATIONS } from '../../src/game/data';
import type { LootEntry, SaveData, Trip } from '../../src/game/types';
import { createInitialSave } from '../../src/game/logic';
import { runHooks, type FeatureApi } from '../../src/game/featureHooks';
// 副作用导入：注册 settled 钩子与插槽/Sheet/Hub
import '../../src/features/collection';
import {
  GUIDE_TITLE_ID,
  passportProgress,
  reviewSummary,
  shareText,
  shouldUnlockGuide,
  stampList,
} from '../../src/features/collection/logic';

const T0 = 1_800_000_000_000;
const HOUR = 3_600_000;
const SETTLED = { trip: null as unknown as Trip, loot: [] as LootEntry[] };

function makeSave(overrides: Partial<SaveData> = {}): SaveData {
  return { ...createInitialSave(T0), ...overrides };
}

function allStamps(): Record<string, { firstAt: number; count: number }> {
  const stamps: Record<string, { firstAt: number; count: number }> = {};
  for (const dest of DESTINATIONS) stamps[dest.id] = { firstAt: T0, count: 1 };
  return stamps;
}

/** 模拟 store.transact：对象补丁直接合并，函数补丁基于最新状态。 */
function makeApi(state: SaveData): { api: FeatureApi; notified: string[] } {
  const notified: string[] = [];
  const api: FeatureApi = {
    get: () => state,
    transact: (fn) => {
      const patch = fn(state);
      const resolved = typeof patch === 'function' ? patch(state) : patch;
      if (resolved) Object.assign(state, resolved);
    },
    notify: (msg) => notified.push(msg),
  };
  return { api, notified };
}

describe('集章护照', () => {
  it('passportProgress：空护照 0/13，未集齐', () => {
    expect(passportProgress({})).toEqual({ stamped: 0, total: 13, complete: false });
  });

  it('passportProgress：12/13 未集齐，13/13 集齐', () => {
    const stamps = allStamps();
    delete stamps.pingtan;
    expect(passportProgress(stamps)).toEqual({ stamped: 12, total: 13, complete: false });
    expect(passportProgress(allStamps()).complete).toBe(true);
  });

  it('stampList：按 tier 升序，未盖为 null，已盖带首盖时间与次数', () => {
    const stamps: Record<string, { firstAt: number; count: number }> = {
      pingtan: { firstAt: T0 + 2 * HOUR, count: 3 }, // tier 3
      gulou: { firstAt: T0 + 1 * HOUR, count: 2 }, // tier 1
      minqing: { firstAt: T0 + 30 * 60_000, count: 1 }, // tier 3
    };
    const list = stampList(stamps);
    expect(list).toHaveLength(DESTINATIONS.length);
    // 已盖章的条目按 tier 升序；未盖章的 null 散布其间，不参与序位
    const stampedTiers = list.filter((e) => !!e).map((e) => (e as { tier: number }).tier);
    expect([...stampedTiers].sort((a, b) => a - b)).toEqual(stampedTiers);
    expect(list[0]).toMatchObject({ dest: 'gulou', name: '鼓楼区', tier: 1, firstAt: T0 + HOUR, count: 2 });
    expect(list.find((e) => e?.dest === 'pingtan')).toMatchObject({ firstAt: T0 + 2 * HOUR, count: 3 });
    expect(list.find((e) => e?.dest === 'jinan')).toBeUndefined();
  });

  it('shouldUnlockGuide：集齐且未解锁才为 true', () => {
    expect(shouldUnlockGuide(allStamps(), [])).toBe(true);
    expect(shouldUnlockGuide(allStamps(), [GUIDE_TITLE_ID])).toBe(false);
    const partial = allStamps();
    delete partial.fuqing;
    expect(shouldUnlockGuide(partial, [])).toBe(false);
  });
});

describe('月度回顾', () => {
  it('reviewSummary：七行展示行，键与值齐全', () => {
    const rows = reviewSummary({
      month: '2026-11',
      trips: 5,
      postcards: 3,
      regions: ['gulou', 'taijiang'],
      meals: 2,
      visits: 4,
      tickets: 6,
      dust: 120,
    });
    expect(rows.map((r) => r.key)).toEqual(['trips', 'postcards', 'regions', 'meals', 'visits', 'tickets', 'dust']);
    expect(rows.map((r) => r.value)).toEqual(['5 次', '3 张', '2 个', '2 份', '4 位', '6 张', '120']);
  });

  it('shareText：默认「本月」，含出行/明信片/新区县且 ≤80 字', () => {
    const text = shareText({
      month: '2026-11',
      trips: 6,
      postcards: 4,
      regions: ['gulou', 'taijiang'],
      meals: 0,
      visits: 0,
      tickets: 0,
      dust: 0,
    });
    expect(text).toContain('本月');
    expect(text).toContain('6 次');
    expect(text).toContain('4 张');
    expect(text).toContain('2 个区县');
    expect(text.length).toBeLessThanOrEqual(80);
  });

  it('shareText：无新区县不带盖章句；归档月可用自定义标签', () => {
    const noRegion = shareText({ month: '2026-10', trips: 1, postcards: 0, regions: [], meals: 0, visits: 0, tickets: 0, dust: 0 });
    expect(noRegion).toBe('本月菜总出门 1 次，寄回 0 张明信片。');
    expect(noRegion).not.toContain('区县');
    expect(shareText({ month: '2026-10', trips: 1, postcards: 0, regions: [], meals: 0, visits: 0, tickets: 0, dust: 0 }, '10 月')).toContain('10 月');
  });
});

describe('settled 钩子：集齐解锁 guide', () => {
  it('集齐 13 且未解锁 → unlocked 加入 guide 并 notify', () => {
    const state = makeSave({ stamps: allStamps(), title: { equipped: null, unlocked: [], insight: {} } });
    const { api, notified } = makeApi(state);
    runHooks('settled', api, SETTLED);
    expect(state.title?.unlocked).toContain(GUIDE_TITLE_ID);
    expect(state.title?.unlocked.filter((id) => id === GUIDE_TITLE_ID)).toHaveLength(1);
    expect(notified).toEqual(['集齐十三区县，获得称号：榕城向导']);
  });

  it('未集齐 / 已解锁 guide → 不解锁、不 notify', () => {
    const partial = allStamps();
    delete partial.fuqing;
    const state = makeSave({ stamps: partial, title: { equipped: null, unlocked: [], insight: {} } });
    const { api, notified } = makeApi(state);
    runHooks('settled', api, SETTLED);
    expect(state.title?.unlocked).toEqual([]);
    expect(notified).toEqual([]);

    const state2 = makeSave({ stamps: allStamps(), title: { equipped: null, unlocked: [GUIDE_TITLE_ID], insight: {} } });
    const { api: api2, notified: notified2 } = makeApi(state2);
    runHooks('settled', api2, SETTLED);
    expect(state2.title?.unlocked.filter((id) => id === GUIDE_TITLE_ID)).toHaveLength(1);
    expect(notified2).toEqual([]);
  });
});
