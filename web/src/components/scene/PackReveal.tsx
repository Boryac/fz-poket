import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
  type PointerEvent as ReactPointerEvent,
} from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import { RarityBadge } from '@/components/ui/RarityBadge';
import { CardHoloLayers } from '@/components/ui/CardHoloLayers';
import { RareEffectLayer, type RareEffect } from '@/components/ui/RarityEffects';
import {
  RARITY_FX,
  RARITY_ORDER,
  RARITY_TIER,
  effectDurationMs,
  foilFinish,
  hasFoil,
} from '@/components/ui/rarityFx';
import { CardInspect } from '@/components/scene/CardInspect';
import { getCard } from '@/data/cards';
import { useRevealSprings } from '@/hooks/useRevealSprings';
import { computeFanLayout, type FanSlot } from '@/lib/packLayout';
import * as sfx from '@/vendor/openpack/sfx';
import { haptic } from '@/lib/haptic';
import type { CardDef, PackInstance, Rarity } from '@/types';

const CARD_W = 196;
const CARD_H = 261;

interface RevealCard {
  /** 本次揭示中的实例 id（同一卡包可重复出现同一卡面）。 */
  id: string;
  /** 卡牌定义 id（图鉴/检视使用）。 */
  defId: string;
  def: CardDef;
  slot: number;
}

function CardFace({ def }: { def: CardDef }) {
  const fx = RARITY_FX[def.rarity];
  return (
    <div
      className="relative flex h-full w-full flex-col overflow-hidden rounded-[12px] border bg-[var(--surface-0)] p-1.5"
      style={{
        borderColor: fx.accent,
        boxShadow:
          def.rarity === 'UR'
            ? `0 0 0 1px color-mix(in srgb, ${fx.accent} 45%, transparent), 0 14px 34px rgba(124,92,191,.32)`
            : def.rarity === 'SSR'
              ? `0 0 0 1px color-mix(in srgb, ${fx.accent} 45%, transparent), 0 14px 30px rgba(201,162,39,.26)`
              : undefined,
      }}
    >
      <div className="relative z-10 flex items-center justify-between gap-1 px-0.5">
        <span className="font-display truncate text-[11px] font-black">{def.name}</span>
        <RarityBadge rarity={def.rarity} />
      </div>
      <div className="relative mt-1 min-h-0 flex-1 overflow-hidden rounded-[6px]">
        <img src={def.artUrl} alt={def.name} className="h-full w-full object-cover" draggable={false} />
      </div>
      <div className="relative z-10 mt-1 line-clamp-2 px-0.5 text-[9px] leading-tight" style={{ color: 'var(--ink-500)' }}>
        {def.desc}
      </div>
      {hasFoil(def.rarity) && (
        <CardHoloLayers rarity={def.rarity} finish={foilFinish(def.rarity)} intensity={def.rarity === 'UR' ? 1 : 0.8} />
      )}
    </div>
  );
}

function CardBack({ rarity }: { rarity: Rarity }) {
  const fx = RARITY_FX[rarity];
  return (
    <div
      className={`pack-card-back relative h-full w-full overflow-hidden rounded-[12px] border border-[var(--ink-700)] ${
        fx.backGlow ? 'has-glow' : ''
      } ${fx.backPulse !== 'none' ? `pulse-${fx.backPulse}` : ''}`}
      style={fx.backGlow ? ({ '--back-glow': fx.backGlow } as CSSProperties) : undefined}
    >
      <img src="/assets/cards/card-back.webp" alt="卡背" className="h-full w-full object-cover" draggable={false} />
    </div>
  );
}

interface Props {
  pack: PackInstance | undefined;
  onAllFlipped?: () => void;
}

