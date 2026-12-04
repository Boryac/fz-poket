import { Link } from 'react-router-dom';
import type { Poi } from '@/types';
import { poiArt, poiTagline } from '@/data/poiArt';
import { IconArrowRight } from '@/components/ui/Icons';

const LEVEL_COLOR: Record<Poi['level'], string> = {
  S: '#C9A227',
  A: '#0E7C74',
  B: '#8E8E93',
};

interface Props {
  poi: Poi;
  distanceText?: string;
  walkText?: string;
}

export function PlaceCard({ poi, distanceText, walkText }: Props) {
  return (
    <Link
      to={`/play/poi/${poi.id}`}
      className="group block overflow-hidden rounded-[20px] border border-[var(--line-200)] bg-[var(--surface-0)] shadow-[0_2px_12px_rgba(0,0,0,0.04)] transition-[transform,border-color,box-shadow] active:scale-[0.99] lg:shadow-[0_10px_30px_rgba(0,0,0,0.08)] lg:hover:-translate-y-0.5 lg:hover:border-[var(--ink-300)]"
      aria-label={`查看${poi.name}景点详情`}
    >
      <div className="relative h-[150px] overflow-hidden lg:h-[240px] xl:h-[250px]">
        <img
          src={poiArt(poi)}
          alt={`${poi.name}示意插画`}
          className="h-full w-full object-cover transition-transform duration-500 group-hover:scale-[1.03]"
          draggable={false}
        />
        <div className="absolute inset-0 bg-gradient-to-t from-black/72 via-black/10 to-transparent" />
        <span
          className="absolute left-3 top-3 rounded-full px-2.5 py-1 text-[10px] font-black tracking-wide text-white"
          style={{ background: LEVEL_COLOR[poi.level] }}
        >
          {poi.level} 级点位
        </span>
        <div className="absolute inset-x-0 bottom-0 p-3.5 text-white">
          <div className="font-display text-[21px] font-black leading-tight tracking-tight lg:text-[24px]">{poi.name}</div>
          <div className="mt-1 text-[12px] text-white/85 lg:text-[13px]">{poiTagline(poi)}</div>
        </div>
      </div>
      <div className="flex items-center justify-between gap-3 px-3.5 py-2.5 text-[11px]">
        <span style={{ color: 'var(--ink-500)' }}>
          {distanceText ? `距起点 ${distanceText} · 步行约 ${walkText}` : `进入 ${poi.radiusM}m 围栏，停留后自动获得卡包`}
        </span>
        <span className="flex items-center gap-1 font-bold" style={{ color: 'var(--ink-900)' }}>
          详情 <IconArrowRight size={14} />
        </span>
      </div>
    </Link>
  );
}