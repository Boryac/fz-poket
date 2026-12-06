import { Link, useParams } from 'react-router-dom';
import { CARDS, cardThumbUrl } from '@/data/cards';
import { POI_MAP } from '@/data/pois';
import { poiArt, poiTagline } from '@/data/poiArt';
import { poiStory } from '@/data/poiStories';
import { amapNavigationUrl } from '@/lib/amap';
import { IconArrowLeft, IconArrowRight, IconLocate } from '@/components/ui/Icons';
import { RarityBadge } from '@/components/ui/RarityBadge';

const LEVEL_COLOR: Record<string, string> = { S: '#C9A227', A: '#0E7C74', B: '#8E8E93' };

const STAY_RANGE: Record<string, string> = { S: '15–40 分钟', A: '15–40 分钟', B: '15–40 分钟' };

export default function PoiPage() {
  const { id } = useParams();
  const poi = id ? POI_MAP[id] : undefined;

  if (!poi) {
    return (
      <div className="flex h-full items-center justify-center text-sm" style={{ color: 'var(--ink-500)' }}>
        景点不存在
      </div>
    );
  }

  const story = poiStory(poi);
  const cards = CARDS.filter((card) => card.poiId === poi.id);
  const navHref = amapNavigationUrl({ lat: poi.lat, lng: poi.lng, name: poi.name });

  return (
    <div className="mx-auto flex h-full w-full max-w-[1280px] flex-col overflow-y-auto bg-[var(--surface-0)]">
      <header className="sticky top-0 z-20 flex items-center gap-3 border-b border-[var(--line-200)] bg-[var(--surface-0)]/92 px-5 py-3 backdrop-blur-xl lg:px-10">
        <Link
          to="/play/map"
          aria-label="返回地图"
          className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full border border-[var(--line-200)] bg-[var(--surface-0)]"
          style={{ color: 'var(--ink-900)' }}
        >
          <IconArrowLeft size={18} />
        </Link>
        <div className="min-w-0 flex-1">
          <div className="text-[10px] font-bold tracking-[2px]" style={{ color: 'var(--ink-300)' }}>景点介绍</div>
          <h1 className="font-display truncate text-[19px] font-black leading-tight">{poi.name}</h1>
        </div>
        <span className="shrink-0 rounded-full px-2.5 py-1 text-[10px] font-black text-white" style={{ background: LEVEL_COLOR[poi.level] }}>
          {poi.level} 级点位
        </span>
      </header>

      <main className="flex-1 pb-16 lg:px-10 lg:pb-16 lg:pt-6">
        <div className="lg:grid lg:grid-cols-[minmax(0,0.92fr)_minmax(0,1.08fr)] lg:items-start lg:gap-10 xl:gap-12">
          <div className="lg:sticky lg:top-24">
            <div className="relative h-[240px] overflow-hidden sm:h-[300px] lg:h-[560px] lg:rounded-[28px]">
              <img src={poiArt(poi)} alt={poi.name} className="h-full w-full object-cover" draggable={false} />
              <div className="absolute inset-0 bg-gradient-to-t from-black/80 via-black/20 to-transparent" />
              <div className="absolute inset-x-0 bottom-0 p-5 text-white sm:p-7 lg:p-9">
                <div className="text-[11px] font-semibold tracking-[2px] text-white/75">{poi.theme} · {poi.address}</div>
                <div className="font-display mt-1 text-[30px] font-black leading-tight sm:text-[38px] lg:text-[44px]">{poi.name}</div>
                <div className="mt-1 text-[13px] text-white/85 lg:text-[14px]">{poiTagline(poi)}</div>
              </div>
            </div>
            <section className="mt-4 hidden grid-cols-3 gap-3 lg:grid">
              <Info label="围栏半径" value={`${poi.radiusM} m`} />
              <Info label="停留时长" value={STAY_RANGE[poi.level]} />
              <Info label="卡包类型" value={`${poi.packType} 级`} />
            </section>
          </div>

        <div className="mx-auto max-w-[760px] px-5 pt-6 sm:px-8 lg:mx-0 lg:max-w-none lg:px-0 lg:pt-0">
          <article className="rounded-[24px] border border-[var(--line-200)] bg-[var(--surface-0)] p-5 sm:p-7">
            <div className="text-[10px] font-bold tracking-[2.5px]" style={{ color: 'var(--gold)' }}>文化故事</div>
            <h2 className="font-display mt-1.5 text-[24px] font-black leading-snug sm:text-[28px]">{story.title}</h2>
            <div className="mt-4 space-y-3.5 text-[14px] leading-[1.9]" style={{ color: 'var(--ink-700)' }}>
              {story.paragraphs.map((paragraph) => (
                <p key={paragraph.slice(0, 12)}>{paragraph}</p>
              ))}
            </div>
            <div className="mt-5 rounded-[16px] bg-[var(--surface-50)] px-4 py-3 text-[12px] leading-relaxed" style={{ color: 'var(--ink-500)' }}>
              <span className="font-bold" style={{ color: 'var(--ink-900)' }}>到访提示 · </span>
              {story.highlight}
            </div>
          </article>

          <section className="mt-4 grid grid-cols-2 gap-2 sm:grid-cols-3 lg:hidden">
            <Info label="围栏半径" value={`${poi.radiusM} m`} />
            <Info label="停留时长" value={STAY_RANGE[poi.level]} />
            <Info label="卡包类型" value={`${poi.packType} 级`} />
          </section>

          {cards.length > 0 && (
            <section className="mt-5">
              <div className="flex items-end justify-between">
                <div>
                  <div className="text-[10px] font-bold tracking-[2.5px]" style={{ color: 'var(--ink-300)' }}>卡册联动</div>
                  <h2 className="font-display mt-1 text-[20px] font-black">这里能收集到的卡牌</h2>
                </div>
                <Link to="/play/collection" className="text-[11px] font-bold" style={{ color: 'var(--teal)' }}>全部图鉴 →</Link>
              </div>
              <div className="mt-3 grid grid-cols-2 gap-3 pb-2 sm:grid-cols-4">
                {cards.map((card) => (
                  <Link key={card.id} to={`/play/card/${card.id}`} className="overflow-hidden rounded-[14px] border border-[var(--line-200)] bg-[var(--surface-0)] transition-[transform,box-shadow] hover:-translate-y-0.5 hover:shadow-[0_10px_24px_rgba(20,30,50,0.10)]">
                    <img
                      src={cardThumbUrl(card)}
                      srcSet={`${cardThumbUrl(card)} 360w, ${card.artUrl} 720w`}
                      sizes="(min-width: 640px) 25vw, 50vw"
                      alt={card.name}
                      loading="lazy"
                      decoding="async"
                      className="aspect-[3/4] w-full object-cover"
                      draggable={false}
                    />
                    <div className="flex items-center justify-between gap-1 px-2 py-2">
                      <span className="truncate text-[11px] font-bold">{card.name}</span>
                      <RarityBadge rarity={card.rarity} />
                    </div>
                  </Link>
                ))}
              </div>
            </section>
          )}

          <div className="mt-6 flex gap-2.5">
            <Link
              to="/play/map"
              className="flex h-12 flex-1 items-center justify-center gap-1.5 rounded-full bg-[var(--ink-900)] text-[13px] font-bold text-white"
            >
              在地图中查看 <IconArrowRight size={15} />
            </Link>
            <a
              href={navHref}
              target="_blank"
              rel="noopener noreferrer"
              className="flex h-12 flex-1 items-center justify-center gap-1.5 rounded-full border text-[13px] font-bold"
              style={{ borderColor: 'var(--ink-900)' }}
            >
              <IconLocate size={15} /> 高德导航
            </a>
          </div>
        </div>
        </div>
      </main>
    </div>
  );
}

function Info({ label, value }: { label: string; value: string }) {
  return (
    <div className="rounded-[14px] bg-[var(--surface-50)] px-3 py-3">
      <div className="text-[10px]" style={{ color: 'var(--ink-500)' }}>{label}</div>
      <div className="mt-1 text-[13px] font-black">{value}</div>
    </div>
  );
}
