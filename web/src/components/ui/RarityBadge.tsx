import type { Rarity } from '@/types';

const COLORS: Record<Rarity, { bg: string; fg: string }> = {
  N: { bg: 'var(--surface-100)', fg: 'var(--ink-700)' },
  R: { bg: 'var(--surface-100)', fg: 'var(--ink-700)' },
  SR: { bg: 'var(--teal)', fg: '#fff' },
  SSR: { bg: 'var(--gold)', fg: 'var(--ink-900)' },
  UR: { bg: 'var(--violet)', fg: '#fff' },
};

export function RarityBadge({ rarity }: { rarity: Rarity }) {
  const c = COLORS[rarity];
  return (
    <span
      className="inline-flex shrink-0 items-center rounded-full px-2 py-0.5 text-[10px] font-black tracking-wider"
      style={{ background: c.bg, color: c.fg }}
    >
      {rarity}
    </span>
  );
}
