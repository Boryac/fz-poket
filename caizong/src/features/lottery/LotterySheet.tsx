// 福签 Sheet：券数 / 保底进度 / 单抽十连 / 结果列表 / 签文收藏 / 金签兑换。
import { useState, type ComponentType } from 'react';
import { useGame } from '../../game/store';
import { InfoTip } from '../../components/InfoTip';
import {
  TicketIcon,
  StarIcon,
  CloverIcon,
  FoodIcon,
  SproutIcon,
  DustIcon,
  FragmentIcon,
} from '../../components/Icons';
import {
  CHARMS,
  DRAW_TEN_TICKETS,
  DRAW_TICKETS,
  GOLD_TICKETS_PER_RARE,
  CHARM_RARITY_LABEL,
  type LootItem,
} from './data';
import { drawOnce, drawTen, redeemRareCharm, pityProgress } from './logic';
import './lottery.css';

interface Props {
  notify: (msg: string) => void;
  close: () => void;
}

const LOOT_ICON: Record<string, ComponentType<{ size?: number }>> = {
  clover: CloverIcon,
  meal: FoodIcon,
  seed: SproutIcon,
  dust: DustIcon,
  fragment: FragmentIcon,
  charm: StarIcon,
};

function lootName(reward: LootItem): string {
  switch (reward.kind) {
    case 'clover':
      return `四叶草×${reward.amount ?? 1}`;
    case 'meal':
      return '随机便当×1';
    case 'seed':
      return '随机种子×2';
    case 'dust':
      return `尘×${reward.amount}`;
    case 'fragment':
      return `碎片×${reward.amount}`;
    case 'charm':
      return '签文×1';
    default:
      return '';
  }
}

function LootList({ rewards }: { rewards: LootItem[] }) {
  if (rewards.length === 0) return null;
  return (
    <ul className="cz-lottery-loot">
      {rewards.map((reward, i) => {
        const Icon = LOOT_ICON[reward.kind];
        const rare = reward.kind === 'charm' && reward.rarity === 'rare';
        return (
          <li key={`${reward.kind}-${i}`} className={rare ? 'cz-lottery-loot-item rare' : 'cz-lottery-loot-item'}>
            <span className="cz-lottery-loot-icon">{Icon ? <Icon size={18} /> : null}</span>
            <b>{lootName(reward)}</b>
            {rare && <em className="cz-lottery-loot-tag">珍</em>}
          </li>
        );
      })}
    </ul>
  );
}

export function LotterySheet({ notify, close: _close }: Props) {
  const tickets = useGame((s) => s.tickets ?? 0);
  const goldTickets = useGame((s) => s.goldTickets ?? 0);
  const charms = useGame((s) => s.charms ?? []);
  const pity = useGame((s) => pityProgress(s));
  const [results, setResults] = useState<LootItem[] | null>(null);

  const canSingle = tickets >= DRAW_TICKETS;
  const canTen = tickets >= DRAW_TEN_TICKETS;

  const doDraw = (ten: boolean) => {
    const save = useGame.getState();
    const outcome = ten
      ? drawTen(save, `lottery-${Date.now()}`)
      : drawOnce(save, `lottery-${Date.now()}`);
    if (!outcome) {
      notify(ten ? '签券不够抽十次' : '签券不够抽一次');
      return;
    }
    useGame.getState().transact(() => outcome.save);
    setResults(outcome.rewards);
  };

  const redeemable = CHARMS.filter((c) => c.rarity === 'rare' && !charms.includes(c.id));

  const redeem = (charmId: string) => {
    const outcome = redeemRareCharm(useGame.getState(), charmId);
    if (!outcome.ok) {
      notify(outcome.reason ?? '兑换失败');
      return;
    }
    useGame.getState().transact(() => outcome.save);
    notify('珍签到手');
  };

  return (
    <div className="cz-lottery">
      <header className="cz-lottery-head">
        <span className="cz-lottery-chip">
          <TicketIcon size={16} />
          <b>{tickets}</b>
          <small>签券</small>
        </span>
        <span className="cz-lottery-chip cz-lottery-chip-gold">
          <StarIcon size={16} />
          <b>{goldTickets}</b>
          <small>金签</small>
        </span>
        <span className="cz-lottery-pity">
          保底 <b>{pity}</b>/10
        </span>
      </header>

      <div className="cz-lottery-actions">
        <button
          className="btn primary"
          disabled={!canSingle}
          onClick={() => doDraw(false)}
          title={canSingle ? '' : '签券不够'}
        >
          抽一次（5 券）
        </button>
        <button
          className="btn"
          disabled={!canTen}
          onClick={() => doDraw(true)}
          title={canTen ? '' : '签券不够'}
        >
          抽十次（50 券）
        </button>
      </div>

      {results && (
        <section className="cz-lottery-result">
          <div className="section-title">
            <b>这一抽</b>
          </div>
          <LootList rewards={results} />
        </section>
      )}

      <section className="cz-lottery-collection">
        <div className="section-title">
          <b>签文收藏</b>
          <InfoTip
            text="重复的签文自动换成金签；10 张金签可换 1 张指定珍签。"
            label="金签说明"
          />
        </div>
        <div className="cz-lottery-grid">
          {CHARMS.map((charm) => {
            const owned = charms.includes(charm.id);
            return (
              <div
                key={charm.id}
                className={owned ? 'cz-lottery-cell owned' : 'cz-lottery-cell'}
                style={owned ? undefined : { background: charm.tint }}
                title={owned ? `${charm.name}：${charm.text}` : '未获得'}
              >
                {owned ? (
                  <>
                    <b>{charm.name}</b>
                    <small>{CHARM_RARITY_LABEL[charm.rarity]}</small>
                  </>
                ) : (
                  <CloverIcon size={18} />
                )}
              </div>
            );
          })}
        </div>
      </section>

      {redeemable.length > 0 && (
        <section className="cz-lottery-redeem">
          <div className="section-title">
            <b>金签兑换</b>
            <span className="cz-lottery-redeem-hint">
              {goldTickets} / {GOLD_TICKETS_PER_RARE} 金签
            </span>
          </div>
          <div className="cz-lottery-redeem-list">
            {redeemable.map((charm) => (
              <div key={charm.id} className="cz-lottery-redeem-item">
                <span className="cz-lottery-redeem-name">{charm.name}</span>
                <button
                  className="btn tiny"
                  disabled={goldTickets < GOLD_TICKETS_PER_RARE}
                  onClick={() => redeem(charm.id)}
                >
                  兑换
                </button>
              </div>
            ))}
          </div>
        </section>
      )}
    </div>
  );
}
