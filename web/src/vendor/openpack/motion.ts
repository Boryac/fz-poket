// motion.ts — 移植自 openpack src/motion.js 的共享弹簧引擎。
// 改动：dt-based（原为 frame-based，120Hz 会 settle 快一倍），并暴露 step(dt) 供 R3F useFrame 驱动；
// 不传 step 时仍自跑 rAF（2D fallback 用）。cur/target 为稳定对象原地 mutate。
// 参考: vendor/openpack/src/motion.js (无许可证, 学习项目复用, 见 docs/references.md)

export interface SpringOptions {
  rest: Record<string, number>;
  stiffness?: number;
  damping?: number;
  stiffnessByKey?: Record<string, number>;
  onTick: (cur: Record<string, number>) => void;
  /** 为 true 时不自动 rAF，由调用方 step(dt) 驱动（R3F useFrame） */
  external?: boolean;
}

export interface Spring {
  cur: Record<string, number>;
  target: Record<string, number>;
  set(targets: Record<string, number>): void;
  start(): void;
  reset(values?: Record<string, number>): void;
  tune(stiffness?: number, damping?: number): void;
  step(dt: number): void;
  stop(): void;
}

const FRAME = 1 / 60; // 原引擎以 60fps 每帧积分，dt 归一到该基准保持手感

export function createSpring(opts: SpringOptions): Spring {
  const { rest, stiffnessByKey = {}, onTick, external = false } = opts;
  let stiffness = opts.stiffness ?? 0.12;
  let damping = opts.damping ?? 0.82;
  const keys = Object.keys(rest);
  const cur = { ...rest };
  const target = { ...rest };
  const vel: Record<string, number> = Object.fromEntries(keys.map((k) => [k, 0]));
  let raf: number | null = null;
  let lastTs: number | null = null;

  function integrate(scale: number): boolean {
    let moving = false;
    for (const k of keys) {
      const s = stiffnessByKey[k] ?? stiffness;
      // dt 缩放：把每帧增量按 scale 分摊，保持 60fps 手感
      vel[k] = (vel[k] + (target[k] - cur[k]) * s * scale) * Math.pow(damping, scale);
      cur[k] += vel[k] * scale;
      if (Math.abs(vel[k]) > 0.02 || Math.abs(target[k] - cur[k]) > 0.02) moving = true;
    }
    if (!moving) {
      for (const k of keys) {
        cur[k] = target[k];
        vel[k] = 0;
      }
    }
    return moving;
  }

  function step(dt: number): void {
    const scale = Math.min(3, Math.max(0.25, dt / FRAME));
    const moving = integrate(scale);
    onTick(cur);
    if (!moving && !external) stop();
  }

  function loop(ts: number): void {
    const dt = lastTs == null ? FRAME : (ts - lastTs) / 1000;
    lastTs = ts;
    step(dt);
    raf = null;
    // step 内 settle 会 stop；若仍在动则续跑
    if (isMoving()) raf = requestAnimationFrame(loop);
  }

  function isMoving(): boolean {
    return keys.some((k) => Math.abs(vel[k]) > 0.02 || Math.abs(target[k] - cur[k]) > 0.02);
  }

  function kick(): void {
    if (external || raf != null) return;
    lastTs = null;
    raf = requestAnimationFrame(loop);
  }

  function stop(): void {
    if (raf != null) cancelAnimationFrame(raf);
    raf = null;
    lastTs = null;
  }

  return {
    cur,
    target,
    set(targets) {
      Object.assign(target, targets);
      kick();
    },
    start() {
      kick();
    },
    reset(values) {
      for (const k of keys) {
        cur[k] = values && k in values ? values[k] : rest[k];
        target[k] = cur[k];
        vel[k] = 0;
      }
      onTick(cur);
    },
    tune(s, d) {
      if (s != null) stiffness = s;
      if (d != null) damping = d;
    },
    step,
    stop,
  };
}