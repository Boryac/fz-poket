import type { Rarity } from '../game/types';

const LABEL: Record<Rarity, string> = { N: 'N', R: 'R', SR: 'SR', SSR: 'SSR', UR: 'UR' };

export function RarityTag({ rarity, className = '' }: { rarity: Rarity; className?: string }) {
  return <span className={`rarity-tag rarity-${rarity} ${className}`}>{LABEL[rarity]}</span>;
}
