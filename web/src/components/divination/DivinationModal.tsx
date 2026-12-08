import { useCallback, useEffect, useRef, useState } from 'react';
import { AnimatePresence, motion, useReducedMotion } from 'framer-motion';
import {
  fetchDivinationStatus,
  throwDivination,
  type DivinationLogEntry,
  type DivinationStatus,
} from '../../api/endpoints';
import { useDivinationSensor } from '../../hooks/useDivinationSensor';
import { haptic } from '../../lib/haptic';
import { IconCards, IconClose, IconShare } from '../ui/Icons';
import '../../styles/divination.css';

interface DivinationModalProps {
  open: boolean;
  onClose: () => void;
  onStatusChange?: (status: DivinationStatus) => void;
}

type JiaobeiResult = 'shengbei' | 'xiaobei' | 'yinbei';
type RitualPhase = 'idle' | 'holding' | 'tossing' | 'landing' | 'settled';

const RESULT_META: Record<
  JiaobeiResult,
  {
    title: string;
    subtitle: string;
    desc: string;
    leftFace: 'convex' | 'flat';
    rightFace: 'convex' | 'flat';
  }
> = {
  shengbei: {
    title: '圣杯',
    subtitle: '一正一反 · 同意可行',
    desc: '吉兆临门！今日开卡包 SR+ 综合概率提升 10%',
    leftFace: 'convex',
    rightFace: 'flat',
  },
  xiaobei: {
    title: '笑杯',
    subtitle: '两面阳 · 再想想暂缓',
    desc: '杯神笑而不语，今日无额外祈福加成，明日可再来。',
    leftFace: 'flat',
    rightFace: 'flat',
  },
  yinbei: {
    title: '阴杯',
    subtitle: '两面阴 · 不同意不可行',
    desc: '阴杯示警，宜静心养气，明日再行祈福。',
    leftFace: 'convex',
    rightFace: 'convex',
  },
};

const MOTES = [
  { left: '16%', top: '72%', size: 5, dur: '8.5s', delay: '0s', dx: '12px' },
  { left: '28%', top: '64%', size: 4, dur: '10s', delay: '1.4s', dx: '-10px' },
  { left: '42%', top: '78%', size: 6, dur: '9.2s', delay: '0.7s', dx: '16px' },
  { left: '61%', top: '68%', size: 4, dur: '11s', delay: '2.1s', dx: '-14px' },
  { left: '74%', top: '74%', size: 5, dur: '8.8s', delay: '0.4s', dx: '10px' },
  { left: '84%', top: '62%', size: 3, dur: '10.5s', delay: '1.8s', dx: '-8px' },
];

/**
 * 拟真红木圣杯三段递减碰撞音效（主落 + 二次弹跳 + 轻定格）
 */
function playWoodClackSequence() {
  try {
    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return;
    const ctx = new AudioCtx();
    const hits = [
      { delay: 0, freq: 580, endFreq: 190, gain: 0.22, dur: 0.085 },
      { delay: 0.14, freq: 650, endFreq: 215, gain: 0.13, dur: 0.065 },
      { delay: 0.24, freq: 520, endFreq: 240, gain: 0.06, dur: 0.05 },
    ];

    hits.forEach((h) => {
      const start = ctx.currentTime + h.delay;
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(h.freq, start);
      osc.frequency.exponentialRampToValueAtTime(h.endFreq, start + h.dur);
      gain.gain.setValueAtTime(h.gain, start);
      gain.gain.exponentialRampToValueAtTime(0.001, start + h.dur);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(start);
      osc.stop(start + h.dur + 0.01);
    });

    window.setTimeout(() => {
      void ctx.close().catch(() => {});
    }, 650);
  } catch {
    // ignore audio errors
  }
}

