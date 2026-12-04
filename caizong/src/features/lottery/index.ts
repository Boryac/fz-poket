// 福签模块入口：出行归来 / 招待成功发签券，背包插槽 + 福签 Sheet + Hub。
import { registerHook, type FeatureApi } from '../../game/featureHooks';
import { registerSheet, registerSlot, registerHub } from '../slots';
import { hashSeed, localDateKey } from '../../game/logic';
import { grantTickets } from './logic';
import { WalletPanel } from './WalletPanel';
import { LotterySheet } from './LotterySheet';

/** 发券：受每日上限约束，超出部分丢弃。 */
function grant(api: FeatureApi, n: number, msg: string): void {
  const save = api.get();
  const outcome = grantTickets(save, n, Date.now());
  if (outcome.granted <= 0) {
    api.notify('今日签券已达上限，明天再来');
    return;
  }
  api.transact(() => ({
    tickets: (save.tickets ?? 0) + outcome.granted,
    stats: {
      ...save.stats,
      ticketsToday: (save.stats?.ticketsToday ?? 0) + outcome.granted,
      ticketsDate: localDateKey(Date.now()),
    },
  }));
  api.notify(`${msg}${outcome.granted} 张签券`);
}

registerHook('settled', 'lottery', (api, payload) => {
  // 出行归来：1-2 张签券（按行程 id 确定性派生，同一结果稳定）
  const seed = `settled-${payload.trip.id}`;
  const bonus = hashSeed(seed) % 2; // 0 或 1
  grant(api, 1 + bonus, '出行归来，');
});

registerHook('visitorFeed', 'lottery', (api) => {
  grant(api, 1, '招待成功，');
});

registerSlot('bag', 10, WalletPanel);
registerSheet({ id: 'lottery', title: '福签', wide: true, component: LotterySheet });
registerHub({ id: 'lottery', label: '福签', hint: '5 券一抽' });
