// v0.4 契约测试：旧档迁移 / saveOf 往返 / 中性修正 / 钩子链 / 季节天气确定性。
import { describe, expect, it } from 'vitest';
import { createInitialSave, pickRandomTrip, resolveTrip } from '../../src/game/logic';
import { normalizeSave, saveOf } from '../../src/game/store';
import { collectMods, NEUTRAL_MODS, registerMods, resetModsForTest } from '../../src/game/modifiers';
import { registerHook, resetHooksForTest, runHooks, type FeatureApi } from '../../src/game/featureHooks';
import { seasonOf, weatherOf } from '../../src/game/calendar';
import type { PackItem, SaveData } from '../../src/game/types';

const T0 = 1_800_000_000_000;
const HOUR = 3_600_000;

describe('v0.4 存档契约', () => {
  it('createInitialSave 带全部 v0.4 默认字段', () => {
    const s = createInitialSave(T0);
    expect(s.title).toEqual({ equipped: null, unlocked: [], insight: {} });
    expect(s.tickets).toBe(0);
    expect(s.goldTickets).toBe(0);
    expect(s.cloverPatch).toEqual({ amount: 0, updatedAt: T0 });
    expect(s.mood).toEqual({ value: 60, updatedAt: T0 });
    expect(s.wall).toEqual([null, null, null]);
    expect(s.stamps).toEqual({});
    expect(s.settings).toEqual({ clarity: false });
    expect(s.monthly?.trips).toBe(0);
  });

  it('v0.3 旧档 normalize 后补齐新字段且不丢旧数据', () => {
    const old = createInitialSave(T0) as SaveData & Record<string, unknown>;
    // 模拟 v0.3 存档：删掉所有 v0.4 字段
    for (const k of ['title', 'tickets', 'goldTickets', 'lotteryPity', 'charms', 'cloverPatch', 'affinity', 'tasteNotes', 'mood', 'wall', 'order', 'stamps', 'monthly', 'monthlyArchive', 'settings']) {
      delete old[k];
    }
    old.dust = 123;
    old.postcards = ['postcard-n-01-yushan-winter'];
    const migrated = normalizeSave(old, T0 + HOUR);
    expect(migrated.dust).toBe(123);
    expect(migrated.postcards).toEqual(['postcard-n-01-yushan-winter']);
    expect(migrated.title?.equipped).toBeNull();
    expect(migrated.wall).toEqual([null, null, null]);
    expect(migrated.affinity?.turtle).toBe(0);
  });

  it('saveOf 往返不丢 v0.4 字段', () => {
    const s = createInitialSave(T0);
    s.tickets = 7;
    s.goldTickets = 2;
    s.charms = ['charm-a'];
    s.title = { equipped: 'walker', unlocked: ['walker', 'first-step'], insight: { walker: 2 } };
    s.wall = ['postcard-n-01-yushan-winter', null, null];
    s.stamps = { gulou: { firstAt: T0, count: 3 } };
    s.affinity = { ...s.affinity!, turtle: 4 };
    s.tasteNotes = { turtle: { luobofan: 'like' } };
    s.mood = { value: 82, updatedAt: T0 };
    s.cloverPatch = { amount: 12, updatedAt: T0 };
    s.settings = { clarity: true };
    const round = normalizeSave(JSON.parse(JSON.stringify(saveOf(s))) as SaveData, T0);
    expect(round.tickets).toBe(7);
    expect(round.goldTickets).toBe(2);
    expect(round.charms).toEqual(['charm-a']);
    expect(round.title).toEqual(s.title);
    expect(round.wall).toEqual(s.wall);
    expect(round.stamps).toEqual(s.stamps);
    expect(round.affinity?.turtle).toBe(4);
    expect(round.tasteNotes?.turtle?.luobofan).toBe('like');
    expect(round.mood?.value).toBe(82);
    expect(round.cloverPatch?.amount).toBe(12);
    expect(round.settings?.clarity).toBe(true);
  });
});

