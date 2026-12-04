// home 模块纯逻辑：明信片墙收益与摆放校验、菜总心情回归与标签。
// 全部纯函数，可在 node 下单测；UI 层只搬运状态，不在这里做副作用。
import { POSTCARD_BY_ID } from '../../game/data';
import type { SaveData } from '../../game/types';

/** 墙格数：3 格 */
export const WALL_SLOT_COUNT = 3;
/** 心情区间边界 */
export const MOOD_MIN = 0;
export const MOOD_MAX = 100;
export const MOOD_BASE = 60;
/** 每游戏小时向基准回归的幅度 */
export const MOOD_REGRESS_PER_HOUR = 2;

/**
 * 明信片墙收益：已拥有的明信片每张让访客回礼 +5%，同一册（建筑册/味道册）≥2 张再 +5%。
 * 未拥有、未挂出或 id 无法识别的格子都不计。
 */
export function wallBonus(wall: (string | null)[], postcards: string[]): number {
  const owned = new Set(postcards);
  const shown = wall.filter((id): id is string => !!id && owned.has(id));
  if (shown.length === 0) return 1;
  const albums = new Set(shown.map((id) => POSTCARD_BY_ID.get(id)?.album).filter(Boolean));
  // 册别加成只在跨两册时给一次：3 张跨册 = 1.15；同册 3 张 = 1.15 不叠加。
  const albumBonus = albums.size >= 2 ? 0.05 : 0;
  return 1 + 0.05 * shown.length + albumBonus;
}

/** setWallSlot 的返回：成功（新 wall）/ 失败原因（UI 据此 notify）。 */
export type SetWallSlotResult =
  | { ok: true; wall: (string | null)[] }
  | { ok: false; reason: string };

/**
 * 更换墙上某一格：校验格子下标、明信片已拥有、同一张不能占两格。
 * 成功返回可直接合并进 SaveData.wall 的新数组。
 */
export function setWallSlot(
  save: Pick<SaveData, 'wall' | 'postcards'>,
  index: number,
  postcardId: string | null,
): SetWallSlotResult {
  const wall = save.wall ?? [];
  if (index < 0 || index >= WALL_SLOT_COUNT) return { ok: false, reason: '墙只有三格' };
  if (postcardId === null) {
    return { ok: true, wall: wall.map((id, i) => (i === index ? null : id)) };
  }
  if (!(save.postcards ?? []).includes(postcardId)) return { ok: false, reason: '还没有这张明信片' };
  if (wall.includes(postcardId)) return { ok: false, reason: '这张已经挂在墙上啦' };
  const next = [...wall];
  next[index] = postcardId;
  return { ok: true, wall: next };
}

/** 心情是否允许「摸摸头」：距上次更新满一个游戏小时。 */
export function canPetMood(mood: { value: number; updatedAt: number } | undefined, now: number, timeScale: number): boolean {
  if (!mood) return true;
  const elapsedReal = Math.max(0, now - mood.updatedAt);
  return elapsedReal * Math.max(1, timeScale) >= 3_600_000;
}

/** 每个游戏小时向基准回归 2 点，clamp 在 0-100。 */
export function advanceMood(mood: { value: number; updatedAt: number } | undefined, now: number, timeScale: number): {
  value: number;
  updatedAt: number;
} {
  const base = mood ?? { value: MOOD_BASE, updatedAt: now };
  const elapsedReal = Math.max(0, now - base.updatedAt);
  const gameMs = elapsedReal * Math.max(1, timeScale);
  const hours = gameMs / 3_600_000;
  // 每游戏小时向基准走 2 点，走到基准即停（不越过基准）。
  const gap = MOOD_BASE - base.value; // >0 偏低待升，<0 偏高待降
  const step = MOOD_REGRESS_PER_HOUR * hours;
  const delta = Math.sign(gap) * Math.min(Math.abs(gap), step);
  const value = Math.round(Math.min(MOOD_MAX, Math.max(MOOD_MIN, base.value + delta)));
  return { value, updatedAt: now };
}

/** 事件 → 心情增量。 */
export function moodDelta(event: 'pet' | 'feed' | 'tripSettled' | 'wallFull' | 'displeased'): number {
  switch (event) {
    case 'pet': return 3;
    case 'feed': return 4;
    case 'tripSettled': return 6;
    case 'wallFull': return 2;
    case 'displeased': return -4;
  }
}

/** 心情档位文案：<30 蔫蔫的 / <55 平平的 / <80 不错 / ≥80 超开心。 */
export function moodLabel(value: number): string {
  if (value < 30) return '蔫蔫的';
  if (value < 55) return '平平的';
  if (value < 80) return '不错';
  return '超开心';
}
