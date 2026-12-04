// 场景层：左上 / 右上 / 左下三个小相框，避开菜总与访客位置。
// 无陈列时不渲染；点击打开明信片墙 Sheet。
import type { CSSProperties } from 'react';
import { useGame } from '../../game/store';
import type { SlotProps } from '../slots';

/** 与 furniture 的 spot-0/1/2 错开：相框贴墙边，菜总在中间。 */
const SPOTS: CSSProperties[] = [
  { left: '1%', top: '4%' },
  { right: '1%', top: '4%' },
  { left: '1%', bottom: '4%' },
];

export function WallLayer({ openSheet }: Pick<SlotProps, 'openSheet'>) {
  const wall = useGame((s) => s.wall ?? [null, null, null]);
  const postcards = useGame((s) => s.postcards);
  const shown = wall.filter((id): id is string => !!id && postcards.includes(id));
  if (shown.length === 0) return null;

  return (
    <div className="cz-home-wall-layer" aria-hidden={false}>
      {wall.map((id, i) => {
        if (!id || !postcards.includes(id)) return null;
        return (
          <button
            key={`${id}-${i}`}
            className={`cz-home-frame cz-home-frame-${i}`}
            style={{ ...SPOTS[i] }}
            onClick={() => openSheet('wall')}
            aria-label={`明信片墙第 ${i + 1} 格`}
            title="明信片墙"
          >
            <span className="cz-home-frame-img">
              <img src={`assets/postcards/thumbs/${id}.webp`} alt="" draggable={false} loading="lazy" />
            </span>
          </button>
        );
      })}
    </div>
  );
}
