import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import type { OddsTable } from '@/types';
import { useGameStore } from '@/store/useGameStore';
import { fetchOdds } from '@/api/endpoints';

const RARITIES = ['N', 'R', 'SR', 'SSR', 'UR'] as const;

export default function OddsPage() {
  const mode = useGameStore((s) => s.mode);
  const [odds, setOdds] = useState<OddsTable[]>([]);

  useEffect(() => {
    if (mode !== 'real') {
      setOdds([]);
      return;
    }
    let active = true;
    void fetchOdds()
      .then((tables) => {
        if (active) setOdds(tables);
      })
      .catch(() => {
        if (active) setOdds([]);
      });
    return () => {
      active = false;
    };
  }, [mode]);

  const fallbackOdds: OddsTable[] = [
    {
      packType: 'S',
      name: '坊巷珍匣',
      counts: { N: 72, R: 10, SR: 12, SSR: 5, UR: 1 },
      guaranteedRPlus: true,
      pity10Ssr: true,
      note: 'UR 仅船政任务完成后 1%',
    },
    {
      packType: 'A',
      name: '闽都匣',
      counts: { N: 78, R: 10, SR: 9, SSR: 3, UR: 0 },
      guaranteedRPlus: true,
      pity10Ssr: false,
    },
    {
      packType: 'B',
      name: '榕城囊',
      counts: { N: 90, R: 6, SR: 4, SSR: 0, UR: 0 },
      guaranteedRPlus: false,
      pity10Ssr: false,
    },
  ];

  const tables = odds.length > 0 ? odds : fallbackOdds;
  const source = odds.length > 0 ? '/api/v1/odds' : '/public/odds.json';

  return (
    <div className="mx-auto flex h-full w-full max-w-[1200px] flex-col overflow-y-auto">
      <header className="flex items-center gap-3 border-b border-[var(--line-200)] px-5 py-4 lg:px-10 lg:py-5">
        <Link to="/play/settings" className="rounded-full border border-[var(--line-200)] px-2 py-1 text-[13px]">←</Link>
        <div>
          <div className="text-[11px] font-medium tracking-[2px]" style={{ color: 'var(--ink-500)' }}>概率公示</div>
          <h1 className="text-[17px] font-black">卡包掉落概率</h1>
        </div>
      </header>

      <main className="flex-1 px-5 pb-32 pt-4 lg:px-10 lg:pb-12 lg:pt-6">
        <div className="mb-3 text-[11px]" style={{ color: 'var(--ink-300)' }}>
          数据源：{source}
        </div>

        <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">
          {tables.map((table) => (
            <div key={table.packType} className="rounded-[var(--radius-16)] border border-[var(--line-200)] bg-[var(--surface-0)] p-4 lg:p-5">
              <div className="flex items-center justify-between">
                <span className="text-[14px] font-bold">{table.name}</span>
                <span className="rounded-full bg-[var(--surface-100)] px-2 py-0.5 text-[10px] font-bold">{table.packType} 级</span>
              </div>
              <div className="mt-3 space-y-1.5">
                {RARITIES.map((rarity) => {
                  const value = table.counts[rarity] ?? 0;
                  return (
                    <div key={rarity} className="flex items-center gap-2 text-[11px]">
                      <span className="w-8 font-black">{rarity}</span>
                      <div className="h-2 flex-1 rounded-full" style={{ background: 'var(--surface-100)' }}>
                        <div
                          className="h-full rounded-full"
                          style={{ width: `${Math.max(value, 0)}%`, background: rarity === 'SSR' ? 'var(--gold)' : rarity === 'SR' ? 'var(--teal)' : 'var(--ink-300)' }}
                        />
                      </div>
                      <span className="w-12 text-right font-semibold">{value}%</span>
                    </div>
                  );
                })}
              </div>
              {table.guaranteedRPlus && (
                <div className="mt-2 text-[10px]" style={{ color: 'var(--teal)' }}>保底 R 及以上</div>
              )}
              {table.pity10Ssr && (
                <div className="mt-1 text-[10px]" style={{ color: 'var(--gold)' }}>10 包未出 SSR 保底</div>
              )}
              {table.note && (
                <div className="mt-1 text-[10px]" style={{ color: 'var(--ink-300)' }}>{table.note}</div>
              )}
            </div>
          ))}
        </div>

        <div className="mt-4 rounded-[var(--radius-16)] border border-dashed border-[var(--line-200)] p-4 text-[11px]" style={{ color: 'var(--ink-500)' }}>
          保尘：N=2 / R=6 / SR=20 / SSR·UR 归入套装 · 每日分解上限 300
        </div>
      </main>
    </div>
  );
}
