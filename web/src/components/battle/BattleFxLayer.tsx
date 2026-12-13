import { useEffect, useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import { EASE_OUT, SPRING_UI, usePrefersReducedMotion } from './battleMotion';
import { emitBattleVfx } from './BattleVfxCanvas';

export type ScreenImpactKind =
  | 'shake-sm'
  | 'shake-lg'
  | 'flash-gold'
  | 'flash-red'
  | 'flash-prismatic'
  | 'flash-violet';

export interface BannerPayload {
  title: string;
  sub?: string;
  tone: 'gold' | 'prismatic' | 'crimson' | 'jade' | 'violet';
}

type ImpactListener = (kind: ScreenImpactKind) => void;
type BannerListener = (banner: BannerPayload) => void;

const impactListeners = new Set<ImpactListener>();
const bannerListeners = new Set<BannerListener>();

export function emitScreenImpact(kind: ScreenImpactKind): void {
  impactListeners.forEach((fn) => fn(kind));
}

export function emitBanner(banner: BannerPayload): void {
  bannerListeners.forEach((fn) => fn(banner));
}

/** 全屏闪光与震动叠层（统一挂载在对战舞台顶层） */
export function ScreenImpactOverlay() {
  const reduced = usePrefersReducedMotion();
  const [flash, setFlash] = useState<{ kind: ScreenImpactKind; id: number } | null>(null);

  useEffect(() => {
    let timer = 0;
    let shakeTimer = 0;
    const onImpact: ImpactListener = (kind) => {
      const id = Date.now() + Math.random();
      if (kind === 'shake-sm' || kind === 'shake-lg') {
        if (!reduced && typeof document !== 'undefined') {
          const root = document.querySelector('.battle-page') ?? document.body;
          const cls = kind === 'shake-lg' ? 'battle-shake-lg' : 'battle-shake-sm';
          root.classList.remove('battle-shake-sm', 'battle-shake-lg');
          // force reflow for consecutive shakes
          void (root as HTMLElement).offsetWidth;
          root.classList.add(cls);
          window.clearTimeout(shakeTimer);
          shakeTimer = window.setTimeout(() => {
            root.classList.remove('battle-shake-sm', 'battle-shake-lg');
          }, 420);
        }
        return;
      }
      setFlash({ kind, id });
      window.clearTimeout(timer);
      timer = window.setTimeout(() => setFlash(null), 420);
    };
    impactListeners.add(onImpact);
    return () => {
      impactListeners.delete(onImpact);
      window.clearTimeout(timer);
      window.clearTimeout(shakeTimer);
    };
  }, [reduced]);

  if (!flash) return null;
  return <div key={flash.id} className={`battle-screen-flash ${flash.kind}`} aria-hidden />;
}

/** 居中大字高张力战报横幅（三星觉醒 / 跨轴组合技 / 淘汰 / 吃鸡） */
export function BannerAnnouncer() {
  const reduced = usePrefersReducedMotion();
  const [banner, setBanner] = useState<(BannerPayload & { id: number }) | null>(null);

  useEffect(() => {
    let timer = 0;
    const onBanner: BannerListener = (payload) => {
      setBanner({ ...payload, id: Date.now() + Math.random() });
      window.clearTimeout(timer);
      timer = window.setTimeout(() => setBanner(null), 1750);
    };
    bannerListeners.add(onBanner);
    return () => {
      bannerListeners.delete(onBanner);
      window.clearTimeout(timer);
    };
  }, []);

  return (
    <div className="battle-banner-stage" aria-live="polite">
      <AnimatePresence>
        {banner && (
          <motion.div
            key={banner.id}
            className={`battle-cinematic-banner tone-${banner.tone}`}
            initial={reduced ? { opacity: 0 } : { opacity: 0, scale: 0.78, y: -14 }}
            animate={reduced ? { opacity: 1 } : { opacity: 1, scale: 1, y: 0 }}
            exit={reduced ? { opacity: 0 } : { opacity: 0, scale: 1.06, y: -10 }}
            transition={SPRING_UI}
          >
            <span className="battle-banner-sweep" aria-hidden />
            <strong>{banner.title}</strong>
            {banner.sub && <small>{banner.sub}</small>}
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}

/** 答题揭晓时逐条上浮淡出的得分拆解气泡 */
export function ScoreBreakdownFloater({
  breakdown,
  pointsDelta,
  questionKey,
}: {
  breakdown?: string[];
  pointsDelta?: number;
  questionKey: string;
}) {
  const reduced = usePrefersReducedMotion();
  const items =
    breakdown && breakdown.length > 0
      ? breakdown
      : pointsDelta !== undefined && pointsDelta > 0
        ? [`回答正确 +${pointsDelta}`]
        : [];

  if (items.length === 0) return null;

  return (
    <div className="battle-fx-floaters" aria-live="polite">
      <AnimatePresence mode="popLayout">
        {items.map((text, idx) => {
          const isSpecial =
            text.includes('掠夺') ||
            text.includes('潮涌') ||
            text.includes('双倍') ||
            text.includes('鸿运') ||
            text.includes('暴击') ||
            text.includes('孤注') ||
            text.includes('羁绊');
          return (
            <motion.span
              key={`${questionKey}-${idx}-${text}`}
              className={`battle-fx-floater ${isSpecial ? 'special' : ''}`}
              initial={reduced ? { opacity: 0 } : { opacity: 0, y: 12, scale: 0.86 }}
              animate={
                reduced
                  ? { opacity: [0, 1, 0] }
                  : { opacity: [0, 1, 1, 0], y: [12, -10, -24, -36], scale: [0.86, 1.08, 1, 0.96] }
              }
              transition={{
                duration: reduced ? 0.6 : 1.15,
                delay: idx * 0.09,
                ease: EASE_OUT,
              }}
            >
              {text}
            </motion.span>
          );
        })}
      </AnimatePresence>
    </div>
  );
}

/** 连击 ≥ 2 时显示的弹性燃烧微胶囊 */
export function StreakBadge({ streak }: { streak?: number }) {
  const reduced = usePrefersReducedMotion();
  if (!streak || streak < 2) return null;
  const hot = streak >= 4;

  return (
    <motion.span
      key={streak}
      className={`battle-streak-badge ${hot ? 'hot' : ''}`}
      initial={reduced ? false : { scale: 0.65, opacity: 0 }}
      animate={{ scale: 1, opacity: 1 }}
      transition={SPRING_UI}
    >
      {hot ? '🔥 ' : ''}连击 ×{streak}
    </motion.span>
  );
}

/** 灵光乍现 / 破局排除错项的 SVG 划除叠层 */
export function EliminatedStrike({ active }: { active: boolean }) {
  const reduced = usePrefersReducedMotion();
  if (!active) return null;

  return (
    <svg className="battle-opt-strike-svg" viewBox="0 0 100 24" preserveAspectRatio="none" aria-hidden>
      <motion.line
        x1="4"
        y1="12"
        x2="96"
        y2="12"
        stroke="currentColor"
        strokeWidth="2.1"
        strokeLinecap="round"
        initial={reduced ? { pathLength: 1 } : { pathLength: 0 }}
        animate={{ pathLength: 1 }}
        transition={{ duration: reduced ? 0 : 0.24, ease: EASE_OUT }}
      />
    </svg>
  );
}

const CONFETTI_PARTICLES = [
  { x: -110, y: -82, r: 24, c: '#B8F135', s: 7 },
  { x: -72, y: -116, r: -18, c: '#C9A227', s: 6 },
  { x: -24, y: -124, r: 35, c: '#0E7C74', s: 8 },
  { x: 28, y: -120, r: -28, c: '#E879F9', s: 6 },
  { x: 78, y: -108, r: 42, c: '#C9A227', s: 7 },
  { x: 118, y: -74, r: -15, c: '#38BDF8', s: 6 },
  { x: -126, y: -22, r: 16, c: '#C9A227', s: 6 },
  { x: 128, y: -18, r: -32, c: '#B8F135', s: 7 },
  { x: -92, y: 36, r: 28, c: '#0E7C74', s: 5 },
  { x: 96, y: 32, r: -22, c: '#E879F9', s: 5 },
];

/** 胜利结算礼花（同时触发 Canvas 盛典烟花） */
export function VictoryConfetti() {
  const reduced = usePrefersReducedMotion();

  useEffect(() => {
    emitBattleVfx({ type: 'victoryFireworks', crown: true });
  }, []);

  if (reduced) return null;

  return (
    <div className="battle-confetti-layer" aria-hidden>
      {CONFETTI_PARTICLES.map((p, idx) => (
        <motion.span
          key={idx}
          className="battle-confetti-dot"
          style={{
            width: p.s,
            height: p.s,
            backgroundColor: p.c,
            borderRadius: idx % 2 === 0 ? '2px' : '999px',
          }}
          initial={{ opacity: 0, x: 0, y: 0, scale: 0.4, rotate: 0 }}
          animate={{
            opacity: [0, 1, 1, 0],
            x: [0, p.x * 0.7, p.x],
            y: [0, p.y * 0.85, p.y + 18],
            scale: [0.4, 1.15, 0.7],
            rotate: [0, p.r],
          }}
          transition={{ duration: 1.15, delay: idx * 0.025, ease: EASE_OUT }}
        />
      ))}
    </div>
  );
}
