// 福签纯逻辑：抽签、保底、重复签文换金签、每日签券上限、金签兑换。
// 全部 seeded（hashSeed + mulberry32），不碰 Math.random，可在 node 下单测。

import { hashSeed, mulberry32, localDateKey } from '../../game/logic';
import type { SaveData } from '../../game/types';
import {
  CHARMS,
  CHARM_BY_ID,
  CHARM_POOL_WEIGHT,
  DRAW_TEN_TICKETS,
  DRAW_TICKETS,
  GOLD_TICKETS_PER_RARE,
  PITY_AT,
  randomMealIds,
  randomSeedIds,
  type CharmRarity,
  type LootItem,
} from './data';

export type { LootItem };

export interface DrawOutcome {
  /** 结算后的存档（已扣券 / 已入账） */
  save: SaveData;
  rewards: LootItem[];
  /** 结算后保底计数（0-10） */
  pity: number;
  /** 本抽出到的签文 id（未出签文时为 undefined） */
  charmId?: string;
}

export interface DrawTenOutcome {
  save: SaveData;
  /** 10 次的单抽结果 */
  draws: DrawOutcome[];
  /** 十连合计奖励 */
  rewards: LootItem[];
}

function pick(list: string[], rng: () => number): string {
  return list[Math.floor(rng() * list.length)];
}

/** 常规奖池：四叶草×1 / 随机便当×1 / 随机种子×2 / 尘 20-60 / 碎片 8-20 / 签文 80/20 */
function rollRegular(rng: () => number): LootItem[] {
  const rewards: LootItem[] = [];
  const roll = rng();
  if (roll < 0.12) {
    rewards.push({ kind: 'clover', amount: 1 });
  } else if (roll < 0.3) {
    rewards.push({ kind: 'meal', mealId: pick(randomMealIds(), rng) });
  } else if (roll < 0.52) {
    rewards.push({ kind: 'seed', seedId: pick(randomSeedIds(), rng), amount: 2 });
  } else if (roll < 0.78) {
    rewards.push({ kind: 'dust', amount: 20 + Math.floor(rng() * 41) });
  } else if (roll < 0.92) {
    rewards.push({ kind: 'fragment', amount: 8 + Math.floor(rng() * 13) });
  } else {
    const rarity: CharmRarity = rng() < CHARM_POOL_WEIGHT.rare ? 'rare' : 'common';
    const pool = CHARMS.filter((c) => c.rarity === rarity);
    rewards.push({ kind: 'charm', charmId: pick(pool.map((c) => c.id), rng), rarity });
  }
  return rewards;
}

/**
 * 单抽：扣 5 张签券，保底计数 +1，第 10 抽保底 rare 签文或四叶草×2。
 * 重复签文自动换成 1 张金签（不重复入 charms）。券不足返回 null。
 */
export function drawOnce(save: SaveData, seed: string | number): DrawOutcome | null {
  const tickets = save.tickets ?? 0;
  if (tickets < DRAW_TICKETS) return null;

  const rng = mulberry32(hashSeed(String(seed)));
  const pity = (save.lotteryPity ?? 0) + 1;
  const isPity = pity >= PITY_AT;
  const owned = new Set(save.charms ?? []);

  let rewards = rollRegular(rng);
  let charmId: string | undefined;

  if (isPity) {
    // 保底：优先给一张未拥有的 rare 签文；没有可换的 rare 就四叶草×2
    const rarePool = CHARMS.filter((c) => c.rarity === 'rare' && !owned.has(c.id)).map((c) => c.id);
    if (rarePool.length > 0) {
      const id = pick(rarePool, rng);
      rewards = rewards.filter((r) => r.kind !== 'charm');
      rewards.push({ kind: 'charm', charmId: id, rarity: 'rare' });
      charmId = id;
    } else {
      rewards = rewards.filter((r) => r.kind !== 'charm');
      rewards.push({ kind: 'clover', amount: 2 });
    }
  }

  // 重复签文 → 金签
  const charmReward = rewards.find((r) => r.kind === 'charm' && r.charmId);
  let goldTickets = save.goldTickets ?? 0;
  const charms = [...(save.charms ?? [])];
  if (charmReward?.charmId) {
    const drawnId = charmReward.charmId;
    charmId = drawnId;
    if (owned.has(drawnId)) {
      goldTickets += 1;
      rewards = rewards.filter((r) => r !== charmReward);
    } else {
      charms.push(drawnId);
    }
  }

  return {
    save: {
      ...save,
      tickets: tickets - DRAW_TICKETS,
      goldTickets,
      lotteryPity: isPity ? 0 : pity,
      charms,
      stats: { ...(save.stats ?? {}), lottery: (save.stats?.lottery ?? 0) + 1 },
    },
    rewards,
    pity: isPity ? 0 : pity,
    charmId,
  };
}

