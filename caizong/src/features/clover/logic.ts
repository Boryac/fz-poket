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
 *
 * 关键：不足一个生长周期时锚点不动，否则每 4s 的 tick 会把已积累进度清零，
 * 页面打开时永远长不出新株。生长后锚点只推进「已消耗的整周期」，余数保留。
 * 满仓后 amount 不再增长，但锚点推进到当前时间（收取后从此刻重新计时）。
 */
export function advancePatch(
  patch: CloverPatchState,
  now: number,
  timeScale: number,
): AdvancePatchResult {
  const scale = Math.max(1, timeScale);
  const anchor = Math.max(patch.updatedAt, now); // 时钟回拨时不倒退
  if (patch.amount >= CLOVER_PATCH_MAX) {
    return { amount: patch.amount, updatedAt: anchor };
  }
  const elapsedGame = Math.max(0, now - patch.updatedAt) * scale;
  const grown = Math.floor(elapsedGame / CLOVER_GROW_MS);
  if (grown <= 0) {
    // 不足一个周期：保留进度，锚点不动。
    return { amount: patch.amount, updatedAt: patch.updatedAt };
  }
  const amount = Math.min(CLOVER_PATCH_MAX, patch.amount + grown);
  if (amount >= CLOVER_PATCH_MAX) {
    return { amount, updatedAt: anchor };
  }
  // 只把已消耗的整周期换算回真实时间推进锚点，不足一周期部分留到下次。
  const consumedReal = Math.round((grown * CLOVER_GROW_MS) / scale);
  return { amount, updatedAt: patch.updatedAt + consumedReal };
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
