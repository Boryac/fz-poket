import { useEffect, useRef } from 'react';

export type BattleVfxEvent =
  | { type: 'starMerge'; star: 2 | 3; x?: number; y?: number }
  | { type: 'skillCast'; skill: 'break' | 'swap' | 'wager' | 'sabotage' }
  | { type: 'comboBurst'; level: number; prismatic?: boolean }
  | { type: 'damageSlash'; heavy?: boolean; eliminated?: boolean }
  | { type: 'victoryFireworks'; crown?: boolean }
  | { type: 'prismaticFlash' };

type Listener = (ev: BattleVfxEvent) => void;
const listeners = new Set<Listener>();

/** 派发一场高张力对战 Canvas 特效 */
export function emitBattleVfx(ev: BattleVfxEvent): void {
  listeners.forEach((fn) => {
    try {
      fn(ev);
    } catch {
      // ignore listener errors
    }
  });
}

export function subscribeBattleVfx(fn: Listener): () => void {
  listeners.add(fn);
  return () => listeners.delete(fn);
}

interface Particle {
  x: number;
  y: number;
  vx: number;
  vy: number;
  size: number;
  life: number;
  maxLife: number;
  color: string;
  gravity: number;
  drag: number;
  shape: 'circle' | 'spark' | 'shard';
  rot: number;
  vRot: number;
  glow: boolean;
}

interface Shockwave {
  x: number;
  y: number;
  r: number;
  maxR: number;
  life: number;
  maxLife: number;
  color: string;
  lineWidth: number;
}

interface SlashLine {
  x1: number;
  y1: number;
  x2: number;
  y2: number;
  life: number;
  maxLife: number;
  color: string;
  width: number;
}

const PRISMATIC_PALETTE = ['#FDE047', '#38BDF8', '#E879F9', '#34D399', '#FB7185', '#FFFFFF'];
const GOLD_PALETTE = ['#FDE047', '#F59E0B', '#FFFBEB', '#C9A227'];
const JADE_PALETTE = ['#34D399', '#0E7C74', '#5EEAD4', '#ECFDF5'];
const CRIMSON_PALETTE = ['#FB7185', '#F43F5E', '#FDA4AF', '#FFF1F2'];
const VIOLET_PALETTE = ['#A855F7', '#7E22CE', '#E879F9', '#1E1B4B'];

function pick<T>(arr: readonly T[]): T {
  return arr[Math.floor(Math.random() * arr.length)];
}

