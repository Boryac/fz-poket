import { useCallback, useEffect, useMemo, useRef } from 'react';
import { createSpring, type Spring } from '@/vendor/openpack/motion';
import { RARITY_FX } from '@/components/ui/rarityFx';
import type { FanSlot } from '@/lib/packLayout';
import type { Rarity } from '@/types';

interface SpringEntry {
  rarity: Rarity;
  outer: HTMLElement | null;
  inner: HTMLElement | null;
  base: FanSlot;
  appeared: boolean;
  pose: Spring;
  flip: Spring;
}

const INITIAL_POSE = { x: 0, y: 140, z: 0, rx: 0, ry: 0, rz: 0, s: 0.55 };
const DEFAULT_BASE: FanSlot = { x: 0, y: 0, z: 0, rz: 0, s: 0.84 };

/**
 * PackReveal 的统一弹簧驱动层。
 *
 * 复用 vendor/openpack/motion.ts 的 createSpring（external 模式），
 * 用一个 rAF 驱动所有卡片的位姿与翻牌角度，避免每张卡各自起一条 rAF。
 */
export function useRevealSprings() {
  const entriesRef = useRef(new Map<string, SpringEntry>());
  const layoutRef = useRef<Record<string, FanSlot>>({});
  const timersRef = useRef<number[]>([]);

  const register = useCallback((id: string, rarity: Rarity, outer: HTMLElement | null) => {
    if (!outer) {
      const old = entriesRef.current.get(id);
      old?.pose.stop();
      old?.flip.stop();
      entriesRef.current.delete(id);
      return;
    }

    const existing = entriesRef.current.get(id);
    if (existing) {
      existing.outer = outer;
      existing.inner = outer.querySelector<HTMLElement>('.pack-flip-inner');
      return;
    }

    const entry = {
      rarity,
      outer,
      inner: outer.querySelector<HTMLElement>('.pack-flip-inner'),
      base: layoutRef.current[id] ?? DEFAULT_BASE,
      appeared: false,
      pose: null as unknown as Spring,
      flip: null as unknown as Spring,
    };

    entry.pose = createSpring({
      rest: INITIAL_POSE,
      stiffness: 0.16,
      damping: 0.8,
      external: true,
      onTick(cur) {
        if (!entry.outer) return;
        entry.outer.style.transform =
          `translate3d(${cur.x.toFixed(2)}px, ${cur.y.toFixed(2)}px, ${cur.z.toFixed(2)}px) ` +
          `rotateX(${cur.rx.toFixed(2)}deg) rotateY(${cur.ry.toFixed(2)}deg) ` +
          `rotateZ(${cur.rz.toFixed(2)}deg) scale(${cur.s.toFixed(3)})`;
      },
    });
    entry.flip = createSpring({
      rest: { angle: 0 },
      stiffness: 0.14,
      damping: 0.78,
      external: true,
      onTick(cur) {
        if (!entry.inner) return;
        entry.inner.style.transform = `rotateY(${cur.angle.toFixed(2)}deg)`;
      },
    });

    entry.pose.reset(INITIAL_POSE);
    entry.flip.reset({ angle: 0 });
    entriesRef.current.set(id, entry);

    const slot = layoutRef.current[id];
    if (slot) {
      entry.pose.set({ x: slot.x, y: slot.y, z: slot.z, rx: 0, ry: 0, rz: slot.rz, s: slot.s });
      entry.appeared = true;
    }
  }, []);

  const setLayout = useCallback((layout: Record<string, FanSlot>) => {
    layoutRef.current = layout;
    let index = 0;
    for (const [id, entry] of entriesRef.current) {
      const slot = layout[id];
      if (!slot) continue;
      entry.base = slot;
      const apply = () => {
        entry.pose.set({ x: slot.x, y: slot.y, z: slot.z, rx: 0, ry: 0, rz: slot.rz, s: slot.s });
        entry.appeared = true;
      };
      if (!entry.appeared) {
        const delay = index * 60;
        timersRef.current.push(window.setTimeout(apply, delay));
      } else {
        apply();
      }
      index += 1;
    }
  }, []);

  const setHover = useCallback((id: string, hx: number | null, hy = 0.5, revealed = false) => {
    const entry = entriesRef.current.get(id);
    if (!entry) return;
    const base = entry.base;
    if (hx == null) {
      entry.pose.set({ x: base.x, y: base.y, z: base.z, rx: 0, ry: 0, rz: base.rz, s: base.s });
      return;
    }

    const fx = RARITY_FX[entry.rarity];
    const lift = revealed ? 16 : fx.hoverTremor > 0 ? 10 : 6;
    const zBoost = revealed ? 90 : fx.hoverTremor > 0 ? 40 : 24;
    entry.pose.set({
      x: base.x,
      y: base.y - lift,
      z: base.z + zBoost,
      rx: (0.5 - hy) * 32,
      ry: (hx - 0.5) * 36,
      rz: base.rz,
      s: base.s * (revealed ? 1.04 : 1.02),
    });
  }, []);

  const setFlip = useCallback((id: string, rarity: Rarity) => {
    const entry = entriesRef.current.get(id);
    if (!entry) return;
    const fx = RARITY_FX[rarity];
    entry.flip.tune(fx.flip.stiffness, fx.flip.damping);
    entry.flip.set({ angle: 180 });
    entry.pose.set({ z: entry.base.z + 70 });
  }, []);

  const snapAll = useCallback(() => {
    for (const entry of entriesRef.current.values()) {
      entry.pose.reset({ x: entry.base.x, y: entry.base.y, z: entry.base.z, rx: 0, ry: 0, rz: entry.base.rz, s: entry.base.s });
      entry.flip.reset({ angle: 180 });
      entry.appeared = true;
    }
  }, []);

  useEffect(() => {
    let raf = 0;
    let last = performance.now();

    const tick = (now: number) => {
      const dt = Math.min(0.05, Math.max(0, (now - last) / 1000));
      last = now;
      for (const entry of entriesRef.current.values()) {
        entry.pose.step(dt);
        entry.flip.step(dt);
      }
      raf = requestAnimationFrame(tick);
    };

    const start = () => {
      last = performance.now();
      cancelAnimationFrame(raf);
      raf = requestAnimationFrame(tick);
    };

    const onVisibility = () => {
      if (document.hidden) {
        cancelAnimationFrame(raf);
      } else {
        start();
      }
    };

    start();
    document.addEventListener('visibilitychange', onVisibility);
    return () => {
      cancelAnimationFrame(raf);
      document.removeEventListener('visibilitychange', onVisibility);
      timersRef.current.forEach((timer) => window.clearTimeout(timer));
      timersRef.current = [];
      for (const entry of entriesRef.current.values()) {
        entry.pose.stop();
        entry.flip.stop();
      }
    };
  }, []);

  return useMemo(
    () => ({ register, setLayout, setHover, setFlip, snapAll }),
    [register, setLayout, setHover, setFlip, snapAll],
  );
}
