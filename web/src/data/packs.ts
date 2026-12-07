import type { PackDef, PackType } from '@/types';
import { CARDS } from './cards';

// 与后端 packPoolRarities 保持一致：S 全五档、A 去 UR、B 仅三档。
const POOL_RARITIES: Record<PackType, string[]> = {
  S: ['N', 'R', 'SR', 'SSR', 'UR'],
  A: ['N', 'R', 'SR', 'SSR'],
  B: ['N', 'R', 'SR'],
};

export const PACKS: Record<PackType, PackDef> = {
  S: {
    type: 'S',
    name: '坊巷珍匣',
    artUrl: '/assets/packs/pack-s.webp',
    countMin: 3,
    countMax: 5,
    pool: CARDS.filter((c) => c.unlocked && POOL_RARITIES.S.includes(c.rarity)),
  },
  A: {
    type: 'A',
    name: '闽都匣',
    artUrl: '/assets/packs/pack-a.webp',
    countMin: 2,
    countMax: 3,
    pool: CARDS.filter((c) => c.unlocked && POOL_RARITIES.A.includes(c.rarity)),
  },
  B: {
    type: 'B',
    name: '榕城囊',
    artUrl: '/assets/packs/pack-b.webp',
    countMin: 1,
    countMax: 2,
    pool: CARDS.filter((c) => c.unlocked && POOL_RARITIES.B.includes(c.rarity)),
  },
};

export const PACK_ORDER: PackType[] = ['S', 'A', 'B'];
