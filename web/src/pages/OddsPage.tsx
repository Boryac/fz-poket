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
      counts: { N: 84.2, R: 10, SR: 5.5, SSR: 0.2, UR: 0.1 },
      guaranteedRPlus: false,
      pity10Ssr: false,
      note: 'R 10抽保底(R+) · 100抽SR+保底 · 500抽UR保底',
    },
    {
      packType: 'A',
      name: '闽都匣',
      counts: { N: 89.1, R: 8, SR: 2.7, SSR: 0.2, UR: 0 },
      guaranteedRPlus: false,
      pity10Ssr: false,
      note: '最高SSR（不出UR）· R 10抽保底(R+) · 200抽SSR保底',
    },
    {
      packType: 'B',
      name: '榕城囊',
      counts: { N: 91.8, R: 6, SR: 2.2, SSR: 0, UR: 0 },
      guaranteedRPlus: false,
      pity10Ssr: false,
      note: '最高SR（不出SSR/UR）· R 10抽保底(R+) · 50抽SR保底',
    },
  ];

  const tables = odds.length > 0 ? odds : fallbackOdds;
  const source = odds.length > 0 ? '/api/v1/odds' : '本地内置兜底';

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

        <div className="mt-4 grid gap-3 md:grid-cols-2">
          <div className="rounded-[var(--radius-16)] border border-[var(--line-200)] bg-[var(--surface-0)] p-4 text-[11px] space-y-1.5" style={{ color: 'var(--ink-500)' }}>
            <div className="text-[12px] font-bold text-[var(--ink-900)]">四维独立保底规则</div>
            <p>各卡包独立累计与重置计数，互不影响。获得稀有度 X 后，X 及以下保底计数清零，更高稀有度计数继续 +1。</p>
            <p>· 榕城囊(B)：10抽必得R+，50抽必得SR（不出SSR/UR）</p>
            <p>· 闽都匣(A)：10抽必得R+，200抽必得SSR（不出UR）</p>
            <p>· 坊巷珍匣(S)：10抽必得R+，100抽必得SR+（按5.5:0.2:0.1），500抽必得UR</p>
            <p>· 每日掷圣杯获「圣杯」可享开包 SR+ 综合概率 +10%（次日重置）</p>
          </div>

          <div className="rounded-[var(--radius-16)] border border-[var(--line-200)] bg-[var(--surface-0)] p-4 text-[11px] space-y-1.5" style={{ color: 'var(--ink-500)' }}>
            <div className="text-[12px] font-bold text-[var(--ink-900)]">对战胜利抽卡概率表</div>
            <p>按胜方与败方最终分差随机抽取奖励卡（连续3日圣杯彩蛋额外提升 SR+ 综合概率 10%）：</p>
            <p>· 分差 1–3 分：N 50% / R 35% / SR 13% / SSR 1.5% / UR 0.5%</p>
            <p>· 分差 4–6 分：N 35% / R 38% / SR 22% / SSR 4% / UR 1%</p>
            <p>· 分差 7–8 分：N 20% / R 35% / SR 33% / SSR 9% / UR 3%</p>
            <p>· 分差 9–10 分：N 10% / R 25% / SR 42% / SSR 17% / UR 6%</p>
          </div>
        </div>

        <div className="mt-4 rounded-[var(--radius-16)] border border-dashed border-[var(--line-200)] p-4 text-[11px]" style={{ color: 'var(--ink-500)' }}>
          保尘：N=2 / R=6 / SR=20 / SSR=60 / UR=120 · 每日分解上限 300
        </div>
      </main>
    </div>
  );
}