/** 圣杯阴面（朱砂红漆凸面）SVG */
function ConvexFaceSvg({ side }: { side: 'left' | 'right' }) {
  const isLeft = side === 'left';
  return (
    <svg viewBox="0 0 84 168" className="h-full w-full drop-shadow-md" style={!isLeft ? { transform: 'scaleX(-1)' } : undefined}>
      <defs>
        <linearGradient id={`divin-convex-${side}`} x1="0%" y1="0%" x2="100%" y2="0%">
          <stop offset="0%" stopColor="#8E1616" />
          <stop offset="42%" stopColor="#C42B24" />
          <stop offset="82%" stopColor="#9E1A18" />
          <stop offset="100%" stopColor="#6B0D0D" />
        </linearGradient>
      </defs>
      <path
        d="M64,8 C22,22 7,56 7,84 C7,112 22,146 64,160 C55,124 55,44 64,8 Z"
        fill={`url(#divin-convex-${side})`}
        stroke="#520A0A"
        strokeWidth="2"
      />
      <path
        d="M35,24 C19,48 18,104 35,142"
        fill="none"
        stroke="rgba(255,226,216,0.38)"
        strokeWidth="3.2"
        strokeLinecap="round"
      />
    </svg>
  );
}

/** 圣杯阳面（温润原木平面 + 红漆包边）SVG */
function FlatFaceSvg({ side }: { side: 'left' | 'right' }) {
  const isLeft = side === 'left';
  return (
    <svg viewBox="0 0 84 168" className="h-full w-full drop-shadow-md" style={!isLeft ? { transform: 'scaleX(-1)' } : undefined}>
      <defs>
        <linearGradient id={`divin-flat-${side}`} x1="0%" y1="0%" x2="100%" y2="100%">
          <stop offset="0%" stopColor="#E1AD74" />
          <stop offset="55%" stopColor="#C2814C" />
          <stop offset="100%" stopColor="#8F5129" />
        </linearGradient>
      </defs>
      <path
        d="M64,8 C22,22 7,56 7,84 C7,112 22,146 64,160 C56,124 56,44 64,8 Z"
        fill={`url(#divin-flat-${side})`}
        stroke="#8B1C1A"
        strokeWidth="3.2"
      />
      <path
        d="M44,24 C29,52 29,116 44,144 M33,40 C24,64 24,104 33,128 M24,58 C19,75 19,93 24,110"
        fill="none"
        stroke="rgba(105,46,12,0.28)"
        strokeWidth="1.4"
        strokeLinecap="round"
      />
    </svg>
  );
}

/**
 * 双面真 3D 圣杯组件：支持捧杯视差、按压蓄力、高抛翻腾、二次弹跳落定
 */
