import { useEffect, type CSSProperties } from 'react';
import { motion } from 'framer-motion';
import { RarityBurst } from './RarityBurst';
import { RARITY_FX } from './rarityFx';
import type { CardDef, Rarity } from '@/types';

export interface RareEffect {
  key: number;
  id: string;
  def: CardDef;
  rarity: Rarity;
  at: { x: number; y: number } | null;
}

interface LayerProps {
  effect: RareEffect;
  durationMs: number;
  onDone: () => void;
}

/** 冲击波环：纯 CSS 渲染，避免为每个环创建一个 canvas。 */
export function RarityShockwave({
  at,
  rings,
  colors,
}: {
  at: { x: number; y: number } | null;
  rings: number;
  colors: string[];
}) {
  if (rings <= 0 || colors.length === 0) return null;
  return (
    <span
      className="rare-shockwave pointer-events-none fixed z-[79]"
      style={{ left: at?.x ?? window.innerWidth / 2, top: at?.y ?? window.innerHeight / 2 }}
      aria-hidden
    >
      {Array.from({ length: rings }, (_, index) => (
        <i
          key={index}
          style={
            {
              borderColor: colors[index % colors.length],
              animationDelay: `${index * 65}ms`,
              '--ring-scale': (1 + index * 0.42).toFixed(2),
            } as CSSProperties
          }
        />
      ))}
    </span>
  );
}

/** 顶部出货横幅：SSR/UR 时显示，比原来的 rare-stamp 更有仪式感。 */
export function RareBanner({ effect }: { effect: RareEffect }) {
  const fx = RARITY_FX[effect.rarity];
  const kicker = effect.rarity === 'UR' ? 'SECRET RARE DISCOVERED' : 'SSR RARE DISCOVERED';
  return (
    <motion.div
      className="rare-banner"
      initial={{ opacity: 0, y: -14, scale: 0.96 }}
      animate={{ opacity: 1, y: 0, scale: 1 }}
      exit={{ opacity: 0, y: -10 }}
      transition={{ type: 'spring', stiffness: 220, damping: 20 }}
      style={{ '--rare-accent': fx.accent, '--rare-flash': fx.flash } as CSSProperties}
    >
      <span className="rare-banner-kicker">{kicker}</span>
      <strong className="rare-banner-title">{effect.def.name}</strong>
      <span className="rare-banner-rarity">{fx.label} · {effect.def.rarity === 'UR' ? '限定' : '稀有'}</span>
    </motion.div>
  );
}

/**
 * 一次只渲染一个稀有度命中演出：屏闪 + 光线 + 印章 + 横幅 + 冲击波 + 粒子。
 * 队列由 PackReveal/RareEffectLayer 的父级维护，避免多个 SSR/UR 同时叠加。
 */
export function RareEffectLayer({ effect, durationMs, onDone }: LayerProps) {
  const fx = RARITY_FX[effect.rarity];

  useEffect(() => {
    const timer = window.setTimeout(onDone, durationMs);
    return () => window.clearTimeout(timer);
  }, [durationMs, onDone]);

  return (
    <div
      className="rare-effect-layer pointer-events-none absolute inset-0 z-[55]"
      style={{ '--rare-flash': fx.flash, '--rare-accent': fx.accent } as CSSProperties}
      aria-hidden
    >
      <span className={`rare-screen-flash rare-screen-flash--${fx.screenFlash}`} />
      <span className={`rarity-rays rarity-rays--${effect.rarity}`} />
      <span className="rare-stamp">{fx.label}</span>
      {fx.banner && <RareBanner effect={effect} />}
      <RarityShockwave at={effect.at} rings={fx.shockwave.rings} colors={fx.shockwave.colors} />
      {fx.burst && (
        <RarityBurst
          key={`burst-${effect.key}`}
          rarity={effect.rarity}
          at={effect.at}
          count={fx.sparkCount}
          durationMs={Math.min(durationMs, 2200)}
        />
      )}
    </div>
  );
}
