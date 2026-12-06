import { FoilOverlay } from './FoilOverlay';
import type { CardFinish } from './rarityFx';
import type { Rarity } from '@/types';

interface Props {
  rarity: Rarity;
  finish: Exclude<CardFinish, 'none'>;
  intensity?: number;
  /** art: 只覆盖画窗；full: 覆盖整张卡（检视层使用）。 */
  variant?: 'art' | 'full';
}

/**
 * 全息卡面三层：基础箔膜（card-foil）+ 指针高光 + 清漆镜面 + 稀有度光纹。
 * 所有层都在内容之下，调用方需要把标题/铭牌/描述放到 z-10 以上。
 */
export function CardHoloLayers({ rarity, finish, intensity = 1, variant = 'art' }: Props) {
  return (
    <>
      <span className={`card-holo-foil card-holo-foil--${variant}`} aria-hidden>
        <FoilOverlay finish={finish} intensity={intensity} tilt={false} specular shimmer />
      </span>
      <span className={`card-holo-glare card-holo-glare--${rarity}`} aria-hidden />
      <span className="card-holo-clearcoat" aria-hidden />
      {(rarity === 'SSR' || rarity === 'UR') && (
        <span className={`card-holo-rays card-holo-rays--${rarity}`} aria-hidden />
      )}
    </>
  );
}
