// 纯逻辑：掉落、稀有度、图鉴进度、时间与可出发判定。全部可在 node 下单测。
import {
  ACHIEVEMENTS,
  BUILD_DUST_COST,
  BUILD_FRAGMENTS_COST,
  BUILD_STEP,
  COMMON_CARDS,
  DAILY_TRIP_LIMIT,
  DESTINATIONS,
  DESTINATION_BY_ID,
  DIARY_TEXTS,
  DUST_JAR_CAP,
  DUST_JAR_PER_MIN,
  FRIENDS,
  FRIEND_ORDER,
  FURNITURE,
  GARDEN_PLOT_COUNT,
  HIDDEN_TRIP_CHANCE_FIRST,
  HIDDEN_TRIP_CHANCE_REPEAT,
  JOURNEY_TEXTS,
  MEALS,
  POSTCARDS,
  POSTCARD_BY_ID,
  SEEDS,
  SHOP_LEVELS,
  SPECIAL_JOURNEY_STEPS,
  SPECIAL_NOTES,
  TIER_WEIGHTS,
  TRAVEL_DURATION_RANGE,
  isMealId,
} from './data';
import type {
  AchievementDef,
  DestinationDef,
  FeedId,
  FriendId,
  FurnitureId,
  GardenPlot,
  Journey,
  JourneyStep,
  LootEntry,
  MailPlan,
  MealId,
  MonthlySummary,
  PackItem,
  PostcardDef,
  Rarity,
  SaveData,
  Season,
  SeedId,
  Trip,
} from './types';
import { NEUTRAL_MODS, type ResolvedMods } from './modifiers';

// ---------------------------------------------------------------------------
// 伪随机：字符串种子 → mulberry32，同一趟旅行结果稳定
// ---------------------------------------------------------------------------
export function hashSeed(input: string): number {
  let h = 1779033703 ^ input.length;
  for (let i = 0; i < input.length; i++) {
    h = Math.imul(h ^ input.charCodeAt(i), 3432918353);
    h = (h << 13) | (h >>> 19);
  }
  h = Math.imul(h ^ (h >>> 16), 2246822507);
  h = Math.imul(h ^ (h >>> 13), 3266489909);
  return (h ^= h >>> 16) >>> 0;
}

export function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// ---------------------------------------------------------------------------
// 时间
// ---------------------------------------------------------------------------
export function localDateKey(now: number): string {
  const d = new Date(now);
  const m = `${d.getMonth() + 1}`.padStart(2, '0');
  const day = `${d.getDate()}`.padStart(2, '0');
  return `${d.getFullYear()}-${m}-${day}`;
}

export function arriveAt(trip: Trip, timeScale: number): number {
  return trip.departedAt + trip.durationMs / Math.max(1, timeScale);
}

export function tripRemainingMs(trip: Trip, now: number, timeScale: number): number {
  return Math.max(0, arriveAt(trip, timeScale) - now);
}

export function formatRemaining(ms: number): string {
  const total = Math.ceil(ms / 1000);
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const s = total % 60;
  if (h > 0) return `${h} 小时 ${m} 分`;
  if (m > 0) return `${m} 分 ${s} 秒`;
  return `${s} 秒`;
}

// ---------------------------------------------------------------------------
// 目的地与随机出行
// ---------------------------------------------------------------------------
export function availableDestinations(shopLevel: 1 | 2 | 3): DestinationDef[] {
  // 隐藏地点不进入散步范围，只能通过 UR 联动后的随机「误入」抵达。
  return DESTINATIONS.filter((d) => d.tier <= shopLevel);
}

/**
 * 隐藏地点判定：未解锁返回 null；第一次去给较高概率，之后恢复低概率。
 * 返回 destinationId，由 store 决定这一趟直接改去隐藏地点。
 */
export function pickHiddenTrip(
  hiddenUnlocks: string[] | undefined,
  specialVisits: Record<string, number> | undefined,
  seed: number,
): string | null {
  const pool = (hiddenUnlocks ?? []).filter((id) => DESTINATION_BY_ID.get(id)?.hidden);
  if (pool.length === 0) return null;
  const rng = mulberry32(seed);
  const unvisited = pool.some((id) => (specialVisits?.[id] ?? 0) === 0);
  const chance = unvisited ? HIDDEN_TRIP_CHANCE_FIRST : HIDDEN_TRIP_CHANCE_REPEAT;
  if (rng() >= chance) return null;
  return pool[Math.floor(rng() * pool.length)];
}

export type DepartBlock = { ok: true } | { ok: false; reason: string };

export function isFoodPack(id: PackItem): boolean {
  return id === 'food' || isMealId(id);
}

