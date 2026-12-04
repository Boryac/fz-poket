// 联动纯逻辑：里程碑筛选，便于单测与 UI 复用。
export function eligibleMilestones<T extends { id: string; need: number; reward: unknown }>(
  milestones: T[],
  value: number,
  claimed: ReadonlySet<string>,
): T[] {
  return milestones.filter((milestone) => value >= milestone.need && !claimed.has(milestone.id));
}

export function dailyRewardDue(checkinsToday: boolean, dailyDate: string | undefined, today: string): boolean {
  return checkinsToday && dailyDate !== today;
}