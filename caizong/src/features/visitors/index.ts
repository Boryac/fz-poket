// visitors 特性入口：好感 / 口味试错 / 访客订单（Hub 入口指向有效的口味笔记 Sheet，移除无 Sheet 的死入口）。
import { registerHook } from '../../game/featureHooks';
import { registerMods } from '../../game/modifiers';
import { registerHub, registerSheet, registerSlot } from '../../features/slots';
import { FRIENDS } from '../../game/data';
import type { FriendId, SaveData } from '../../game/types';
import { affinityLevel, applyFeed, orderExpired, orderFor } from './logic';
import { VisitorNotesPanel } from './VisitorNotesPanel';
import { OrderCard } from './OrderCard';
import { TasteSheet } from './TasteSheet';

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
    api.notify(`${FRIENDS[p.visitor.friendId].name}不太喜欢，先走了`);
  }
});

registerHook('visitorSpawn', 'visitors-spawn', (api, p) => {
  const s = api.get();
  if (s.order) return;
  const level = Math.floor((p.visitor.arrivedAt % 100) / 10);
  if (level >= 3) return;
  api.transact(() => ({ order: orderFor(p.visitor.friendId, p.visitor.arrivedAt, Date.now(), s.timeScale, s.pantry) }));
});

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
  api.notify(`${FRIENDS[order.friendId].name}的订单已过期`);
});

registerMods('visitors', (save) => {
  const curVisitor = save.visitor;
  const level = curVisitor ? affinityLevel(save.affinity?.[curVisitor.friendId] ?? 0) : 0;
  return { visitor: { giftFactor: 1 + level * 0.06 } };
});

registerSlot('visitor', 10, VisitorNotesPanel);
registerSlot('homePanel', 20, OrderCard);
registerSheet({ id: 'taste', title: '口味笔记', wide: true, component: TasteSheet });
registerHub({ id: 'taste', label: '口味笔记' });
