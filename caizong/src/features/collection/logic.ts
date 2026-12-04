import { DESTINATIONS } from '../../game/data';
import type { MonthlySummary } from '../../game/types';

export interface PassportProgress {
  stamped: number;
  total: number;
  complete: boolean;
}

export function passportProgress(stamps: Record<string, { firstAt: number; count: number }>): PassportProgress {
  const total = DESTINATIONS.length;
  let stamped = 0;
  for (const dest of DESTINATIONS) {
    if (stamps[dest.id]) stamped += 1;
  }
  return { stamped, total, complete: stamped === total };
}

export interface StampEntry {
  dest: string;
  name: string;
  tier: 1 | 2 | 3;
  firstAt: number;
  count: number;
}

export function stampList(stamps: Record<string, { firstAt: number; count: number }>): (StampEntry | null)[] {
  // tier 升序（近郊先盖），同档保持 DESTINATIONS 原始顺序（sort 稳定）
  const ordered = [...DESTINATIONS].sort((a, b) => a.tier - b.tier);
  return ordered.map((dest) => {
    const stamp = stamps[dest.id];
    return stamp ? { dest: dest.id, name: dest.name, tier: dest.tier, firstAt: stamp.firstAt, count: stamp.count } : null;
  });
}

export const GUIDE_TITLE_ID = 'guide';

export function shouldUnlockGuide(
  stamps: Record<string, { firstAt: number; count: number }>,
  unlocked: string[],
): boolean {
  return passportProgress(stamps).complete && !unlocked.includes(GUIDE_TITLE_ID);
}

export interface ReviewRow {
  key: string;
  label: string;
  value: string;
}

export function reviewSummary(monthly: MonthlySummary): ReviewRow[] {
  return [
    { key: 'trips', label: '出行', value: `${monthly.trips} 次` },
    { key: 'postcards', label: '明信片', value: `${monthly.postcards} 张` },
    { key: 'regions', label: '新区县', value: `${monthly.regions.length} 个` },
    { key: 'meals', label: '便当', value: `${monthly.meals} 份` },
    { key: 'visits', label: '访客', value: `${monthly.visits} 位` },
    { key: 'tickets', label: '签券', value: `${monthly.tickets} 张` },
    { key: 'dust', label: '尘', value: `${monthly.dust}` },
  ];
}

export function shareText(summary: MonthlySummary, periodLabel = '本月'): string {
  const regions = summary.regions.length;
  let text = `${periodLabel}菜总出门 ${summary.trips} 次，寄回 ${summary.postcards} 张明信片`;
  if (regions > 0) text += `，新到 ${regions} 个区县盖章`;
  text += '。';
  return text.length > 80 ? `${text.slice(0, 79)}…` : text;
}