export function canDepart(
  state: Pick<SaveData, 'trip' | 'daily'>,
  packed: PackItem[],
  now: number,
): DepartBlock {
  if (state.trip) return { ok: false, reason: '菜总还在外面呢，先等它回来。' };
  if (state.daily.date === localDateKey(now) && state.daily.trips >= DAILY_TRIP_LIMIT) {
    return { ok: false, reason: '菜总今天走够啦，明天再出门吧。' };
  }
  if (!packed.some(isFoodPack)) return { ok: false, reason: '没带吃的，菜总不愿意出门。' };
  return { ok: true };
}

export interface RandomTrip {
  destinationId: string;
  durationMs: number;
}

/** 完全随机：店铺等级决定探索范围，伞/地图提高走远概率，时长 2-6 小时。mods 为特性修正（默认中性）。 */
export function pickRandomTrip(
  shopLevel: 1 | 2 | 3,
  packed: PackItem[],
  seed: number,
  mods: ResolvedMods = NEUTRAL_MODS,
): RandomTrip {
  const rng = mulberry32(seed);
  const weights = [...TIER_WEIGHTS[shopLevel]];
  if (packed.includes('umbrella')) weights[1] += 0.1;
  if (packed.includes('map')) weights[2] += 0.15;
  for (let i = 0; i < 3; i++) weights[i] += mods.travel.tierBias[i];
  const mealId = packed.find((id): id is MealId => isMealId(id));
  const meal = mealId ? MEALS[mealId] : null;
  if (meal && meal.rangeBias > 0 && shopLevel > 1) {
    // 分量足的便当：把最近一档的权重挪给当前能走到的最远一档
    const shift = Math.min(weights[0], meal.rangeBias);
    weights[0] -= shift;
    weights[shopLevel - 1] += shift;
  }
  for (let i = 0; i < 3; i++) {
    if (i + 1 > shopLevel) weights[i] = 0;
  }
  const total = weights.reduce((a, b) => a + b, 0);
  let r = rng() * total;
  let tier: 1 | 2 | 3 = 1;
  for (let i = 0; i < 3; i++) {
    r -= weights[i];
    if (r <= 0 && weights[i] > 0) {
      tier = (i + 1) as 1 | 2 | 3;
      break;
    }
  }
  const pool = DESTINATIONS.filter((d) => d.tier === tier);
  const dest = pool[Math.floor(rng() * pool.length)];
  const [minH, maxH] = TRAVEL_DURATION_RANGE[tier];
  const hours = Math.round((minH + rng() * (maxH - minH)) * 4) / 4; // 15 分钟粒度
  return {
    destinationId: dest.id,
    durationMs: Math.round(hours * 3_600_000 * mods.travel.durationFactor),
  };
}

/** 便当分量对单趟时长的影响：轻便的回来快，分量足的走得更久。 */
export function packDurationFactor(packed: PackItem[]): number {
  const mealId = packed.find((id): id is MealId => isMealId(id));
  return mealId ? MEALS[mealId].durationFactor : 1;
}

export interface JourneyPlanInput {
  destinationId: string;
  durationMs: number;
  departedAt: number;
  packed: PackItem[];
  timeScale: number;
  seed: number;
  mods?: ResolvedMods;
}