export function PackReveal({ pack, onAllFlipped }: Props) {
  const cards = useMemo<RevealCard[]>(() => {
    if (!pack) return [];
    return pack.cardIds
      .map((defId, slot) => ({
        id: `${pack.id}:${slot}:${defId}`,
        defId,
        def: getCard(defId),
        slot,
      }))
      .filter((entry): entry is { id: string; defId: string; def: CardDef; slot: number } => Boolean(entry.def))
      .sort((a, b) => RARITY_ORDER[a.def.rarity] - RARITY_ORDER[b.def.rarity]);
  }, [pack]);

  const [revealed, setRevealed] = useState<Set<string>>(new Set());
  const [flipping, setFlipping] = useState<Set<string>>(new Set());
  const [effects, setEffects] = useState<RareEffect[]>([]);
  const [inspect, setInspect] = useState<{ id: string; rarity: Rarity }[] | null>(null);
  const [hoveredId, setHoveredId] = useState<string | null>(null);
  const [spotlight, setSpotlight] = useState<RareEffect | null>(null);

  const revealedRef = useRef(new Set<string>());
  const flippingRef = useRef(new Set<string>());
  const cardElsRef = useRef(new Map<string, HTMLDivElement>());
  const cardRefCallbacks = useRef(new Map<string, (el: HTMLDivElement | null) => void>());
  const hoveredElRef = useRef<HTMLDivElement | null>(null);
  const pointerRef = useRef<{
    id: number;
    x: number;
    y: number;
    moved: boolean;
    swept: Set<string>;
  } | null>(null);
  const completedRef = useRef(false);
  const effectKeyRef = useRef(0);
  const timersRef = useRef<number[]>([]);
  const containerRef = useRef<HTMLDivElement>(null);
  const [stageSize, setStageSize] = useState({ w: 0, h: 0 });

  const springs = useRevealSprings();

  const getCardRef = useCallback(
    (card: RevealCard) => {
      const existing = cardRefCallbacks.current.get(card.id);
      if (existing) return existing;
      const callback = (el: HTMLDivElement | null) => {
        if (el) {
          cardElsRef.current.set(card.id, el);
          springs.register(card.id, card.def.rarity, el);
        } else {
          cardElsRef.current.delete(card.id);
          springs.register(card.id, card.def.rarity, null);
        }
      };
      cardRefCallbacks.current.set(card.id, callback);
      return callback;
    },
    [springs],
  );

  // 舞台尺寸变化时重算扇形/网格落位。
  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;
    const update = () => {
      const rect = el.getBoundingClientRect();
      setStageSize({ w: rect.width, h: rect.height });
    };
    update();
    const observer = new ResizeObserver(update);
    observer.observe(el);
    return () => observer.disconnect();
  }, []);

  useEffect(() => {
    if (stageSize.w <= 0 || cards.length === 0) return;
    const slots = computeFanLayout(stageSize.w, stageSize.h, cards.length, CARD_W, CARD_H);
    const layout: Record<string, FanSlot> = {};
    cards.forEach((card, index) => {
      layout[card.id] = slots[index] ?? { x: 0, y: 0, z: 0, rz: 0, s: 0.84 };
    });
    springs.setLayout(layout);
  }, [cards, springs, stageSize.h, stageSize.w]);

  useEffect(() => {
    document.body.classList.add('revealing');
    return () => {
      document.body.classList.remove('revealing');
      timersRef.current.forEach((timer) => window.clearTimeout(timer));
      timersRef.current = [];
    };
  }, []);

  useEffect(() => {
    if (cards.length === 0 || revealed.size < cards.length || completedRef.current) return;
    completedRef.current = true;
    const timer = window.setTimeout(() => onAllFlipped?.(), 320);
    timersRef.current.push(timer);
  }, [cards.length, onAllFlipped, revealed.size]);

  const clearHover = useCallback(() => {
    if (hoveredElRef.current) {
      hoveredElRef.current.style.setProperty('--px', '50');
      hoveredElRef.current.style.setProperty('--py', '50');
      hoveredElRef.current.style.setProperty('--hyp', '0');
    }
    const previous = hoveredId;
    hoveredElRef.current = null;
    setHoveredId(null);
    if (previous) springs.setHover(previous, null);
  }, [hoveredId, springs]);

  const updateHover = useCallback(
    (card: RevealCard, clientX: number, clientY: number) => {
      const el = cardElsRef.current.get(card.id);
      if (!el) return;
      const rect = el.getBoundingClientRect();
      if (rect.width === 0 || rect.height === 0) return;
      const hx = Math.min(1, Math.max(0, (clientX - rect.left) / rect.width));
      const hy = Math.min(1, Math.max(0, (clientY - rect.top) / rect.height));
      const nx = hx * 2 - 1;
      const ny = hy * 2 - 1;

      if (hoveredElRef.current && hoveredElRef.current !== el) {
        hoveredElRef.current.style.setProperty('--px', '50');
        hoveredElRef.current.style.setProperty('--py', '50');
        hoveredElRef.current.style.setProperty('--hyp', '0');
      }
      hoveredElRef.current = el;
      el.style.setProperty('--px', (hx * 100).toFixed(2));
      el.style.setProperty('--py', (hy * 100).toFixed(2));
      el.style.setProperty('--hyp', Math.min(1, Math.hypot(nx, ny)).toFixed(3));
      setHoveredId(card.id);
      springs.setHover(card.id, hx, hy, revealedRef.current.has(card.id));
    },
    [springs],
  );

  const enqueueEffect = useCallback((card: RevealCard) => {
    const fx = RARITY_FX[card.def.rarity];
    const el = cardElsRef.current.get(card.id);
    const rect = el?.getBoundingClientRect();
    const effect: RareEffect = {
      key: ++effectKeyRef.current,
      id: card.id,
      def: card.def,
      rarity: card.def.rarity,
      at: rect ? { x: rect.left + rect.width / 2, y: rect.top + rect.height / 2 } : null,
    };
    setEffects((prev) => [...prev, effect]);
    sfx.revealImpact(RARITY_TIER[card.def.rarity]);
    sfx.chime(fx.chord);
    sfx.sparkleDust(fx.sparkCount);
    haptic(RARITY_TIER[card.def.rarity] >= 6 ? [22, 46, 30] : [18, 40, 26]);
  }, []);

  const finishFlip = useCallback(
    (card: RevealCard, silent = false) => {
      flippingRef.current.delete(card.id);
      revealedRef.current.add(card.id);
      setFlipping((prev) => {
        const next = new Set(prev);
        next.delete(card.id);
        return next;
      });
      setRevealed((prev) => {
        if (prev.has(card.id)) return prev;
        const next = new Set(prev);
        next.add(card.id);
        return next;
      });
      if (!silent && RARITY_TIER[card.def.rarity] >= 4) enqueueEffect(card);
    },
    [enqueueEffect],
  );

  const flipCard = useCallback(
    (card: RevealCard, silent = false) => {
      if (revealedRef.current.has(card.id) || flippingRef.current.has(card.id)) return;
      flippingRef.current.add(card.id);
      setFlipping((prev) => new Set(prev).add(card.id));
      sfx.cardTap(1);
      haptic(12);
      springs.setFlip(card.id, card.def.rarity);
      const timer = window.setTimeout(() => finishFlip(card, silent), RARITY_FX[card.def.rarity].flipMs);
      timersRef.current.push(timer);
    },
    [finishFlip, springs],
  );

  const flipAll = useCallback(() => {
    const pending = cards.filter(
      (card) => !revealedRef.current.has(card.id) && !flippingRef.current.has(card.id),
    );
    if (pending.length === 0) return;
    const highest = pending.reduce(
      (best, card) => (RARITY_TIER[card.def.rarity] > RARITY_TIER[best.def.rarity] ? card : best),
      pending[0],
    );
    pending.forEach((card) => flippingRef.current.add(card.id));
    setFlipping(new Set(pending.map((card) => card.id)));
    springs.snapAll();
    const timer = window.setTimeout(() => {
      pending.forEach((card) => {
        flippingRef.current.delete(card.id);
        revealedRef.current.add(card.id);
      });
      setFlipping(new Set());
      setRevealed(new Set(cards.map((card) => card.id)));
      if (RARITY_TIER[highest.def.rarity] >= 4) enqueueEffect(highest);
    }, 140);
    timersRef.current.push(timer);
  }, [cards, enqueueEffect, springs]);

  // 队列队首决定当前稀有度特写；SSR brief / UR full。
  const currentEffect = effects[0] ?? null;
  const dismissEffect = useCallback(() => setEffects((prev) => prev.slice(1)), []);
  useEffect(() => {
    if (!currentEffect) {
      setSpotlight(null);
      return;
    }
    const fx = RARITY_FX[currentEffect.rarity];
    if (fx.spotlight === 'none') {
      setSpotlight(null);
      return;
    }
    setSpotlight(currentEffect);
    const timer = window.setTimeout(() => setSpotlight(null), fx.spotlight === 'full' ? 2600 : 1400);
    return () => window.clearTimeout(timer);
  }, [currentEffect]);

  const handlePointerDown = (event: ReactPointerEvent<HTMLDivElement>) => {
    if (event.pointerType === 'mouse' && event.button !== 0) return;
    pointerRef.current = {
      id: event.pointerId,
      x: event.clientX,
      y: event.clientY,
      moved: false,
      swept: new Set(),
    };
    event.currentTarget.setPointerCapture?.(event.pointerId);
  };

  const handlePointerMove = (event: ReactPointerEvent<HTMLDivElement>) => {
    const hit = document
      .elementFromPoint(event.clientX, event.clientY)
      ?.closest<HTMLElement>('[data-card-id]');
    const hitId = hit?.dataset.cardId;
    const hitCard = hitId ? cards.find((card) => card.id === hitId) : undefined;
    if (hitCard) updateHover(hitCard, event.clientX, event.clientY);
    else clearHover();

    const pointer = pointerRef.current;
    if (!pointer || pointer.id !== event.pointerId) return;
    if (Math.hypot(event.clientX - pointer.x, event.clientY - pointer.y) > 8) pointer.moved = true;
    if (!pointer.moved || !hitId || !hitCard) return;
    if (pointer.swept.has(hitId)) return;
    pointer.swept.add(hitId);
    if (!revealedRef.current.has(hitId) && !flippingRef.current.has(hitId)) flipCard(hitCard);
  };

  const handlePointerUp = (event: ReactPointerEvent<HTMLDivElement>) => {
    const pointer = pointerRef.current;
    pointerRef.current = null;
    try {
      event.currentTarget.releasePointerCapture?.(event.pointerId);
    } catch {
      // pointer 已释放时忽略
    }
    if (!pointer || pointer.id !== event.pointerId || pointer.moved) return;
    const hit = document
      .elementFromPoint(event.clientX, event.clientY)
      ?.closest<HTMLElement>('[data-card-id]');
    const hitId = hit?.dataset.cardId;
    const card = hitId ? cards.find((item) => item.id === hitId) : undefined;
    if (card) flipCard(card);
  };

  const handlePointerCancel = () => {
    pointerRef.current = null;
    clearHover();
  };

  const handleCardKeyDown = (event: React.KeyboardEvent<HTMLDivElement>, card: RevealCard, index: number) => {
    if (event.key === 'Enter' || event.key === ' ') {
      event.preventDefault();
      flipCard(card);
      return;
    }
    if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight') return;
    event.preventDefault();
    const next = cards[index + (event.key === 'ArrowLeft' ? -1 : 1)];
    if (!next) return;
    const el = cardElsRef.current.get(next.id);
    el?.focus();
  };

  const revealedRare = useMemo(
    () =>
      cards
        .filter((card) => revealed.has(card.id) && RARITY_TIER[card.def.rarity] >= 4)
        .map((card) => ({ id: card.defId, rarity: card.def.rarity })),
    [cards, revealed],
  );
  const lastRevealedRarity = revealedRare[revealedRare.length - 1]?.rarity ?? 'SR';
  const remaining = Math.max(0, cards.length - revealed.size);
  const shake = currentEffect ? RARITY_FX[currentEffect.rarity].stageShake : 'none';

  return (
    <div className={`absolute inset-0 ${shake !== 'none' ? `pack-reveal-shake-${shake}` : ''}`}>
      {currentEffect && (
        <RareEffectLayer
          effect={currentEffect}
          durationMs={effectDurationMs(currentEffect.rarity)}
          onDone={dismissEffect}
        />
      )}

      <AnimatePresence>
        {spotlight && (
          <motion.div
            key={spotlight.key}
            className="pointer-events-none absolute inset-0 z-[70] flex items-center justify-center"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
          >
            <div
              className="absolute inset-0"
              style={{ background: RARITY_FX[spotlight.rarity].spotlight === 'full' ? 'rgba(10,14,20,0.68)' : 'rgba(10,14,20,0.28)' }}
            />
            <motion.div
              className={`relative ${RARITY_FX[spotlight.rarity].spotlight === 'full' ? 'rare-spotlight-full' : 'rare-spotlight-brief'}`}
              style={{
                width: CARD_W * (RARITY_FX[spotlight.rarity].spotlight === 'full' ? 1.6 : 1.32),
                height: CARD_H * (RARITY_FX[spotlight.rarity].spotlight === 'full' ? 1.6 : 1.32),
              }}
              initial={{ scale: 0.62, opacity: 0, y: 42 }}
              animate={{ scale: 1, opacity: 1, y: 0 }}
              transition={{ type: 'spring', stiffness: 160, damping: 18 }}
            >
              <div
                className="h-full w-full overflow-hidden rounded-[16px] border bg-[var(--surface-0)] p-2 shadow-[0_30px_80px_rgba(0,0,0,0.5)]"
                style={{ borderColor: RARITY_FX[spotlight.rarity].accent }}
              >
                <CardFace def={spotlight.def} />
              </div>
              <span
                className="absolute -top-3 left-1/2 -translate-x-1/2 rounded-full px-3 py-1 font-display text-[12px] font-black tracking-[4px] text-white"
                style={{ background: RARITY_FX[spotlight.rarity].accent }}
              >
                {spotlight.rarity} · 限定
              </span>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>

      <div
        ref={containerRef}
        className="absolute inset-0 select-none overflow-hidden touch-none"
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={handlePointerUp}
        onPointerCancel={handlePointerCancel}
        onPointerLeave={clearHover}
      >
        {cards.map((card, index) => {
          const isRevealed = revealed.has(card.id);
          const isFlipping = flipping.has(card.id);
          const zIndex = isFlipping ? 120 : hoveredId === card.id ? 100 : index + 10;
          return (
            <div
              key={card.id}
              ref={getCardRef(card)}
              className={`absolute left-1/2 top-1/2 ${isRevealed ? 'is-revealed' : 'is-unrevealed'} ${isFlipping ? 'is-flipping' : ''}`}
              data-card-id={card.id}
              data-card-rarity={card.def.rarity}
              role="button"
              tabIndex={0}
              aria-label={isRevealed ? `${card.def.name}，${card.def.rarity}，已翻开` : `翻开${card.def.name}`}
              style={{
                marginLeft: -CARD_W / 2,
                marginTop: -CARD_H / 2,
                width: CARD_W,
                height: CARD_H,
                zIndex,
              }}
              onKeyDown={(event) => handleCardKeyDown(event, card, index)}
              onFocus={() => {
                const el = cardElsRef.current.get(card.id);
                const rect = el?.getBoundingClientRect();
                if (rect) updateHover(card, rect.left + rect.width / 2, rect.top + rect.height / 2);
              }}
              onBlur={clearHover}
            >
              <div className={`pack-flip-scene h-full w-full ${!isRevealed && hoveredId === card.id && RARITY_FX[card.def.rarity].hoverTremor > 0 ? 'has-tremor' : ''}`}>
                <div className="pack-flip-inner">
                  <div className="pack-flip-face pack-flip-back">
                    <CardBack rarity={card.def.rarity} />
                  </div>
                  <div className="pack-flip-face pack-flip-front">
                    <CardFace def={card.def} />
                  </div>
                </div>
              </div>
            </div>
          );
        })}
      </div>

      <div className="pointer-events-none absolute inset-x-0 bottom-2 z-20 flex flex-col items-center gap-1.5">
        <span
          className="rounded-full px-3 py-1 text-[10px] font-semibold shadow-[0_4px_14px_rgba(0,0,0,0.08)]"
          style={{ color: 'var(--ink-500)', background: 'color-mix(in srgb, var(--surface-0) 88%, transparent)' }}
        >
          {remaining > 0 ? `点击任意卡背翻开（已翻 ${revealed.size}/${cards.length}）` : `已全部翻开 · ${cards.length} 张`}
        </span>
        {revealedRare.length > 0 && (
          <button
            type="button"
            onClick={() => setInspect(revealedRare)}
            className="pointer-events-auto rounded-full border px-3 py-1 text-[10px] font-bold"
            style={{
              borderColor: lastRevealedRarity === 'UR' ? 'var(--violet)' : 'var(--gold)',
              color: lastRevealedRarity === 'UR' ? 'var(--violet)' : 'var(--gold)',
            }}
          >
            检视 · {lastRevealedRarity}
            {revealedRare.length > 1 ? `（${revealedRare.length}张）` : ''}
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

      <span className="sr-only" aria-live="polite">
        {revealed.size > 0 ? `已翻开 ${revealed.size} / ${cards.length} 张` : '请翻开任意卡背'}
      </span>

      <AnimatePresence>
        {inspect && <CardInspect cards={inspect} onClose={() => setInspect(null)} />}
      </AnimatePresence>
    </div>
  );
}
