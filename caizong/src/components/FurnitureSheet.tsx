import { FURNITURE, FURNITURE_ORDER } from '../game/data';
import { useGame } from '../game/store';
import { Sheet } from './Sheet';
import { InfoTip } from './InfoTip';
import { BookshelfIcon, CatBedIcon, ChairIcon, LanternIcon, TeaTableIcon } from './Icons';
import type { FurnitureId } from '../game/types';

const FURNITURE_ICON = {
  teaTable: TeaTableIcon,
  rockingChair: ChairIcon,
  bookshelf: BookshelfIcon,
  catBed: CatBedIcon,
  lantern: LanternIcon,
} as const;

interface Props {
  open: boolean;
  onClose: () => void;
  notify: (msg: string) => void;
}

export function FurnitureSheet({ open, onClose, notify }: Props) {
  const furniture = useGame((s) => s.furniture);
  const dust = useGame((s) => s.dust);
  const buyFurniture = useGame((s) => s.buyFurniture);
  const placeFurniture = useGame((s) => s.placeFurniture);
  const unplaceFurniture = useGame((s) => s.unplaceFurniture);

  return (
    <Sheet open={open} onClose={onClose} title="布置">
      <div className="furniture-list">
        {FURNITURE_ORDER.map((id: FurnitureId) => {
          const def = FURNITURE[id];
          const Icon = FURNITURE_ICON[id];
          const owned = furniture.owned.includes(id);
          const placed = furniture.placed.includes(id);
          return (
            <div className="furniture-row" key={id}>
              <span className="furniture-icon"><Icon size={28} /></span>
              <span className="furniture-main">
                <b>{def.name}</b>
                <InfoTip text={def.effect} label={def.name} />
              </span>
              {!owned ? (
                <button
                  className="btn tiny"
                  disabled={dust < def.costDust}
                  onClick={() => {
                    if (buyFurniture(id)) notify(`买到了${def.name}`);
                    else notify('尘不够');
                  }}
                >
                  {def.costDust} 尘
                </button>
              ) : placed ? (
                <button className="btn tiny" onClick={() => unplaceFurniture(id)}>收起</button>
              ) : (
                <button
                  className="btn tiny"
                  disabled={furniture.placed.length >= 3}
                  onClick={() => {
                    if (placeFurniture(id)) notify(`摆好了${def.name}`);
                    else notify('最多摆放 3 件');
                  }}
                >
                  摆放
                </button>
              )}
            </div>
          );
        })}
      </div>
      <p className="hint-small">已摆放 {furniture.placed.length} / 3 件</p>
    </Sheet>
  );
}