describe('v0.4 修正管线', () => {
  it('无注册时全中性，旧掉落结果不变', () => {
    resetModsForTest();
    const mods = collectMods(createInitialSave(T0), { now: T0, season: '冬', weather: 'sunny' });
    expect(mods).toEqual(NEUTRAL_MODS);
    const input = { destinationId: 'gulou', durationMs: 3 * HOUR, packed: ['food'] as PackItem[], ownedPostcards: [], visitedRegions: [], seed: 42 };
    expect(resolveTrip({ ...input })).toEqual(resolveTrip({ ...input, mods: NEUTRAL_MODS }));
    expect(pickRandomTrip(1, ['food'], 42)).toEqual(pickRandomTrip(1, ['food'], 42, NEUTRAL_MODS));
  });

  it('注册修正被合并并夹在护栏内', () => {
    resetModsForTest();
    registerMods('test-a', () => ({ travel: { rarityTilt: 0.4, seasonBoost: 1.8 }, garden: { yieldFactor: 1.3 } }));
    registerMods('test-b', () => ({ travel: { rarityTilt: 0.9 }, visitor: { giftFactor: 5 } }));
    const mods = collectMods(createInitialSave(T0), { now: T0, season: '冬', weather: 'rain' });
    expect(mods.travel.rarityTilt).toBe(1); // 0.4+0.9=1.3 → clamp 1
    expect(mods.travel.seasonBoost).toBe(1.8);
    expect(mods.garden.yieldFactor).toBe(1.3);
    expect(mods.visitor.giftFactor).toBe(3); // clamp
    resetModsForTest();
  });

  it('季节权重只加成当季明信片', () => {
    resetModsForTest();
    const mods = { ...NEUTRAL_MODS, travel: { ...NEUTRAL_MODS.travel, seasonBoost: 2.5 } };
    // 鼓楼区冬季卡：postcard-n-01-yushan-winter / sr-01-nanhoujie-winter
    let winterHits = 0;
    for (let seed = 1; seed <= 200; seed++) {
      const loot = resolveTrip({ destinationId: 'gulou', durationMs: 4 * HOUR, packed: ['food'], ownedPostcards: [], visitedRegions: [], seed, mods, season: '冬' });
      const ids = loot.filter((l) => l.kind === 'postcard').map((l) => l.postcardId!);
      if (ids.some((id) => id.includes('winter'))) winterHits++;
    }
    let plainHits = 0;
    for (let seed = 1; seed <= 200; seed++) {
      const loot = resolveTrip({ destinationId: 'gulou', durationMs: 4 * HOUR, packed: ['food'], ownedPostcards: [], visitedRegions: [], seed, season: '冬' });
      const ids = loot.filter((l) => l.kind === 'postcard').map((l) => l.postcardId!);
      if (ids.some((id) => id.includes('winter'))) plainHits++;
    }
    expect(winterHits).toBeGreaterThan(plainHits);
  });
});

describe('v0.4 特性钩子', () => {
  it('钩子链用函数补丁时基于最新状态，不互相覆盖', () => {
    resetHooksForTest();
    let state = { tickets: 0 } as unknown as SaveData;
    const api: FeatureApi = {
      get: () => state,
      transact: (fn) => {
        const p = fn(state);
        const resolved = typeof p === 'function' ? p(state) : p;
        if (resolved) state = { ...state, ...resolved };
      },
      notify: () => {},
    };
    registerHook('tick', 'a', (a) => a.transact(() => (cur) => ({ tickets: (cur.tickets ?? 0) + 1 })));
    registerHook('tick', 'b', (a) => a.transact(() => (cur) => ({ tickets: (cur.tickets ?? 0) + 10 })));
    runHooks('tick', api, { now: T0 });
    expect(state.tickets).toBe(11);
    resetHooksForTest();
  });

  it('单个钩子抛错不影响其他钩子', () => {
    resetHooksForTest();
    let ran = false;
    registerHook('tick', 'bad', () => { throw new Error('boom'); });
    registerHook('tick', 'good', () => { ran = true; });
    const api: FeatureApi = { get: () => createInitialSave(T0), transact: () => {}, notify: () => {} };
    runHooks('tick', api, { now: T0 });
    expect(ran).toBe(true);
    resetHooksForTest();
  });
});

describe('季节与天气', () => {
  it('按真实月份分四季', () => {
    expect(seasonOf(new Date(2026, 2, 15).getTime())).toBe('春');
    expect(seasonOf(new Date(2026, 6, 15).getTime())).toBe('夏');
    expect(seasonOf(new Date(2026, 9, 15).getTime())).toBe('秋');
    expect(seasonOf(new Date(2026, 11, 15).getTime())).toBe('冬');
  });

  it('同一天天气确定，不同天有分布', () => {
    const day = new Date(2026, 6, 15).getTime();
    expect(weatherOf(day)).toBe(weatherOf(day + 60_000));
    const kinds = new Set<string>();
    for (let d = 0; d < 60; d++) kinds.add(weatherOf(day + d * 24 * HOUR));
    expect(kinds.size).toBeGreaterThanOrEqual(3);
  });
});