import { useState } from 'react';
import { Link } from 'react-router-dom';
import { PACKS, PACK_ORDER } from '@/data/packs';
import { PackArt } from '@/components/ui/PackArt';
import { useGameStore } from '@/store/useGameStore';
import type { PackType } from '@/types';

const EXCHANGE_COST: Record<PackType, number> = { S: 300, A: 180, B: 120 };
const TYPE_COLOR: Record<PackType, string> = { S: '#C9A227', A: '#0E7C74', B: '#8E8E93' };

export default function ExchangePage() {
  const dust = useGameStore((s) => s.getDust());
  const exchangePack = useGameStore((s) => s.exchangePack);
  const [selectedType, setSelectedType] = useState<PackType>('S');
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const cost = EXCHANGE_COST[selectedType];

  const submit = async () => {
    if (dust < cost || busy) return;
    setBusy(true);
    setError(null);
    setMessage(null);
    try {
      const pack = await exchangePack(selectedType);
      if (pack) {
        setMessage(`已兑换「${PACKS[selectedType].name}」，未开封卡包已入库`);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : '兑换失败，请稍后重试');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="mx-auto flex h-full w-full max-w-[1200px] flex-col overflow-y-auto">
      <header className="flex items-center gap-3 border-b border-[var(--line-200)] px-5 py-4 lg:px-10 lg:py-5">
        <Link to="/play/settings" className="rounded-full border border-[var(--line-200)] px-2 py-1 text-[13px]">←</Link>
        <div>
          <div className="text-[11px] font-medium tracking-[2px]" style={{ color: 'var(--ink-500)' }}>坊巷尘</div>
          <h1 className="text-[17px] font-black">兑换卡包</h1>
        </div>
      </header>

      <main className="flex-1 px-5 pb-32 pt-4 lg:px-10 lg:pb-12 lg:pt-6">
        <div className="lg:grid lg:grid-cols-[320px_minmax(0,1fr)] lg:items-start lg:gap-8 xl:gap-10">
          <aside className="lg:sticky lg:top-24">
            <div className="rounded-[var(--radius-20)] border border-[var(--line-200)] bg-[var(--surface-0)] p-5 lg:p-6">
              <div className="text-[12px]" style={{ color: 'var(--ink-500)' }}>当前尘余额</div>
              <div className="mt-1 text-[30px] font-black lg:text-[38px]" style={{ color: 'var(--gold)' }}>{dust}</div>
              <button
                type="button"
                data-story-anchor="exchange.tab"
                disabled={dust < cost || busy}
                onClick={() => void submit()}
                className="mt-5 w-full rounded-full py-3 text-[14px] font-bold text-white transition-colors hover:bg-[var(--ink-700)] disabled:opacity-40 disabled:hover:bg-[var(--ink-900)]"
                style={{ background: dust >= cost ? 'var(--ink-900)' : 'var(--ink-300)' }}
              >
                {busy ? '兑换中…' : dust < cost ? `粉尘不足（还差 ${cost - dust}）` : `兑换 ${PACKS[selectedType].name}（${cost} 尘）`}
              </button>
            </div>
          </aside>

          <section className="mt-4 min-w-0 lg:mt-0">
            <div className="text-[12px] font-bold lg:text-[14px]">选择要兑换的卡包类型</div>
            <div className="mt-2 space-y-3 lg:mt-4">
              {PACK_ORDER.map((type) => {
                const def = PACKS[type];
                const active = selectedType === type;
                return (
                  <button
                    key={type}
                    type="button"
                    onClick={() => setSelectedType(type)}
                    className="flex w-full items-center gap-4 rounded-[18px] border bg-[var(--surface-0)] p-4 text-left transition-[border-color,box-shadow]"
                    style={{
                      borderColor: active ? TYPE_COLOR[type] : 'var(--line-200)',
                      boxShadow: active ? `0 10px 24px ${TYPE_COLOR[type]}22` : undefined,
                    }}
                  >
                    <PackArt def={def} sizes="52px" alt="" className="h-[72px] w-[52px] rounded-[10px] object-cover shadow-[0_6px_14px_rgba(0,0,0,0.18)]" draggable={false} />
                    <div className="min-w-0 flex-1">
                      <div className="text-[10px] font-bold tracking-[2px]" style={{ color: TYPE_COLOR[type] }}>
                        {type} 级卡包
                      </div>
                      <div className="font-display text-[18px] font-black">{def.name}</div>
                      <div className="mt-1 text-[11px] font-bold" style={{ color: TYPE_COLOR[type] }}>
                        兑换消耗 {EXCHANGE_COST[type]} 尘
                      </div>
                    </div>
                    {active && <span className="h-7 w-7 shrink-0 rounded-full" style={{ background: TYPE_COLOR[type] }} />}
                  </button>
                );
              })}
            </div>
          </section>
        </div>

        {message && <div className="mt-3 rounded-[var(--radius-12)] border p-3 text-[12px]" style={{ borderColor: 'var(--teal)', color: 'var(--teal)' }}>{message}</div>}
        {error && <div className="mt-3 rounded-[var(--radius-12)] border p-3 text-[12px]" style={{ borderColor: 'var(--danger)', color: 'var(--danger)' }}>{error}</div>}
      </main>
    </div>
  );
}
