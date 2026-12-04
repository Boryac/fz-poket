// 出行页的奇遇提示：解锁隐藏地点后显示「有概率误入」，不把隐藏地点塞进普通散步范围。
import { useGame } from '../../game/store';
import { SPECIAL_DESTINATION_BY_ID } from '../../game/data';
import { StarIcon } from '../../components/Icons';
import { InfoTip } from '../../components/InfoTip';
import type { SlotProps } from '../slots';

export function SpecialTripPanel({ openSheet }: SlotProps) {
  const hiddenUnlocks = useGame((s) => s.hiddenUnlocks ?? []);
  const scenes = hiddenUnlocks
    .map((id) => SPECIAL_DESTINATION_BY_ID.get(id))
    .filter((s): s is NonNullable<typeof s> => !!s);
  if (scenes.length === 0) return null;
  return (
    <section className="cz-special-trip">
      <span className="cz-special-trip-icon"><StarIcon size={20} /></span>
      <div>
        <b>奇遇目的地 · {scenes.map((s) => s.name).join('、')}</b>
        <small>已解锁隐藏地点，出行时有概率误入 <InfoTip text="首次误入概率 50%，之后 20%。隐藏地点不进入普通散步范围。" label="奇遇概率说明" /></small>
      </div>
      <button className="btn tiny" onClick={() => openSheet('special')}>查看</button>
    </section>
  );
}
