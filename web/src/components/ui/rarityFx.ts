import type { Rarity } from '@/types';

// 卡面/稀有度反馈的单一真源：卡面 finish、边框、翻牌弹簧、卡背光环、
// 冲击波、粒子、屏闪、震屏、横幅与音效档位全部从这里取值。
// PackReveal / CardInspect / ResultPage / CollectionPage / CardDetailPage 等页面复用。

export type CardFinish = 'none' | 'etched' | 'foil' | 'galaxy' | 'oil-slick';

export type StageShake = 'none' | 'sm' | 'md' | 'lg';

export type ScreenFlash = 'none' | 'soft' | 'hard';

export type SpotlightMode = 'none' | 'brief' | 'full';

export interface RarityFx {
  /** card-foil finish；'none' 表示纯静态卡面。 */
  finish: CardFinish;
  /** 边框/主色 CSS 变量名。 */
  accent: string;
  /** 命中稀有时的全屏闪光色（rgba 字符串）。 */
  flash: string;
  /** 稀有命中提示文案。 */
  label: string;
  /** 翻牌延迟（ms）：保留给命中特效与旧调用方，弹簧手感由 flip 控制。 */
  flipMs: number;
  /** 是否触发粒子爆发（tsParticles）。 */
  burst: boolean;
  /** 粒子主题色（hex），用于粒子爆发配置。 */
  burstColors: string[];
  /** 是否触发全屏聚焦特写。 */
  spotlight: SpotlightMode;
  /** 未翻开时的卡背边缘光颜色；null 表示不发光。 */
  backGlow: string | null;
  /** 卡背光环呼吸强度。 */
  backPulse: 'none' | 'soft' | 'strong';
  /** 未翻高罕卡悬停时的细微震颤幅度（px）。 */
  hoverTremor: number;
  /** 翻牌弹簧参数。 */
  flip: { stiffness: number; damping: number };
  /** 命中冲击波环数与颜色。 */
  shockwave: { rings: number; colors: string[] };
  /** 粒子数量（tsParticles），粗指针设备会按比例降低。 */
  sparkCount: number;
  /** 全屏闪光强度。 */
  screenFlash: ScreenFlash;
  /** 舞台震屏强度。 */
  stageShake: StageShake;
  /** 是否显示顶部出货横幅。 */
  banner: boolean;
  /** sfx.chime 使用的和弦档位（1-6）。 */
  chord: number;
}

/** 语义别名：完整稀有度反馈阶梯。 */
export type RarityFeedback = RarityFx;

export const RARITY_FX: Record<Rarity, RarityFx> = {
  N: {
    finish: 'none',
    accent: 'var(--line-200)',
    flash: 'rgba(234, 239, 244, 0)',
    label: 'N',
    flipMs: 260,
    burst: false,
    burstColors: [],
    spotlight: 'none',
    backGlow: null,
    backPulse: 'none',
    hoverTremor: 0,
    flip: { stiffness: 0.18, damping: 0.82 },
    shockwave: { rings: 0, colors: [] },
    sparkCount: 0,
    screenFlash: 'none',
    stageShake: 'none',
    banner: false,
    chord: 1,
  },
  R: {
    finish: 'etched',
    accent: 'var(--ink-500)',
    flash: 'rgba(175, 196, 214, 0.35)',
    label: 'R',
    flipMs: 420,
    burst: false,
    burstColors: [],
    spotlight: 'none',
    backGlow: 'rgba(154, 168, 186, 0.45)',
    backPulse: 'none',
    hoverTremor: 0,
    flip: { stiffness: 0.16, damping: 0.8 },
    shockwave: { rings: 0, colors: [] },
    sparkCount: 10,
    screenFlash: 'none',
    stageShake: 'none',
    banner: false,
    chord: 2,
  },
  SR: {
    finish: 'foil',
    accent: 'var(--teal)',
    flash: 'rgba(14, 124, 116, 0.55)',
    label: 'SR',
    flipMs: 500,
    burst: false,
    burstColors: [],
    spotlight: 'none',
    backGlow: 'rgba(14, 124, 116, 0.55)',
    backPulse: 'soft',
    hoverTremor: 0.35,
    flip: { stiffness: 0.14, damping: 0.78 },
    shockwave: { rings: 1, colors: ['#0E7C74', '#7FE3D5'] },
    sparkCount: 24,
    screenFlash: 'soft',
    stageShake: 'none',
    banner: false,
    chord: 3,
  },
  SSR: {
    finish: 'galaxy',
    accent: 'var(--gold)',
    flash: 'rgba(255, 214, 120, 0.85)',
    label: 'SSR',
    flipMs: 900,
    burst: true,
    burstColors: ['#C9A227', '#F2C84B', '#FFD24A', '#FFFFFF'],
    spotlight: 'brief',
    backGlow: 'rgba(201, 162, 39, 0.75)',
    backPulse: 'soft',
    hoverTremor: 0.7,
    flip: { stiffness: 0.11, damping: 0.76 },
    shockwave: { rings: 2, colors: ['#C9A227', '#FFD24A', '#FFF4B8'] },
    sparkCount: 72,
    screenFlash: 'hard',
    stageShake: 'md',
    banner: true,
    chord: 5,
  },
  UR: {
    finish: 'oil-slick',
    accent: 'var(--violet)',
    flash: 'rgba(124, 92, 191, 0.9)',
    label: 'UR',
    flipMs: 900,
    burst: true,
    burstColors: ['#7C5CBF', '#B072E6', '#C9A227', '#FFFFFF'],
    spotlight: 'full',
    backGlow: 'rgba(124, 92, 191, 0.8)',
    backPulse: 'strong',
    hoverTremor: 1.1,
    flip: { stiffness: 0.085, damping: 0.74 },
    shockwave: { rings: 3, colors: ['#7C5CBF', '#FFD24A', '#FF66DC', '#5CE6FF'] },
    sparkCount: 120,
    screenFlash: 'hard',
    stageShake: 'lg',
    banner: true,
    chord: 6,
  },
};

export const RARITY_ORDER: Record<Rarity, number> = { N: 0, R: 1, SR: 2, SSR: 3, UR: 4 };

/** 旧代码使用的 tier 映射（openpack 音效/特效使用）。 */
export const RARITY_TIER: Record<Rarity, number> = { N: 1, R: 2, SR: 4, SSR: 6, UR: 8 };

/** 该稀有度是否启用 foil 覆膜。 */
export const hasFoil = (rarity: Rarity) => RARITY_FX[rarity].finish !== 'none';

/**
 * FoilOverlay 的 finish 参数。'none' 档（未启用覆膜）不会走到这里，
 * 兜底给 'foil' 只是为了满足 card-foil 的类型（foil/etched/galaxy/oil-slick）。
 */
export const foilFinish = (rarity: Rarity): Exclude<CardFinish, 'none'> =>
  RARITY_FX[rarity].finish === 'none' ? 'foil' : RARITY_FX[rarity].finish;

/** 效果总时长：给特效队列出队使用。 */
export function effectDurationMs(rarity: Rarity): number {
  const mode = RARITY_FX[rarity].spotlight;
  if (mode === 'full') return 2800;
  if (mode === 'brief') return 2200;
  return 900;
}
