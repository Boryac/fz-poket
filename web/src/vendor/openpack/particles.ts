// particles.ts — 移植自 openpack src/particles.js 的 2D canvas 粒子（additive 光点/星芒/纸屑）。
// 改动：补 destroy() 移除 window resize 监听（原版泄漏，React 每组件实例会累积）；
// 坐标为 canvas 本地 CSS px（调用方负责把指针/世界坐标投影到该空间）。
// 参考: vendor/openpack/src/particles.js (无许可证, 学习项目复用)

export interface EmitOptions {
  count?: number;
  speed?: number;
  dir?: number;
  spread?: number;
  colors?: string[];
  gravity?: number;
  life?: number;
  size?: number;
  shape?: 'round' | 'star' | 'chip';
  trail?: boolean;
  bloom?: boolean;
}

export interface Particles {
  emit(x: number, y: number, opts?: EmitOptions): void;
  resize(): void;
  destroy(): void;
}

interface Part {
  x: number; y: number; vx: number; vy: number; g: number;
  life: number; max: number; size: number; color: string;
  spr: HTMLCanvasElement | null; additive: boolean;
  trail: boolean; bloom: boolean; tw: number; rot: number; vr: number;
}

const REDUCED = typeof window !== 'undefined'
  ? (window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false) : false;
const COARSE = typeof window !== 'undefined'
  ? (window.matchMedia?.('(pointer: coarse)').matches ?? false) : false;
const MAX_PARTS = COARSE ? 150 : 260;

export function createParticles(canvas: HTMLCanvasElement): Particles {
  const ctx = canvas.getContext('2d');
  if (!ctx) return { emit: () => {}, resize: () => {}, destroy: () => {} };
  let parts: Part[] = [];
  let raf: number | null = null;
  const sprites = new Map<string, HTMLCanvasElement>();

  function resize(): void {
    const dpr = COARSE ? 1 : Math.min(2, window.devicePixelRatio || 1);
    const r = canvas.getBoundingClientRect();
    canvas.width = Math.max(1, r.width * dpr);
    canvas.height = Math.max(1, r.height * dpr);
    ctx!.setTransform(dpr, 0, 0, dpr, 0, 0);
  }

  function sprite(shape: string, color: string): HTMLCanvasElement {
    const key = shape + '|' + color;
    const hit = sprites.get(key);
    if (hit) return hit;
    const R = 32;
    const c = document.createElement('canvas');
    c.width = c.height = R * 2;
    const g = c.getContext('2d')!;
    const core = g.createRadialGradient(R, R, 0, R, R, R);
    core.addColorStop(0, 'rgba(255,255,255,0.95)');
    core.addColorStop(0.22, color);
    core.addColorStop(1, 'rgba(0,0,0,0)');
    g.fillStyle = core;
    g.beginPath();
    g.arc(R, R, R, 0, Math.PI * 2);
    g.fill();
    if (shape === 'star') {
      g.globalCompositeOperation = 'lighter';
      for (const horiz of [true, false]) {
        const grad = horiz
          ? g.createLinearGradient(0, R, R * 2, R)
          : g.createLinearGradient(R, 0, R, R * 2);
        grad.addColorStop(0, 'rgba(255,255,255,0)');
        grad.addColorStop(0.5, 'rgba(255,255,255,0.9)');
        grad.addColorStop(1, 'rgba(255,255,255,0)');
        g.fillStyle = grad;
        if (horiz) g.fillRect(0, R - 1.1, R * 2, 2.2);
        else g.fillRect(R - 1.1, 0, 2.2, R * 2);
      }
    }
    sprites.set(key, c);
    return c;
  }

  function emit(x: number, y: number, opts: EmitOptions = {}): void {
    const {
      count = 8, speed = 3, dir = 0, spread = Math.PI * 2,
      colors = ['#ffffff'], gravity = 0.16, life = 42, size = 2.4,
      shape = 'round', trail = false, bloom = false,
    } = opts;
    const additive = shape !== 'chip';
    const n = REDUCED ? Math.max(1, Math.round(count * 0.4)) : count;
    for (let k = 0; k < n; k++) {
      const a = dir + (Math.random() - 0.5) * spread;
      const v = speed * (0.4 + Math.random() * 0.9);
      const color = colors[(Math.random() * colors.length) | 0];
      parts.push({
        x, y,
        vx: Math.cos(a) * v, vy: Math.sin(a) * v, g: gravity,
        life: life * (0.7 + Math.random() * 0.6), max: life,
        size: size * (0.6 + Math.random() * 0.9), color,
        spr: additive ? sprite(shape, color) : null, additive,
        trail: trail && !REDUCED, bloom: bloom && !REDUCED,
        tw: Math.random() * Math.PI * 2, rot: Math.random() * Math.PI,
        vr: (Math.random() - 0.5) * 0.5,
      });
    }
    if (parts.length > MAX_PARTS) parts = parts.slice(parts.length - MAX_PARTS);
    if (raf == null) raf = requestAnimationFrame(step);
  }

  function step(): void {
    ctx!.clearRect(0, 0, canvas.width, canvas.height);
    parts = parts.filter((p) => p.life > 0);
    for (const p of parts) {
      p.life--; p.vy += p.g; p.x += p.vx; p.y += p.vy; p.rot += p.vr; p.tw += 0.5;
      const t = Math.max(0, p.life / p.max);
      if (!p.additive) {
        ctx!.globalCompositeOperation = 'source-over';
        ctx!.globalAlpha = t;
        ctx!.fillStyle = p.color;
        ctx!.save();
        ctx!.translate(p.x, p.y);
        ctx!.rotate(p.rot);
        ctx!.fillRect(-p.size / 2, -p.size / 2, p.size, p.size * 1.7);
        ctx!.restore();
        continue;
      }
      ctx!.globalCompositeOperation = 'lighter';
      const twinkle = 0.78 + 0.22 * Math.sin(p.tw);
      const alpha = Math.pow(t, 1.6) * twinkle;
      const sz = p.size * (0.55 + 0.45 * t);
      const half = sz * 1.7;
      const speed = Math.hypot(p.vx, p.vy);
      if (p.trail && speed > 3) {
        for (let i = 1; i <= 3; i++) {
          ctx!.globalAlpha = alpha * (0.34 / i);
          const ex = p.x - p.vx * i * 0.6;
          const ey = p.y - p.vy * i * 0.6;
          ctx!.drawImage(p.spr!, ex - half, ey - half, half * 2, half * 2);
        }
      }
      if (p.bloom && sz >= 2.6 && alpha > 0.4) {
        ctx!.globalAlpha = alpha * 0.28;
        const bh = half * 2.3;
        ctx!.drawImage(p.spr!, p.x - bh, p.y - bh, bh * 2, bh * 2);
      }
      ctx!.globalAlpha = alpha;
      ctx!.drawImage(p.spr!, p.x - half, p.y - half, half * 2, half * 2);
    }
    ctx!.globalCompositeOperation = 'source-over';
    ctx!.globalAlpha = 1;
    raf = parts.length ? requestAnimationFrame(step) : null;
  }

  function destroy(): void {
    if (raf != null) cancelAnimationFrame(raf);
    raf = null;
    parts = [];
    window.removeEventListener('resize', resize);
  }

  resize();
  window.addEventListener('resize', resize);
  return { emit, resize, destroy };
}