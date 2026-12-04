import type { Rarity } from '@/types';

// 卡面分级动效体系的单一真源：卡面 finish、边框/阴影、翻牌节奏、命中闪光色与文案。
// PackReveal / CardInspect / CollectionPage / CardDetailPage / ResultPage 一律从这里取值，
// 消除此前五处重复的 FINISH map（并顺带修复 ResultPage 把 UR 映射成 'foil' 的漂移）。

export type CardFinish = 'none' | 'etched' | 'foil' | 'galaxy' | 'oil-slick';

export interface RarityFx {
  /** card-foil finish；'none' 表示纯静态卡面。 */
  finish: CardFinish;
  /** 边框/主色 CSS 变量名。 */
  accent: string;
  /** 命中稀有时的全屏闪光色（rgba 字符串）。 */
  flash: string;
  /** 稀有命中提示文案。 */
  label: string;
  /** 翻牌延迟（ms）：高级稀有卡放慢节奏，制造稀缺感。 */
  flipMs: number;
  /** 是否触发粒子爆发（tsParticles）。 */
  burst: boolean;
  /** 粒子主题色（hex），用于粒子爆发配置。 */
  burstColors: string[];
  /** 是否触发 UR 全屏聚焦特写。 */
  spotlight: boolean;
}

export const RARITY_FX: Record<Rarity, RarityFx> = {
  N: {
    finish: 'none',
    accent: 'var(--line-200)',
    flash: 'rgba(234,239,244,0)',
    label: 'N',
    flipMs: 260,
    burst: false,
    burstColors: [],
    spotlight: false,
  },
  R: {
    finish: 'etched',
    accent: 'var(--ink-500)',
    flash: 'rgba(175,196,214,0.35)',
    label: 'R',
    flipMs: 420,
    burst: false,
    burstColors: [],
    spotlight: false,
  },
  SR: {
    finish: 'foil',
    accent: 'var(--teal)',
    flash: 'rgba(14,124,116,0.55)',
    label: 'SR',
    flipMs: 500,
    burst: false,
    burstColors: [],
    spotlight: false,
  },
  SSR: {
    finish: 'galaxy',
    accent: 'var(--gold)',
    flash: 'rgba(255,214,120,0.75)',
    label: 'SSR',
    flipMs: 900,
    burst: true,
    burstColors: ['#C9A227', '#F2C84B', '#FFD24A', '#FFFFFF'],
    spotlight: false,
  },
  UR: {
    finish: 'oil-slick',
    accent: 'var(--violet)',
    flash: 'rgba(124,92,191,0.8)',
    label: 'UR',
    flipMs: 900,
    burst: true,
    burstColors: ['#7C5CBF', '#B072E6', '#C9A227', '#FFFFFF'],
    spotlight: true,
  },
};

export const RARITY_ORDER: Record<Rarity, number> = { N: 0, R: 1, SR: 2, SSR: 3, UR: 4 };

/** 该稀有度是否启用 foil 覆膜。 */
export const hasFoil = (rarity: Rarity) => RARITY_FX[rarity].finish !== 'none';

/**
 * FoilOverlay 的 finish 参数。'none' 档（未启用覆膜）不会走到这里，
 * 兜底给 'foil' 只是为了满足 card-foil 的类型（foil/etched/galaxy/oil-slick）。
 */
export const foilFinish = (rarity: Rarity): Exclude<CardFinish, 'none'> =>
  RARITY_FX[rarity].finish === 'none' ? 'foil' : RARITY_FX[rarity].finish;
