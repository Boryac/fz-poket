// 背包插槽：签券 / 金签 / 签文数 三枚 chip + 去抽签入口。
import { useGame } from '../../game/store';
import { TicketIcon, StarIcon, CloverIcon, ArrowRightIcon } from '../../components/Icons';
import type { SlotProps } from '../slots';

export function WalletPanel({ notify: _notify, openSheet }: SlotProps) {
  const tickets = useGame((s) => s.tickets ?? 0);
  const goldTickets = useGame((s) => s.goldTickets ?? 0);
  const charmCount = useGame((s) => (s.charms ?? []).length);

  return (
    <section className="cz-lottery-panel">
      <div className="cz-lottery-chips">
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
        <span className="cz-lottery-chip">
          <CloverIcon size={16} />
          <b>{charmCount}</b>
          <small>签文</small>
        </span>
      </div>
      <button className="cz-lottery-go" onClick={() => openSheet('lottery')}>
        去抽签
        <ArrowRightIcon size={16} />
      </button>
    </section>
  );
}
