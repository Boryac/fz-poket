// 首页信息面板插槽：当前访客订单（有订单才渲染）。完成订单=扣料+奖励+好感+2。
import { useEffect, useState } from 'react';
import { useGame } from '../../game/store';
import { FRIENDS, MEALS, SEEDS, isMealId } from '../../game/data';
import type { FeedId, FriendId, SeedId, VisitorOrder } from '../../game/types';
import { orderExpired, orderReward, heldFeedCount, consumeFeed } from './logic';
import './visitors.css';

function feedLabel(id: FeedId): string {
  if (isMealId(id)) return MEALS[id].name;
  if (id === 'tea') return '茉莉花茶';
  if (id === 'seal') return '寿山石印章';
  return SEEDS[id as SeedId].name;
}

function remainingText(order: VisitorOrder, now: number): string {
  const ms = Math.max(0, order.expiresAt - now);
  const total = Math.ceil(ms / 1000);
  const m = Math.floor(total / 60);
  const s = total % 60;
  return m > 0 ? `${m} 分 ${s} 秒` : `${s} 秒`;
}

export function OrderCard({ notify }: { notify: (msg: string) => void; openSheet: (id: string) => void }) {
  const order = useGame((s) => s.order);
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (!order) return;
    const timer = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(timer);
  }, [order]);

  if (!order || orderExpired(order, now)) return null;

  const friend = FRIENDS[order.friendId];
  const reward = orderReward(order);

  const deliver = () => {
    const state = useGame.getState();
    if (!state.order || state.order.id !== order.id) return;
    if (heldFeedCount(state, order.need) <= 0) {
      notify(`家里没有${feedLabel(order.need)}，先去备一点吧。`);
      return;
    }
    state.transact((s) => ({
      ...consumeFeed(s, order.need),
      dust: s.dust + reward.dust,
      fragments: s.fragments + reward.fragments,
      tickets: (s.tickets ?? 0) + reward.tickets,
      order: null,
      affinity: {
        ...(s.affinity ?? {}),
        [order.friendId]: (s.affinity?.[order.friendId] ?? 0) + 2,
      } as Record<FriendId, number>,
      stats: {
        ...(s.stats ?? {}),
        orders: (s.stats.orders ?? 0) + 1,
        ticketsToday: (s.stats.ticketsToday ?? 0) + 1,
        ticketsDate: s.stats.ticketsDate ?? new Date().toISOString().slice(0, 10),
      },
    }));
    notify(`${friend.name}吃到了${feedLabel(order.need)}，好感 +2`);
  };

  return (
    <div className="cz-visitors-order">
      <div className="cz-visitors-order-head">
        <b>
          {friend.name}想吃 · {feedLabel(order.need)}
        </b>
        <small>剩 {remainingText(order, now)}</small>
      </div>
      <div className="cz-visitors-order-reward">
        <span>尘 +{reward.dust}</span>
        <span>碎片 +{reward.fragments}</span>
        <span>签券 +{reward.tickets}</span>
      </div>
      <button className="cz-visitors-order-btn" onClick={deliver}>
        交给它
      </button>
    </div>
  );
}
