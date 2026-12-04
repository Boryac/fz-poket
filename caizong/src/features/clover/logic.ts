// 四叶草圃纯逻辑：每 3 游戏小时长 1 株，上限 20，满仓后 updatedAt 仍推进但不生长。
export const CLOVER_PATCH_MAX = 20;
/** 每株间隔：3 游戏小时（游戏时间=真实经过×timeScale）。 */
export const CLOVER_GROW_MS = 3 * 3_600_000;

export interface CloverPatchState {
  amount: number;
  updatedAt: number;
}

export interface AdvancePatchResult {
  amount: number;
  updatedAt: number;
}

/**
 * 补算草圃生长。elapsedGame = (now - updatedAt) × timeScale。
 * 满仓后 amount 不再增长，但 updatedAt 仍推进（避免下次补算翻倍）。
 */
export function advancePatch(
  patch: CloverPatchState,
  now: number,
  timeScale: number,
): AdvancePatchResult {
  const elapsedGame = Math.max(0, now - patch.updatedAt) * Math.max(1, timeScale);
  const grown = Math.floor(elapsedGame / CLOVER_GROW_MS);
  const amount = Math.min(CLOVER_PATCH_MAX, patch.amount + grown);
  return { amount, updatedAt: now };
}

/** 满仓提示条件：补算到上限即视为已满。 */
export function isPatchFull(patch: CloverPatchState, now: number, timeScale: number): boolean {
  return advancePatch(patch, now, timeScale).amount >= CLOVER_PATCH_MAX;
}

/**
 * 全部收取：把 amount 转入 items.clover 并清零草圃（纯函数，组件在 transact 里调用）。
 * 四叶草沿用现有护身符道具，不新增 ItemId。
 */
export interface CollectResult {
  cloverPatch: CloverPatchState;
  items: Record<string, number>;
  /** 本次入账的株数（0 表示无事发生） */
  amount: number;
}

export function collectClover(
  patch: CloverPatchState,
  items: Record<string, number>,
): CollectResult {
  const amount = patch.amount;
  if (amount <= 0) return { cloverPatch: patch, items, amount: 0 };
  return {
    cloverPatch: { amount: 0, updatedAt: patch.updatedAt },
    items: { ...items, clover: (items.clover ?? 0) + amount },
    amount,
  };
}

/** 下一株倒计时（游戏时间毫秒）；满仓返回 0。 */
export function nextCloverIn(patch: CloverPatchState, now: number, timeScale: number): number {
  if (patch.amount >= CLOVER_PATCH_MAX) return 0;
  const elapsedGame = Math.max(0, now - patch.updatedAt) * Math.max(1, timeScale);
  const remainGame = CLOVER_GROW_MS - (elapsedGame % CLOVER_GROW_MS);
  return Math.max(0, remainGame / Math.max(1, timeScale));
}
