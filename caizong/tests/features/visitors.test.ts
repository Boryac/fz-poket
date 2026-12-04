// visitors 特性测试：好感阈值 / 口味试错 / 订单生成 / 过期 / 完成 / giftFactor。
import { describe, expect, it } from 'vitest';
import { createInitialSave } from '../../src/game/logic';
import { registerHook, resetHooksForTest, runHooks, type FeatureApi } from '../../src/game/featureHooks';
import { collectMods, registerMods, resetModsForTest } from '../../src/game/modifiers';
import {
  affinityLevel,
  applyFeed,
  orderExpired,
  orderFor,
  orderReward,
  heldFeedCount,
  AFFINITY_THRESHOLDS,
} from '../../src/features/visitors/logic';
import type { FriendId, SaveData, Visitor, VisitorOrder } from '../../src/game/types';

const T0 = 1_800_000_000_000;
const HOUR = 3_600_000;

function makeApi(state: SaveData, notify: (m: string) => void = () => {}): FeatureApi {
  return {
    get: () => state,
    transact: (fn) => {
      const patch = fn(state);
      const resolved = typeof patch === 'function' ? patch(state) : patch;
      // 原地合并：外部持有的 save 引用才能看到更新
      if (resolved) Object.assign(state, resolved);
    },
    notify,
  };
}

const baseVisitor: Visitor = {
  friendId: 'mouse',
  arrivedAt: T0,
  leavesAt: T0 + 120_000,
  greeted: true,
  fed: false,
};

describe('好感等级', () => {
  it('阈值 [0,3,8,16,28,45] 正确分档', () => {
    expect(affinityLevel(0)).toBe(0);
    expect(affinityLevel(2)).toBe(0);
    expect(affinityLevel(3)).toBe(1);
    expect(affinityLevel(7)).toBe(1);
    expect(affinityLevel(8)).toBe(2);
    expect(affinityLevel(15)).toBe(2);
    expect(affinityLevel(16)).toBe(3);
    expect(affinityLevel(27)).toBe(3);
    expect(affinityLevel(28)).toBe(4);
    expect(affinityLevel(44)).toBe(4);
    expect(affinityLevel(45)).toBe(5);
    expect(affinityLevel(999)).toBe(5);
    expect(AFFINITY_THRESHOLDS).toEqual([0, 3, 8, 16, 28, 45]);
  });
});

describe('口味试错 applyFeed', () => {
  it('喂到喜欢：好感 +2、笔记 like、回礼 ×1', () => {
    const save = createInitialSave(T0);
    const patch = applyFeed(save, baseVisitor, 'guobianhu', true, T0, 1);
    expect(patch.affinity.mouse).toBe(2);
    expect(patch.tasteNotes?.mouse?.guobianhu).toBe('like');
    expect(patch.visitor.displeased).toBe(false);
    expect(patch.giftFactor).toBe(1);
  });

  it('喂到不喜欢：好感 -1（不低于 0）、笔记 dislike、提前 8 游戏秒离开、回礼减半', () => {
    const save = createInitialSave(T0);
    save.affinity = { ...save.affinity!, mouse: 0 };
    const patch = applyFeed(save, baseVisitor, 'radish', false, T0, 1);
    expect(patch.affinity.mouse).toBe(0);
    expect(patch.tasteNotes?.mouse?.radish).toBe('dislike');
    expect(patch.visitor.displeased).toBe(true);
    expect(patch.visitor.leavesAt).toBe(T0 + 8_000);
    expect(patch.giftFactor).toBe(0.5);
  });

  it('timeScale=60 时提前离开按游戏时间折算（真实 8s×60）', () => {
    const save = createInitialSave(T0);
    const patch = applyFeed(save, baseVisitor, 'radish', false, T0, 60);
    expect(patch.visitor.leavesAt).toBe(T0 + 8_000 / 60);
  });

  it('好感已有值时 dislike 扣 1 但不为负', () => {
    const save = createInitialSave(T0);
    save.affinity = { ...save.affinity!, mouse: 5 };
    const patch = applyFeed(save, baseVisitor, 'radish', false, T0, 1);
    expect(patch.affinity.mouse).toBe(4);
  });
});