function JiaobeiBlock3D({
  face,
  side,
  phase,
  tilt,
  reduced,
}: {
  face: 'convex' | 'flat';
  side: 'left' | 'right';
  phase: RitualPhase;
  tilt: { x: number; y: number };
  reduced: boolean;
}) {
  const isLeft = side === 'left';
  const targetRotateY = face === 'flat' ? 180 : 0;
  const settledTiltZ = isLeft ? -13 : 11;
  const settledShiftX = isLeft ? -4 : 6;
  const settledShiftY = isLeft ? -2 : 4;

  const getBlockAnimate = () => {
    if (reduced) {
      return {
        x: phase === 'settled' ? settledShiftX : 0,
        y: phase === 'settled' ? settledShiftY : 0,
        rotateZ: phase === 'settled' ? settledTiltZ : 0,
        rotateX: 0,
        rotateY: targetRotateY,
        scale: 1,
      };
    }

    switch (phase) {
      case 'holding':
        return {
          x: isLeft ? 8 : -8,
          y: 6,
          scale: 0.94,
          rotateZ: isLeft ? -4 : 4,
          rotateX: 8,
          rotateY: targetRotateY,
        };
      case 'tossing':
        return {
          x: isLeft ? [-4, -18, 6] : [4, 20, -6],
          y: isLeft ? [0, -148, -110] : [0, -166, -120],
          scale: [1, 1.14, 1.06],
          rotateX: isLeft ? [0, 320, 620] : [0, -290, -580],
          rotateY: isLeft ? [targetRotateY, targetRotateY + 360, targetRotateY + 720] : [targetRotateY, targetRotateY - 360, targetRotateY - 720],
          rotateZ: isLeft ? [0, -32, 18] : [0, 28, -22],
        };
      case 'landing':
        return {
          x: [isLeft ? 4 : -4, settledShiftX, settledShiftX],
          y: [-90, 6, -24, 2, -7, settledShiftY],
          scale: [1.04, 0.96, 1.02, 0.99, 1],
          rotateX: [16, 0, 6, 0],
          rotateY: targetRotateY,
          rotateZ: [isLeft ? -22 : 20, settledTiltZ + (isLeft ? -4 : 4), settledTiltZ],
        };
      case 'settled':
        return {
          x: settledShiftX,
          y: settledShiftY,
          scale: 1,
          rotateX: tilt.y * -6,
          rotateY: targetRotateY + tilt.x * 8,
          rotateZ: settledTiltZ,
        };
      case 'idle':
      default:
        return {
          x: tilt.x * 6,
          y: [0, -5, 0],
          scale: 1,
          rotateX: tilt.y * -9,
          rotateY: targetRotateY + tilt.x * 12,
          rotateZ: isLeft ? -5 : 5,
        };
    }
  };

  const getTransition = () => {
    if (reduced) return { duration: 0.15 };
    if (phase === 'tossing') return { duration: 0.62, ease: [0.22, 1, 0.36, 1] as const };
    if (phase === 'landing') return { duration: 0.44, times: [0, 0.36, 0.58, 0.78, 0.9, 1], ease: 'easeOut' as const };
    if (phase === 'idle') return { y: { duration: 3.4, repeat: Infinity, ease: 'easeInOut' as const }, default: { type: 'spring' as const, stiffness: 220, damping: 24 } };
    return { type: 'spring' as const, stiffness: 320, damping: 24 };
  };

  const shadowScale = phase === 'tossing' ? 0.52 : phase === 'holding' ? 1.08 : 1;
  const shadowOpacity = phase === 'tossing' ? 0.35 : 0.95;

  return (
    <div className="divin-block-slot">
      <motion.div
        className="divin-block-wrap"
        animate={getBlockAnimate()}
        transition={getTransition()}
      >
        <div className="divin-face front">
          <ConvexFaceSvg side={side} />
        </div>
        <div className="divin-face back">
          <FlatFaceSvg side={side} />
        </div>
      </motion.div>
      <motion.div
        className="divin-block-shadow"
        animate={{ scale: shadowScale, opacity: shadowOpacity }}
        transition={{ duration: reduced ? 0 : 0.3 }}
      />
    </div>
  );
}

