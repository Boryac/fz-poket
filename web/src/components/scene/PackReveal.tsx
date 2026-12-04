import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import { RarityBadge } from '@/components/ui/RarityBadge';
import { FoilOverlay } from '@/components/ui/FoilOverlay';
import { RarityBurst } from '@/components/ui/RarityBurst';
import { RARITY_FX, RARITY_ORDER, hasFoil } from '@/components/ui/rarityFx';
import { CardInspect } from '@/components/scene/CardInspect';
import { getCard } from '@/data/cards';
import * as sfx from '@/vendor/openpack/sfx';
import { haptic } from '@/lib/haptic';
import type { CardDef, PackInstance, Rarity } from '@/types';

const TIER: Record<Rarity, number> = { N: 1, R: 2, SR: 4, SSR: 6, UR: 8 };

const CARD_W = 196;
const CARD_H = 261;

function CardFace({ def }: { def: CardDef }) {
  const fx = RARITY_FX[def.rarity];
  const foil = hasFoil(def.rarity);
  return (
    <div
      className="relative flex h-full w-full flex-col overflow-hidden rounded-[12px] border bg-[var(--surface-0)] p-1.5"
      style={{
        borderColor: fx.accent,
        boxShadow:
          def.rarity === 'UR'
            ? '0 0 0 1px rgba(124,92,191,.35), 0 14px 30px rgba(124,92,191,.25)'
            : def.rarity === 'SSR'
              ? '0 0 0 1px rgba(201,162,39,.35), 0 14px 30px rgba(201,162,39,.2)'
              : undefined,
      }}
    >
      <div className="flex items-center justify-between gap-1 px-0.5">
        <span className="font-display truncate text-[11px] font-black">{def.name}</span>
        <RarityBadge rarity={def.rarity} />
      </div>
      <img src={def.artUrl} alt={def.name} className="mt-1 min-h-0 w-full flex-1 rounded-[6px] object-cover" draggable={false} />
      <div className="mt-1 line-clamp-2 px-0.5 text-[9px] leading-tight" style={{ color: 'var(--ink-500)' }}>
        {def.desc}
      </div>
      {foil && (
        <FoilOverlay
          finish={fx.finish === 'none' ? 'foil' : fx.finish}
          tilt={false}
          intensity={def.rarity === 'UR' ? 1 : 0.75}
          specular
          shimmer
        />
      )}
    </div>
  );
}

function CardBack() {
  return (
    <div className="h-full w-full overflow-hidden rounded-[12px] border border-[var(--ink-700)]">
      <img src="/assets/cards/card-back.webp" alt="卡背" className="h-full w-full object-cover" draggable={false} />
    </div>
  );
}

interface Props {
  pack: PackInstance | undefined;
  onAllFlipped?: () => void;
}

