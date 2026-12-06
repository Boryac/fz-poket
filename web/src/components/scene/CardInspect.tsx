import { useCallback, useEffect, useRef, useState } from 'react';
import { AnimatePresence, motion, useMotionTemplate, useSpring } from 'framer-motion';
import { RarityBadge } from '@/components/ui/RarityBadge';
import { CardHoloLayers } from '@/components/ui/CardHoloLayers';
import { RarityBurst } from '@/components/ui/RarityBurst';
import { RarityShockwave } from '@/components/ui/RarityEffects';
import { RARITY_FX, foilFinish, hasFoil } from '@/components/ui/rarityFx';
import { IconArrowLeft, IconArrowRight, IconClose } from '@/components/ui/Icons';
import { useCardTilt } from '@/hooks/useCardTilt';
import { usePointerHolo } from '@/hooks/usePointerHolo';
import { getCard } from '@/data/cards';
import type { Rarity } from '@/types';

export interface InspectCard {
  id: string;
  rarity: Rarity;
}

interface Props {
  cards: InspectCard[];
  onClose: () => void;
}

const VOLUME_NAME: Record<string, string> = {
  'culture-axis': '文化中轴卷',
  'min-river': '诗画闽江卷',
  'seaside': '魅力海滨卷',
};

export function CardInspect({ cards, onClose }: Props) {
  const [index, setIndex] = useState(0);
  const [burstKey, setBurstKey] = useState(0);
  const { tilt, onPointerMove, onPointerLeave } = useCardTilt();
  const { ref: holoRef, onPointerMove: onHoloPointerMove, onPointerLeave: onHoloPointerLeave } = usePointerHolo<HTMLDivElement>();
  const touchStart = useRef<{ x: number; y: number } | null>(null);

  // 把 useCardTilt 的输入再过一层弹簧，避免卡片瞬间跳到目标角度。
  const smoothRx = useSpring(0, { stiffness: 180, damping: 20 });
  const smoothRy = useSpring(0, { stiffness: 180, damping: 20 });
  useEffect(() => {
    smoothRx.set(tilt.rx);
    smoothRy.set(tilt.ry);
  }, [smoothRx, smoothRy, tilt.rx, tilt.ry]);
  const transform = useMotionTemplate`perspective(900px) rotateX(${smoothRx}deg) rotateY(${smoothRy}deg)`;

  const total = cards.length;
  const current = cards[Math.min(index, total - 1)] ?? null;
  const def = current ? getCard(current.id) : undefined;
  if (!current || !def) return null;
  const fx = RARITY_FX[def.rarity];
  const foil = hasFoil(def.rarity);

  const move = useCallback(
    (delta: number) => {
      if (total <= 1) return;
      setIndex((prev) => (prev + delta + total) % total);
      setBurstKey((k) => k + 1);
    },
    [total],
  );

  // Escape 关闭
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
      if (e.key === 'ArrowLeft') move(-1);
      if (e.key === 'ArrowRight') move(1);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [move, onClose]);

  const handlePointerMove = (event: React.PointerEvent<HTMLDivElement>) => {
    onPointerMove(event);
    onHoloPointerMove(event);
  };

  const handlePointerLeave = () => {
    onPointerLeave();
    onHoloPointerLeave();
  };

  return (
    <motion.div
      className="fixed inset-0 z-[60] flex flex-col items-center justify-center bg-black/80 px-6 backdrop-blur-md"
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      exit={{ opacity: 0 }}
      role="dialog"
      aria-modal="true"
      aria-label={`检视 ${def.name}`}
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
      onTouchStart={(e) => {
        touchStart.current = { x: e.touches[0].clientX, y: e.touches[0].clientY };
      }}
      onTouchEnd={(e) => {
        const start = touchStart.current;
        touchStart.current = null;
        if (!start) return;
        const dx = e.changedTouches[0].clientX - start.x;
        const dy = e.changedTouches[0].clientY - start.y;
        if (Math.abs(dx) > 60 && Math.abs(dy) < 40) move(dx > 0 ? -1 : 1);
      }}
    >
      <button
        type="button"
        aria-label="关闭检视"
        onClick={onClose}
        className="absolute right-4 top-4 flex h-11 w-11 items-center justify-center rounded-full bg-white/12 text-white"
      >
        <IconClose size={20} />
      </button>

      {total > 1 && (
        <>
          <button
            type="button"
            aria-label="上一张"
            onClick={() => move(-1)}
            className="absolute left-3 top-1/2 flex h-11 w-11 -translate-y-1/2 items-center justify-center rounded-full bg-white/12 text-white"
          >
            <IconArrowLeft size={20} />
          </button>
          <button
            type="button"
            aria-label="下一张"
            onClick={() => move(1)}
            className="absolute right-3 top-1/2 flex h-11 w-11 -translate-y-1/2 items-center justify-center rounded-full bg-white/12 text-white"
          >
            <IconArrowRight size={20} />
          </button>
        </>
      )}

      <div className="inspect-stage relative flex w-full max-w-[430px] items-center justify-center">
        <span className="inspect-rays" aria-hidden />
        <AnimatePresence mode="wait">
          <motion.div
            key={current.id}
            ref={holoRef}
            className={`inspect-card relative z-10 overflow-hidden rounded-[18px] border border-white/30 bg-[var(--surface-0)] shadow-[0_30px_80px_rgba(0,0,0,0.55)] inspect-card--${def.rarity}`}
            initial={{ scale: 0.82, y: 30, opacity: 0, rotateY: 0 }}
            animate={{ scale: 1, y: 0, opacity: 1 }}
            exit={{ scale: 0.9, opacity: 0 }}
            transition={{ type: 'spring', stiffness: 180, damping: 18 }}
            style={{ transform, transformStyle: 'preserve-3d', touchAction: 'pan-y' }}
            onPointerMove={handlePointerMove}
            onPointerLeave={handlePointerLeave}
          >
            <div className="relative flex h-full flex-col p-2.5">
              <div className="relative z-10 flex items-center justify-between px-0.5">
                <span className="font-display truncate text-[15px] font-black">{def.name}</span>
                <RarityBadge rarity={def.rarity} />
              </div>
              <div className="relative z-0 mt-1.5 min-h-0 flex-1 overflow-hidden rounded-[10px]">
                <img src={def.artUrl} alt={def.name} className="h-full w-full object-cover" draggable={false} />
                <span className="inspect-shine" aria-hidden />
              </div>
              <div className="relative z-10 mt-1.5 line-clamp-2 px-0.5 text-[10px] leading-snug" style={{ color: 'var(--ink-500)' }}>
                {def.desc}
              </div>
            </div>
            {foil && (
              <CardHoloLayers
                rarity={def.rarity}
                finish={foilFinish(def.rarity)}
                intensity={1}
                variant="full"
              />
            )}
          </motion.div>
        </AnimatePresence>

        {fx.shockwave.rings > 0 && (
          <RarityShockwave
            key={`${current.id}-${burstKey}`}
            at={{ x: window.innerWidth / 2, y: window.innerHeight / 2 }}
            rings={fx.shockwave.rings}
            colors={fx.shockwave.colors}
          />
        )}
        {fx.burst && (
          <RarityBurst
            key={`${current.id}-${burstKey}`}
            rarity={def.rarity}
            at={{ x: window.innerWidth / 2, y: window.innerHeight / 2 }}
            durationMs={fx.spotlight === 'full' ? 2500 : 2000}
            count={fx.sparkCount}
          />
        )}
      </div>

      <div className="relative z-10 mt-7 text-center text-white">
        <div className="text-[11px] tracking-[3px] text-white/60">CARD INSPECT</div>
        <div className="font-display mt-1 text-[24px] font-black">{def.name}</div>
        <div className="mt-1 text-[12px] text-white/70">
          {def.rarity} · {VOLUME_NAME[def.volumeId] ?? def.volumeId}
        </div>
        {total > 1 && (
          <div className="mt-2 text-[11px] text-white/60">
            {index + 1} / {total}
          </div>
        )}
      </div>

      <button
        type="button"
        onClick={onClose}
        className="relative z-10 mt-6 flex h-12 w-full max-w-[300px] items-center justify-center rounded-full bg-white text-[15px] font-bold text-[var(--ink-900)]"
      >
        收下这张卡
      </button>
    </motion.div>
  );
}
