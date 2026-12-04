// visitors 特性入口：好感 / 口味试错 / 访客订单。
// 注册 hooks / mods / slots / sheets / hub；由 features/index.ts 集成 import。
import { registerHook } from '../../game/featureHooks';
import { registerMods } from '../../game/modifiers';
import { registerHub, registerSheet, registerSlot } from '../../features/slots';
import { FRIENDS } from '../../game/data';
import type { FriendId, SaveData } from '../../game/types';
import { affinityLevel, applyFeed, orderExpired, orderFor } from './logic';
import { VisitorNotesPanel } from './VisitorNotesPanel';
import { OrderCard } from './OrderCard';
import { TasteSheet } from './TasteSheet';

/** 打招呼好感 +1 */
registerHook('visitorGreet', 'visitors-greet', (api) => {
  api.transact((s) => {
    const v = s.visitor;
    if (!v) return;
    return {
      affinity: {
        ...(s.affinity ?? {}),
        [v.friendId]: (s.affinity?.[v.friendId] ?? 0) + 1,
      } as Record<FriendId, number>,
    };
  });
});

/** 口味试错：写好感 / 笔记 / 不高兴提前走 */
registerHook('visitorFeed', 'visitors-feed', (api, p) => {
  api.transact((s) => {
    const v = s.visitor;
    if (!v || v.friendId !== p.visitor.friendId) return;
    const patch = applyFeed(s, v, p.feedId, p.favorite, Date.now(), s.timeScale);
    return {
      affinity: patch.affinity,
      tasteNotes: patch.tasteNotes,
      visitor: { displeased: patch.visitor.displeased, leavesAt: patch.visitor.leavesAt },
    } as Partial<SaveData>;
  });
  if (!p.favorite) {
    api.notify(`${FRIENDS[p.visitor.friendId].name} 不太喜欢这个，先走了`);
  }
});

/** 串门时 30% 概率留下订单（seeded by arrivedAt；已有订单则不生成） */
registerHook('visitorSpawn', 'visitors-spawn', (api, p) => {
  const s = api.get();
  if (s.order) return;
  const level = Math.floor((p.visitor.arrivedAt % 100) / 10); // 0-9，0-2 → 30%
  if (level >= 3) return;
  api.transact(() => ({ order: orderFor(p.visitor.friendId, p.visitor.arrivedAt, Date.now(), s.timeScale, s.pantry) }));
});

/** 订单过期：好感 -1（不生病），清空订单 */
registerHook('tick', 'visitors-order-expire', (api) => {
  const s = api.get();
  const order = s.order;
  if (!order || !orderExpired(order, Date.now())) return;
  api.transact(() => ({
    order: null,
    affinity: {
      ...(s.affinity ?? {}),
      [order.friendId]: Math.max(0, (s.affinity?.[order.friendId] ?? 0) - 1),
    } as Record<FriendId, number>,
  }));
  api.notify(`订单过期了，${FRIENDS[order.friendId].name}有点失落`);
});

/** 回礼随好感等级加成 */
registerMods('visitors', (save) => {
  const curVisitor = save.visitor;
  const level = curVisitor ? affinityLevel(save.affinity?.[curVisitor.friendId] ?? 0) : 0;
  return { visitor: { giftFactor: 1 + level * 0.06 } };
});

registerSlot('visitor', 10, VisitorNotesPanel);
registerSlot('homePanel', 20, OrderCard);
registerSheet({ id: 'taste', title: '口味笔记', wide: true, component: TasteSheet });
registerHub({ id: 'orders', label: '访客订单', hint: '喂对食材，好感 +2' });
