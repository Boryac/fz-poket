import { useEffect, useRef } from 'react';
import * as sfx from '@/vendor/openpack/sfx';
import { loadGsap } from '@/vendor/gsapLazy';

interface Props {
  poiName?: string;
  remainingSec?: number;
  active: boolean;
}

function formatRemaining(sec: number): string {
  const safe = Math.max(0, Math.floor(sec));
  if (safe < 60) return `${safe}s`;
  return `${Math.floor(safe / 60)}:${String(safe % 60).padStart(2, '0')}`;
}

/**
 * Warm orange ambient layer shown while the player stands inside a POI fence.
 * The map stays readable; the overlay tints the edges and adds a status chip.
 */
export function FenceAmbience({ poiName, remainingSec, active }: Props) {
  const layerRef = useRef<HTMLDivElement | null>(null);
  const pulseRef = useRef<HTMLDivElement | null>(null);
  const chipRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    const layer = layerRef.current;
    const pulse = pulseRef.current;
    const chip = chipRef.current;
    if (!layer || !pulse || !chip) return;
    let cancelled = false;
    let ctx: { revert: () => void } | undefined;
    void loadGsap()
      .then((gsap) => {
        if (cancelled) return;
        const reduce = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
        ctx = gsap.context(() => {
          if (!active) {
            gsap.to(layer, { opacity: 0, duration: reduce ? 0 : 0.35, ease: 'power2.out' });
            gsap.to(chip, { opacity: 0, y: -8, duration: reduce ? 0 : 0.25 });
            gsap.killTweensOf(pulse);
            return;
          }
          sfx.fenceEnter();
          gsap.to(layer, { opacity: 1, duration: reduce ? 0 : 0.55, ease: 'power2.out' });
          gsap.fromTo(chip, { opacity: 0, y: -10 }, { opacity: 1, y: 0, duration: reduce ? 0 : 0.45, ease: 'power3.out' });
          if (!reduce) {
            gsap.to(pulse, {
              scale: 1.18,
              opacity: 0.35,
              duration: 1.6,
              repeat: -1,
              yoyo: true,
              ease: 'sine.inOut',
            });
          }
        });
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
      ctx?.revert();
    };
  }, [active]);

  return (
    <>
      <div
        ref={layerRef}
        aria-hidden
        className="pointer-events-none absolute inset-0 z-10 opacity-0"
        style={{
          background:
            'radial-gradient(ellipse 90% 65% at 50% 72%, rgba(226,132,44,0.18), transparent 70%), linear-gradient(180deg, rgba(247,143,55,0.10), rgba(247,143,55,0.04) 45%, rgba(214,104,24,0.12))',
          boxShadow: 'inset 0 0 100px rgba(214,104,24,0.18)',
          mixBlendMode: 'multiply',
        }}
      >
        <div
          ref={pulseRef}
          className="absolute left-1/2 top-[42%] h-40 w-40 -translate-x-1/2 -translate-y-1/2 rounded-full"
          style={{ background: 'radial-gradient(circle, rgba(255,170,74,0.30), transparent 68%)' }}
        />
      </div>
      <div ref={chipRef} className="pointer-events-none absolute inset-x-0 top-3 z-30 flex justify-center px-4 opacity-0">
        <div className="flex items-center gap-2 rounded-full border border-[rgba(214,104,24,0.35)] bg-[rgba(255,247,237,0.94)] px-3.5 py-2 text-[11px] font-black shadow-[0_8px_22px_rgba(150,74,10,0.16)]" style={{ color: '#9A4A0A' }}>
          <span className="h-2 w-2 animate-pulse rounded-full bg-[#E27F2E]" />
          已进入 {poiName ?? '景点'} 范围 · 驻留中
          {typeof remainingSec === 'number' && <span className="rounded-full bg-[rgba(226,127,46,0.14)] px-2 py-0.5">{formatRemaining(remainingSec)}</span>}
        </div>
      </div>
    </>
  );
}
