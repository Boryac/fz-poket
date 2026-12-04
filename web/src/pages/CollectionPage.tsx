import { useMemo, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { AnimatePresence, motion } from 'framer-motion';
import { PageHeader } from '@/components/ui/PageHeader';
import { RarityBadge } from '@/components/ui/RarityBadge';
import { FoilOverlay } from '@/components/ui/FoilOverlay';
import { ShareSheet } from '@/components/ui/ShareSheet';
import { IconArrowRight, IconChevronDown, IconChevronUp, IconShare, IconWallet } from '@/components/ui/Icons';
import { CARDS } from '@/data/cards';
import { VOLUMES, SETS } from '@/data/volumes';
import { POI_MAP } from '@/data/pois';
import { RARITY_FX, foilFinish } from '@/components/ui/rarityFx';
import { useGameStore } from '@/store/useGameStore';
import type { CardDef } from '@/types';

export default function CollectionPage() {
  const owned = useGameStore((s) => s.cards);
  const dust = useGameStore((s) => s.getDust());
  const ownedIds = useMemo(() => new Set(owned.map((card) => card.cardDefId)), [owned]);
  const [selected, setSelected] = useState(0);
  const [filter, setFilter] = useState('all');
  const [share, setShare] = useState<CardDef | null>(null);
  const [tilt, setTilt] = useState({ x: 0, y: 0 });
  const scrollRef = useRef<HTMLDivElement>(null);

  const filtered = useMemo(() => {
    if (filter === 'all') return CARDS;
    if (filter.startsWith('vol:')) {
      const id = filter.slice(4);
      return CARDS.filter((card) => card.volumeId === id);
    }
    const set = SETS.find((item) => `set:${item.id}` === filter);
    return set ? CARDS.filter((card) => set.cardIds.includes(card.id)) : CARDS;
  }, [filter]);

  const selectedCard = CARDS[Math.max(0, Math.min(CARDS.length - 1, selected))];
  const selectedOwned = selectedCard ? ownedIds.has(selectedCard.id) : false;
  const poi = selectedCard ? POI_MAP[selectedCard.poiId] : undefined;
  const uniqueOwned = ownedIds.size;
  const progress = CARDS.length > 0 ? (uniqueOwned / CARDS.length) * 100 : 0;

  const move = (direction: 1 | -1) => {
    if (CARDS.length === 0) return;
    setSelected((value) => (value + direction + CARDS.length) % CARDS.length);
    setTilt({ x: 0, y: 0 });
  };

  const onTiltMove = (event: React.PointerEvent<HTMLDivElement>) => {
    const rect = event.currentTarget.getBoundingClientRect();
    const px = (event.clientX - rect.left) / rect.width - 0.5;
    const py = (event.clientY - rect.top) / rect.height - 0.5;
    setTilt({ x: py * -12, y: px * 14 });
  };

  const selectFilter = (next: string) => {
    setFilter(next);
    const list =
      next === 'all'
        ? CARDS
        : next.startsWith('vol:')
          ? CARDS.filter((card) => card.volumeId === next.slice(4))
          : CARDS.filter((card) => SETS.find((set) => `set:${set.id}` === next)?.cardIds.includes(card.id));
    if (list.length > 0 && !list.some((card) => card.id === selectedCard?.id)) {
      const index = CARDS.findIndex((card) => card.id === list[0].id);
      setSelected(index < 0 ? 0 : index);
    }
  };

  return (
    <div ref={scrollRef} className="flex h-full flex-col overflow-y-auto">
      <div className="mx-auto w-full max-w-[1440px] px-5 pb-32 lg:px-10 lg:pb-12">
        <PageHeader
          title="卡册图鉴"
          action={
            <Link
              to="/play/exchange"
              aria-label="坊巷尘兑换"
              className="flex items-center gap-1.5 rounded-full bg-[var(--surface-100)] px-3 py-1.5 text-[11px] font-semibold transition-colors hover:bg-[var(--surface-50)] lg:px-4 lg:py-2 lg:text-[12px]"
            >
              <IconWallet size={13} /> 尘 {dust} <IconArrowRight size={12} />
            </Link>
          }
        />

        {CARDS.length === 0 ? (
          <section className="rounded-[26px] border border-dashed border-[var(--line-200)] p-10 text-center">
            <div className="font-display text-[20px] font-black">图鉴还是空的</div>
            <p className="mt-2 text-[12px]" style={{ color: 'var(--ink-500)' }}>去地图走走，获得第一张福州卡面。</p>
            <Link to="/play/map" className="mt-5 inline-flex h-11 items-center rounded-full bg-[var(--ink-900)] px-5 text-[13px] font-bold text-white">
              去地图看看
            </Link>
          </section>
        ) : (
          <div className="lg:grid lg:grid-cols-[minmax(380px,460px)_minmax(0,1fr)] lg:items-start lg:gap-10 xl:gap-12">
            <section className="lg:sticky lg:top-24">
              <div className="flex items-end justify-between px-1">
                <div>
                  <div className="text-[11px] font-semibold tracking-[1.5px]" style={{ color: 'var(--ink-500)' }}>当前展示</div>
                  <div className="mt-0.5 font-display text-[22px] font-black">
                    <span className="collection-lime">{selected + 1}</span>
                    <span className="text-[14px]" style={{ color: 'var(--ink-300)' }}> / {CARDS.length}</span>
                  </div>
                </div>
                <div className="text-right">
                  <div className="text-[11px]" style={{ color: 'var(--ink-500)' }}>已收集</div>
                  <div className="font-display text-[22px] font-black">{uniqueOwned}<span className="text-[13px]" style={{ color: 'var(--ink-300)' }}> / {CARDS.length}</span></div>
                </div>
              </div>

              <div className="collection-stage mt-2 px-6 pt-5 lg:px-10 lg:pb-2 lg:pt-8">
                <span className="collection-beam" aria-hidden />
                <button
                  type="button"
                  aria-label="上一张"
                  onClick={() => move(-1)}
                  className="absolute left-2 top-1/2 z-20 flex h-9 w-9 -translate-y-1/2 items-center justify-center rounded-full bg-[var(--ink-900)]/45 text-white backdrop-blur"
                >
                  <IconChevronUp size={16} className="-rotate-90" />
                </button>
                <button
                  type="button"
                  aria-label="下一张"
                  onClick={() => move(1)}
                  className="absolute right-2 top-1/2 z-20 flex h-9 w-9 -translate-y-1/2 items-center justify-center rounded-full bg-[var(--ink-900)]/45 text-white backdrop-blur"
                >
                  <IconChevronDown size={16} className="-rotate-90" />
                </button>

                <AnimatePresence mode="wait" initial={false}>
                  <motion.div
                    key={selectedCard.id}
                    className="relative z-10 mx-auto w-[210px] lg:w-[300px] xl:w-[330px]"
                    initial={{ opacity: 0, x: 24, rotate: -1.5 }}
                    animate={{ opacity: 1, x: 0, rotate: 0 }}
                    exit={{ opacity: 0, x: -24, rotate: 1.5 }}
                    transition={{ duration: 0.28, ease: [0.22, 1, 0.36, 1] }}
                    onPointerMove={onTiltMove}
                    onPointerLeave={() => setTilt({ x: 0, y: 0 })}
                    style={{ perspective: 1100 }}
                  >
                    <div
                      className="relative aspect-[501/695] overflow-hidden rounded-[16px] border bg-[var(--surface-0)] shadow-[0_24px_38px_rgba(20,60,140,0.35)] transition-transform duration-200"
                      style={{
                        transform: `rotateX(${tilt.x}deg) rotateY(${tilt.y}deg)`,
                        borderColor: RARITY_FX[selectedCard.rarity].accent,
                      }}
                    >
                      {selectedOwned ? (
                        <>
                          <img src={selectedCard.artUrl} alt={selectedCard.name} className="h-full w-full object-cover" draggable={false} />
                          {RARITY_FX[selectedCard.rarity].finish !== 'none' && (
                            <FoilOverlay finish={foilFinish(selectedCard.rarity)} tilt={false} intensity={0.9} specular shimmer />
                          )}
                        </>
                      ) : (
                        <>
                          <img src="/assets/cards/card-back.webp" alt="未解锁" className="h-full w-full object-cover opacity-90" draggable={false} />
                          <div className="absolute inset-0 flex flex-col items-center justify-center bg-black/35 text-white">
                            <span className="font-display text-[28px] font-black tracking-[6px]">未解锁</span>
                            <span className="mt-1 text-[10px] tracking-[3px] text-white/70">{selectedCard.rarity} · 待获得</span>
                          </div>
                        </>
                      )}
                      <span className="inspect-shine" aria-hidden />
                    </div>
                  </motion.div>
                </AnimatePresence>
                <div className="collection-pedestal" aria-hidden />
              </div>

              <div className="mt-3 rounded-[20px] border border-[var(--line-200)] bg-[var(--surface-0)] p-4 shadow-[0_2px_12px_rgba(0,0,0,0.04)] lg:mt-5 lg:p-6">
                <div className="flex items-center justify-between gap-3">
                  <div className="min-w-0">
                    <div className="flex items-center gap-2">
                      <RarityBadge rarity={selectedCard.rarity} />
                      <span className="rounded-full bg-[var(--surface-50)] px-2 py-0.5 text-[9px] font-bold" style={{ color: 'var(--ink-500)' }}>
                        NO.{String(selected + 1).padStart(3, '0')}
                      </span>
                    </div>
                    <div className="font-display mt-1.5 truncate text-[22px] font-black lg:text-[26px]">{selectedOwned ? selectedCard.name : '未解锁卡面'}</div>
                    {selectedOwned && (
                      <div className="mt-1 line-clamp-2 text-[11px] leading-relaxed" style={{ color: 'var(--ink-500)' }}>
                        {selectedCard.desc}
                      </div>
                    )}
                  </div>
                </div>
                <div className="mt-4 flex gap-2">
                  {selectedOwned ? (
                    <>
                      <Link
                        to={`/play/card/${selectedCard.id}`}
                        className="flex h-11 flex-1 items-center justify-center rounded-full bg-[var(--ink-900)] text-[13px] font-bold text-white"
                      >
                        查看详情
                      </Link>
                      <button
                        type="button"
                        onClick={() => setShare(selectedCard)}
                        className="flex h-11 flex-1 items-center justify-center gap-1.5 rounded-full border text-[13px] font-bold"
                        style={{ borderColor: 'var(--ink-900)' }}
                      >
                        <IconShare size={15} /> 分享卡牌
                      </button>
                    </>
                  ) : (
                    <Link
                      to={poi ? `/play/map?poi=${encodeURIComponent(poi.id)}` : '/play/map'}
                      className="flex h-11 flex-1 items-center justify-center gap-2 rounded-full bg-[var(--lime)] text-[13px] font-bold text-[var(--ink-900)]"
                    >
                      去 {poi?.name ?? '地图'} 解锁 <IconArrowRight size={15} />
                    </Link>
                  )}
                </div>
              </div>

              <div className="mt-3">
                <div className="flex items-center justify-between text-[10px]" style={{ color: 'var(--ink-500)' }}>
                  <span>图鉴进度</span>
                  <span>{uniqueOwned} / {CARDS.length}</span>
                </div>
                <div className="mt-1.5 h-2 overflow-hidden rounded-full bg-[var(--surface-100)]">
                  <div className="h-full rounded-full bg-[var(--lime)] transition-[width] duration-700" style={{ width: `${progress}%` }} />
                </div>
              </div>
            </section>

            <section className="mt-6 min-w-0 lg:mt-0">
              <div className="flex flex-wrap gap-1.5">
                <FilterChip active={filter === 'all'} onClick={() => selectFilter('all')}>
                  全部 {uniqueOwned}/{CARDS.length}
                </FilterChip>
                {VOLUMES.map((volume) => {
                  const count = CARDS.filter((card) => card.volumeId === volume.id && ownedIds.has(card.id)).length;
                  return (
                    <FilterChip key={volume.id} active={filter === `vol:${volume.id}`} onClick={() => selectFilter(`vol:${volume.id}`)}>
                      {volume.name} {count}/{volume.cardCount}
                    </FilterChip>
                  );
                })}
                {SETS.map((set) => {
                  const count = set.cardIds.filter((id) => ownedIds.has(id)).length;
                  return (
                    <FilterChip key={set.id} active={filter === `set:${set.id}`} onClick={() => selectFilter(`set:${set.id}`)}>
                      {set.name} {count}/{set.cardIds.length}
                    </FilterChip>
                  );
                })}
              </div>

              <div className="mt-4 grid grid-cols-3 gap-2.5 sm:grid-cols-4 lg:grid-cols-4 lg:gap-3.5 xl:grid-cols-5 2xl:grid-cols-6">
                {filtered.map((card) => {
                  const isOwned = ownedIds.has(card.id);
                  const index = CARDS.findIndex((item) => item.id === card.id);
                  return (
                    <button
                      key={card.id}
                      type="button"
                      onClick={() => {
                        setSelected(index < 0 ? 0 : index);
                        scrollRef.current?.scrollTo({ top: 0, behavior: 'smooth' });
                      }}
                      className="group relative aspect-[3/4] overflow-hidden rounded-[14px] border bg-[var(--surface-100)] text-left transition-[transform,box-shadow] active:scale-[0.98] lg:hover:-translate-y-0.5 lg:hover:shadow-[0_10px_24px_rgba(20,30,50,0.12)]"
                      style={{
                        borderColor:
                          selectedCard.id === card.id
                            ? 'var(--lime)'
                            : isOwned
                              ? RARITY_FX[card.rarity].accent
                              : 'var(--line-200)',
                        boxShadow: selectedCard.id === card.id ? '0 0 0 2px var(--lime)' : undefined,
                      }}
                    >
                      {isOwned ? (
                        <>
                          <img src={card.artUrl} alt={card.name} className="h-full w-full object-cover transition-transform duration-500 group-hover:scale-[1.04]" draggable={false} />
                          <div className="absolute inset-x-0 bottom-0 flex items-end justify-between bg-gradient-to-t from-black/70 to-transparent px-2 pb-2 pt-8">
                            <span className="font-display truncate text-[11px] font-black text-white">{card.name}</span>
                            <RarityBadge rarity={card.rarity} />
                          </div>
                        </>
                      ) : (
                        <>
                          <img src="/assets/cards/card-back.webp" alt="" className="h-full w-full object-cover opacity-40 grayscale" draggable={false} />
                          <span className="absolute left-2 top-2 text-[11px] font-black" style={{ color: 'var(--ink-500)' }}>？？？</span>
                          <span className="absolute right-1.5 top-1.5">
                            <RarityBadge rarity={card.rarity} />
                          </span>
                          <span className="absolute inset-0 flex items-center justify-center text-[10px] font-bold" style={{ color: 'var(--ink-500)' }}>
                            未解锁
                          </span>
                        </>
                      )}
                    </button>
                  );
                })}
              </div>

            </section>
          </div>
        )}
      </div>

      <AnimatePresence>
        {share && poi && (
          <ShareSheet
            card={share}
            poi={poi}
            date={new Date().toISOString()}
            onClose={() => setShare(null)}
          />
        )}
      </AnimatePresence>
    </div>
  );
}

function FilterChip({ active, onClick, children }: { active: boolean; onClick: () => void; children: React.ReactNode }) {
  return (
    <button
      type="button"
      onClick={onClick}
      className="rounded-full px-3 py-1.5 text-[11px] font-bold transition-colors"
      style={{
        background: active ? 'var(--ink-900)' : 'var(--surface-0)',
        color: active ? '#FFFFFF' : 'var(--ink-700)',
        border: `1px solid ${active ? 'var(--ink-900)' : 'var(--line-200)'}`,
      }}
    >
      {children}
    </button>
  );
}