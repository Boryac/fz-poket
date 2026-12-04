// 访客特性纯逻辑：好感等级、口味试错、订单生成 / 过期 / 完成奖励。全部可在 node 下单测。
import { FRIENDS, MEALS, MEAL_ORDER, SEED_ORDER, isMealId } from '../../game/data';
import { hashSeed, mulberry32 } from '../../game/logic';
import type { FeedId, FriendId, SaveData, SeedId, TasteVerdict, Visitor, VisitorOrder } from '../../game/types';

/** 好感等级阈值：0-5 级 */
export const AFFINITY_THRESHOLDS = [0, 3, 8, 16, 28, 45] as const;

export type AffinityLevel = 0 | 1 | 2 | 3 | 4 | 5;

/** 好感值 → 0-5 级 */
export function affinityLevel(affinity: number): AffinityLevel {
  let level: AffinityLevel = 0;
  for (let i = 0; i < AFFINITY_THRESHOLDS.length; i++) {
    if (affinity >= AFFINITY_THRESHOLDS[i]) level = i as AffinityLevel;
  }
  return level;
}

/** 订单时长：6 游戏小时（与 store 的停留时长同一折算口径：真实毫秒 = 游戏毫秒 / timeScale） */
export const ORDER_DURATION_MS = 6 * 3_600_000;
/** 不高兴提前离开：8 游戏秒 */
export const UNHAPPY_LEAVE_MS = 8_000;
/** 完成订单：好感 +2 */
export const ORDER_COMPLETION_AFFINITY = 2;

export interface ApplyFeedPatch {
  affinity: Record<FriendId, number>;
  tasteNotes: SaveData['tasteNotes'];
  /** 仅含变化字段：displeased 与新的 leavesAt（真实时间戳） */
  visitor: { displeased: boolean; leavesAt: number };
  /** 回礼系数：喂到不喜欢时减半，供调用方使用 */
  giftFactor: number;
}

/**
 * 口味试错：喂到喜欢 +2 好感；喂到不喜欢 -1（不低于 0）、记笔记、
 * 不高兴提前走（8 游戏秒后离开）、回礼减半。
 * 返回补丁由调用方 transact 写入（visitor 需与当前存档合并，避免覆盖 fed 等字段）。
 */
export function applyFeed(
  save: SaveData,
  visitor: Visitor,
  feedId: FeedId,
  favorite: boolean,
  now: number,
  timeScale: number,
): ApplyFeedPatch {
  const verdict: TasteVerdict = favorite ? 'like' : 'dislike';
  const cur = save.affinity?.[visitor.friendId] ?? 0;
  const affinity = {
    ...(save.affinity ?? {}),
    [visitor.friendId]: Math.max(0, cur + (favorite ? 2 : -1)),
  } as Record<FriendId, number>;

  const tasteNotes: SaveData['tasteNotes'] = {
    ...(save.tasteNotes ?? {}),
    [visitor.friendId]: { ...(save.tasteNotes?.[visitor.friendId] ?? {}), [feedId]: verdict },
  };

  const displeased = !favorite;
  const leavesAt = displeased ? now + UNHAPPY_LEAVE_MS / Math.max(1, timeScale) : visitor.leavesAt;

  return { affinity, tasteNotes, visitor: { displeased, leavesAt }, giftFactor: displeased ? 0.5 : 1 };
}

const FEED_POOL: FeedId[] = [...SEED_ORDER, ...MEAL_ORDER, 'tea', 'seal'];

/**
 * 生成订单：优先朋友 favorite，其次玩家 pantry 里常见的食材，
 * 都没有时从全部食材池里随机。expiresAt 为真实时间戳（创建时按当时 timeScale 折算）。
 */
export function orderFor(
  friendId: FriendId,
  seed: number,
  now: number,
  timeScale: number,
  pantry: Partial<Record<SeedId, number>> = {},
): VisitorOrder {
  const rng = mulberry32(hashSeed(`order-${friendId}-${seed}`));
  const favorite = FRIENDS[friendId].favorite;
  const ownedSeeds = SEED_ORDER.filter((id) => (pantry[id] ?? 0) > 0);
  let need: FeedId;
  if (ownedSeeds.length > 0 && rng() < 0.5) {
    need = ownedSeeds[Math.floor(rng() * ownedSeeds.length)] as FeedId;
  } else if (rng() < 0.6) {
    need = favorite;
  } else {
    need = FEED_POOL[Math.floor(rng() * FEED_POOL.length)];
  }
  return {
    id: `order-${friendId}-${seed.toString(36)}`,
    friendId,
    need,
    createdAt: now,
    expiresAt: now + ORDER_DURATION_MS / Math.max(1, timeScale),
  };
}

/** 订单是否已过期（真实时间戳比较） */
export function orderExpired(order: VisitorOrder, now: number): boolean {
  return now >= order.expiresAt;
}

/** 完成订单的奖励：尘 30-60、碎片 10-20、签券 1（按订单 id 确定性抽取） */
export function orderReward(order: VisitorOrder): { dust: number; fragments: number; tickets: number } {
  const rng = mulberry32(hashSeed(`order-reward-${order.id}`));
  return {
    dust: 30 + Math.floor(rng() * 31),
    fragments: 10 + Math.floor(rng() * 11),
    tickets: 1,
  };
}

/** 库存里该食材的数量（便当看 meals、茶/印章看 items、其余看 pantry） */
export function heldFeedCount(
  save: SaveData,
  feedId: FeedId,
): number {
  if (isMealId(feedId)) return save.meals[feedId] ?? 0;
  if (feedId === 'tea' || feedId === 'seal') return save.items[feedId] ?? 0;
  return save.pantry[feedId as SeedId] ?? 0;
}

/** 扣掉一份该食材（返回补丁对象，调用方自行合并到存档） */
export function consumeFeed(save: SaveData, feedId: FeedId): Partial<SaveData> {
  if (isMealId(feedId)) {
    return { meals: { ...save.meals, [feedId]: Math.max(0, (save.meals[feedId] ?? 0) - 1) } };
  }
  if (feedId === 'tea' || feedId === 'seal') {
    return { items: { ...save.items, [feedId]: Math.max(0, (save.items[feedId] ?? 0) - 1) } };
  }
  return { pantry: { ...save.pantry, [feedId]: Math.max(0, (save.pantry[feedId as SeedId] ?? 0) - 1) } };
}

// 供 UI 使用的名字映射（避免各组件重复实现）
export function feedDisplayName(feedId: FeedId): string {
  if (isMealId(feedId)) return MEALS[feedId].name;
  if (feedId === 'tea') return '茉莉花茶';
  if (feedId === 'seal') return '寿山石印章';
  return feedId;
}