/** 十连：循环 10 次，每次独立 seed 派生；保底只在第十抽触发。 */
export function drawTen(save: SaveData, seed: string | number): DrawTenOutcome | null {
  const tickets = save.tickets ?? 0;
  if (tickets < DRAW_TEN_TICKETS) return null;

  const draws: DrawOutcome[] = [];
  let cur = save;
  for (let i = 0; i < 10; i++) {
    // 第 i 抽的 seed 由总 seed 派生，且保底只认第 10 抽
    const drawSeed = `${seed}-draw-${i}`;
    const outcome = drawOnce(cur, drawSeed);
    if (!outcome) return null; // 理论不可达（已校验总量）
    draws.push(outcome);
    cur = outcome.save;
  }

  // 汇总：同 id 签文只入账一次（十连内重复也换金签），其余数量累加
  const merged: LootItem[] = [];
  const seenCharms = new Set<string>();
  let goldTickets = save.goldTickets ?? 0;
  for (const draw of draws) {
    for (const reward of draw.rewards) {
      if (reward.kind === 'charm' && reward.charmId) {
        if (seenCharms.has(reward.charmId)) {
          goldTickets += 1;
          continue;
        }
        seenCharms.add(reward.charmId);
        merged.push(reward);
        continue;
      }
      const existing = merged.find((m) => m.kind === reward.kind && m.mealId === reward.mealId && m.seedId === reward.seedId);
      if (existing && (reward.kind === 'dust' || reward.kind === 'fragment' || reward.kind === 'clover')) {
        existing.amount = (existing.amount ?? 0) + (reward.amount ?? 0);
      } else if (!existing) {
        merged.push({ ...reward });
      }
    }
  }

  const last = draws[draws.length - 1];
  return {
    save: last.save,
    draws,
    rewards: merged,
  };
}

export interface GrantOutcome {
  save: SaveData;
  /** 实际入账数（超出每日上限的部分丢弃） */
  granted: number;
}

/**
 * 每日签券上限：真实日期重置（stats.ticketsToday / ticketsDate），单日最多 +15。
 * 超出部分直接丢弃，返回实际入账数。
 */
export function grantTickets(save: SaveData, n: number, now: number): GrantOutcome {
  const today = localDateKey(now);
  const stats = { ...(save.stats ?? {}) };
  const isSameDay = stats.ticketsDate === today;
  const already = isSameDay ? (stats.ticketsToday ?? 0) : 0;
  const room = Math.max(0, 15 - already);
  const granted = Math.max(0, Math.min(n, room));
  if (granted <= 0) {
    return { save, granted: 0 };
  }
  return {
    save: {
      ...save,
      tickets: (save.tickets ?? 0) + granted,
      stats: {
        ...stats,
        ticketsToday: already + granted,
        ticketsDate: today,
      },
    },
    granted,
  };
}

export interface RedeemOutcome {
  save: SaveData;
  ok: boolean;
  reason?: string;
}

/** 金签兑换：10 金签换 1 张指定 rare 签文（只能兑未拥有的）。 */
export function redeemRareCharm(save: SaveData, charmId: string): RedeemOutcome {
  const def = CHARM_BY_ID.get(charmId);
  if (!def || def.rarity !== 'rare') return { save, ok: false, reason: '只能兑换珍签。' };
  if ((save.charms ?? []).includes(charmId)) return { save, ok: false, reason: '已经收过这张签了。' };
  const gold = save.goldTickets ?? 0;
  if (gold < GOLD_TICKETS_PER_RARE) {
    return { save, ok: false, reason: `金签不够，10 张金签才能换一张珍签。` };
  }
  return {
    save: {
      ...save,
      goldTickets: gold - GOLD_TICKETS_PER_RARE,
      charms: [...(save.charms ?? []), charmId],
    },
    ok: true,
  };
}

/** UI 用：保底进度（0-10）。 */
export function pityProgress(save: SaveData): number {
  return Math.min(PITY_AT, save.lotteryPity ?? 0);
}
