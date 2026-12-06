import { useEffect, useRef, useState } from 'react';
import { tsParticles } from '@tsparticles/engine';
import { loadSlim } from '@tsparticles/slim';
import type { Rarity } from '@/types';
import { RARITY_FX } from './rarityFx';

// SSR/UR 命中时的局部粒子爆发：卡面矩形内 60-80 颗星屑，2s 生命周期。
// 一次性爆发直接走 tsParticles.load({element})，不经 React wrapper 容器。
// prefers-reduced-motion 时不挂载 canvas，直接跳过。

const prefersReducedMotion = () =>
  typeof window !== 'undefined' &&
  window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;

let slimLoaded: Promise<void> | null = null;
function ensureSlim() {
  if (!slimLoaded) slimLoaded = loadSlim(tsParticles);
  return slimLoaded;
}

interface BurstProps {
  rarity: Rarity;
  /** 爆发锚点（页面坐标）；null 时用视口中心。 */
  at: { x: number; y: number } | null;
  durationMs?: number;
  /** 粒子数量；不传时沿用旧默认值。 */
  count?: number;
}

export function RarityBurst({ rarity, at, durationMs = 2000, count }: BurstProps) {
  const fx = RARITY_FX[rarity];
  const hostRef = useRef<HTMLDivElement>(null);
  const [active, setActive] = useState(false);

  useEffect(() => {
    if (!fx.burst || prefersReducedMotion()) return;
    let cancelled = false;
    const el = hostRef.current;
    if (!el) return;
    let container: Awaited<ReturnType<typeof tsParticles.load>> | null = null;
    setActive(true);
    void ensureSlim()
      .then(async () => {
        if (cancelled || !hostRef.current) return null;
        // load 返回容器实例；组件卸载时调用容器自身的 destroy，
        // 否则 Canvas 移出 DOM 后 raf 仍在空转、内存持续累积。
        container = await tsParticles.load({
          element: hostRef.current,
          options: {
            fullScreen: { enable: false },
            background: { color: { value: 'transparent' } },
            detectRetina: true,
            particles: {
              number: { value: count ?? (rarity === 'UR' ? 80 : 60) },
              opacity: { value: 0.9 },
              move: {
                enable: true,
                speed: { min: 60, max: 220 },
                outModes: { default: 'destroy' },
              },
              size: { value: { min: 2, max: 6 } },
              shape: { type: 'star' },
              life: { count: 1, duration: { value: durationMs / 1000 } },
              colors: { value: fx.burstColors },
              position: { x: 160, y: 160 },
            },
            interactivity: { events: { onHover: { enable: false }, onDiv: { enable: false } } },
          } as never,
        });
        return null;
      })
      .catch(() => undefined);
    const timer = window.setTimeout(() => setActive(false), durationMs);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
      if (container) container.destroy();
    };
  }, [rarity, fx.burst, fx.burstColors, durationMs, count]);

  if (!active) return null;
  const w = 320;
  const h = 320;
  return (
    <div
      ref={hostRef}
      className="pointer-events-none fixed z-[80]"
      style={{
        left: (at?.x ?? window.innerWidth / 2) - w / 2,
        top: (at?.y ?? window.innerHeight / 2) - h / 2,
        width: w,
        height: h,
      }}
    />
  );
}
