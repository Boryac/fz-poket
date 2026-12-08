import { AnimatePresence, motion } from 'framer-motion';
import { EASE_OUT, SPRING_UI, usePrefersReducedMotion } from './battleMotion';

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
            text.includes('鸿运');
          return (
            <motion.span
              key={`${questionKey}-${idx}-${text}`}
              className={`battle-fx-floater ${isSpecial ? 'special' : ''}`}
              initial={reduced ? { opacity: 0 } : { opacity: 0, y: 10, scale: 0.92 }}
              animate={
                reduced
                  ? { opacity: [0, 1, 0] }
                  : { opacity: [0, 1, 1, 0], y: [10, -8, -18, -28], scale: [0.92, 1.04, 1, 0.98] }
              }
              transition={{
                duration: reduced ? 0.6 : 1.05,
                delay: idx * 0.1,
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

/** 连击 ≥ 2 时显示的弹性微胶囊 */
export function StreakBadge({ streak }: { streak?: number }) {
  const reduced = usePrefersReducedMotion();
  if (!streak || streak < 2) return null;

  return (
    <motion.span
      key={streak}
      className="battle-streak-badge"
      initial={reduced ? false : { scale: 0.72, opacity: 0 }}
      animate={{ scale: 1, opacity: 1 }}
      transition={SPRING_UI}
    >
      连击 ×{streak}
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
        strokeWidth="1.8"
        strokeLinecap="round"
        initial={reduced ? { pathLength: 1 } : { pathLength: 0 }}
        animate={{ pathLength: 1 }}
        transition={{ duration: reduced ? 0 : 0.26, ease: EASE_OUT }}
      />
    </svg>
  );
}

const CONFETTI_PARTICLES = [
  { x: -110, y: -82, r: 24, c: '#B8F135', s: 7 },
  { x: -72, y: -116, r: -18, c: '#C9A227', s: 6 },
  { x: -24, y: -124, r: 35, c: '#0E7C74', s: 8 },
  { x: 28, y: -120, r: -28, c: '#B8F135', s: 6 },
  { x: 78, y: -108, r: 42, c: '#C9A227', s: 7 },
  { x: 118, y: -74, r: -15, c: '#0E7C74', s: 6 },
  { x: -126, y: -22, r: 16, c: '#C9A227', s: 6 },
  { x: 128, y: -18, r: -32, c: '#B8F135', s: 7 },
  { x: -92, y: 36, r: 28, c: '#0E7C74', s: 5 },
  { x: 96, y: 32, r: -22, c: '#C9A227', s: 5 },
];

/** 胜利结算轻量 SVG 几何礼花星点（1.1s 自动消散） */
export function VictoryConfetti() {
  const reduced = usePrefersReducedMotion();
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
            scale: [0.4, 1.1, 0.7],
            rotate: [0, p.r],
          }}
          transition={{ duration: 1.1, delay: idx * 0.025, ease: EASE_OUT }}
        />
      ))}
    </div>
  );
}