export function BattleVfxCanvas() {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const particles: Particle[] = [];
    const waves: Shockwave[] = [];
    const slashes: SlashLine[] = [];
    let rafId = 0;
    let lastTs = 0;

    const reducedMotion = () =>
      typeof window !== 'undefined' &&
      typeof window.matchMedia === 'function' &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches;

    const resize = () => {
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      const w = window.innerWidth;
      const h = window.innerHeight;
      canvas.width = Math.max(1, Math.floor(w * dpr));
      canvas.height = Math.max(1, Math.floor(h * dpr));
      canvas.style.width = `${w}px`;
      canvas.style.height = `${h}px`;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    };
    resize();
    window.addEventListener('resize', resize);

    const spawnRadial = (
      cx: number,
      cy: number,
      count: number,
      palette: readonly string[],
      speedMin: number,
      speedMax: number,
      shape: Particle['shape'] = 'spark',
      gravity = 160,
    ) => {
      for (let i = 0; i < count; i++) {
        const ang = (Math.PI * 2 * i) / count + (Math.random() - 0.5) * 0.45;
        const spd = speedMin + Math.random() * (speedMax - speedMin);
        particles.push({
          x: cx,
          y: cy,
          vx: Math.cos(ang) * spd,
          vy: Math.sin(ang) * spd,
          size: shape === 'spark' ? 2.5 + Math.random() * 4 : 3 + Math.random() * 5,
          life: 0,
          maxLife: 0.45 + Math.random() * 0.55,
          color: pick(palette),
          gravity,
          drag: 0.96,
          shape,
          rot: ang,
          vRot: (Math.random() - 0.5) * 9,
          glow: true,
        });
      }
    };

    const handleEvent = (ev: BattleVfxEvent) => {
      const w = window.innerWidth;
      const h = window.innerHeight;
      const cx = w * 0.5;
      const cy = h * 0.44;
      const reduced = reducedMotion();

      if (reduced) {
        waves.push({
          x: cx,
          y: cy,
          r: 24,
          maxR: 130,
          life: 0,
          maxLife: 0.35,
          color: ev.type === 'damageSlash' ? '#F43F5E' : '#FDE047',
          lineWidth: 2,
        });
        startLoop();
        return;
      }

      switch (ev.type) {
        case 'starMerge': {
          const px = ev.x ?? cx;
          const py = ev.y ?? cy;
          const isThree = ev.star === 3;
          const pal = isThree ? PRISMATIC_PALETTE : GOLD_PALETTE;
          waves.push({
            x: px,
            y: py,
            r: 12,
            maxR: isThree ? Math.min(w, h) * 0.52 : 190,
            life: 0,
            maxLife: isThree ? 0.72 : 0.48,
            color: isThree ? '#E879F9' : '#FDE047',
            lineWidth: isThree ? 5 : 3,
          });
          if (isThree) {
            waves.push({
              x: px,
              y: py,
              r: 4,
              maxR: Math.min(w, h) * 0.36,
              life: 0,
              maxLife: 0.56,
              color: '#38BDF8',
              lineWidth: 3,
            });
          }
          spawnRadial(px, py, isThree ? 72 : 34, pal, isThree ? 180 : 120, isThree ? 560 : 340, 'spark', 190);
          spawnRadial(px, py, isThree ? 26 : 12, pal, 60, 240, 'shard', 240);
          break;
        }
        case 'skillCast': {
          if (ev.skill === 'break') {
            slashes.push(
              { x1: w * 0.16, y1: h * 0.62, x2: w * 0.84, y2: h * 0.28, life: 0, maxLife: 0.36, color: '#38BDF8', width: 6 },
              { x1: w * 0.2, y1: h * 0.3, x2: w * 0.8, y2: h * 0.64, life: 0, maxLife: 0.32, color: '#FDE047', width: 4 },
            );
            spawnRadial(cx, cy, 42, ['#38BDF8', '#FDE047', '#FFFFFF'], 160, 480, 'spark', 120);
          } else if (ev.skill === 'swap') {
            waves.push({ x: cx, y: cy, r: 16, maxR: 220, life: 0, maxLife: 0.5, color: '#34D399', lineWidth: 3.5 });
            spawnRadial(cx, cy, 46, JADE_PALETTE, 140, 420, 'circle', 40);
          } else if (ev.skill === 'wager') {
            slashes.push({ x1: cx, y1: 0, x2: cx, y2: h * 0.72, life: 0, maxLife: 0.42, color: '#FDE047', width: 9 });
            waves.push({ x: cx, y: cy, r: 18, maxR: 260, life: 0, maxLife: 0.55, color: '#F59E0B', lineWidth: 4.5 });
            spawnRadial(cx, cy, 52, GOLD_PALETTE, 170, 520, 'spark', 180);
          } else if (ev.skill === 'sabotage') {
            waves.push({ x: cx, y: cy, r: 22, maxR: 280, life: 0, maxLife: 0.62, color: '#A855F7', lineWidth: 5 });
            spawnRadial(cx, cy, 48, VIOLET_PALETTE, 90, 320, 'circle', -30);
          }
          break;
        }
        case 'comboBurst': {
          const count = Math.min(64, 22 + ev.level * 10);
          const pal = ev.prismatic || ev.level >= 4 ? PRISMATIC_PALETTE : GOLD_PALETTE;
          waves.push({
            x: cx,
            y: cy,
            r: 14,
            maxR: 150 + ev.level * 26,
            life: 0,
            maxLife: 0.46,
            color: ev.prismatic ? '#E879F9' : '#F59E0B',
            lineWidth: 3.5,
          });
          spawnRadial(cx, cy, count, pal, 140, 440 + ev.level * 30, 'spark', 150);
          break;
        }
        case 'damageSlash': {
          const heavy = !!ev.heavy || !!ev.eliminated;
          slashes.push({
            x1: w * 0.18,
            y1: h * 0.22,
            x2: w * 0.82,
            y2: h * 0.72,
            life: 0,
            maxLife: heavy ? 0.44 : 0.3,
            color: '#F43F5E',
            width: heavy ? 8 : 5,
          });
          if (ev.eliminated) {
            slashes.push({
              x1: w * 0.82,
              y1: h * 0.24,
              x2: w * 0.18,
              y2: h * 0.74,
              life: 0,
              maxLife: 0.48,
              color: '#FB7185',
              width: 7,
            });
            waves.push({ x: cx, y: cy, r: 16, maxR: 320, life: 0, maxLife: 0.65, color: '#F43F5E', lineWidth: 5 });
          }
          spawnRadial(cx, cy, heavy ? 46 : 24, CRIMSON_PALETTE, 140, heavy ? 480 : 310, 'shard', 280);
          break;
        }
        case 'prismaticFlash': {
          waves.push(
            { x: cx, y: cy, r: 10, maxR: Math.min(w, h) * 0.48, life: 0, maxLife: 0.65, color: '#E879F9', lineWidth: 4.5 },
            { x: cx, y: cy, r: 6, maxR: Math.min(w, h) * 0.34, life: 0, maxLife: 0.5, color: '#38BDF8', lineWidth: 3 },
          );
          spawnRadial(cx, cy, 56, PRISMATIC_PALETTE, 160, 520, 'spark', 100);
          break;
        }
        case 'victoryFireworks': {
          const spots = ev.crown
            ? [
                [w * 0.26, h * 0.28],
                [w * 0.74, h * 0.28],
                [w * 0.5, h * 0.22],
                [w * 0.36, h * 0.42],
                [w * 0.64, h * 0.42],
              ]
            : [
                [w * 0.32, h * 0.32],
                [w * 0.68, h * 0.32],
                [w * 0.5, h * 0.24],
              ];
          spots.forEach(([sx, sy], idx) => {
            waves.push({
              x: sx,
              y: sy,
              r: 8,
              maxR: 160,
              life: -idx * 0.08,
              maxLife: 0.6,
              color: PRISMATIC_PALETTE[idx % PRISMATIC_PALETTE.length],
              lineWidth: 3,
            });
            spawnRadial(sx, sy, 34, idx % 2 === 0 ? GOLD_PALETTE : PRISMATIC_PALETTE, 110, 420, 'spark', 220);
          });
          break;
        }
      }
      startLoop();
    };

    const tick = (ts: number) => {
      if (!lastTs) lastTs = ts;
      const dt = Math.min(0.05, (ts - lastTs) / 1000);
      lastTs = ts;

      const w = window.innerWidth;
      const h = window.innerHeight;
      ctx.clearRect(0, 0, w, h);

      // Update & draw shockwaves
      for (let i = waves.length - 1; i >= 0; i--) {
        const sw = waves[i];
        sw.life += dt;
        if (sw.life < 0) continue;
        if (sw.life >= sw.maxLife) {
          waves.splice(i, 1);
          continue;
        }
        const t = sw.life / sw.maxLife;
        const ease = 1 - Math.pow(1 - t, 3);
        const curR = sw.r + (sw.maxR - sw.r) * ease;
        ctx.save();
        ctx.globalAlpha = (1 - t) * 0.9;
        ctx.strokeStyle = sw.color;
        ctx.lineWidth = sw.lineWidth * (1 - t * 0.6);
        ctx.shadowColor = sw.color;
        ctx.shadowBlur = 14;
        ctx.beginPath();
        ctx.arc(sw.x, sw.y, curR, 0, Math.PI * 2);
        ctx.stroke();
        ctx.restore();
      }

      // Update & draw slashes
      for (let i = slashes.length - 1; i >= 0; i--) {
        const sl = slashes[i];
        sl.life += dt;
        if (sl.life >= sl.maxLife) {
          slashes.splice(i, 1);
          continue;
        }
        const t = sl.life / sl.maxLife;
        const alpha = t < 0.2 ? t / 0.2 : 1 - (t - 0.2) / 0.8;
        ctx.save();
        ctx.globalAlpha = Math.max(0, alpha);
        ctx.strokeStyle = sl.color;
        ctx.lineWidth = sl.width * (1 - t * 0.5);
        ctx.lineCap = 'round';
        ctx.shadowColor = sl.color;
        ctx.shadowBlur = 18;
        ctx.beginPath();
        ctx.moveTo(sl.x1, sl.y1);
        ctx.lineTo(sl.x2, sl.y2);
        ctx.stroke();
        ctx.strokeStyle = '#FFFFFF';
        ctx.lineWidth = Math.max(1.5, sl.width * 0.35 * (1 - t));
        ctx.beginPath();
        ctx.moveTo(sl.x1, sl.y1);
        ctx.lineTo(sl.x2, sl.y2);
        ctx.stroke();
        ctx.restore();
      }

      // Update & draw particles
      for (let i = particles.length - 1; i >= 0; i--) {
        const p = particles[i];
        p.life += dt;
        if (p.life >= p.maxLife) {
          particles.splice(i, 1);
          continue;
        }
        const damp = Math.pow(p.drag, dt * 60);
        p.vx *= damp;
        p.vy = p.vy * damp + p.gravity * dt;
        p.x += p.vx * dt;
        p.y += p.vy * dt;
        p.rot += p.vRot * dt;

        const t = p.life / p.maxLife;
        const alpha = t < 0.15 ? t / 0.15 : 1 - (t - 0.15) / 0.85;
        ctx.save();
        ctx.globalAlpha = Math.max(0, alpha);
        ctx.fillStyle = p.color;
        if (p.glow) {
          ctx.shadowColor = p.color;
          ctx.shadowBlur = 10;
        }
        ctx.translate(p.x, p.y);
        ctx.rotate(p.rot);
        if (p.shape === 'spark') {
          ctx.beginPath();
          ctx.ellipse(0, 0, p.size * 1.8, p.size * 0.55, 0, 0, Math.PI * 2);
          ctx.fill();
        } else if (p.shape === 'shard') {
          ctx.beginPath();
          ctx.moveTo(-p.size, -p.size * 0.4);
          ctx.lineTo(p.size, 0);
          ctx.lineTo(-p.size * 0.4, p.size);
          ctx.closePath();
          ctx.fill();
        } else {
          ctx.beginPath();
          ctx.arc(0, 0, p.size, 0, Math.PI * 2);
          ctx.fill();
        }
        ctx.restore();
      }

      if (particles.length > 0 || waves.length > 0 || slashes.length > 0) {
        rafId = window.requestAnimationFrame(tick);
      } else {
        rafId = 0;
        lastTs = 0;
      }
    };

    const startLoop = () => {
      if (!rafId) {
        lastTs = 0;
        rafId = window.requestAnimationFrame(tick);
      }
    };

    const unsub = subscribeBattleVfx(handleEvent);
    return () => {
      unsub();
      window.removeEventListener('resize', resize);
      if (rafId) window.cancelAnimationFrame(rafId);
    };
  }, []);

  return <canvas ref={canvasRef} className="battle-vfx-canvas" aria-hidden />;
}