/** 把一趟出行拆成几段路，途中发生补给 / 挫折 / 风景 / 遇见朋友。 */
export function planJourney(input: JourneyPlanInput): Journey {
  const dest = DESTINATION_BY_ID.get(input.destinationId);
  if (!dest) return { reached: true, soaked: false, companionId: null, steps: [] };

  // 隐藏地点走固定的特殊剧情，不套用普通旅途的随机事件。
  if (dest.hidden) {
    const defs = SPECIAL_JOURNEY_STEPS[dest.id] ?? [];
    const waitMs = input.durationMs / Math.max(1, input.timeScale);
    const steps: JourneyStep[] = defs.map((step, i) => ({
      ...step,
      at: input.departedAt + Math.round((waitMs * (i + 1)) / (defs.length + 1)),
    }));
    return { reached: true, soaked: false, companionId: 'turtle', steps };
  }

  const rng = mulberry32(input.seed);
  const mods = input.mods ?? NEUTRAL_MODS;
  const mealId = input.packed.find((id): id is MealId => isMealId(id));
  const meal = mealId ? MEALS[mealId] : null;
  const hasUmbrella = input.packed.includes('umbrella');
  const hasClover = input.packed.includes('clover');
  // 四叶草：路上少遇挫折，更容易看到风景，也不会淋雨；mods 再叠加称号/天气修正
  const setbackP = Math.max(0.02, (hasClover ? 0.08 : 0.13) + mods.travel.setbackDelta);
  const pRefill = hasClover ? 0.2 : 0.18;
  const pSetback = pRefill + setbackP;
  const pEncounter = Math.min(0.75, pSetback + (hasClover ? 0.12 : 0.08) + Math.max(0, mods.travel.encounterDelta));
  const pSight = Math.min(0.97, (hasClover ? 0.93 : 0.86) + Math.max(0, mods.travel.encounterDelta) * 0.3);

  // 路程预算：远处更贵；带便当能多走一段
  const targetCost = (dest.tier === 1 ? 420 : dest.tier === 2 ? 720 : 1080) + Math.round(rng() * 180);
  let budget = 980 + (meal ? 250 + meal.bonusRolls * 120 : 0);
  let traveled = 0;
  let forceReturn = false;
  let soaked = false;
  let companionId: FriendId | null = null;
  const lastTextIndex = { refill: -1, setback: -1, sight: -1 };

  const pickText = (kind: 'refill' | 'setback' | 'sight') => {
    const list = JOURNEY_TEXTS[kind];
    let index = Math.floor(rng() * list.length);
    if (index === lastTextIndex[kind]) index = (index + 1) % list.length;
    lastTextIndex[kind] = index;
    return list[index];
  };

  const rawSteps: { km: number; kind: JourneyStep['kind']; title: string; text: string }[] = [];
  const maxSteps = Math.max(3, Math.min(6, Math.round(input.durationMs / 3_600_000) + 2));

  for (let i = 0; i < maxSteps; i++) {
    const remaining = targetCost - traveled;
    if (remaining <= 0) break;
    // 只剩最后一点点路就直接走到，不要误判成走不动
    if (remaining <= 40) {
      traveled = targetCost;
      break;
    }
    const stepKm = Math.min(remaining, budget, Math.round(120 + rng() * 170));
    if (stepKm < 40) {
      forceReturn = true;
      break;
    }
    budget -= stepKm;
    traveled += stepKm;

    const roll = rng();
    if (roll < pRefill) {
      const gain = 100 + Math.floor(rng() * 121);
      budget += gain;
      rawSteps.push({ km: stepKm, kind: 'refill', ...pickText('refill') });
    } else if (roll < pSetback) {
      const loss = 40 + Math.floor(rng() * 51);
      budget = Math.max(0, budget - loss);
      if (!hasUmbrella && !hasClover && rng() < 0.45 * mods.travel.soakFactor) soaked = true;
      rawSteps.push({ km: stepKm, kind: 'setback', ...pickText('setback') });
    } else if (roll < pEncounter && !companionId) {
      const friendId = FRIEND_ORDER[Math.floor(rng() * FRIEND_ORDER.length)];
      companionId = friendId;
      const friend = FRIENDS[friendId];
      rawSteps.push({
        km: stepKm,
        kind: 'encounter',
        title: `遇见${friend.name}`,
        text: `${friend.name}从路边探出头来，陪菜总走了一段。临走前说：“${friend.lines[0]}”`,
      });
    } else if (roll < pSight) {
      rawSteps.push({ km: stepKm, kind: 'sight', ...pickText('sight') });
    } else {
      rawSteps.push({ km: stepKm, kind: 'walk', title: '赶路', text: '这一段没什么特别，就是沿着路一直走。' });
    }
  }

  const reached = traveled >= targetCost && !forceReturn;
  const waitMs = input.durationMs / Math.max(1, input.timeScale);
  const steps: JourneyStep[] = rawSteps.map((step, i) => ({
    at: input.departedAt + Math.round((waitMs * (i + 1)) / (rawSteps.length + 1)),
    kind: step.kind,
    title: step.title,
    text: step.text,
  }));

  return { reached, soaked, companionId, steps };
}

/** 等待页用：当前已经发生的旅途片段。 */
export function revealedSteps(journey: Journey, now: number): JourneyStep[] {
  return journey.steps.filter((step) => step.at <= now);
}

// ---------------------------------------------------------------------------
// 掉落
// ---------------------------------------------------------------------------
const RARITY_WEIGHT: Record<Exclude<Rarity, 'UR'>, number> = { N: 50, R: 30, SR: 16, SSR: 4 };
const RARITY_WEIGHT_BOOST: Record<Exclude<Rarity, 'UR'>, number> = { N: 40, R: 26, SR: 26, SSR: 8 };
const RARITY_WEIGHT_LUCKY: Record<Exclude<Rarity, 'UR'>, number> = { N: 26, R: 28, SR: 30, SSR: 16 };
const RARITY_ORDER: Rarity[] = ['N', 'R', 'SR', 'SSR', 'UR'];

