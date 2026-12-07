import { useCallback, useEffect, useState } from 'react';
import {
  fetchDivinationStatus,
  throwDivination,
  type DivinationLogEntry,
  type DivinationStatus,
} from '../../api/endpoints';
import { useDivinationSensor } from '../../hooks/useDivinationSensor';

function cn(...parts: Array<string | false | null | undefined>) {
  return parts.filter(Boolean).join(' ');
}

interface DivinationModalProps {
  open: boolean;
  onClose: () => void;
  onStatusChange?: (status: DivinationStatus) => void;
}

type JiaobeiResult = 'shengbei' | 'xiaobei' | 'yinbei';

const RESULT_META: Record<
  JiaobeiResult,
  { title: string; subtitle: string; desc: string; badgeClass: string; leftFace: 'convex' | 'flat'; rightFace: 'convex' | 'flat' }
> = {
  shengbei: {
    title: '圣杯',
    subtitle: '一正一反 · 同意可行',
    desc: '吉兆临门！今日开卡包 SR+ 综合概率提升 10%',
    badgeClass: 'bg-emerald-50 text-emerald-700 border-emerald-200',
    leftFace: 'convex',
    rightFace: 'flat',
  },
  xiaobei: {
    title: '笑杯',
    subtitle: '两面阳 · 再想想暂缓',
    desc: '杯神笑而不语，今日无额外祈福加成，明日可再来。',
    badgeClass: 'bg-amber-50 text-amber-700 border-amber-200',
    leftFace: 'flat',
    rightFace: 'flat',
  },
  yinbei: {
    title: '阴杯',
    subtitle: '两面阴 · 不同意不可行',
    desc: '阴杯示警，宜静心养气，明日再行祈福。',
    badgeClass: 'bg-rose-50 text-rose-700 border-rose-200',
    leftFace: 'convex',
    rightFace: 'convex',
  },
};

function playClackSound() {
  try {
    const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return;
    const ctx = new AudioCtx();
    [0, 0.11].forEach((offset, idx) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(idx === 0 ? 520 : 610, ctx.currentTime + offset);
      osc.frequency.exponentialRampToValueAtTime(180, ctx.currentTime + offset + 0.08);
      gain.gain.setValueAtTime(0.18, ctx.currentTime + offset);
      gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + offset + 0.09);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(ctx.currentTime + offset);
      osc.stop(ctx.currentTime + offset + 0.09);
    });
  } catch {
    // ignore audio errors
  }
}

/**
 * Crescent bamboo block SVG matching the traditional crimson convex / warm wood flat visual.
 */
function CrescentBlock({
  face,
  side,
  throwing,
}: {
  face: 'convex' | 'flat';
  side: 'left' | 'right';
  throwing: boolean;
}) {
  const isLeft = side === 'left';
  return (
    <div
      className={cn(
        'relative h-32 w-16 transition-transform duration-500',
        throwing && (isLeft ? '-translate-y-4 -rotate-12 scale-105' : '-translate-y-5 rotate-12 scale-105'),
      )}
    >
      <svg
        viewBox="0 0 80 160"
        className={cn('h-full w-full drop-shadow-md', !isLeft && '-scale-x-100')}
      >
        <defs>
          <linearGradient id={`convex-${side}`} x1="0%" y1="0%" x2="100%" y2="0%">
            <stop offset="0%" stopColor="#9f1d1d" />
            <stop offset="45%" stopColor="#c52b27" />
            <stop offset="100%" stopColor="#7a1212" />
          </linearGradient>
          <linearGradient id={`flat-${side}`} x1="0%" y1="0%" x2="100%" y2="100%">
            <stop offset="0%" stopColor="#d99f66" />
            <stop offset="55%" stopColor="#b97745" />
            <stop offset="100%" stopColor="#8c4e27" />
          </linearGradient>
        </defs>
        {face === 'convex' ? (
          <>
            <path
              d="M60,8 C22,22 8,55 8,80 C8,105 22,138 60,152 C52,120 52,40 60,8 Z"
              fill={`url(#convex-${side})`}
              stroke="#5c0d0d"
              strokeWidth="2"
            />
            <path
              d="M36,24 C20,45 18,95 34,132"
              fill="none"
              stroke="rgba(255,220,210,0.35)"
              strokeWidth="3"
              strokeLinecap="round"
            />
          </>
        ) : (
          <>
            <path
              d="M60,8 C22,22 8,55 8,80 C8,105 22,138 60,152 C54,120 54,40 60,8 Z"
              fill={`url(#flat-${side})`}
              stroke="#8f1e1b"
              strokeWidth="3"
            />
            <path
              d="M42,24 C28,50 28,110 42,136 M32,40 C24,62 24,98 32,120"
              fill="none"
              stroke="rgba(110,50,15,0.28)"
              strokeWidth="1.5"
              strokeLinecap="round"
            />
          </>
        )}
      </svg>
    </div>
  );
}

