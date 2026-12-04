import type { PostcardDef } from '../game/types';
import { RarityTag } from './RarityTag';

interface Props {
  def: PostcardDef;
  onClick?: () => void;
  index?: number;
}

/** 拍立得式明信片缩略图。图鉴只渲染已拥有的卡，未获得前不出现卡位。 */
export function PostcardCard({ def, onClick, index = 0 }: Props) {
  const tilt = ((index % 5) - 2) * 0.8;
  return (
    <button
      className="postcard"
      style={{ transform: `rotate(${tilt}deg)` }}
      onClick={onClick}
      aria-label={def.title}
    >
      <span className="postcard-frame">
        <img src={`assets/postcards/thumbs/${def.id}.webp`} alt="" draggable={false} loading="lazy" />
        <RarityTag rarity={def.rarity} className="postcard-rarity" />
      </span>
      <span className="postcard-name">{def.title}</span>
      <span className="postcard-region">{def.region} · {def.season}</span>
    </button>
  );
}
