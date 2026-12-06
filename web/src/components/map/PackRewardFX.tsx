import { useEffect, useRef } from 'react';
import * as sfx from '@/vendor/openpack/sfx';
import { loadGsap } from '@/vendor/gsapLazy';
import { PACKS } from '@/data/packs';
import type { PackType } from '@/types';

interface Props {
  packType: PackType;
  poiName: string;
}

export function PackRewardFX({ packType, poiName }: Props) {
  const rootRef = useRef<HTMLDivElement | null>(null);
  const packRef = useRef<HTMLImageElement | null>(null);
  const ringRef = useRef<HTMLDivElement | null>(null);
  const glowRef = useRef<HTMLDivElement | null>(null);
  const def = PACKS[packType];

  useEffect(() => {
    const root = rootRef.current;
    const pack = packRef.current;
    const ring = ringRef.current;
    const glow = glowRef.current;
    if (!root || !pack || !ring || !glow) return;
    let cancelled = false;
    let ctx: { revert: () => void } | undefined;
    void loadGsap()
      .then((gsap) => {
        if (cancelled) return;
        sfx.rewardBurst();
        const reduce = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
        ctx = gsap.context(() => {
          if (reduce) {
            gsap.set(root, { opacity: 1 });
            gsap.set(pack, { opacity: 1, scale: 1, y: 0, rotate: 0 });
            return;
          }
          const tl = gsap.timeline({ defaults: { ease: 'power3.out' } });
          tl.fromTo(root, { opacity: 0 }, { opacity: 1, duration: 0.18 })
            .fromTo(glow, { opacity: 0, scale: 0.6 }, { opacity: 1, scale: 1.15, duration: 0.5, ease: 'power2.out' }, 0)
            .fromTo(
              pack,
              { opacity: 0, scale: 0.35, y: 90, rotate: -9 },
              { opacity: 1, scale: 1, y: 0, rotate: -3, duration: 0.68, ease: 'back.out(1.5)' },
              0.12,
            )
            .fromTo(ring, { opacity: 0.9, scale: 0.2 }, { opacity: 0, scale: 2.3, duration: 0.62, ease: 'power2.out' }, 0.2)
            .fromTo(
              '.reward-particle',
              { opacity: 0, x: 0, y: 0, scale: 0.4 },
              {
                opacity: 1,
                x: (index: number) => Math.cos((index / 12) * Math.PI * 2) * (54 + (index % 3) * 18),
                y: (index: number) => Math.sin((index / 12) * Math.PI * 2) * (42 + (index % 4) * 15),
                scale: 1,
                duration: 0.65,
                stagger: 0.025,
                ease: 'power2.out',
              },
              0.22,
            )
            .to(root, { opacity: 1, duration: 0.1 }, 0.9)
            .to(root, { opacity: 0, duration: 0.45, ease: 'power2.in' }, 2.9);
        }, root);
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
      ctx?.revert();
    };
  }, [packType]);

  return (
    <div ref={rootRef} className="pointer-events-none absolute inset-0 z-50 flex items-center justify-center opacity-0" aria-live="polite">
      <div className="absolute inset-0 bg-[radial-gradient(circle_at_50%_45%,rgba(201,162,39,0.22),transparent_38%)]" />
      <div ref={glowRef} className="absolute h-64 w-64 rounded-full bg-[radial-gradient(circle,rgba(255,204,92,0.55),transparent_68%)] blur-2xl lg:h-80 lg:w-80" />
      <div ref={ringRef} className="absolute h-48 w-48 rounded-full border-2 border-[rgba(201,162,39,0.7)] lg:h-64 lg:w-64" />
      {Array.from({ length: 12 }, (_, index) => (
        <span
          key={index}
          className="reward-particle absolute h-1.5 w-1.5 rounded-full bg-[var(--gold)]"
          style={{ opacity: 0 }}
        />
      ))}
      <div className="relative flex flex-col items-center">
        <img
          ref={packRef}
          src={def.artUrl}
          srcSet={`${def.artUrl.replace(/\.webp$/, '-thumb.webp')} 360w, ${def.artUrl} 720w`}
          sizes="(min-width: 1024px) 218px, 172px"
          alt=""
          className="h-[230px] w-[172px] rounded-[16px] object-cover opacity-0 shadow-[0_24px_45px_rgba(95,58,8,0.28)] lg:h-[290px] lg:w-[218px]"
          draggable={false}
        />
        <div className="mt-4 rounded-full border border-[rgba(201,162,39,0.35)] bg-[rgba(255,251,239,0.92)] px-4 py-2 text-center shadow-lg">
          <div className="text-[12px] font-black" style={{ color: '#6B4A08' }}>获得 {packType} 级卡包</div>
          <div className="mt-0.5 text-[10px]" style={{ color: '#9A7A38' }}>{poiName} · 已放入开包页</div>
        </div>
      </div>
    </div>
  );
}