interface ResolveInput {
  destinationId: string;
  durationMs: number;
  packed: PackItem[];
  ownedPostcards: string[];
  visitedRegions: string[];
  placedFurniture?: FurnitureId[];
  journey?: Journey;
  seed: number;
  mods?: ResolvedMods;
  /** 当季（真实月份），用于季节明信片加权 */
  season?: Season;
  /** 各隐藏地点的已出行次数，用于推进特殊笔记 */
  specialVisits?: Record<string, number>;
}

/** 隐藏地点结算：首次给第一张特殊明信片，之后按顺序补齐；每次带回一篇未读笔记。
 *  奖励额度由目的地配置（rewardDust/rewardFragments/repeatDust/repeatFragments）决定。 */
function resolveSpecialTrip(input: ResolveInput, dest: DestinationDef): LootEntry[] {
  const rng = mulberry32(input.seed);
  const owned = new Set(input.ownedPostcards);
  const loot: LootEntry[] = [];
  const missing = dest.postcardIds.filter((id) => !owned.has(id));
  if (dest.postcardIds.length > 0 && missing.length > 0) {
    loot.push({ kind: 'postcard', postcardId: missing[0], isNew: true });
  } else {
    // 特殊明信片集齐（或本事件无明信片）：给可配置的额外尘与碎片。
    loot.push({ kind: 'dust', amount: dest.repeatDust ?? 40 + Math.floor(rng() * 21) });
    loot.push({ kind: 'fragment', amount: dest.repeatFragments ?? 18 + Math.floor(rng() * 13) });
  }
  const visit = input.specialVisits?.[dest.id] ?? 0;
  const notes = SPECIAL_NOTES.filter((note) => note.sceneId === dest.id);
  if (visit < notes.length) loot.push({ kind: 'note', noteId: notes[visit].id });
  loot.push({ kind: 'dust', amount: dest.rewardDust ?? 55 + Math.floor(rng() * 36) });
  loot.push({ kind: 'fragment', amount: dest.rewardFragments ?? 20 + Math.floor(rng() * 21) });
  if (input.packed.includes('tea')) loot.push({ kind: 'dust', amount: 40 });
  return loot;
}

