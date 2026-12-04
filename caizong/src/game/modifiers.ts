// v0.4 修正管线：称号/季节/天气/心情等特性通过 registerMods 注入数值修正。
// 基础逻辑（logic.ts）只认 ResolvedMods，默认全中性 —— 旧行为与旧测试不变。
import type { SaveData, Season, WeatherKind } from './types';

/** 出行相关修正（合并规则见 mergeTravel） */
export interface TravelMods {
  /** 三档权重加法修正 */
  tierBias: [number, number, number];
  /** 时长乘法系数 */
  durationFactor: number;
  /** 稀有度权重整体乘法（作用于 N/R/SR/SSR 表的相对倾斜由 rarityTilt 控制） */
  rarityTilt: number;
  /** 当季明信片权重倍数 */
  seasonBoost: number;
  /** 遇见朋友概率加法 */
  encounterDelta: number;
  /** 淋雨概率乘法 */
  soakFactor: number;
  /** 挫折概率加法 */
  setbackDelta: number;
}

export interface GardenMods {
  /** 生长时长乘法（<1 更快） */
  growFactor: number;
  /** 收成乘法 */
  yieldFactor: number;
}

export interface VisitorMods {
  /** 回礼乘法 */
  giftFactor: number;
  /** 串门间隔乘法（<1 更勤） */
  delayFactor: number;
}

export interface ResolvedMods {
  travel: TravelMods;
  garden: GardenMods;
  visitor: VisitorMods;
}

export const NEUTRAL_MODS: ResolvedMods = {
  travel: {
    tierBias: [0, 0, 0],
    durationFactor: 1,
    rarityTilt: 0,
    seasonBoost: 1,
    encounterDelta: 0,
    soakFactor: 1,
    setbackDelta: 0,
  },
  garden: { growFactor: 1, yieldFactor: 1 },
  visitor: { giftFactor: 1, delayFactor: 1 },
};

export interface FeatureMods {
  travel?: Partial<TravelMods>;
  garden?: Partial<GardenMods>;
  visitor?: Partial<VisitorMods>;
}

export type ModProvider = (save: SaveData, ctx: { now: number; season: Season; weather: WeatherKind }) => FeatureMods;

const providers: { name: string; fn: ModProvider }[] = [];

/** 特性模块注册自己的数值修正（只在自己模块入口调用一次）。 */
export function registerMods(name: string, fn: ModProvider): void {
  if (providers.some((p) => p.name === name)) return;
  providers.push({ name, fn });
}

/** 仅测试用：清空注册。 */
export function resetModsForTest(): void {
  providers.length = 0;
}

function clamp(n: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, n));
}

export function collectMods(
  save: SaveData,
  ctx: { now: number; season: Season; weather: WeatherKind },
): ResolvedMods {
  const out: ResolvedMods = {
    travel: { ...NEUTRAL_MODS.travel, tierBias: [0, 0, 0] },
    garden: { ...NEUTRAL_MODS.garden },
    visitor: { ...NEUTRAL_MODS.visitor },
  };
  for (const { fn } of providers) {
    let m: FeatureMods;
    try {
      m = fn(save, ctx) ?? {};
    } catch {
      continue; // 单个特性出错不影响其他修正
    }
    const t = m.travel;
    if (t) {
      if (t.tierBias) {
        out.travel.tierBias = [
          out.travel.tierBias[0] + t.tierBias[0],
          out.travel.tierBias[1] + t.tierBias[1],
          out.travel.tierBias[2] + t.tierBias[2],
        ];
      }
      if (t.durationFactor !== undefined) out.travel.durationFactor *= t.durationFactor;
      if (t.rarityTilt !== undefined) out.travel.rarityTilt += t.rarityTilt;
      if (t.seasonBoost !== undefined) out.travel.seasonBoost *= t.seasonBoost;
      if (t.encounterDelta !== undefined) out.travel.encounterDelta += t.encounterDelta;
      if (t.soakFactor !== undefined) out.travel.soakFactor *= t.soakFactor;
      if (t.setbackDelta !== undefined) out.travel.setbackDelta += t.setbackDelta;
    }
    if (m.garden) {
      if (m.garden.growFactor !== undefined) out.garden.growFactor *= m.garden.growFactor;
      if (m.garden.yieldFactor !== undefined) out.garden.yieldFactor *= m.garden.yieldFactor;
    }
    if (m.visitor) {
      if (m.visitor.giftFactor !== undefined) out.visitor.giftFactor *= m.visitor.giftFactor;
      if (m.visitor.delayFactor !== undefined) out.visitor.delayFactor *= m.visitor.delayFactor;
    }
  }
  // 数值护栏：任何特性组合都不能把游戏改坏
  out.travel.durationFactor = clamp(out.travel.durationFactor, 0.5, 1.6);
  out.travel.rarityTilt = clamp(out.travel.rarityTilt, -0.5, 1);
  out.travel.seasonBoost = clamp(out.travel.seasonBoost, 1, 3);
  out.travel.encounterDelta = clamp(out.travel.encounterDelta, -0.2, 0.3);
  out.travel.soakFactor = clamp(out.travel.soakFactor, 0, 2);
  out.travel.setbackDelta = clamp(out.travel.setbackDelta, -0.15, 0.15);
  out.garden.growFactor = clamp(out.garden.growFactor, 0.5, 1.5);
  out.garden.yieldFactor = clamp(out.garden.yieldFactor, 0.5, 2);
  out.visitor.giftFactor = clamp(out.visitor.giftFactor, 0.5, 3);
  out.visitor.delayFactor = clamp(out.visitor.delayFactor, 0.4, 2);
  return out;
}