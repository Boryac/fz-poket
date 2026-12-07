// 场景层：左上 / 右上 / 左下三个小相框，避开菜总与访客位置。
// 无陈列时不渲染；点击打开明信片墙 Sheet。
import type { CSSProperties } from 'react';
import { useGame } from '../../game/store';
import type { SlotProps } from '../slots';

/**
 * 相框锚点：相对 .scene-frame 的固定 px 偏移（不随屏幕比例变化）。
 * 最坏情形是相框铺满屏幕（9:16 / 16:9），此时相框坐标即屏幕坐标，
 * 顶栏(≈42px+安全区)、底栏(≈65px+安全区)、左工具条(横向≈236px)、
 * 右菜单(≈46px)、主按钮(底部居中)的重叠区都是固定 px。
 * 取覆盖最坏情形的偏移后，任何其他比例下相框缩小、UI 重叠区更小或消失，
 * 同一偏移自动安全，无需逐比例适配。
 */
const SPOTS: CSSProperties[] = [
  // 左上：顶栏与工具条之下
  { left: '8px', top: 'calc(env(safe-area-inset-top, 0px) + 132px)' },
  // 右上：顶栏（最高约 85px）与宽工具条（宽约 345px）之下，右缘菜单列之外
  { right: '54px', top: 'calc(env(safe-area-inset-top, 0px) + 132px)' },
  // 左下：主按钮与底栏之上
  { left: '8px', bottom: 'calc(env(safe-area-inset-bottom, 0px) + 132px)' },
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