export default function DivinationModal({ open, onClose, onStatusChange }: DivinationModalProps) {
  const reduced = Boolean(useReducedMotion());
  const [status, setStatus] = useState<DivinationStatus | null>(null);
  const [history, setHistory] = useState<DivinationLogEntry[]>([]);
  const [historyOpen, setHistoryOpen] = useState(false);
  const [phase, setPhase] = useState<RitualPhase>('idle');
  const [error, setError] = useState('');
  const [easterEggShow, setEasterEggShow] = useState(false);
  const [pointerTilt, setPointerTilt] = useState<{ x: number; y: number }>({ x: 0, y: 0 });
  const [rippleKey, setRippleKey] = useState(0);
  const timersRef = useRef<number[]>([]);

  const clearTimers = useCallback(() => {
    timersRef.current.forEach((id) => window.clearTimeout(id));
    timersRef.current = [];
  }, []);

  const load = useCallback(async () => {
    try {
      const data = await fetchDivinationStatus();
      setStatus(data.status);
      setHistory(data.history);
      setPhase(data.status.threwToday ? 'settled' : 'idle');
      onStatusChange?.(data.status);
    } catch {
      // ignore initial fetch error
    }
  }, [onStatusChange]);

  useEffect(() => {
    if (open) {
      setHistoryOpen(false);
      void load();
    } else {
      clearTimers();
    }
  }, [open, load, clearTimers]);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        if (historyOpen) setHistoryOpen(false);
        else onClose();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, historyOpen, onClose]);

  const handleThrow = useCallback(
    async (mode: 'shake' | 'flip' | 'button') => {
      if (phase === 'tossing' || phase === 'landing' || status?.threwToday) return;
      clearTimers();
      setPhase('tossing');
      setError('');

      const minTossWait = new Promise((r) => {
        const id = window.setTimeout(r, reduced ? 120 : 600);
        timersRef.current.push(id);
      });

      try {
        const [res] = await Promise.all([throwDivination(mode), minTossWait]);
        setStatus(res.status);
        setHistory(res.history);
        onStatusChange?.(res.status);

        setPhase('landing');
        setRippleKey((k) => k + 1);
        playWoodClackSequence();
        haptic([24, 55, 14, 40, 8]);

        const settleTimer = window.setTimeout(() => {
          setPhase('settled');
          if (res.entry?.easterEgg || res.status.easterEggTriggeredToday) {
            setEasterEggShow(true);
            haptic([20, 40, 20, 40, 36]);
          }
        }, reduced ? 80 : 450);
        timersRef.current.push(settleTimer);
      } catch (err) {
        setError(err instanceof Error ? err.message : '掷杯失败，请重试');
        setPhase('idle');
      }
    },
    [phase, status?.threwToday, reduced, onStatusChange, clearTimers],
  );

  const {
    sensorState,
    purposeOpen,
    tilt: sensorTilt,
    requestWithPurpose,
    confirmPermissionRequest,
    declinePurpose,
  } = useDivinationSensor({
    enabled: open && !status?.threwToday,
    onTrigger: (mode) => void handleThrow(mode),
  });

  const combinedTilt = {
    x: sensorTilt.x !== 0 ? sensorTilt.x : pointerTilt.x,
    y: sensorTilt.y !== 0 ? sensorTilt.y : pointerTilt.y,
  };

  const handleShare = useCallback(async () => {
    const resKey: JiaobeiResult = status?.todayResult ?? 'shengbei';
    const meta = RESULT_META[resKey];
    const canvas = document.createElement('canvas');
    canvas.width = 720;
    canvas.height = 440;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    // 浅色珠光极简签卡
    ctx.fillStyle = '#F2F4F8';
    ctx.fillRect(0, 0, canvas.width, canvas.height);

    ctx.beginPath();
    ctx.arc(580, 90, 210, 0, Math.PI * 2);
    ctx.fillStyle = 'rgba(14, 124, 116, 0.06)';
    ctx.fill();

    ctx.fillStyle = 'rgba(255, 255, 255, 0.92)';
    ctx.beginPath();
    ctx.roundRect(28, 28, canvas.width - 56, canvas.height - 56, 24);
    ctx.fill();
    ctx.strokeStyle = 'rgba(15, 23, 42, 0.08)';
    ctx.lineWidth = 2;
    ctx.stroke();

    // 绘制极简双月牙结果示意
    const drawMiniBlock = (cx: number, cy: number, face: 'convex' | 'flat', flip: boolean) => {
      ctx.save();
      ctx.translate(cx, cy);
      if (flip) ctx.scale(-1, 1);
      ctx.beginPath();
      ctx.moveTo(16, -48);
      ctx.bezierCurveTo(-18, -34, -24, -10, -24, 0);
      ctx.bezierCurveTo(-24, 10, -18, 34, 16, 48);
      ctx.bezierCurveTo(10, 22, 10, -22, 16, -48);
      ctx.closePath();
      ctx.fillStyle = face === 'convex' ? '#B82320' : '#D69B61';
      ctx.fill();
      ctx.strokeStyle = '#7A1212';
      ctx.lineWidth = 2.5;
      ctx.stroke();
      ctx.restore();
    };

    drawMiniBlock(560, 185, meta.leftFace, false);
    drawMiniBlock(612, 190, meta.rightFace, true);

    ctx.fillStyle = '#6B6B70';
    ctx.font = '600 18px sans-serif';
    ctx.fillText('FZ POKET · 每日圣杯祈福签', 60, 82);

    ctx.fillStyle = resKey === 'shengbei' ? '#0E7C74' : resKey === 'xiaobei' ? '#C9A227' : '#6B6B70';
    ctx.font = '900 54px sans-serif';
    ctx.fillText(meta.title, 60, 160);

    ctx.fillStyle = '#0A0A0B';
    ctx.font = '700 22px sans-serif';
    ctx.fillText(meta.subtitle, 60, 206);

    ctx.fillStyle = '#6B6B70';
    ctx.font = '18px sans-serif';
    ctx.fillText(meta.desc, 60, 250);

    ctx.fillStyle = '#1C1C1E';
    ctx.font = '600 18px sans-serif';
    ctx.fillText(
      `${status?.today ?? new Date().toISOString().slice(0, 10)}   ·   连续圣杯 ${status?.streakDays ?? 0} 天`,
      60,
      360,
    );

    canvas.toBlob(async (blob) => {
      if (!blob) return;
      const file = new File([blob], `jiaobei-${resKey}.png`, { type: 'image/png' });
      if (navigator.share && navigator.canShare?.({ files: [file] })) {
        try {
          await navigator.share({
            title: `今日掷出${meta.title}`,
            text: `${meta.title}（${meta.subtitle}）`,
            files: [file],
          });
          return;
        } catch {
          // fall back to download
        }
      }
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `jiaobei-${resKey}.png`;
      a.click();
      URL.revokeObjectURL(url);
    });
  }, [status]);

  const displayResult: JiaobeiResult = status?.todayResult ?? 'shengbei';
  const meta = RESULT_META[displayResult];
  const streak = status?.streakDays ?? 0;
  const threw = Boolean(status?.threwToday);
  const busy = phase === 'tossing' || phase === 'landing';

  return (
    <AnimatePresence>
      {open && (
        <motion.div
          className="divin-backdrop"
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: reduced ? 0 : 0.24 }}
          onPointerMove={(e) => {
            if (reduced || busy) return;
            const x = (e.clientX / window.innerWidth - 0.5) * 2;
            const y = (e.clientY / window.innerHeight - 0.5) * 2;
            setPointerTilt({ x, y });
          }}
        >
          {/* 漂浮晨光微尘 */}
          <div className="divin-motes" aria-hidden>
            {MOTES.map((m, idx) => (
              <span
                key={idx}
                className="divin-mote"
                style={{
                  left: m.left,
                  top: m.top,
                  width: m.size,
                  height: m.size,
                  ['--m-dur' as string]: m.dur,
                  ['--m-delay' as string]: m.delay,
                  ['--m-dx' as string]: m.dx,
                }}
              />
            ))}
          </div>

          {/* 极简无框顶栏 */}
          <header className="divin-topbar">
            <div className="divin-streak-inline">
              <div className="divin-streak-dots" aria-label={`连续圣杯 ${streak} 天`}>
                {[0, 1, 2].map((i) => (
                  <span key={i} className={`divin-streak-dot ${i < streak ? 'filled' : ''}`} />
                ))}
              </div>
              <span className="divin-streak-text">{streak}/3 日</span>
              {(status?.packBoostActive || status?.battleBoostActive) && (
                <span className="divin-boost-tag">
                  {[status.packBoostActive && '开包 SR+10%', status.battleBoostActive && '对战 SR+10%']
                    .filter(Boolean)
                    .join(' · ')}
                </span>
              )}
            </div>

            <div className="divin-topbar-actions">
              <button
                type="button"
                className="divin-circle-btn"
                onClick={() => setHistoryOpen(true)}
                aria-label="祈福记录"
                title="祈福记录"
              >
                <IconCards size={17} />
                {history.length > 0 && <span className="divin-circle-count">{history.length}</span>}
              </button>
              <button
                type="button"
                className="divin-circle-btn"
                onClick={onClose}
                aria-label="关闭"
                title="关闭"
              >
                <IconClose size={17} />
              </button>
            </div>
          </header>

          {/* 主沉浸式无界舞台 */}
          <main className="divin-workspace">
            <div
              className={`divin-altar ${threw ? 'settled' : ''}`}
              role={threw ? undefined : 'button'}
              tabIndex={threw ? undefined : 0}
              aria-label={threw ? `今日结果：${meta.title}` : '轻触圣杯掷杯祈福'}
              onPointerDown={() => {
                if (!threw && !busy) {
                  haptic(8);
                  setPhase('holding');
                }
              }}
              onPointerLeave={() => {
                if (phase === 'holding') setPhase('idle');
              }}
              onClick={() => {
                if (!threw && !busy) void handleThrow('button');
              }}
              onKeyDown={(e) => {
                if (!threw && !busy && (e.key === 'Enter' || e.key === ' ')) {
                  e.preventDefault();
                  void handleThrow('button');
                }
              }}
            >
              <div className="divin-ground-glow" aria-hidden />

              {rippleKey > 0 && (
                <motion.div
                  key={rippleKey}
                  className={`divin-ripple ${displayResult}`}
                  initial={{ scale: 0.45, opacity: 0.85 }}
                  animate={{ scale: 1.85, opacity: 0 }}
                  transition={{ duration: reduced ? 0.1 : 0.75, ease: 'easeOut' }}
                  aria-hidden
                />
              )}

              <div className="divin-stage">
                <JiaobeiBlock3D
                  face={meta.leftFace}
                  side="left"
                  phase={phase}
                  tilt={combinedTilt}
                  reduced={reduced}
                />
                <JiaobeiBlock3D
                  face={meta.rightFace}
                  side="right"
                  phase={phase}
                  tilt={combinedTilt}
                  reduced={reduced}
                />
              </div>
            </div>

            <footer className="divin-footer">
              <AnimatePresence mode="wait">
                {threw && phase === 'settled' ? (
                  <motion.div
                    key={`result-${displayResult}`}
                    className="divin-copy-block"
                    initial={reduced ? { opacity: 0 } : { opacity: 0, y: 12, filter: 'blur(6px)' }}
                    animate={{ opacity: 1, y: 0, filter: 'blur(0px)' }}
                    transition={{ duration: reduced ? 0.12 : 0.36, ease: [0.22, 1, 0.36, 1] }}
                  >
                    <h1 className={`divin-result-title ${displayResult}`}>{meta.title}</h1>
                    <div className="divin-result-sub">{meta.subtitle}</div>
                    <p className="divin-result-desc">{meta.desc}</p>
                  </motion.div>
                ) : (
                  <motion.div
                    key="idle-prompt"
                    className="divin-copy-block"
                    initial={{ opacity: 0 }}
                    animate={{ opacity: 1 }}
                    exit={{ opacity: 0 }}
                  >
                    <p className="divin-idle-hint">
                      {busy
                        ? '诚心祈愿，落杯定兆…'
                        : sensorState === 'active'
                          ? '轻摇或翻转手机，亦可轻触圣杯祈福'
                          : '轻触圣杯或下方按钮，问今日吉兆'}
                    </p>
                  </motion.div>
                )}
              </AnimatePresence>

              {easterEggShow && (
                <motion.div
                  className="divin-easter-banner"
                  initial={reduced ? false : { scale: 0.9, opacity: 0 }}
                  animate={{ scale: 1, opacity: 1 }}
                  transition={{ type: 'spring', stiffness: 320, damping: 24 }}
                >
                  <span>✦ 连续三日圣杯 · 获赠对战胜利 SR+ 概率 +10%</span>
                </motion.div>
              )}

              {error && <p className="divin-error-text">{error}</p>}

              <div className="divin-actions">
                {!threw ? (
                  <>
                    <button
                      type="button"
                      disabled={busy}
                      onPointerDown={() => {
                        if (!busy) {
                          haptic(8);
                          setPhase('holding');
                        }
                      }}
                      onClick={() => void handleThrow('button')}
                      className="divin-primary-pill"
                    >
                      {busy ? '掷杯中…' : '掷圣杯祈福'}
                    </button>
                    {sensorState === 'needs-purpose' && (
                      <button type="button" onClick={requestWithPurpose} className="divin-ghost-pill">
                        启用摇一摇 / 翻转掷杯
                      </button>
                    )}
                  </>
                ) : (
                  <div className="divin-actions-row">
                    <button type="button" onClick={() => void handleShare()} className="divin-ghost-pill">
                      <IconShare size={15} />
                      <span>留存签卡</span>
                    </button>
                    <button type="button" onClick={onClose} className="divin-primary-pill" style={{ flex: 1 }}>
                      继续去开包
                    </button>
                  </div>
                )}
              </div>
            </footer>
          </main>

          {/* 历史签簿无框磨砂滑出浮层 */}
          <AnimatePresence>
            {historyOpen && (
              <motion.div
                className="divin-drawer-backdrop"
                initial={{ opacity: 0 }}
                animate={{ opacity: 1 }}
                exit={{ opacity: 0 }}
                onClick={(e) => {
                  if (e.target === e.currentTarget) setHistoryOpen(false);
                }}
              >
                <motion.section
                  className="divin-drawer"
                  role="dialog"
                  aria-modal="true"
                  aria-label="祈福记录"
                  initial={reduced ? { opacity: 0 } : { y: 40, opacity: 0 }}
                  animate={{ y: 0, opacity: 1 }}
                  exit={reduced ? { opacity: 0 } : { y: 32, opacity: 0 }}
                  transition={{ type: 'spring', stiffness: 360, damping: 28 }}
                >
                  <div className="divin-drawer-handle" aria-hidden />
                  <div className="divin-drawer-head">
                    <h3>祈福签簿</h3>
                    <button
                      type="button"
                      className="divin-circle-btn"
                      onClick={() => setHistoryOpen(false)}
                      aria-label="关闭签簿"
                    >
                      <IconClose size={15} />
                    </button>
                  </div>
                  <div className="divin-history-list">
                    {history.length === 0 ? (
                      <p className="py-10 text-center text-xs text-[var(--ink-500)]">暂无掷杯记录</p>
                    ) : (
                      history.map((item) => {
                        const m = RESULT_META[item.result];
                        return (
                          <div key={item.id} className="divin-history-row">
                            <div className="divin-history-left">
                              <strong>
                                {m.title}
                                {item.easterEgg && ' · 三日彩蛋'}
                              </strong>
                              <small>
                                {item.day} · {item.triggerMode === 'shake' ? '摇动' : item.triggerMode === 'flip' ? '翻转' : '轻触'}
                              </small>
                            </div>
                            <span className={`divin-history-tag ${item.result}`}>
                              {item.rewardGranted ? '已赐福' : '无加成'}
                            </span>
                          </div>
                        );
                      })
                    )}
                  </div>
                </motion.section>
              </motion.div>
            )}
          </AnimatePresence>

          {/* 传感器权限用途说明（浅色磨砂） */}
          <AnimatePresence>
            {purposeOpen && (
              <motion.div
                className="divin-purpose-backdrop"
                initial={{ opacity: 0 }}
                animate={{ opacity: 1 }}
                exit={{ opacity: 0 }}
              >
                <motion.div
                  className="divin-purpose-sheet"
                  initial={reduced ? { opacity: 0 } : { scale: 0.94, opacity: 0 }}
                  animate={{ scale: 1, opacity: 1 }}
                  exit={reduced ? { opacity: 0 } : { scale: 0.96, opacity: 0 }}
                >
                  <h3>传感器权限用途说明</h3>
                  <p>
                    用于识别摇动或翻转设备，触发掷圣杯祈福动画与判定。若不授权，您仍可随时轻触圣杯或按钮完成完整祈福流程。
                  </p>
                  <div className="flex gap-2.5 pt-1">
                    <button type="button" onClick={declinePurpose} className="divin-ghost-pill flex-1">
                      仅用按钮投掷
                    </button>
                    <button
                      type="button"
                      onClick={() => void confirmPermissionRequest()}
                      className="divin-primary-pill flex-1"
                      style={{ minWidth: 0, height: 44 }}
                    >
                      确认并授权
                    </button>
                  </div>
                </motion.div>
              </motion.div>
            )}
          </AnimatePresence>
        </motion.div>
      )}
    </AnimatePresence>
  );
}
