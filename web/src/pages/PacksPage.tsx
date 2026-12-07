import { useEffect, useMemo, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { POI_MAP } from '@/data/pois';
import { PACKS, PACK_ORDER } from '@/data/packs';
import { PageEnter } from '@/components/ui/motion';
import { PageHeader } from '@/components/ui/PageHeader';
import { PackArt } from '@/components/ui/PackArt';
import { useGameStore } from '@/store/useGameStore';
import { IconArrowRight, IconBag } from '@/components/ui/Icons';
import DivinationModal from '@/components/divination/DivinationModal';
import { fetchDivinationStatus, type DivinationStatus } from '@/api/endpoints';
import type { PackType } from '@/types';

const TYPE_COLOR: Record<PackType, string> = { S: '#C9A227', A: '#0E7C74', B: '#8E8E93' };
const TYPE_LEVEL: Record<PackType, string> = { S: 'S 级点位', A: 'A 级点位', B: 'B 级点位' };

export default function PacksPage() {
  const packs = useGameStore((s) => s.packs);
  const unopened = packs.filter((item) => item.status === 'unopened');
  const [selectedType, setSelectedType] = useState<PackType>(
    () => (PACK_ORDER.find((type) => unopened.some((pack) => pack.packType === type)) ?? 'S'),
  );
  const selectedPacks = useMemo(
    () => unopened.filter((pack) => pack.packType === selectedType),
    [unopened, selectedType],
  );
  const autoSelectedRef = useRef(false);
  useEffect(() => {
    if (autoSelectedRef.current || unopened.length === 0) return;
    autoSelectedRef.current = true;
    const next = PACK_ORDER.find((type) => unopened.some((pack) => pack.packType === type));
    if (next) setSelectedType(next);
  }, [unopened]);

  // 提前预热卡包 alpha 图，避免进入撕包页后先出现空白/骨架。
  useEffect(() => {
    for (const type of PACK_ORDER) {
      const img = new Image();
      img.src = PACKS[type].artUrl.replace(/\.webp$/, '-alpha.webp');
    }
  }, []);
  const def = PACKS[selectedType];
  const [divOpen, setDivOpen] = useState(false);
  const [divStatus, setDivStatus] = useState<DivinationStatus | null>(null);
  const autoShownRef = useRef(false);

  useEffect(() => {
    let cancelled = false;
    fetchDivinationStatus()
      .then(({ status }) => {
        if (cancelled) return;
        setDivStatus(status);
        if (!status.threwToday && !autoShownRef.current) {
          autoShownRef.current = true;
          setDivOpen(true);
        }
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, []);

  return (
    <PageEnter className="mx-auto flex h-full w-full max-w-[1440px] flex-col overflow-y-auto px-5 pb-32 lg:px-10 lg:pb-12">
      <PageHeader
        title="开包"
        subtitle="每日开包前可掷圣杯祈福 · 圣杯享 SR+ 综合概率 +10%"
        action={
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => setDivOpen(true)}
              className="inline-flex items-center gap-1.5 rounded-full border border-[var(--line-200)] bg-[var(--surface-0)] px-3 py-1.5 text-[11px] font-medium text-[var(--ink-800)] hover:bg-[var(--surface-50)] lg:px-4 lg:py-2 lg:text-[12px]"
            >
              <span>{divStatus?.threwToday ? '今日已掷圣杯' : '每日掷圣杯祈福'}</span>
              {divStatus?.packBoostActive && (
                <span className="rounded-full bg-emerald-100 px-1.5 py-0.5 text-[10px] font-semibold text-emerald-700">
                  SR+ +10%
                </span>
              )}
            </button>
            <span className="flex items-center gap-1.5 rounded-full bg-[var(--surface-100)] px-3 py-1.5 text-[11px] font-semibold lg:px-4 lg:py-2 lg:text-[12px]">
              <IconBag size={13} /> 待开 {unopened.length}
            </span>
          </div>
        }
      />
      <DivinationModal
        open={divOpen}
        onClose={() => setDivOpen(false)}
        onStatusChange={setDivStatus}
      />

      <main className="flex-1">
        <div className="lg:grid lg:grid-cols-[340px_minmax(0,1fr)] lg:items-start lg:gap-8 xl:grid-cols-[380px_minmax(0,1fr)] xl:gap-10">
          <aside className="lg:sticky lg:top-24">
            <div className="grid grid-cols-3 gap-2 lg:grid-cols-1 lg:gap-3">
              {PACK_ORDER.map((type) => {
                const count = unopened.filter((pack) => pack.packType === type).length;
                const active = selectedType === type;
                return (
                  <button
                    key={type}
                    type="button"
                    onClick={() => setSelectedType(type)}
                    className="relative overflow-hidden rounded-[16px] border p-3 text-left transition-[border-color,background-color,box-shadow,transform] lg:p-4 lg:hover:-translate-y-0.5"
                    style={{
                      borderColor: active ? TYPE_COLOR[type] : 'var(--line-200)',
                      background: active ? 'var(--ink-900)' : 'var(--surface-0)',
                      color: active ? '#FFFFFF' : 'var(--ink-900)',
                      boxShadow: active ? '0 10px 24px rgba(0,0,0,0.12)' : undefined,
                    }}
                  >
                    <span className="flex items-center gap-1.5 lg:gap-4">
                      <PackArt
                        def={PACKS[type]}
                        sizes="(min-width: 1024px) 48px, 27px"
                        alt=""
                        className="h-9 w-[27px] shrink-0 rounded-[4px] object-cover shadow-[0_3px_8px_rgba(0,0,0,0.2)] lg:h-[66px] lg:w-[48px] lg:rounded-[8px]"
                        draggable={false}
                      />
                      <span className="min-w-0">
                        <span className="block truncate text-[9px] font-black tracking-[0.3px] lg:text-[11px]" style={{ color: active ? 'rgba(255,255,255,0.6)' : TYPE_COLOR[type] }}>
                          {type} · {PACKS[type].name}
                        </span>
                        <span className="mt-1 block text-[19px] font-black leading-none lg:text-[26px]">{count}</span>
                        <span className="mt-1 block text-[9px] lg:text-[10px]" style={{ color: active ? 'rgba(255,255,255,0.6)' : 'var(--ink-500)' }}>个待开</span>
                      </span>
                    </span>
                  </button>
                );
              })}
            </div>
          </aside>

          <div className="min-w-0">
        <section className="mt-4 overflow-hidden rounded-[24px] border border-[var(--line-200)] bg-[var(--surface-0)] p-5 lg:mt-0 lg:p-7">
          <div className="flex items-center justify-between gap-5">
            <div className="flex min-w-0 items-center gap-5">
              <PackArt def={def} sizes="95px" alt="" className="hidden h-[132px] w-[95px] shrink-0 rounded-[12px] object-cover shadow-[0_14px_26px_rgba(0,0,0,0.18)] lg:block" draggable={false} />
              <div className="min-w-0">
                <div className="text-[10px] font-bold tracking-[2px]" style={{ color: TYPE_COLOR[selectedType] }}>{TYPE_LEVEL[selectedType]}</div>
                <h2 className="font-display mt-1 text-[23px] font-black lg:text-[30px]">{def.name}</h2>
              </div>
            </div>
            <span className="shrink-0 rounded-full bg-[var(--surface-50)] px-2.5 py-1 text-[10px] font-bold lg:px-3 lg:py-1.5 lg:text-[11px]" style={{ color: 'var(--ink-500)' }}>
              {selectedPacks.length > 0 ? `${selectedPacks.length} 个待开` : '尚未获得'}
            </span>
          </div>

          {selectedPacks.length > 0 ? (() => {
            // 按点位聚合待开数量，直接标注数字而不是逐个铺卡
            const byPoi = new Map<string, { poiId: string; count: number; cards: number }>();
            for (const pack of selectedPacks) {
              const key = pack.poiId;
              const entry = byPoi.get(key) ?? { poiId: key, count: 0, cards: 0 };
              entry.count += 1;
              entry.cards += pack.cardIds.length;
              byPoi.set(key, entry);
            }
            const poiList = [...byPoi.values()].sort((a, b) => b.count - a.count);
            return (
              <div className="mt-6 grid gap-5 lg:grid-cols-[minmax(0,1fr)_auto] lg:items-center">
                <div className="flex items-center gap-5 rounded-[22px] border border-[var(--line-200)] bg-[var(--surface-0)] p-5 lg:p-6">
                  <PackArt def={def} sizes="88px" alt="" className="hidden h-[120px] w-[88px] shrink-0 rounded-[12px] object-cover shadow-[0_12px_24px_rgba(0,0,0,0.16)] lg:block" draggable={false} />
                  <div className="min-w-0">
                    <div className="flex items-baseline gap-2">
                      <span className="font-display text-[44px] font-black leading-none lg:text-[56px]" style={{ color: TYPE_COLOR[selectedType] }}>{selectedPacks.length}</span>
                      <span className="text-[13px] font-bold" style={{ color: 'var(--ink-500)' }}>个待开</span>
                    </div>
                    <div className="mt-1 text-[11px]" style={{ color: 'var(--ink-500)' }}>
                      {poiList.map((item, i) => (
                        <span key={item.poiId}>
                          {i > 0 && ' · '}
                          {POI_MAP[item.poiId]?.name ?? item.poiId} ×{item.count}
                        </span>
                      ))}
                      <span className="ml-1">· 内含 {selectedPacks.reduce((sum, p) => sum + p.cardIds.length, 0)} 张</span>
                    </div>
                  </div>
                </div>

                <Link
                  to={`/play/open/${selectedPacks[0]?.id ?? ''}`}
                  data-story-anchor="open.pack"
                  className="flex h-11 items-center justify-center gap-2 rounded-full bg-[var(--ink-900)] px-5 text-[13px] font-bold text-white"
                >
                  <IconBag size={15} /> 撕开卡包
                </Link>
              </div>
            );
          })() : (
            <div className="relative mt-4 overflow-hidden rounded-[20px] bg-[var(--surface-50)] px-5 py-7 text-center lg:flex lg:items-center lg:gap-10 lg:px-10 lg:py-12 lg:text-left">
              <div className="pointer-events-none absolute inset-0 bg-[radial-gradient(60%_55%_at_50%_18%,rgba(201,162,39,0.14),transparent_70%)]" />
              <div className="relative mx-auto flex h-[150px] w-[110px] shrink-0 items-center justify-center lg:mx-0 lg:h-[250px] lg:w-[182px]">
                <PackArt def={PACKS[selectedType]} sizes="(min-width: 1024px) 182px, 110px" alt="" className="relative h-full w-full -rotate-3 rounded-[12px] object-cover shadow-[0_16px_30px_rgba(0,0,0,0.18)] lg:rounded-[16px]" draggable={false} />
              </div>
              <div className="relative lg:min-w-0 lg:flex-1">
                <h3 className="font-display relative mt-3 text-[20px] font-black lg:mt-0 lg:text-[26px]">还没有这种卡包</h3>
                <Link to="/play/map" className="relative mt-8 inline-flex h-11 items-center justify-center gap-2 rounded-full bg-[var(--ink-900)] px-6 text-[13px] font-bold text-white transition-colors hover:bg-[var(--ink-700)]">
                  去地图寻找卡包 <IconArrowRight size={14} />
                </Link>
              </div>
            </div>
          )}
        </section>

        {selectedPacks.length > 0 && (
          <p className="font-hand mt-4 text-center text-[15px] tracking-[0.12em]" style={{ color: 'var(--ink-500)' }}>
            有福之州，拆开有福卡。
          </p>
        )}
          </div>
        </div>
      </main>
    </PageEnter>
  );
}
