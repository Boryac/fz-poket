// 四叶草圃特性测试：生长速率、上限停止、离线补算、收取入账、满仓条件、钩子补算。
import { describe, expect, it } from 'vitest';
import {
  advancePatch,
  collectClover,
  isPatchFull,
  nextCloverIn,
  CLOVER_GROW_MS,
  CLOVER_PATCH_MAX,
} from '../../src/features/clover/logic';
import { registerHook, resetHooksForTest, runHooks, type FeatureApi } from '../../src/game/featureHooks';
import { createInitialSave } from '../../src/game/logic';
import type { SaveData } from '../../src/game/types';

const T0 = 1_800_000_000_000;
const HOUR = 3_600_000;

describe('advancePatch 生长', () => {
  it('每 3 游戏小时长 1 株', () => {
    const patch = { amount: 0, updatedAt: T0 };
    const after3h = advancePatch(patch, T0 + 3 * HOUR, 1);
    expect(after3h.amount).toBe(1);
    expect(after3h.updatedAt).toBe(T0 + 3 * HOUR);
    const after6h = advancePatch(after3h, T0 + 6 * HOUR, 1);
    expect(after6h.amount).toBe(2);
  });

  it('不足一个周期不生长，且保留已积累进度（锚点不推进）', () => {
    const next = advancePatch({ amount: 0, updatedAt: T0 }, T0 + HOUR, 1);
    expect(next.amount).toBe(0);
    expect(next.updatedAt).toBe(T0);
  });

  it('页面打开时连续 4 秒 tick 能累计到 3 小时并长 1 株', () => {
    let patch = { amount: 0, updatedAt: T0 };
    for (let t = T0 + 4_000; t <= T0 + 3 * HOUR; t += 4_000) {
      patch = advancePatch(patch, t, 1);
    }
    expect(patch.amount).toBe(1);
    expect(patch.updatedAt).toBe(T0 + 3 * HOUR);
  });

  it('生长后保留不足一段的剩余进度', () => {
    const after4h = advancePatch({ amount: 0, updatedAt: T0 }, T0 + 4 * HOUR, 1);
    expect(after4h.amount).toBe(1);
    expect(after4h.updatedAt).toBe(T0 + 3 * HOUR);
    const after6h = advancePatch(after4h, T0 + 6 * HOUR, 1);
    expect(after6h.amount).toBe(2);
  });

  it('timeScale 放大游戏时间：真实 1 小时 ×60 = 60 游戏小时 → 20 株封顶', () => {
    const next = advancePatch({ amount: 0, updatedAt: T0 }, T0 + HOUR, 60);
    expect(next.amount).toBe(20);
  });

  it('满仓后不再生长，但 updatedAt 继续推进', () => {
    const full = { amount: CLOVER_PATCH_MAX, updatedAt: T0 };
    const next = advancePatch(full, T0 + 24 * HOUR, 1);
    expect(next.amount).toBe(CLOVER_PATCH_MAX);
    expect(next.updatedAt).toBe(T0 + 24 * HOUR);
  });

  it('补算跨多个 3 小时段一次到位', () => {
    const next = advancePatch({ amount: 1, updatedAt: T0 }, T0 + 9 * HOUR, 1);
    expect(next.amount).toBe(4);
  });
});

describe('收取入账', () => {
  it('收取把 amount 加入 items.clover 并清零草圃', () => {
    const patch = { amount: 5, updatedAt: T0 };
    const next = collectClover(patch, { food: 1, clover: 2 });
    expect(next.amount).toBe(5);
    expect(next.cloverPatch.amount).toBe(0);
    expect(next.items.clover).toBe(7);
  });

  it('空圃收取无事发生', () => {
    const next = collectClover({ amount: 0, updatedAt: T0 }, { clover: 1 });
    expect(next.amount).toBe(0);
    expect(next.items.clover).toBe(1);
    expect(next.cloverPatch.amount).toBe(0);
  });

  it('收取后从满仓重新开始生长', () => {
    const collected = collectClover({ amount: CLOVER_PATCH_MAX, updatedAt: T0 }, {});
    const regrow = advancePatch(collected.cloverPatch, collected.cloverPatch.updatedAt + CLOVER_GROW_MS, 1);
    expect(regrow.amount).toBe(1);
  });
});

describe('倒计时与满仓条件', () => {
  it('下一株倒计时按游戏时间折算', () => {
    const patch = { amount: 0, updatedAt: T0 };
    expect(nextCloverIn(patch, T0 + HOUR, 1)).toBe(2 * HOUR);
    // timeScale=60：真实 1 小时=60 游戏小时，正好跨过 20 个整段 → 下一株是完整 3 游戏小时
    expect(nextCloverIn(patch, T0 + HOUR, 60)).toBe(3 * HOUR / 60);
  });

  it('满仓提示条件 isPatchFull', () => {
    expect(isPatchFull({ amount: CLOVER_PATCH_MAX, updatedAt: T0 }, T0, 1)).toBe(true);
    expect(isPatchFull({ amount: 19, updatedAt: T0 }, T0 + 3 * HOUR, 1)).toBe(true);
    expect(isPatchFull({ amount: 19, updatedAt: T0 }, T0 + HOUR, 1)).toBe(false);
  });

  it('满仓时倒计时为 0', () => {
    expect(nextCloverIn({ amount: CLOVER_PATCH_MAX, updatedAt: T0 }, T0, 1)).toBe(0);
  });
});

describe('tick 钩子补算', () => {
  it('tick 钩子按最新状态补算草圃（函数补丁）', () => {
    resetHooksForTest();
    let state: SaveData = { ...createInitialSave(T0), cloverPatch: { amount: 1, updatedAt: T0 } } as SaveData;
    const api: FeatureApi = {
      get: () => state,
      transact: (fn) => {
        const p = fn(state);
        const resolved = typeof p === 'function' ? p(state) : p;
        if (resolved) state = { ...state, ...resolved };
      },
      notify: () => {},
    };
    registerHook('tick', 'clover-grow', (a) => {
      const now = T0 + 3 * HOUR;
      const timeScale = a.get().timeScale;
      a.transact((cur) => ({ cloverPatch: advancePatch(cur.cloverPatch ?? { amount: 0, updatedAt: now }, now, timeScale) }));
    });
    runHooks('tick', api, { now: T0 + 3 * HOUR });
    expect(state.cloverPatch?.amount).toBe(2);
    resetHooksForTest();
  });
});