export default function DivinationModal({ open, onClose, onStatusChange }: DivinationModalProps) {
  const [status, setStatus] = useState<DivinationStatus | null>(null);
  const [history, setHistory] = useState<DivinationLogEntry[]>([]);
  const [tab, setTab] = useState<'throw' | 'history'>('throw');
  const [throwing, setThrowing] = useState(false);
  const [error, setError] = useState('');
  const [easterEggShow, setEasterEggShow] = useState(false);

  const load = useCallback(async () => {
    try {
      const data = await fetchDivinationStatus();
      setStatus(data.status);
      setHistory(data.history);
      onStatusChange?.(data.status);
    } catch {
      // ignore initial fetch error
    }
  }, [onStatusChange]);

  useEffect(() => {
    if (open) {
      void load();
    }
  }, [open, load]);

  const handleThrow = useCallback(
    async (mode: 'shake' | 'flip' | 'button') => {
      if (throwing || status?.threwToday) return;
      setThrowing(true);
      setError('');
      playClackSound();
      try {
        await new Promise((r) => setTimeout(r, 450));
        const res = await throwDivination(mode);
        setStatus(res.status);
        setHistory(res.history);
        onStatusChange?.(res.status);
        if (res.entry?.easterEgg || res.status.easterEggTriggeredToday) {
          setEasterEggShow(true);
        }
      } catch (err) {
        setError(err instanceof Error ? err.message : '掷杯失败，请重试');
      } finally {
        setThrowing(false);
      }
    },
    [throwing, status?.threwToday, onStatusChange],
  );

  const {
    sensorState,
    purposeOpen,
    requestWithPurpose,
    confirmPermissionRequest,
    declinePurpose,
  } = useDivinationSensor({
    enabled: open && !status?.threwToday,
    onTrigger: (mode) => void handleThrow(mode),
  });

  const handleShare = useCallback(async () => {
    const resKey: JiaobeiResult = status?.todayResult ?? 'shengbei';
    const meta = RESULT_META[resKey];
    const canvas = document.createElement('canvas');
    canvas.width = 720;
    canvas.height = 420;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    ctx.fillStyle = '#faf7f2';
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.strokeStyle = '#d6c7b2';
    ctx.lineWidth = 4;
    ctx.strokeRect(16, 16, canvas.width - 32, canvas.height - 32);

    ctx.fillStyle = '#1f2937';
    ctx.font = 'bold 34px sans-serif';
    ctx.fillText(`福州Pocket · 每日掷圣杯：${meta.title}`, 48, 84);

    ctx.fillStyle = '#6b7280';
    ctx.font = '22px sans-serif';
    ctx.fillText(meta.subtitle, 48, 130);
    ctx.fillText(meta.desc, 48, 175);
    ctx.fillText(`日期：${status?.today ?? new Date().toISOString().slice(0, 10)}`, 48, 240);
    ctx.fillText(`连续圣杯天数：${status?.streakDays ?? 0} 天`, 48, 282);

    ctx.fillStyle = '#9f1d1d';
    ctx.font = '18px sans-serif';
    ctx.fillText('三坊七巷祈福签 · 仅供娱乐与好运纪念', 48, 360);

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

  if (!open) return null;

  const displayResult: JiaobeiResult = status?.todayResult ?? 'shengbei';
  const meta = RESULT_META[displayResult];

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 px-4 py-6 backdrop-blur-xs">
      <div className="relative w-full max-w-md rounded-2xl border border-[var(--border)] bg-[var(--paper)] p-5 shadow-xl space-y-4">
        <div className="flex items-center justify-between">
          <div>
            <h2 className="text-lg font-semibold text-[var(--ink)]">每日掷圣杯祈福</h2>
            <p className="text-xs text-[var(--ink-soft)]">每日开卡前可掷 1 次，圣杯赐福 SR+ 综合概率 +10%</p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg px-2 py-1 text-base font-bold text-[var(--ink-soft)] hover:bg-[var(--surface-50)]"
            aria-label="关闭"
          >
            ✕
          </button>
        </div>

        <div className="flex gap-2 rounded-xl bg-[var(--surface-50)] p-1">
          <button
            type="button"
            onClick={() => setTab('throw')}
            className={cn(
              'flex-1 rounded-lg py-1.5 text-xs font-medium transition-colors',
              tab === 'throw' ? 'bg-white text-[var(--ink)] shadow-xs' : 'text-[var(--ink-soft)]',
            )}
          >
            掷圣杯
          </button>
          <button
            type="button"
            onClick={() => setTab('history')}
            className={cn(
              'flex flex-1 items-center justify-center gap-1 rounded-lg py-1.5 text-xs font-medium transition-colors',
              tab === 'history' ? 'bg-white text-[var(--ink)] shadow-xs' : 'text-[var(--ink-soft)]',
            )}
          >
            祈福记录 ({history.length})
          </button>
        </div>

        {tab === 'throw' ? (
          <div className="space-y-4">
            <div className="flex flex-col items-center justify-center rounded-2xl border border-[var(--border)] bg-white py-6 px-4">
              <div className="flex items-center justify-center gap-6">
                <CrescentBlock face={meta.leftFace} side="left" throwing={throwing} />
                <CrescentBlock face={meta.rightFace} side="right" throwing={throwing} />
              </div>

              {status?.threwToday ? (
                <div className="mt-4 text-center space-y-1.5">
                  <span className={cn('inline-block rounded-full border px-3 py-0.5 text-xs font-semibold', meta.badgeClass)}>
                    今日结果：{meta.title} · {meta.subtitle}
                  </span>
                  <p className="text-xs text-[var(--ink-soft)]">{meta.desc}</p>
                </div>
              ) : (
                <p className="mt-4 text-xs text-[var(--ink-soft)] text-center">
                  {sensorState === 'active'
                    ? '摇动或翻转手机即可掷杯，也可直接点击下方按钮'
                    : '点击下方按钮即可掷圣杯，完成今日祈福'}
                </p>
              )}
            </div>

            {easterEggShow && (
              <div className="rounded-xl border border-amber-300 bg-amber-50 p-3.5 text-xs text-amber-900 flex items-start gap-2.5">
                <span className="shrink-0 font-bold text-amber-700">★</span>
                <div>
                  <div className="font-semibold">连续三日圣杯彩蛋触发！</div>
                  <div className="mt-0.5">额外获赠「对战胜利抽卡 SR+ 综合概率 +10%」祝福一次！</div>
                </div>
              </div>
            )}

            <div className="flex items-center justify-between rounded-xl bg-[var(--surface-50)] px-3.5 py-2.5 text-xs text-[var(--ink-soft)]">
              <span>连续圣杯进度：{status?.streakDays ?? 0} / 3 天</span>
              <span>
                {status?.packBoostActive && '开包加成生效中'}
                {status?.packBoostActive && status?.battleBoostActive && ' · '}
                {status?.battleBoostActive && '对战加成生效中'}
                {!status?.packBoostActive && !status?.battleBoostActive && '连续3日享对战加成'}
              </span>
            </div>

            {error && <p className="text-xs text-rose-600 text-center">{error}</p>}

            {!status?.threwToday ? (
              <div className="space-y-2">
                {sensorState === 'needs-purpose' && (
                  <button
                    type="button"
                    onClick={requestWithPurpose}
                    className="flex w-full items-center justify-center gap-2 rounded-xl border border-[var(--border)] bg-white px-4 py-2.5 text-xs font-medium text-[var(--ink)] hover:bg-[var(--surface-50)]"
                  >
                    启用摇一摇 / 翻转掷杯
                  </button>
                )}
                <button
                  type="button"
                  disabled={throwing}
                  onClick={() => void handleThrow('button')}
                  className="flex w-full items-center justify-center gap-2 rounded-xl bg-[var(--ink)] px-4 py-3 text-sm font-medium text-white hover:opacity-90 disabled:opacity-50"
                >
                  {throwing ? '掷杯中…' : '点击掷圣杯'}
                </button>
              </div>
            ) : (
              <div className="flex gap-2.5">
                <button
                  type="button"
                  onClick={() => void handleShare()}
                  className="flex flex-1 items-center justify-center gap-1.5 rounded-xl border border-[var(--border)] bg-white px-4 py-2.5 text-xs font-medium text-[var(--ink)] hover:bg-[var(--surface-50)]"
                >
                  分享结果卡
                </button>
                <button
                  type="button"
                  onClick={onClose}
                  className="flex flex-1 items-center justify-center gap-1.5 rounded-xl bg-[var(--ink)] px-4 py-2.5 text-xs font-medium text-white hover:opacity-90"
                >
                  继续去开包
                </button>
              </div>
            )}
          </div>
        ) : (
          <div className="max-h-72 overflow-y-auto space-y-2 pr-1">
            {history.length === 0 ? (
              <p className="py-8 text-center text-xs text-[var(--ink-soft)]">暂无掷杯记录</p>
            ) : (
              history.map((item) => {
                const m = RESULT_META[item.result];
                return (
                  <div
                    key={item.id}
                    className="flex items-center justify-between rounded-xl border border-[var(--border)] bg-white px-3.5 py-2.5 text-xs"
                  >
                    <div>
                      <div className="font-medium text-[var(--ink)]">
                        {m.title}
                        {item.easterEgg && ' · 3日彩蛋'}
                      </div>
                      <div className="text-[var(--ink-soft)]">
                        {item.day} · 方式：{item.triggerMode === 'shake' ? '摇动' : item.triggerMode === 'flip' ? '翻转' : '按钮'}
                      </div>
                    </div>
                    <span className={cn('rounded-full border px-2.5 py-0.5 font-medium', m.badgeClass)}>
                      {item.rewardGranted ? '已赐福' : '无加成'}
                    </span>
                  </div>
                );
              })
            )}
          </div>
        )}

        {purposeOpen && (
          <div className="fixed inset-0 z-60 flex items-center justify-center bg-black/50 px-4">
            <div className="w-full max-w-sm rounded-2xl border border-[var(--border)] bg-white p-5 shadow-xl space-y-3">
              <h3 className="text-base font-semibold text-[var(--ink)]">传感器权限用途说明</h3>
              <p className="text-xs leading-relaxed text-[var(--ink-soft)]">
                用于识别摇动或翻转设备，触发掷圣杯祈福动画与判定。若不授权，您仍可随时使用「点击掷圣杯」按钮完成完整祈福流程。
              </p>
              <div className="flex gap-2.5 pt-1">
                <button
                  type="button"
                  onClick={declinePurpose}
                  className="flex-1 rounded-xl border border-[var(--border)] py-2 text-xs font-medium text-[var(--ink-soft)]"
                >
                  仅用按钮投掷
                </button>
                <button
                  type="button"
                  onClick={() => void confirmPermissionRequest()}
                  className="flex-1 rounded-xl bg-[var(--ink)] py-2 text-xs font-medium text-white"
                >
                  确认并授权
                </button>
              </div>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