/** 按小时数结算若干轮掉落；时间越长带回越多；4 小时起保底一张明信片。 */
export function resolveTrip(input: ResolveInput): LootEntry[] {
  const rng = mulberry32(input.seed);
  const mods = input.mods ?? NEUTRAL_MODS;
  const dest = DESTINATION_BY_ID.get(input.destinationId);
  if (!dest) return [];
  if (dest.hidden) return resolveSpecialTrip(input, dest);

  const hours = Math.max(1, input.durationMs / 3_600_000);
  const mealId = input.packed.find((id): id is MealId => isMealId(id));
  const meal = mealId ? MEALS[mealId] : null;
  const rolls = Math.max(2, Math.min(8, Math.round(hours) + (meal?.bonusRolls ?? 0)));
  const bookshelf = input.placedFurniture?.includes('bookshelf') ?? false;
  const clover = input.packed.includes('clover');
  const rarityWeight = clover ? RARITY_WEIGHT_LUCKY : bookshelf ? RARITY_WEIGHT_BOOST : RARITY_WEIGHT;
  const seal = input.packed.includes('seal');
  // 随身物影响这趟的取景倾向：茶偏味道册，印章偏建筑册
  const albumBias: PostcardDef['album'] | null = input.packed.includes('tea')
    ? 'taste'
    : input.packed.includes('seal')
      ? 'architecture'
      : null;
  const canBringPostcard = input.journey ? input.journey.reached : true;

  const owned = new Set(input.ownedPostcards);
  const pickedInTrip = new Set<string>();
  const loot: LootEntry[] = [];

  const poolForTrip = (): PostcardDef[] =>
    dest.postcardIds
      .map((id) => POSTCARD_BY_ID.get(id))
      .filter((p): p is PostcardDef => !!p && p.rarity !== 'UR' && !owned.has(p.id) && !pickedInTrip.has(p.id));

  const pickPostcard = (rarityFloor: Rarity | null): PostcardDef | null => {
    let pool = poolForTrip();
    if (pool.length === 0) return null;
    if (rarityFloor) {
      const floored = pool.filter((p) => RARITY_ORDER.indexOf(p.rarity) >= RARITY_ORDER.indexOf(rarityFloor));
      if (floored.length > 0) pool = floored;
    }
    // rarityTilt ∈ [-0.5, 1]：把 N 的权重按比例挪给 SR/SSR（称号/心情/天气用）
    const tilt = mods.travel.rarityTilt;
    const tiltFactor: Record<Exclude<Rarity, 'UR'>, number> = {
      N: Math.max(0.2, 1 - tilt * 0.8),
      R: 1,
      SR: 1 + tilt * 0.9,
      SSR: 1 + tilt * 1.6,
    };
    const weightOf = (p: PostcardDef): number => {
      const base = rarityWeight[p.rarity as Exclude<Rarity, 'UR'>] * tiltFactor[p.rarity as Exclude<Rarity, 'UR'>];
      const albumMul = albumBias && p.album === albumBias ? 1.8 : 1;
      const seasonMul = input.season && p.season === input.season ? mods.travel.seasonBoost : 1;
      return base * albumMul * seasonMul;
    };
    const total = pool.reduce((sum, p) => sum + weightOf(p), 0);
    let r = rng() * total;
    for (const p of pool) {
      r -= weightOf(p);
      if (r <= 0) return p;
    }
    return pool[pool.length - 1];
  };

  const addPostcard = (rarityFloor: Rarity | null): boolean => {
    const picked = pickPostcard(rarityFloor);
    if (!picked) return false;
    pickedInTrip.add(picked.id);
    loot.push({ kind: 'postcard', postcardId: picked.id, isNew: true });
    return true;
  };

  let gotPostcard = false;
  for (let i = 0; i < rolls; i++) {
    const r = rng();
    if (r < 0.25) {
      if (canBringPostcard && addPostcard(seal ? 'SR' : null)) gotPostcard = true;
      else loot.push({ kind: 'fragment', amount: 6 + Math.floor(rng() * 6) });
    } else if (r < 0.5) {
      loot.push({ kind: 'dust', amount: 15 + Math.floor(rng() * 31) });
    } else if (r < 0.62 && canBringPostcard) {
      loot.push({ kind: 'card', cardId: COMMON_CARDS[Math.floor(rng() * COMMON_CARDS.length)].id });
    } else {
      loot.push({ kind: 'fragment', amount: 4 + Math.floor(rng() * 7) });
    }
  }

  // 4 小时以上或带了四叶草：保底一张明信片；半路折返时没有到达目的地，不产明信片
  if (canBringPostcard && (hours >= 4 || clover) && !gotPostcard) addPostcard(seal ? 'SR' : null);

  // 特殊道具 / 旅行日记
  if (rng() < 0.08) {
    loot.push({ kind: 'item', itemId: rng() < 0.5 ? 'tea' : 'seal' });
  }
  const firstVisit = !input.visitedRegions.includes(input.destinationId);
  if (canBringPostcard && (firstVisit || rng() < 0.12)) {
    const texts = DIARY_TEXTS[input.destinationId] ?? [];
    if (texts.length > 0) {
      loot.push({ kind: 'diary', diaryText: texts[Math.floor(rng() * texts.length)] });
    }
  }

  // 猫窝：归来额外带回一点尘
  if (input.placedFurniture?.includes('catBed')) {
    loot.push({ kind: 'dust', amount: 20 + Math.floor(rng() * 21) });
  }

  // 茉莉花茶：这趟额外带回 40 尘
  if (input.packed.includes('tea')) {
    loot.push({ kind: 'dust', amount: 40 });
  }

  // 便当：小灶做的饭，额外带一点东西回来
  if (meal && meal.dustBonus > 0) loot.push({ kind: 'dust', amount: meal.dustBonus });
  if (meal && meal.fragmentBonus > 0) loot.push({ kind: 'fragment', amount: meal.fragmentBonus });

  // 旅途事件：补给点多带回一点尘，遇到朋友会多带一份小礼物
  const refills = input.journey?.steps.filter((step) => step.kind === 'refill').length ?? 0;
  for (let i = 0; i < refills; i++) {
    loot.push({ kind: 'dust', amount: 8 + Math.floor(rng() * 13) });
  }
  if (input.journey?.companionId) {
    loot.push({ kind: 'fragment', amount: 10 + Math.floor(rng() * 8) });
  }
  if (input.journey && !input.journey.reached) {
    loot.push({ kind: 'fragment', amount: 15 });
  }

  if (loot.length === 0) {
    loot.push({ kind: 'fragment', amount: 8 + Math.floor(rng() * 8) });
  }
  return loot;
}

/**
 * 把出发时抽到的明信片从「回家战利品」里拆出来，改成一封封途中寄回的信。
 * 有风景片段就按风景发生的时间寄，没有就均匀排在等待时间里。
 */