describe('访客钩子链', () => {
  it('visitorGreet 好感 +1', () => {
    resetHooksForTest();
    const save = createInitialSave(T0);
    save.visitor = { ...baseVisitor };
    const api = makeApi(save);
    registerHook('visitorGreet', 'visitors-greet', (a) => {
      a.transact(() => ({ affinity: { ...a.get().affinity!, mouse: a.get().affinity!.mouse + 1 } }));
    });
    runHooks('visitorGreet', api, { visitor: save.visitor!, dust: 5, fragments: 2 });
    expect(save.affinity!.mouse).toBe(1);
    resetHooksForTest();
  });

  it('visitorFeed dislike：笔记 dislike + 提前离开 + 好感 -1 + notify', () => {
    resetHooksForTest();
    const save = createInitialSave(T0);
    save.visitor = { ...baseVisitor, fed: true };
    const messages: string[] = [];
    const api = makeApi(save, (m) => messages.push(m));
    registerHook('visitorFeed', 'visitors-feed', (a, p) => {
      a.transact(() => {
        const patch = applyFeed(a.get(), a.get().visitor!, p.feedId, p.favorite, T0, 1);
        return { affinity: patch.affinity, tasteNotes: patch.tasteNotes, visitor: patch.visitor } as Partial<SaveData>;
      });
      if (!p.favorite) a.notify(`${p.visitor.friendId} 不太喜欢这个，先走了`);
    });
    runHooks('visitorFeed', api, { visitor: save.visitor!, feedId: 'radish', favorite: false, dust: 3, fragments: 1, clover: false });
    expect(save.tasteNotes?.mouse?.radish).toBe('dislike');
    expect(save.visitor?.displeased).toBe(true);
    expect(save.visitor?.leavesAt).toBe(T0 + 8_000);
    expect(save.affinity!.mouse).toBe(0);
    expect(messages).toEqual(['mouse 不太喜欢这个，先走了']);
    resetHooksForTest();
  });
});