export function PackReveal({ pack, onAllFlipped }: Props) {
  const cards = useMemo(() => {
    if (!pack) return [];
    return pack.cardIds
      .map((id) => ({ id, def: getCard(id) }))
      .filter((entry): entry is { id: string; def: CardDef } => Boolean(entry.def))
      .sort((a, b) => RARITY_ORDER[a.def.rarity] - RARITY_ORDER[b.def.rarity]);
  }, [pack]);

  const [flipped, setFlipped] = useState(0);
  const [flipping, setFlipping] = useState<number | null>(null);
  const [rareHit, setRareHit] = useState<Rarity | null>(null);
  const [inspect, setInspect] = useState<{ id: string; rarity: Rarity }[] | null>(null);
  const [lastRare, setLastRare] = useState<{ id: string; rarity: Rarity } | null>(null);
  const [spotlight, setSpotlight] = useState<{ id: string; rarity: Rarity } | null>(null);
  const completedRef = useRef(false);
  const timers = useRef<number[]>([]);
  // 本次包内所有 SR+ 卡（检视切换器数据源）
  const rareCards = useMemo(
    () => cards.filter((card) => TIER[card.def.rarity] >= 4).map((card) => ({ id: card.id, rarity: card.def.rarity })),
    [cards],
  );

  useEffect(() => {
    document.body.classList.add('revealing');
    return () => {
      document.body.classList.remove('revealing');
      timers.current.forEach((timer) => window.clearTimeout(timer));
    };
  }, []);

  useEffect(() => {
    if (cards.length === 0 || flipped < cards.length || completedRef.current) return;
    completedRef.current = true;
    const timer = window.setTimeout(() => onAllFlipped?.(), 320);
    timers.current.push(timer);
  }, [flipped, cards.length, onAllFlipped]);

  const flipCard = useCallback(
    (index: number) => {
      if (index !== flipped || flipping !== null) return;
      const card = cards[index];
      if (!card) return;
      const fx = RARITY_FX[card.def.rarity];
      const rare = TIER[card.def.rarity] >= 4;
      setFlipping(index);
      sfx.cardTap(1);
      haptic(12);
      const flipTimer = window.setTimeout(() => {
        setFlipped(index + 1);
        setFlipping(null);
        if (rare) {
          setRareHit(card.def.rarity);
          setLastRare({ id: card.id, rarity: card.def.rarity });
          sfx.revealImpact(TIER[card.def.rarity]);
          sfx.chime(TIER[card.def.rarity]);
          sfx.sparkleDust(card.def.rarity === 'UR' ? 40 : 24);
          haptic([18, 40, 26]);
          const hitTimer = window.setTimeout(() => setRareHit(null), 780);
          timers.current.push(hitTimer);
          if (fx.spotlight) {
            setSpotlight({ id: card.id, rarity: card.def.rarity });
            const spotTimer = window.setTimeout(() => setSpotlight(null), 2500);
            timers.current.push(spotTimer);
          }
        }
      }, fx.flipMs);
      timers.current.push(flipTimer);
    },
    [cards, flipped, flipping],
  );

  const flipAll = () => {
    if (flipping !== null || flipped >= cards.length) return;
    timers.current.forEach((timer) => window.clearTimeout(timer));
    setFlipping(null);
    setFlipped(cards.length);
    sfx.chime(4);
    haptic(20);
  };

  const remaining = cards.length - flipped;
  const activeDef = cards[flipped]?.def;
  const spotlightDef = spotlight ? cards.find((card) => card.id === spotlight.id)?.def : undefined;
  const activeCenter = useCallback(() => {
    const el = document.querySelector<HTMLElement>('.pack-flip-scene.is-active');
    if (!el) return null;
    const r = el.getBoundingClientRect();
    return { x: r.left + r.width / 2, y: r.top + r.height / 2 };
  }, []);

  return (
    <div className="absolute inset-0">
      <AnimatePresence>
        {rareHit && (
          <motion.div
            key={rareHit}
            className="pointer-events-none absolute inset-0 z-[5]"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
          >
            <span className={`rare-flash rare-flash-${rareHit}`} />
            <span className={`rare-rays rare-rays-${rareHit}`} />
            <span className={`rare-stamp rare-stamp-${rareHit}`}>{rareHit}</span>
          </motion.div>
        )}
      </AnimatePresence>

      <AnimatePresence>
        {spotlight && spotlightDef && (
          <motion.div
            key={spotlight.id}
            className="pointer-events-none absolute inset-0 z-[70] flex items-center justify-center"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
          >
            <div className="absolute inset-0" style={{ background: 'rgba(10,14,20,0.55)' }} />
            <motion.div
              className="relative"
              style={{ width: CARD_W * 1.6, height: CARD_H * 1.6 }}
              initial={{ scale: 0.6, opacity: 0, y: 40 }}
              animate={{ scale: 1, opacity: 1, y: 0 }}
              transition={{ type: 'spring', stiffness: 160, damping: 18 }}
            >
              <div
                className="h-full w-full overflow-hidden rounded-[16px] border bg-[var(--surface-0)] p-2 shadow-[0_30px_80px_rgba(0,0,0,0.5)]"
                style={{ borderColor: RARITY_FX[spotlight.rarity].accent }}
              >
                <CardFace def={spotlightDef} />
              </div>
              <span className="absolute -top-3 left-1/2 -translate-x-1/2 rounded-full px-3 py-1 font-display text-[12px] font-black tracking-[4px] text-white" style={{ background: RARITY_FX[spotlight.rarity].accent }}>
                {spotlight.rarity} · 限定
              </span>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>

      <AnimatePresence>
        {rareHit && RARITY_FX[rareHit].burst && (
          <RarityBurst key={`burst-${rareHit}-${lastRare?.id}`} rarity={rareHit} at={activeCenter()} durationMs={2000} />
        )}
      </AnimatePresence>

      <div className="absolute inset-0 select-none overflow-hidden">
        {cards.map((card, index) => {
          const offset = index - flipped;
          const allFlipped = flipped >= cards.length;
          const isActive = index === flipped && flipping === null;
          const isFlipped = index < flipped || flipping === index;
          const pending = offset;
          const center = (cards.length - 1) / 2;
          const fanOffset = index - center;
          const x = allFlipped
            ? fanOffset * 56
            : index === flipped
              ? 0
              : index < flipped
                ? -118 + (offset + 1) * 18
                : Math.min(pending, 5) * 9;
          const y = allFlipped
            ? 8 + Math.abs(fanOffset) * 10
            : index === flipped
              ? 0
              : index < flipped
                ? 18 + Math.abs(offset) * 5
                : -Math.min(pending, 5) * 7;
          const rotate = allFlipped
            ? fanOffset * 5
            : index === flipped
              ? 0
              : index < flipped
                ? -8 + (offset + 1) * 2
                : Math.min(pending, 5) * 2.6;
          const scale = allFlipped
            ? 0.84
            : index === flipped
              ? 1
              : index < flipped
                ? 0.79
                : 0.94 - Math.min(pending, 5) * 0.008;
          const zIndex = allFlipped ? index : index === flipped ? 100 : index < flipped ? 55 + index : 90 - pending;

          return (
            <motion.div
              key={card.id}
              className="absolute left-1/2 top-1/2"
              style={{ marginLeft: -CARD_W / 2, marginTop: -CARD_H / 2, zIndex, width: CARD_W, height: CARD_H }}
              initial={{ y: 140, x: 0, opacity: 0, scale: 0.55, rotate: 0 }}
              animate={{ x, y, opacity: 1, scale, rotate }}
              transition={{ type: 'spring', stiffness: 190, damping: 20, delay: index * 0.07 }}
              onPointerDown={() => {
                if (isActive) flipCard(index);
              }}
              role={isActive ? 'button' : undefined}
              aria-label={isActive ? `翻开${card.def.name}` : undefined}
            >
              <div className={`pack-flip-scene h-full w-full ${isActive ? 'is-active' : ''}`}>
                <div className={`pack-flip-inner ${isFlipped ? 'is-flipped' : ''}`}>
                  <div className="pack-flip-face pack-flip-back">
                    <CardBack />
                  </div>
                  <div className="pack-flip-face pack-flip-front">
                    <CardFace def={card.def} />
                  </div>
                </div>
              </div>
              {isActive && (
                <motion.span
                  className="absolute -bottom-8 left-1/2 -translate-x-1/2 whitespace-nowrap rounded-full bg-[var(--ink-900)] px-3 py-1 text-[10px] font-bold text-white"
                  initial={{ opacity: 0, y: 4 }}
                  animate={{ opacity: 1, y: 0 }}
                >
                  点击翻开
                </motion.span>
              )}
            </motion.div>
          );
        })}
      </div>

      <div className="pointer-events-none absolute inset-x-0 bottom-2 z-20 flex flex-col items-center gap-1.5">
        <span className="text-[10px] font-semibold" style={{ color: 'var(--ink-500)' }}>
          {remaining > 0
            ? `点击卡片翻开（${Math.min(flipped + 1, cards.length)}/${cards.length}）`
            : `已全部翻开 · ${cards.length} 张`}
        </span>
        {rareCards.length > 0 && remaining >= 0 && (
          <button
            type="button"
            onClick={() => setInspect(rareCards)}
            className="pointer-events-auto rounded-full border px-3 py-1 text-[10px] font-bold"
            style={{ borderColor: lastRare?.rarity === 'UR' ? 'var(--violet)' : 'var(--gold)', color: lastRare?.rarity === 'UR' ? 'var(--violet)' : 'var(--gold)' }}
          >
            检视 · {lastRare?.rarity ?? 'SR'}
            {rareCards.length > 1 ? `（${rareCards.length}张）` : ''}
          </button>
        )}
        {remaining > 1 && (
          <button
            type="button"
            onClick={flipAll}
            className="pointer-events-auto text-[10px] font-semibold underline underline-offset-2"
            style={{ color: 'var(--ink-300)' }}
          >
            一键全部翻开
          </button>
        )}
      </div>

      {activeDef && (
        <span className="sr-only" aria-live="polite">
          下一张 {activeDef.name}
        </span>
      )}

      <AnimatePresence>
        {inspect && <CardInspect cards={inspect} onClose={() => setInspect(null)} />}
      </AnimatePresence>
    </div>
  );
}