export function splitMailLoot(
  loot: LootEntry[],
  journey: Journey,
  departedAt: number,
  waitMs: number,
): { loot: LootEntry[]; mail: MailPlan[] } {
  const cards = loot.filter((entry) => entry.kind === 'postcard' && !!entry.postcardId);
  if (cards.length === 0) return { loot, mail: [] };

  const sightTimes = journey.steps.filter((step) => step.kind === 'sight').map((step) => step.at);
  const times = sightTimes.slice(0, cards.length);
  for (let i = times.length; i < cards.length; i++) {
    times.push(departedAt + Math.round((waitMs * (i + 1)) / (cards.length + 1)));
  }
  times.sort((a, b) => a - b);

  const latest = departedAt + Math.max(1_000, waitMs - 1_000);
  const mail = cards.map((entry, i) => ({
    postcardId: entry.postcardId!,
    at: Math.max(departedAt + 500, Math.min(latest, times[i])),
  }));
  return { loot: loot.filter((entry) => entry.kind !== 'postcard'), mail };
}

// ---------------------------------------------------------------------------
// 图鉴
// ---------------------------------------------------------------------------
export interface AlbumProgress {
  architecture: { owned: number; total: number };
  taste: { owned: number; total: number };
  finale: { owned: number; total: number };
  special: { owned: number; total: number };
  overall: { owned: number; total: number };
  bothComplete: boolean;
}

export function albumProgress(ownedPostcards: string[]): AlbumProgress {
  const owned = new Set(ownedPostcards);
  const count = (album: PostcardDef['album']) => {
    const all = POSTCARDS.filter((p) => p.album === album);
    return { owned: all.filter((p) => owned.has(p.id)).length, total: all.length };
  };
  const architecture = count('architecture');
  const taste = count('taste');
  const finale = count('finale');
  const special = count('special');
  const regular = POSTCARDS.filter((p) => p.album !== 'special');
  const bothComplete =
    architecture.owned === architecture.total &&
    taste.owned === taste.total &&
    architecture.total > 0 &&
    taste.total > 0;
  return {
    architecture,
    taste,
    finale,
    special,
    // overall 只统计常规图鉴（建筑+味道+终章）；奇遇册单独计。
    overall: { owned: regular.filter((p) => owned.has(p.id)).length, total: regular.length },
    bothComplete,
  };
}

/** 两册集齐时把 UR 终章作为奖励补发（只发一次）。 */
export function unlockURIfReady(ownedPostcards: string[]): string | null {
  const progress = albumProgress(ownedPostcards);
  const urId = 'postcard-ur-01-aixinshu-winter';
  if (progress.bothComplete && !ownedPostcards.includes(urId)) return urId;
  return null;
}

// ---------------------------------------------------------------------------
// 店铺建设
// ---------------------------------------------------------------------------
export function nextShopLevel(state: Pick<SaveData, 'shopLevel'>): 1 | 2 | 3 | null {
  if (state.shopLevel >= 3) return null;
  return (state.shopLevel + 1) as 1 | 2 | 3;
}

export function nextBuildNeed(state: Pick<SaveData, 'shopLevel'>): number {
  const next = nextShopLevel(state);
  if (!next) return 0;
  return SHOP_LEVELS[next - 1].buildNeed;
}

/** 纯函数版升级：满足条件返回新等级与新建设点，否则 null。 */
export function applyLevelUp(
  state: Pick<SaveData, 'shopLevel' | 'build'>,
): Pick<SaveData, 'shopLevel' | 'build'> | null {
  const next = nextShopLevel(state);
  if (!next) return null;
  const need = nextBuildNeed(state);
  if (state.build < need) return null;
  return { shopLevel: next, build: state.build - need };
}

export function buildActionState(
  state: Pick<SaveData, 'cards' | 'fragments' | 'dust' | 'shopLevel' | 'build'>,
  action: 'card' | 'fragment' | 'dust',
  cardId?: string,
): { ok: boolean; reason?: string } {
  if (!nextShopLevel(state)) return { ok: false, reason: '店铺已经是最高的地标啦。' };
  if (action === 'card') {
    if (!cardId || (state.cards[cardId] ?? 0) <= 0) return { ok: false, reason: '没有可喂的卡。' };
  } else if (action === 'fragment') {
    if (state.fragments < BUILD_FRAGMENTS_COST) return { ok: false, reason: `碎片不够，需要 ${BUILD_FRAGMENTS_COST} 片。` };
  } else if (action === 'dust') {
    if (state.dust < BUILD_DUST_COST) return { ok: false, reason: `尘不够，需要 ${BUILD_DUST_COST} 尘。` };
  }
  return { ok: true };
}

