import { useEffect, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import DivinationModal from '@/components/divination/DivinationModal';
import { fetchDivinationStatus, type DivinationStatus } from '@/api/endpoints';
import { PackStage } from '@/components/scene/PackStage';
import { PackReveal } from '@/components/scene/PackReveal';
import { useGameStore } from '@/store/useGameStore';
import * as sfx from '@/vendor/openpack/sfx';
import { PACKS } from '@/data/packs';
import { POI_MAP } from '@/data/pois';
import {
  IconArrowLeft,
  IconDiamond,
  IconDoc,
  IconImage,
  IconInfo,
  IconStar,
  IconWallet,
} from '@/components/ui/Icons';

const SUBTITLE: Record<'S' | 'A' | 'B', string> = {
  S: 'FZ POKET! · 文化中轴卷',
  A: 'FZ POKET! · 闽都风物卷',
  B: 'FZ POKET! · 榕城日常卷',
};

export default function OpenPage() {
  const { packId } = useParams();
  const pack = useGameStore((s) => s.packs.find((item) => item.id === packId));
  const openPackNow = useGameStore((s) => s.openPackNow);
  const dust = useGameStore((s) => s.getDust());
  const daily = useGameStore((s) => s.daily);
  const [openFailed, setOpenFailed] = useState(false);
  const [torn, setTorn] = useState(false);
  const [allFlipped, setAllFlipped] = useState(false);
  const soundEnabled = useGameStore((s) => s.soundEnabled);
  const [divOpen, setDivOpen] = useState(false);
  const [divStatus, setDivStatus] = useState<DivinationStatus | null>(null);

  useEffect(() => {
    fetchDivinationStatus()
      .then(({ status }) => setDivStatus(status))
      .catch(() => {});
  }, []);

  useEffect(() => {
    sfx.setMute(!soundEnabled);
  }, [soundEnabled]);

  useEffect(() => {
    setTorn(false);
    setOpenFailed(false);
    setAllFlipped(false);
  }, [packId]);

  useEffect(() => {
    if (allFlipped) sfx.silenceMusic(0.35);
  }, [allFlipped]);

  useEffect(() => () => {
    sfx.silenceMusic(0.3);
  }, [packId]);

  const handleTorn = async () => {
    if (!pack) return;
    void sfx.kickAudio();
    // 开场淡入时长按秒计（默认 OPEN_INTRO_SEC），撕开时由 resumeOpenTheme 释放。
    sfx.startOpenTheme();
    if (pack.status === 'opened' || await openPackNow(pack.id)) setTorn(true);
    else setOpenFailed(true);
  };

  if (!pack) {
    return (
      <div className="flex h-full items-center justify-center text-sm" style={{ color: 'var(--ink-500)' }}>
        卡包不存在
      </div>
    );
  }

  const def = PACKS[pack.packType];
  const poi = POI_MAP[pack.poiId];
  const today = daily[pack.poiId] ?? 0;
  const cardCount = pack.cardIds.length;

  return (
    <div className="mx-auto flex h-full w-full max-w-[1440px] flex-col bg-[var(--surface-0)]">
      <header className="flex items-center gap-2 px-4 pb-1 pt-3 lg:px-10 lg:pb-2 lg:pt-4">
        <Link
          to="/play/packs"
          aria-label="返回"
          className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full border border-[var(--line-200)]"
          style={{ color: 'var(--ink-900)' }}
        >
          <IconArrowLeft size={18} />
        </Link>
        <div className="flex min-w-0 flex-1 items-center justify-center gap-2">
          <span className="truncate text-[16px] font-black">{def.name}</span>
          <span className="flex shrink-0 items-center gap-1 rounded-full bg-[var(--surface-50)] px-3 py-1.5 text-[12px] font-bold">
            <IconDiamond size={11} className="text-[var(--gold)]" />
            坊巷尘 {dust}
          </span>
          <button
            type="button"
            onClick={() => setDivOpen(true)}
            className="flex shrink-0 items-center gap-1 rounded-full border border-[var(--line-200)] bg-white px-2.5 py-1 text-[11px] font-medium text-[var(--ink-700)] hover:bg-[var(--surface-50)]"
          >
            {divStatus?.threwToday ? '今日圣杯' : '掷圣杯'}
            {divStatus?.packBoostActive && (
              <span className="rounded-full bg-emerald-100 px-1.5 py-0.5 text-[10px] font-semibold text-emerald-700">
                +10%
              </span>
            )}
          </button>
        </div>
        <DivinationModal
          open={divOpen}
          onClose={() => setDivOpen(false)}
          onStatusChange={setDivStatus}
        />
        <Link
          to="/play/settings"
          aria-label="我的"
          className="flex h-10 w-10 shrink-0 items-center justify-center"
          style={{ color: 'var(--ink-900)' }}
        >
          <IconWallet size={20} />
        </Link>
      </header>

      <div className="flex min-h-0 flex-1 flex-col lg:grid lg:grid-cols-[minmax(0,1fr)_360px] lg:gap-8 lg:px-10 lg:pb-6">
        <div className="flex min-h-0 flex-1 flex-col">
      <section className="px-5 pb-1 pt-1 text-center lg:px-4 lg:text-left">
        <div className="text-[11px] font-bold tracking-[1.5px]" style={{ color: 'var(--gold)' }}>
          {poi?.level ?? pack.packType} 级点位 · {poi?.name ?? '坊巷'}
        </div>
        <h1 className="mt-1 text-[34px] font-black leading-[1.15] tracking-[1px] lg:text-[42px]">{def.name}</h1>
        <div className="mt-2 text-[10px] font-semibold tracking-[3px]" style={{ color: 'var(--ink-500)' }}>
          {SUBTITLE[pack.packType]}
        </div>
        <div className="mt-2.5 flex items-center justify-center gap-2 lg:justify-start">
          <span
            className="flex items-center gap-1 rounded-full px-2.5 py-1 text-[10px] font-bold"
            style={{ background: 'rgba(201,162,39,0.13)', color: 'var(--ink-900)' }}
          >
            <IconStar size={10} className="text-[var(--gold)]" />
            {pack.packType === 'S' ? '限定' : '常驻'}
          </span>
          <span className="h-3 w-px" style={{ background: 'var(--line-200)' }} />
          <span className="text-[10px]" style={{ color: 'var(--ink-500)' }}>
            今日 {today}/{poi?.dailyLimit ?? 1} 次 · 围栏内随机 15–40 分钟获得
          </span>
          <Link
            to="/play/odds"
            aria-label="卡池概率"
            className="flex items-center justify-center"
            style={{ color: 'var(--ink-500)' }}
          >
            <IconInfo size={15} />
          </Link>
        </div>
      </section>

      <div
        className="relative mx-4 mb-1 mt-2 min-h-0 flex-1 overflow-hidden rounded-[28px] lg:mx-0 lg:mt-4 lg:rounded-[32px] lg:[--pack-w:300px] xl:[--pack-w:330px]"
        style={{ background: 'var(--surface-50)' }}
      >
        <PackStage pack={pack} onTorn={handleTorn} />
        {openFailed && <button className="absolute inset-0 z-20 bg-black/70 text-white" onClick={() => { setOpenFailed(false); void handleTorn(); }}>未确认入库，点击重试</button>}
        {torn && <PackReveal pack={pack} onAllFlipped={() => setAllFlipped(true)} />}

        <span
          className="absolute left-4 top-4 z-10 rounded-full px-3 py-1 text-[10px] font-bold text-white"
          style={{ background: torn ? 'var(--teal)' : 'var(--ink-900)' }}
        >
          {torn ? '已入库' : '撕开封口'}
        </span>

        {torn && (
          <span className="absolute right-4 top-4 z-10 flex h-10 w-10 items-center justify-center rounded-full bg-[var(--ink-900)] text-[15px] font-black text-white">
            {cardCount}
          </span>
        )}


      </div>

      <div className="flex gap-3 px-4 pb-3 pt-1 lg:px-4 lg:pb-0 lg:pt-3">
        <Link
          to="/play/odds"
          className="flex h-12 flex-1 items-center justify-center rounded-full border text-[15px] font-bold"
          style={{ borderColor: 'var(--ink-900)', color: 'var(--ink-900)' }}
        >
          卡池概率
        </Link>
        {allFlipped ? (
          <Link
            to={`/play/result/${pack.id}`}
            className="flex h-12 flex-1 items-center justify-center rounded-full bg-[var(--ink-900)] text-[15px] font-bold text-white"
          >
            查看结算 →
          </Link>
        ) : torn ? (
          <span
            className="flex h-12 flex-1 items-center justify-center rounded-full text-[13px] font-semibold"
            style={{ background: 'var(--surface-50)', color: 'var(--ink-500)' }}
          >
            点击任意卡背或横扫连翻
          </span>
        ) : (
          <span
            className="flex h-12 flex-1 items-center justify-center rounded-full text-[13px] font-semibold"
            style={{ background: 'var(--surface-50)', color: 'var(--ink-500)' }}
          >
            按住封口向左拖动撕开
          </span>
        )}
      </div>

        </div>

        <aside className="hidden min-h-0 overflow-y-auto lg:block">
          <section className="rounded-[24px] border border-[var(--line-200)] bg-[var(--surface-50)] p-6">
            <div className="text-[10px] font-bold tracking-[2px]" style={{ color: 'var(--gold)' }}>卡包信息</div>
            <h2 className="font-display mt-1.5 text-[26px] font-black">{def.name}</h2>
            <div className="mt-2 text-[12px]" style={{ color: 'var(--ink-500)' }}>{poi?.level ?? pack.packType} 级点位 · {poi?.name ?? '坊巷'}</div>
            <div className="mt-5 grid grid-cols-2 gap-2">
              <div className="rounded-[14px] bg-[var(--surface-0)] px-3 py-3">
                <div className="text-[10px]" style={{ color: 'var(--ink-500)' }}>内含卡牌</div>
                <div className="mt-1 text-[20px] font-black">{cardCount} 张</div>
              </div>
              <div className="rounded-[14px] bg-[var(--surface-0)] px-3 py-3">
                <div className="text-[10px]" style={{ color: 'var(--ink-500)' }}>今日获得</div>
                <div className="mt-1 text-[20px] font-black">{today} / {poi?.dailyLimit ?? 1}</div>
              </div>
            </div>
          </section>

          <section className="mt-4 rounded-[24px] border border-[var(--line-200)] p-6">
            <div className="text-[10px] font-bold tracking-[2px]" style={{ color: 'var(--ink-300)' }}>开包流程</div>
            <ol className="mt-4 space-y-4">
              {['按住封口向左拖动撕开', '点击任意卡背 / 按住横扫连翻', '撕开即入库，翻完后查看结算'].map((text, index) => (
                <li key={text} className="flex items-start gap-3">
                  <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-[var(--surface-50)] text-[10px] font-black" style={{ color: 'var(--ink-500)' }}>0{index + 1}</span>
                  <span className="pt-0.5 text-[12px] leading-relaxed" style={{ color: 'var(--ink-700)' }}>{text}</span>
                </li>
              ))}
            </ol>
          </section>

          <div className="mt-4 grid grid-cols-3 gap-2">
            <Link to="/play/odds" className="flex flex-col items-center gap-1 rounded-[16px] border border-[var(--line-200)] bg-[var(--surface-0)] py-3 text-[10px] font-semibold transition-colors hover:bg-[var(--surface-50)]">
              <IconInfo size={17} /> 卡池概率
            </Link>
            <Link to="/play/records" className="flex flex-col items-center gap-1 rounded-[16px] border border-[var(--line-200)] bg-[var(--surface-0)] py-3 text-[10px] font-semibold transition-colors hover:bg-[var(--surface-50)]">
              <IconDoc size={17} /> 开包记录
            </Link>
            <Link to="/play/collection" className="flex flex-col items-center gap-1 rounded-[16px] border border-[var(--line-200)] bg-[var(--surface-0)] py-3 text-[10px] font-semibold transition-colors hover:bg-[var(--surface-50)]">
              <IconImage size={17} /> 图鉴
            </Link>
          </div>
        </aside>
      </div>

      <div className="flex items-stretch border-t border-[var(--line-200)] px-6 pb-[max(6px,env(safe-area-inset-bottom))] pt-3 lg:hidden">
        {[
          { to: '/play/collection', label: '图鉴', Icon: IconImage },
          { to: '/play/records', label: '开包记录', Icon: IconDoc },
          { to: '/play/odds', label: '卡池详情', Icon: IconInfo },
        ].map(({ to, label, Icon }, index) => (
          <Link
            key={label}
            to={to}
            className={`flex flex-1 flex-col items-center gap-1 ${index > 0 ? 'border-l' : ''}`}
            style={{ borderColor: 'var(--line-200)', color: 'var(--ink-900)' }}
          >
            <Icon size={18} />
            <span className="text-[10px] font-semibold">{label}</span>
          </Link>
        ))}
      </div>
    </div>
  );
}