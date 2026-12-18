// 室内明信片墙：仅在室内场景（indoor）渲染，贴合木墙挂绳区域，绝不漂浮遮挡四角 HUD。
import type { CSSProperties } from 'react';
import { useGame } from '../../game/store';
import { useScene } from '../../game/sceneState';
import type { SlotProps } from '../slots';

const WALL_SPOTS: CSSProperties[] = [
  { left: '43%', top: '26%', transform: 'rotate(-6deg)' },
  { left: '49.5%', top: '27%', transform: 'rotate(4deg)' },
  { left: '55.5%', top: '26%', transform: 'rotate(-2deg)' },
];

export function WallLayer({ openSheet }: Pick<SlotProps, 'openSheet'>) {
  const scene = useScene((s) => s.scene);
  const wall = useGame((s) => s.wall ?? [null, null, null]);
  const postcards = useGame((s) => s.postcards);

  if (scene !== 'indoor') return null;
  const shown = wall.filter((id): id is string => !!id && postcards.includes(id));
  if (shown.length === 0) return null;

  return (
    <div className="cz-home-wall-layer" aria-hidden={false}>
      {wall.map((id, i) => {
        if (!id || !postcards.includes(id)) return null;
        return (
          <button
            type="button"
            key={`${id}-${i}`}
            className={`cz-home-frame cz-home-frame-${i}`}
            style={{ ...WALL_SPOTS[i] }}
            onClick={() => openSheet('wall')}
            aria-label={`明信片墙第 ${i + 1} 格`}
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
