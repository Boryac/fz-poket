import { Sheet } from './Sheet';
import { CloverIcon, DustIcon, FoodIcon, FragmentIcon, GiftIcon, MapIcon, SproutIcon, TeaTableIcon, UmbrellaIcon } from './Icons';

interface Props {
  open: boolean;
  onAccept: () => void;
}

const GIFTS = [
  { icon: DustIcon, label: '尘 ×50' },
  { icon: FragmentIcon, label: '碎片 ×30' },
  { icon: FoodIcon, label: '干粮 ×2' },
  { icon: UmbrellaIcon, label: '雨伞 ×1' },
  { icon: MapIcon, label: '地图 ×1' },
  { icon: CloverIcon, label: '四叶草 ×1' },
  { icon: SproutIcon, label: '小青菜种子 ×2' },
  { icon: TeaTableIcon, label: '小茶桌 ×1' },
];

export function NewbieGiftSheet({ open, onAccept }: Props) {
  return (
    <Sheet open={open} onClose={onAccept} title="新人礼包">
      <div className="gift-head">
        <img src="assets/characters/caizong-front.webp" alt="菜总" draggable={false} />
        <p>菜总叼来一个纸包，放在你脚边。</p>
      </div>
      <div className="gift-list">
        {GIFTS.map(({ icon: Icon, label }) => (
          <div className="gift-row" key={label}>
            <span className="gift-icon"><Icon size={22} /></span>
            <span>{label}</span>
          </div>
        ))}
      </div>
      <button className="btn primary big" onClick={onAccept}>
        <GiftIcon size={18} /> 收下
      </button>
    </Sheet>
  );
}