export function applyBuildAction(
  state: Pick<SaveData, 'cards' | 'fragments' | 'dust' | 'build' | 'shopLevel'>,
  action: 'card' | 'fragment' | 'dust',
  cardId?: string,
  bonus = 0,
): Pick<SaveData, 'cards' | 'fragments' | 'dust' | 'build'> {
  const cards = { ...state.cards };
  let fragments = state.fragments;
  let dust = state.dust;
  if (action === 'card' && cardId) {
    cards[cardId] = Math.max(0, (cards[cardId] ?? 0) - 1);
  } else if (action === 'fragment') {
    fragments -= BUILD_FRAGMENTS_COST;
  } else if (action === 'dust') {
    dust -= BUILD_DUST_COST;
  }
  return { cards, fragments, dust, build: state.build + BUILD_STEP + bonus };
}

// ---------------------------------------------------------------------------
// 菜园
// ---------------------------------------------------------------------------
export function plotReadyAt(plot: GardenPlot, timeScale: number, growFactor = 1): number {
  const growMs = SEEDS[plot.seedId].growMs * growFactor;
  return plot.plantedAt + growMs / Math.max(1, timeScale);
}

export function plotRemainingMs(plot: GardenPlot, now: number, timeScale: number, growFactor = 1): number {
  return Math.max(0, plotReadyAt(plot, timeScale, growFactor) - now);
}

export function seedYieldRange(seedId: SeedId, placedFurniture: FurnitureId[], yieldFactor = 1): [number, number] {
  const seed = SEEDS[seedId];
  const mul = (placedFurniture.includes('teaTable') ? 1.2 : 1) * yieldFactor;
  return [Math.round(seed.yieldMin * mul), Math.round(seed.yieldMax * mul)];
}

// ---------------------------------------------------------------------------
// 家具效果
// ---------------------------------------------------------------------------
export function hasFurniture(placedFurniture: FurnitureId[], id: FurnitureId): boolean {
  return placedFurniture.includes(id);
}

export function buildActionBonus(placedFurniture: FurnitureId[]): number {
  return placedFurniture.includes('lantern') ? 5 : 0;
}

export function travelDurationFactor(placedFurniture: FurnitureId[]): number {
  return placedFurniture.includes('rockingChair') ? 0.9 : 1;
}

export function furnitureCost(id: FurnitureId): number {
  return FURNITURE[id].costDust;
}

// ---------------------------------------------------------------------------
// 来访的动物朋友
// ---------------------------------------------------------------------------
/** 家具会吸引对应的小动物：猫窝招猫，书架招猫头鹰，茶桌招仓鼠…… */
export function pickVisitor(placedFurniture: FurnitureId[], seed: number): FriendId {
  const rng = mulberry32(seed);
  const pool = FRIEND_ORDER.map((id) => {
    const friend = FRIENDS[id];
    const liked = friend.likes.some((f) => placedFurniture.includes(f));
    const base = friend.visitWeight ?? 1;
    return { id, weight: base * (liked ? 4 : 1) };
  });
  const total = pool.reduce((sum, item) => sum + item.weight, 0);
  let r = rng() * total;
  for (const item of pool) {
    r -= item.weight;
    if (r <= 0) return item.id;
  }
  return pool[pool.length - 1].id;
}

/** 两次串门之间的间隔（真实时间）：2–3 天一次，单只动物到访是稀有事件。 */
export const VISITOR_MIN_DELAY_MS = 2 * 24 * 60 * 60 * 1000;
export const VISITOR_MAX_DELAY_MS = 3 * 24 * 60 * 60 * 1000;

export function nextVisitorDelay(seed: number): number {
  const rng = mulberry32(seed);
  return Math.round(VISITOR_MIN_DELAY_MS + rng() * (VISITOR_MAX_DELAY_MS - VISITOR_MIN_DELAY_MS));
}

export function visitorGift(friendId: FriendId, seed: number): { dust: number; fragments: number } {
  const rng = mulberry32(seed);
  const friend = FRIENDS[friendId];
  const dust = friend.giftDust[0] + Math.floor(rng() * (friend.giftDust[1] - friend.giftDust[0] + 1));
  const fragments = friend.giftFragments[0] + Math.floor(rng() * (friend.giftFragments[1] - friend.giftFragments[0] + 1));
  return { dust, fragments };
}

export interface VisitorFeedResult {
  dust: number;
  fragments: number;
  clover: boolean;
  favorite: boolean;
}