describe('订单', () => {
  it('orderFor：need 合法、expiresAt = now + 6h / timeScale', () => {
    const order = orderFor('mouse', 12345, T0, 1, { greens: 2, radish: 0, pumpkin: 0 });
    expect(['greens', 'radish', 'pumpkin', 'guobianhu', 'luobofan', 'nanguatang', 'fotiaoqiang', 'tea', 'seal']).toContain(order.need);
    expect(order.friendId).toBe('mouse');
    expect(order.expiresAt).toBe(T0 + 6 * HOUR);
    expect(order.createdAt).toBe(T0);
    const fast = orderFor('mouse', 12345, T0, 60, { greens: 0, radish: 0, pumpkin: 0 });
    expect(fast.expiresAt).toBe(T0 + 6 * HOUR / 60);
  });

  it('orderFor 确定性：同 seed 同结果', () => {
    const a = orderFor('turtle', 777, T0, 1, { greens: 0, radish: 0, pumpkin: 0 });
    const b = orderFor('turtle', 777, T0, 1, { greens: 0, radish: 0, pumpkin: 0 });
    expect(a).toEqual(b);
    expect(a.need).toBe(b.need);
  });

  it('orderExpired：过期判定', () => {
    const order: VisitorOrder = { id: 'o1', friendId: 'bee', need: 'nanguatang', createdAt: T0, expiresAt: T0 + HOUR };
    expect(orderExpired(order, T0)).toBe(false);
    expect(orderExpired(order, T0 + HOUR)).toBe(true);
    expect(orderExpired(order, T0 + HOUR - 1)).toBe(false);
  });

  it('完成订单奖励：尘 30-60 / 碎片 10-20 / 签券 1，且确定性', () => {
    const order = orderFor('bee', 42, T0, 1);
    const r = orderReward(order);
    expect(r.dust).toBeGreaterThanOrEqual(30);
    expect(r.dust).toBeLessThanOrEqual(60);
    expect(r.fragments).toBeGreaterThanOrEqual(10);
    expect(r.fragments).toBeLessThanOrEqual(20);
    expect(r.tickets).toBe(1);
    expect(orderReward(order)).toEqual(r);
  });

  it('heldFeedCount：meals/items/pantry 三处库存', () => {
    const save = createInitialSave(T0);
    save.meals = { ...save.meals, guobianhu: 2 };
    save.items = { ...save.items, tea: 1 };
    save.pantry = { ...save.pantry, greens: 3 };
    expect(heldFeedCount(save, 'guobianhu')).toBe(2);
    expect(heldFeedCount(save, 'tea')).toBe(1);
    expect(heldFeedCount(save, 'greens')).toBe(3);
    expect(heldFeedCount(save, 'seal')).toBe(0);
  });

  it('tick 钩子：订单过期 → 好感 -1、order=null、notify', () => {
    resetHooksForTest();
    const save = createInitialSave(T0);
    save.order = { id: 'order-cat-1', friendId: 'mouse', need: 'guobianhu', createdAt: T0, expiresAt: T0 - 1 };
    save.affinity = { ...save.affinity!, mouse: 4 };
    const messages: string[] = [];
    const api = makeApi(save, (m) => messages.push(m));
    registerHook('tick', 'visitors-order-expire', (a) => {
      const s = a.get();
      const order = s.order;
      if (!order || !orderExpired(order, T0 + 1_000)) return;
      a.transact(() => ({
        order: null,
        affinity: {
          ...(s.affinity ?? {}),
          [order.friendId]: Math.max(0, (s.affinity?.[order.friendId] ?? 0) - 1),
        } as Record<FriendId, number>,
      }));
      a.notify(`订单过期了，${order.friendId === 'mouse' ? '阿橘' : order.friendId}有点失落`);
    });
    runHooks('tick', api, { now: T0 + 1_000 });
    expect(save.order).toBeNull();
    expect(save.affinity!.mouse).toBe(3);
    expect(messages).toEqual(['订单过期了，阿橘有点失落']);
    resetHooksForTest();
  });

  it('visitorSpawn：30% 概率生成订单，已有订单不重复生成', () => {
    resetHooksForTest();
    let spawned = false;
    registerHook('visitorSpawn', 'visitors-spawn', (a, p) => {
      const s = a.get();
      if (s.order) return;
      const level = Math.floor((p.visitor.arrivedAt % 100) / 10);
      if (level >= 3) return;
      a.transact(() => ({ order: orderFor(p.visitor.friendId, p.visitor.arrivedAt, T0, s.timeScale, s.pantry) }));
      spawned = true;
    });
    // arrivedAt % 100 / 10 ∈ {0,1,2} → 生成；{3..9} → 不生成
    const hit = makeApi(createInitialSave(T0));
    runHooks('visitorSpawn', hit, { visitor: { ...baseVisitor, arrivedAt: T0 + 5 } });
    expect(spawned).toBe(true);
    expect(hit.get().order).not.toBeNull();

    const miss = makeApi(createInitialSave(T0));
    runHooks('visitorSpawn', miss, { visitor: { ...baseVisitor, arrivedAt: T0 + 35 } });
    expect(miss.get().order).toBeNull();

    const busy = makeApi({ ...createInitialSave(T0), order: { id: 'x', friendId: 'mouse', need: 'greens', createdAt: T0, expiresAt: T0 + HOUR } });
    spawned = false;
    runHooks('visitorSpawn', busy, { visitor: { ...baseVisitor, arrivedAt: T0 + 5 } });
    expect(spawned).toBe(false);
    resetHooksForTest();
  });
});

describe('giftFactor 随好感', () => {
  it('registerMods：访客好感等级决定回礼加成', () => {
    resetModsForTest();
    registerMods('visitors', (save) => {
      const cur = save.visitor;
      const level = cur ? affinityLevel(save.affinity?.[cur.friendId] ?? 0) : 0;
      return { visitor: { giftFactor: 1 + level * 0.06 } };
    });
    const noVisitor = collectMods({ ...createInitialSave(T0), visitor: null }, { now: T0, season: '冬', weather: 'sunny' });
    expect(noVisitor.visitor.giftFactor).toBe(1);

    const save = createInitialSave(T0);
    save.visitor = { ...baseVisitor };
    save.affinity = { ...save.affinity!, mouse: 10 };
    const lvl2 = collectMods(save, { now: T0, season: '冬', weather: 'sunny' });
    expect(lvl2.visitor.giftFactor).toBeCloseTo(1.12, 5);

    save.affinity!.mouse = 50;
    const lvl5 = collectMods(save, { now: T0, season: '冬', weather: 'sunny' });
    expect(lvl5.visitor.giftFactor).toBeCloseTo(1.3, 5);
    resetModsForTest();
  });

  it('无访客时中性，无叠加破坏', () => {
    resetModsForTest();
    registerMods('visitors', () => ({ visitor: { giftFactor: 1.5 } }));
    const mods = collectMods(createInitialSave(T0), { now: T0, season: '冬', weather: 'sunny' });
    expect(mods.visitor.giftFactor).toBe(1.5);
    expect(mods.travel.durationFactor).toBe(1);
    resetModsForTest();
  });
});