/** 招待访客：吃到最爱的食物回礼翻倍，还有机会叼来一棵四叶草。 */
export function feedVisitorGift(friendId: FriendId, feedId: FeedId, seed: number): VisitorFeedResult {
  const rng = mulberry32(seed);
  const favorite = FRIENDS[friendId].favorite === feedId;
  const base = visitorGift(friendId, seed ^ 0x51ed270b);
  const mul = favorite ? 2.5 : 1;
  const cloverChance = favorite ? 0.5 : 0.1;
  return {
    dust: Math.round(base.dust * mul),
    fragments: Math.round(base.fragments * mul),
    clover: rng() < cloverChance,
    favorite,
  };
}

// ---------------------------------------------------------------------------
// 成就
// ---------------------------------------------------------------------------
export interface AchievementResult {
  unlocked: AchievementDef[];
  dust: number;
  fragments: number;
}

export function evaluateAchievements(save: SaveData): AchievementResult {
  const unlocked = ACHIEVEMENTS.filter((a) => !save.achievements.includes(a.id) && a.check(save));
  return {
    unlocked,
    dust: unlocked.reduce((sum, a) => sum + a.rewardDust, 0),
    fragments: unlocked.reduce((sum, a) => sum + a.rewardFragments, 0),
  };
}

// ---------------------------------------------------------------------------
// 尘罐
// ---------------------------------------------------------------------------
export function advanceDustJar(
  jar: { amount: number; updatedAt: number },
  now: number,
  timeScale: number,
): { amount: number; updatedAt: number } {
  const elapsedReal = Math.max(0, now - jar.updatedAt);
  const elapsedGame = elapsedReal * Math.max(1, timeScale);
  const gained = (elapsedGame / 60_000) * DUST_JAR_PER_MIN;
  return { amount: Math.min(DUST_JAR_CAP, jar.amount + gained), updatedAt: now };
}

// ---------------------------------------------------------------------------
// 初始存档
// ---------------------------------------------------------------------------
export function createInitialSave(now: number): SaveData {
  return {
    version: 1,
    shopLevel: 1,
    build: 0,
    dust: 0,
    fragments: 0,
    items: { food: 0, umbrella: 0, map: 0, tea: 0, seal: 0, clover: 0 },
    cards: {},
    postcards: [],
    diaries: [],
    trip: null,
    dustJar: { amount: 0, updatedAt: now },
    daily: { date: localDateKey(now), trips: 0 },
    stats: { trips: 0, postcards: 0, cards: 0, dust: 0, harvests: 0, meals: 0, visits: 0, gifts: 0, feeds: 0 },
    timeScale: 1,
    lastSeenAt: now,
    garden: {
      plots: Array.from({ length: GARDEN_PLOT_COUNT }, () => null),
      seeds: { greens: 0, radish: 0, pumpkin: 0 },
    },
    pantry: { greens: 0, radish: 0, pumpkin: 0 },
    meals: { guobianhu: 0, luobofan: 0, nanguatang: 0, fotiaoqiang: 0 },
    furniture: { owned: [], placed: [] },
    visitor: null,
    visitorNextAt: now + nextVisitorDelay(hashSeed(`first-visitor-${now}`)),
    friends: { bee: 0, bird: 0, butterfly: 0, crab: 0, frog: 0, mouse: 0, snail: 0, turtle: 0 },
    mailbox: [],
    achievements: [],
    newbieGiftClaimed: false,
    // v0.4 扩展默认值
    title: { equipped: null, unlocked: [], insight: {} },
    tickets: 0,
    goldTickets: 0,
    lotteryPity: 0,
    charms: [],
    cloverPatch: { amount: 0, updatedAt: now },
    affinity: { bee: 0, bird: 0, butterfly: 0, crab: 0, frog: 0, mouse: 0, snail: 0, turtle: 0 },
    tasteNotes: {},
    mood: { value: 60, updatedAt: now },
    wall: [null, null, null],
    order: null,
    stamps: {},
    monthly: emptyMonth(now),
    monthlyArchive: [],
    settings: { clarity: false },
    // v0.5 UR 联动与隐藏地点
    urCards: [],
    hiddenUnlocks: [],
    specialNotes: [],
    specialVisits: {},
    // v1.1 主程序联动
    link: { claimed: [], exchanges: [] },
  };
}

/** 'YYYY-MM'（真实日期） */
export function monthKey(now: number): string {
  const d = new Date(now);
  return `${d.getFullYear()}-${`${d.getMonth() + 1}`.padStart(2, '0')}`;
}

export function emptyMonth(now: number): MonthlySummary {
  return { month: monthKey(now), trips: 0, postcards: 0, regions: [], meals: 0, visits: 0, tickets: 0, dust: 0 };
}
