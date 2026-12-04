// 独立存档 store：只写本模块 localStorage，不触碰主项目任何状态。
import { create } from 'zustand';
import {
  BUILD_DUST_COST,
  BUILD_FRAGMENTS_COST,
  DAILY_TRIP_LIMIT,
  DESTINATION_BY_ID,
  FRIENDS,
  ITEMS,
  MEALS,
  SEEDS,
  SPECIAL_TRIP_DURATION_MS,
  UR_CARD_BY_ID,
  isMealId,
} from './data';
import {
  advanceDustJar,
  applyBuildAction,
  applyLevelUp,
  arriveAt,
  buildActionBonus,
  buildActionState,
  canDepart,
  createInitialSave,
  emptyMonth,
  evaluateAchievements,
  feedVisitorGift,
  furnitureCost,
  hashSeed,
  localDateKey,
  monthKey,
  nextVisitorDelay,
  packDurationFactor,
  pickHiddenTrip,
  pickRandomTrip,
  pickVisitor,
  planJourney,
  plotReadyAt,
  resolveTrip,
  seedYieldRange,
  splitMailLoot,
  travelDurationFactor,
  tripRemainingMs,
  unlockURIfReady,
  visitorGift,
} from './logic';
import type { AchievementDef, FeedId, FriendId, FurnitureId, ItemId, Journey, LootEntry, MailDelivery, MailPlan, MealId, MonthlySummary, PackItem, SaveData, SeedId } from './types';
import { collectMods } from './modifiers';
import { runHooks, featureNotify, type FeatureApi } from './featureHooks';
import { seasonOf, weatherOf } from './calendar';

const STORAGE_KEY = 'qfxfsuk-jkpm-k3';

/** 碎片 ↔ 坊巷尘固定汇率：1 碎片 = 10 坊巷尘（双向，无手续费）。 */
export const FRAGMENT_DUST_RATE = 10;

function isSaveData(v: unknown): v is SaveData {
  return !!v && typeof v === 'object' && (v as SaveData).version === 1 && typeof (v as SaveData).shopLevel === 'number';
}

/** 旧好友 id → 新素材包 id（重键后保留见面次数/好感/口味笔记）。 */
const FRIEND_ID_MAP: Record<string, FriendId> = {
  bee: 'bee',
  cat: 'mouse',
  fox: 'turtle',
  frog: 'frog',
  hamster: 'snail',
  lizard: 'bird',
  owl: 'butterfly',
  sloth: 'crab',
  // 新素材包 id 自身保持不变（saveOf 往返时不能被 remap 丢掉）。
  bird: 'bird',
  butterfly: 'butterfly',
  crab: 'crab',
  mouse: 'mouse',
  snail: 'snail',
  turtle: 'turtle',
};

function remapFriendRecord<T>(
  record: Record<string, T> | undefined,
): Partial<Record<FriendId, T>> {
  if (!record) return {};
  const out: Partial<Record<FriendId, T>> = {};
  for (const [key, value] of Object.entries(record)) {
    const next = FRIEND_ID_MAP[key];
    if (next) out[next] = value;
  }
  return out;
}

/** 合并旧存档 / 服务端存档，补齐新增字段。 */
export function normalizeSave(parsed: SaveData, now = Date.now()): SaveData {
  const base = createInitialSave(now);
  return {
    ...base,
    ...parsed,
    items: { ...base.items, ...parsed.items },
    stats: { ...base.stats, ...parsed.stats },
    garden: {
      ...base.garden,
      ...parsed.garden,
      seeds: { ...base.garden.seeds, ...(parsed.garden?.seeds ?? {}) },
      plots: parsed.garden?.plots?.length === base.garden.plots.length ? parsed.garden.plots : base.garden.plots,
    },
    pantry: { ...base.pantry, ...(parsed.pantry ?? {}) },
    meals: { ...base.meals, ...(parsed.meals ?? {}) },
    furniture: { ...base.furniture, ...parsed.furniture },
    friends: { ...base.friends, ...remapFriendRecord(parsed.friends) },
    visitor: parsed.visitor ? { ...parsed.visitor, fed: parsed.visitor.fed ?? false } : null,
    visitorNextAt: parsed.visitorNextAt ?? base.visitorNextAt,
    mailbox: parsed.mailbox ?? [],
    achievements: parsed.achievements ?? [],
    // v0.4 扩展：旧档补默认，嵌套对象显式 merge
    title: { ...base.title!, ...(parsed.title ?? {}), insight: { ...(parsed.title?.insight ?? {}) } },
    tickets: parsed.tickets ?? 0,
    goldTickets: parsed.goldTickets ?? 0,
    lotteryPity: parsed.lotteryPity ?? 0,
    charms: parsed.charms ?? [],
    cloverPatch: { ...base.cloverPatch!, ...(parsed.cloverPatch ?? {}) },
    affinity: { ...base.affinity!, ...remapFriendRecord(parsed.affinity) },
    tasteNotes: remapFriendRecord(
      parsed.tasteNotes as Record<string, unknown> | undefined,
    ) as SaveData['tasteNotes'],
    mood: { ...base.mood!, ...(parsed.mood ?? {}) },
    wall: parsed.wall?.length === 3 ? parsed.wall : [null, null, null],
    order: parsed.order ?? null,
    stamps: parsed.stamps ?? {},
    monthly: parsed.monthly?.month === monthKey(now) ? parsed.monthly : emptyMonth(now),
    monthlyArchive: parsed.monthlyArchive ?? [],
    settings: { ...base.settings!, ...(parsed.settings ?? {}) },
    // v0.5 UR 联动与隐藏地点
    urCards: parsed.urCards ?? [],
    hiddenUnlocks: parsed.hiddenUnlocks ?? [],
    specialNotes: parsed.specialNotes ?? [],
    specialVisits: parsed.specialVisits ?? {},
    // v1.1 主程序联动
    link: {
      ...(base.link ?? {}),
      ...(parsed.link ?? {}),
      claimed: parsed.link?.claimed ?? [],
      exchanges: parsed.link?.exchanges ?? [],
    },
    trip: parsed.trip
      ? {
          ...parsed.trip,
          id: parsed.trip.id ?? `trip-${parsed.trip.departedAt}`,
          mail: parsed.trip.mail ?? [],
          journey: parsed.trip.journey ?? { reached: true, soaked: false, companionId: null, steps: [] },
        }
      : null,
  };
}

/** boot 时调用：跨月把上月统计归档（最多留 12 份），并开新月份。 */
export function archiveOldMonth(s: SaveData, now: number): Partial<SaveData> | null {
  const key = monthKey(now);
  if (!s.monthly || s.monthly.month === key) return null;
  const archive = [s.monthly, ...(s.monthlyArchive ?? [])].slice(0, 12);
  return { monthly: emptyMonth(now), monthlyArchive: archive };
}

function loadSave(): SaveData {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as unknown;
      if (isSaveData(parsed)) return normalizeSave(parsed);
    }
  } catch {
    /* 损坏存档直接重开 */
  }
  return createInitialSave(Date.now());
}

export function saveOf(s: SaveData): SaveData {
  return {
    version: 1,
    shopLevel: s.shopLevel,
    build: s.build,
    dust: s.dust,
    dustMerged: s.dustMerged,
    fragments: s.fragments,
    items: s.items,
    cards: s.cards,
    postcards: s.postcards,
    diaries: s.diaries,
    trip: s.trip,
    dustJar: s.dustJar,
    daily: s.daily,
    stats: s.stats,
    timeScale: s.timeScale,
    lastSeenAt: s.lastSeenAt,
    garden: s.garden,
    pantry: s.pantry,
    meals: s.meals,
    furniture: s.furniture,
    visitor: s.visitor,
    visitorNextAt: s.visitorNextAt,
    friends: s.friends,
    mailbox: s.mailbox,
    achievements: s.achievements,
    newbieGiftClaimed: s.newbieGiftClaimed,
    title: s.title,
    tickets: s.tickets,
    goldTickets: s.goldTickets,
    lotteryPity: s.lotteryPity,
    charms: s.charms,
    cloverPatch: s.cloverPatch,
    affinity: s.affinity,
    tasteNotes: s.tasteNotes,
    mood: s.mood,
    wall: s.wall,
    order: s.order,
    stamps: s.stamps,
    monthly: s.monthly,
    monthlyArchive: s.monthlyArchive,
    settings: s.settings,
    urCards: s.urCards,
    hiddenUnlocks: s.hiddenUnlocks,
    specialNotes: s.specialNotes,
    specialVisits: s.specialVisits,
    link: s.link,
  };
}

export interface FeedVisitorResult {
  friendName: string;
  line: string;
  dust: number;
  fragments: number;
  clover: boolean;
  favorite: boolean;
}

// 特性通用入口：打补丁 + 自动结算成就。补丁可以是对象或函数（函数拿最新状态，避免钩子链覆盖）。
type SavePatch = Partial<SaveData> | ((s: SaveData) => Partial<SaveData> | void);

interface GameStore extends SaveData {
  booted: boolean;
  /** 最近一次出行结果（供 UI 展示结算，避免 App 再包一层） */
  lastReturn: { loot: LootEntry[]; journey: Journey | null; mail: MailDelivery[] } | null;
  clearLastReturn: () => void;
  boot: () => void;
  collectDust: () => number;
  depart: (packed: PackItem[]) => { destinationId: string; durationMs: number } | null;
  claimTrip: () => LootEntry[] | null;
  checkMail: () => void;
  readMail: (id?: string) => void;
  claimNewbieGift: () => void;
  plantSeed: (plotIndex: number, seedId: SeedId) => boolean;
  harvestPlot: (plotIndex: number) => { fragments: number; crop: number; clover: boolean } | null;
  cookMeal: (mealId: MealId) => boolean;
  buySeed: (seedId: SeedId) => boolean;
  buyFurniture: (id: FurnitureId) => boolean;
  placeFurniture: (id: FurnitureId) => boolean;
  unplaceFurniture: (id: FurnitureId) => boolean;
  feedCard: (cardId: string) => boolean;
  padFragments: () => boolean;
  payDust: () => boolean;
  levelUp: () => boolean;
  exchangeItem: (itemId: ItemId) => boolean;
  /** 坊巷尘 → 碎片：1 碎片 = 10 坊巷尘 */
  buyFragments: (count?: number) => boolean;
  /** 碎片 → 坊巷尘：1 碎片 = 10 坊巷尘 */
  sellFragments: (count?: number) => boolean;
  checkVisitor: () => void;
  greetVisitor: () => { friendName: string; line: string; dust: number; fragments: number } | null;
  feedVisitor: (feedId: FeedId) => FeedVisitorResult | null;
  dismissVisitor: () => void;
  checkAchievements: () => AchievementDef[];
  /** 特性通用入口：打补丁 + 自动结算成就（特性模块不改 store，只用这个） */
  transact: (fn: (s: SaveData) => SavePatch | void) => void;
  /** 特性时钟：App 定时器调用，跑 tick 钩子（草圃生长/订单过期/心情回归等） */
  featureTick: () => void;
  /** 月度统计累加（trip 结算/做饭/访客/签券时由 store 或钩子调用） */
  bumpMonthly: (patch: Partial<Omit<MonthlySummary, 'month' | 'regions'>>, region?: string) => void;
  setClarity: (on: boolean) => void;
  /** 主项目 UR 卡联动：收到卡就解锁对应隐藏地点（幂等）。 */
  unlockURCard: (cardId: string) => boolean;
  hydrateSave: (save: SaveData) => void;
  setTimeScale: (n: number) => void;
  resetSave: () => void;
}

const initial = loadSave();

/** 特性钩子用的 API：与 store 动作同构，闭包引用 useGame（模块加载后才调用）。 */
function makeFeatureApi(): FeatureApi {
  return {
    get: () => saveOf(useGame.getState()),
    transact: (fn) => useGame.getState().transact(fn),
    notify: featureNotify,
  };
}

export const useGame = create<GameStore>()((set, get) => ({
  ...initial,
  booted: false,
  lastReturn: null,
  clearLastReturn: () => set({ lastReturn: null }),

  boot: () => {
    const now = Date.now();
    const s = get();
    const jar = advanceDustJar(s.dustJar, now, s.timeScale);
    const daily = s.daily.date === localDateKey(now) ? s.daily : { date: localDateKey(now), trips: 0 };
    const rolled = archiveOldMonth(s, now);
    set({ dustJar: jar, daily, lastSeenAt: now, booted: true, ...(rolled ?? {}) });
    get().checkMail();
    get().checkVisitor();
    get().checkAchievements();
    runHooks('boot', makeFeatureApi(), { now });
    runHooks('tick', makeFeatureApi(), { now });
  },

  transact: (fn) => {
    const s = get();
    const patch = fn(saveOf(s));
    const resolved = typeof patch === 'function' ? patch(saveOf(get())) : patch;
    if (resolved) set(resolved);
    get().checkAchievements();
  },

  featureTick: () => {
    const now = Date.now();
    const s = get();
    const rolled = archiveOldMonth(s, now);
    if (rolled) set(rolled);
    runHooks('tick', makeFeatureApi(), { now });
  },

  bumpMonthly: (patch, region) => {
    const s = get();
    const m = s.monthly ?? emptyMonth(Date.now());
    const regions = region && !m.regions.includes(region) ? [...m.regions, region] : m.regions;
    set({
      monthly: {
        ...m,
        trips: m.trips + (patch.trips ?? 0),
        postcards: m.postcards + (patch.postcards ?? 0),
        meals: m.meals + (patch.meals ?? 0),
        visits: m.visits + (patch.visits ?? 0),
        tickets: m.tickets + (patch.tickets ?? 0),
        dust: m.dust + (patch.dust ?? 0),
        regions,
      },
    });
  },

  setClarity: (on) => {
    const s = get();
    set({ settings: { ...(s.settings ?? { clarity: false }), clarity: on } });
  },

  unlockURCard: (cardId) => {
    const card = UR_CARD_BY_ID.get(cardId);
    if (!card) return false;
    const s = get();
    if ((s.urCards ?? []).includes(cardId)) return false;
    const hiddenUnlocks = Array.from(new Set([...(s.hiddenUnlocks ?? []), card.sceneId]));
    set({
      urCards: [...(s.urCards ?? []), cardId],
      hiddenUnlocks,
      stats: { ...s.stats, urUnlocks: (s.stats.urUnlocks ?? 0) + 1 },
      lastSeenAt: Date.now(),
    });
    get().checkAchievements();
    featureNotify(`UR《${card.name}》已收到，菜总想起了隐藏地点`);
    return true;
  },

  collectDust: () => {
    const now = Date.now();
    const s = get();
    const jar = advanceDustJar(s.dustJar, now, s.timeScale);
    const amount = Math.floor(jar.amount);
    if (amount <= 0) {
      set({ dustJar: { ...jar, updatedAt: now } });
      return 0;
    }
    set({
      dust: s.dust + amount,
      dustJar: { amount: jar.amount - amount, updatedAt: now },
      stats: { ...s.stats, dust: s.stats.dust + amount },
    });
    return amount;
  },

  depart: (packed) => {
    const now = Date.now();
    const s = get();
    const check = canDepart(s, packed, now);
    if (!check.ok) return null;

    // 校验并扣除装包道具 / 便当
    const items = { ...s.items };
    const meals = { ...s.meals };
    for (const id of packed) {
      if (isMealId(id)) {
        if ((meals[id] ?? 0) <= 0) return null;
        meals[id] -= 1;
      } else {
        if ((items[id] ?? 0) <= 0) return null;
        items[id] -= 1;
      }
    }

    const season = seasonOf(now);
    const weather = weatherOf(now);
    const mods = collectMods(s, { now, season, weather });
    // UR 联动隐藏地点：每次出门先单独掷一次；命中就整趟改去隐藏地点。
    const hiddenId = pickHiddenTrip(s.hiddenUnlocks, s.specialVisits, hashSeed(`${now}-hidden-${packed.join(',')}-${Math.random()}`));
    const normalPick = hiddenId ? null : pickRandomTrip(s.shopLevel, packed, hashSeed(`${now}-${packed.join(',')}-${Math.random()}`), mods);
    const destinationId = hiddenId ?? normalPick!.destinationId;
    const durationMs = Math.round(
      Math.max(
        2 * 3_600_000,
        Math.min(
          6 * 3_600_000,
          (hiddenId ? SPECIAL_TRIP_DURATION_MS : normalPick!.durationMs)
            * travelDurationFactor(s.furniture.placed)
            * packDurationFactor(packed)
            * (hiddenId ? mods.travel.durationFactor : 1),
        ),
      ),
    );
    const dest = DESTINATION_BY_ID.get(destinationId);
    const seed = hashSeed(`${now}-${destinationId}-${durationMs}-${packed.join(',')}-${Math.random()}`);
    const journey = planJourney({
      destinationId,
      durationMs,
      departedAt: now,
      packed,
      timeScale: s.timeScale,
      seed: seed ^ 0x5a5a5a5a,
      mods,
    });
    const loot = resolveTrip({
      destinationId,
      durationMs,
      packed,
      ownedPostcards: s.postcards,
      visitedRegions: [...new Set(s.diaries.map((d) => d.regionId))],
      placedFurniture: s.furniture.placed,
      journey,
      seed,
      mods,
      season,
      specialVisits: s.specialVisits,
    });
    const tripId = `trip-${now}-${seed.toString(36)}`;
    // 隐藏地点的特殊明信片是「带回来」的，不走途中寄信。
    const split: { loot: LootEntry[]; mail: MailPlan[] } = dest?.hidden
      ? { loot, mail: [] }
      : splitMailLoot(loot, journey, now, durationMs / Math.max(1, s.timeScale));

    const daily = s.daily.date === localDateKey(now) ? { ...s.daily, trips: s.daily.trips + 1 } : { date: localDateKey(now), trips: 1 };
    const trip = {
      id: tripId,
      destinationId,
      durationMs,
      departedAt: now,
      packed,
      season,
      weather,
      loot: split.loot,
      mail: split.mail,
      journey,
    };
    set({
      items,
      meals,
      trip,
      daily,
      stats: { ...s.stats, trips: s.stats.trips + 1 },
      visitor: null,
      lastSeenAt: now,
    });
    get().bumpMonthly({ trips: 1 }, dest?.regionId ?? destinationId);
    runHooks('depart', makeFeatureApi(), { trip });
    return { destinationId, durationMs };
  },

  claimTrip: () => {
    const now = Date.now();
    const s = get();
    if (!s.trip) return null;
    if (tripRemainingMs(s.trip, now, s.timeScale) > 0) return null;

    const loot: LootEntry[] = [...s.trip.loot];
    const postcards = [...s.postcards];
    const diaries = [...s.diaries];
    const cards = { ...s.cards };
    const items = { ...s.items };
    const mailbox = [...s.mailbox];
    const specialNotes = [...(s.specialNotes ?? [])];
    const specialVisits = { ...(s.specialVisits ?? {}) };
    let dust = s.dust;
    let fragments = s.fragments;
    let newCards = 0;
    let newDust = 0;

    // 先补投递还没取走的途中来信，再结算回家的东西
    const tripId = s.trip.id;
    for (const letter of s.trip.mail) {
      if (!postcards.includes(letter.postcardId)) postcards.push(letter.postcardId);
      const id = `${tripId}-${letter.postcardId}`;
      if (!mailbox.some((m) => m.id === id)) {
        mailbox.unshift({ id, tripId, postcardId: letter.postcardId, arrivedAt: letter.at, read: false });
      }
    }

    for (const entry of loot) {
      if (entry.kind === 'postcard' && entry.postcardId) {
        if (!postcards.includes(entry.postcardId)) postcards.push(entry.postcardId);
      } else if (entry.kind === 'dust' && entry.amount) {
        dust += entry.amount;
        newDust += entry.amount;
      } else if (entry.kind === 'fragment' && entry.amount) {
        fragments += entry.amount;
      } else if (entry.kind === 'card' && entry.cardId) {
        cards[entry.cardId] = (cards[entry.cardId] ?? 0) + 1;
        newCards++;
      } else if (entry.kind === 'item' && entry.itemId) {
        items[entry.itemId] = (items[entry.itemId] ?? 0) + 1;
      } else if (entry.kind === 'diary' && entry.diaryText) {
        const dest = DESTINATION_BY_ID.get(s.trip!.destinationId);
        diaries.unshift({
          id: `diary-${now}-${diaries.length}`,
          regionId: s.trip!.destinationId,
          regionName: dest?.name ?? '',
          text: entry.diaryText,
          date: new Date(now).toISOString(),
        });
      } else if (entry.kind === 'note' && entry.noteId) {
        if (!specialNotes.includes(entry.noteId)) specialNotes.push(entry.noteId);
      }
    }

    // 两册集齐 → UR 终章补发
    const urId = unlockURIfReady(postcards);
    if (urId) {
      postcards.push(urId);
      loot.push({ kind: 'postcard', postcardId: urId, isNew: true });
    }

    const trip = s.trip;
    const tripDest = DESTINATION_BY_ID.get(trip.destinationId);
    const hiddenTrip = !!tripDest?.hidden;
    if (hiddenTrip) specialVisits[trip.destinationId] = (specialVisits[trip.destinationId] ?? 0) + 1;
    // 集章护照：到达目的地即盖章（含次数）；隐藏地点归入所在区县。
    const stamps = { ...(s.stamps ?? {}) };
    const stampId = tripDest?.regionId ?? trip.destinationId;
    if (trip.journey?.reached) {
      const prev = stamps[stampId];
      stamps[stampId] = prev
        ? { firstAt: prev.firstAt, count: prev.count + 1 }
        : { firstAt: now, count: 1 };
    }
    set({
      postcards,
      diaries,
      cards,
      items,
      dust,
      fragments,
      mailbox: mailbox.slice(0, 40),
      stamps,
      specialNotes,
      specialVisits,
      trip: null,
      stats: {
        ...s.stats,
        postcards: postcards.length,
        cards: s.stats.cards + newCards,
        dust: s.stats.dust + newDust,
        hiddenTrips: (s.stats.hiddenTrips ?? 0) + (hiddenTrip ? 1 : 0),
      },
      lastSeenAt: now,
    });
    get().bumpMonthly({ postcards: loot.filter((e) => e.kind === 'postcard').length, dust: newDust });
    get().checkAchievements();
    set({
      lastReturn: {
        loot,
        journey: trip.journey ?? null,
        mail: get().mailbox.filter((letter) => letter.tripId === trip.id),
      },
    });
    runHooks('settled', makeFeatureApi(), { trip, loot });
    return loot;
  },

  checkMail: () => {
    const now = Date.now();
    const s = get();
    if (!s.trip || s.trip.mail.length === 0) return;
    const due = s.trip.mail.filter((letter) => letter.at <= now);
    if (due.length === 0) return;

    const postcards = [...s.postcards];
    const mailbox = [...s.mailbox];
    for (const letter of due) {
      if (!postcards.includes(letter.postcardId)) postcards.push(letter.postcardId);
      const id = `${s.trip.id}-${letter.postcardId}`;
      if (!mailbox.some((m) => m.id === id)) {
        mailbox.unshift({
          id,
          tripId: s.trip.id,
          postcardId: letter.postcardId,
          arrivedAt: letter.at,
          read: false,
        });
      }
    }

    set({
      postcards,
      mailbox: mailbox.slice(0, 40),
      trip: { ...s.trip, mail: s.trip.mail.filter((letter) => letter.at > now) },
      stats: { ...s.stats, postcards: postcards.length },
    });
    get().bumpMonthly({ postcards: due.length });
    get().checkAchievements();
  },

  readMail: (id) => {
    const s = get();
    if (s.mailbox.length === 0) return;
    const mailbox = s.mailbox.map((letter) =>
      (!id || letter.id === id) && !letter.read ? { ...letter, read: true } : letter,
    );
    set({ mailbox });
  },

  claimNewbieGift: () => {
    const s = get();
    if (s.newbieGiftClaimed) return;
    const now = Date.now();
    set({
      dust: s.dust + 50,
      fragments: s.fragments + 30,
      items: { ...s.items, food: s.items.food + 2, umbrella: s.items.umbrella + 1, map: s.items.map + 1, clover: s.items.clover + 1 },
      garden: { ...s.garden, seeds: { ...s.garden.seeds, greens: s.garden.seeds.greens + 2 } },
      furniture: {
        owned: s.furniture.owned.includes('teaTable') ? s.furniture.owned : [...s.furniture.owned, 'teaTable' as FurnitureId],
        placed: s.furniture.placed.includes('teaTable') ? s.furniture.placed : [...s.furniture.placed, 'teaTable' as FurnitureId].slice(0, 3),
      },
      newbieGiftClaimed: true,
      lastSeenAt: now,
    });
  },

  plantSeed: (plotIndex, seedId) => {
    const s = get();
    if (plotIndex < 0 || plotIndex >= s.garden.plots.length) return false;
    if (s.garden.plots[plotIndex]) return false;
    if ((s.garden.seeds[seedId] ?? 0) <= 0) return false;
    const plots = [...s.garden.plots];
    plots[plotIndex] = { seedId, plantedAt: Date.now() };
    set({
      garden: {
        ...s.garden,
        plots,
        seeds: { ...s.garden.seeds, [seedId]: s.garden.seeds[seedId] - 1 },
      },
    });
    return true;
  },

  harvestPlot: (plotIndex) => {
    const now = Date.now();
    const s = get();
    const mods = collectMods(s, { now, season: seasonOf(now), weather: weatherOf(now) });
    const plot = s.garden.plots[plotIndex];
    if (!plot) return null;
    if (plotReadyAt(plot, s.timeScale, mods.garden.growFactor) > now) return null;
    const [min, max] = seedYieldRange(plot.seedId, s.furniture.placed, mods.garden.yieldFactor);
    const fragments = Math.floor(min + Math.random() * (max - min + 1));
    const crop = 1 + (Math.random() < 0.35 ? 1 : 0);
    const clover = Math.random() < 0.12;
    const plots = [...s.garden.plots];
    plots[plotIndex] = null;
    set({
      fragments: s.fragments + fragments,
      items: clover ? { ...s.items, clover: (s.items.clover ?? 0) + 1 } : s.items,
      garden: { ...s.garden, plots },
      pantry: { ...s.pantry, [plot.seedId]: s.pantry[plot.seedId] + crop },
      stats: { ...s.stats, harvests: s.stats.harvests + 1 },
      lastSeenAt: now,
    });
    get().checkAchievements();
    return { fragments, crop, clover };
  },

  cookMeal: (mealId) => {
    const s = get();
    const def = MEALS[mealId];
    if (!def) return false;
    for (const key of Object.keys(def.need) as SeedId[]) {
      if ((s.pantry[key] ?? 0) < (def.need[key] ?? 0)) return false;
    }
    const pantry = { ...s.pantry };
    for (const key of Object.keys(def.need) as SeedId[]) {
      pantry[key] -= def.need[key] ?? 0;
    }
    set({
      pantry,
      meals: { ...s.meals, [mealId]: (s.meals[mealId] ?? 0) + 1 },
      stats: { ...s.stats, meals: s.stats.meals + 1 },
    });
    get().bumpMonthly({ meals: 1 });
    get().checkAchievements();
    return true;
  },

  buySeed: (seedId) => {
    const s = get();
    const cost = SEEDS[seedId].costDust;
    if (s.dust < cost) return false;
    set({
      dust: s.dust - cost,
      garden: { ...s.garden, seeds: { ...s.garden.seeds, [seedId]: (s.garden.seeds[seedId] ?? 0) + 1 } },
    });
    return true;
  },

  buyFurniture: (id) => {
    const s = get();
    if (s.furniture.owned.includes(id)) return false;
    const cost = furnitureCost(id);
    if (s.dust < cost) return false;
    const owned = [...s.furniture.owned, id];
    const placed = s.furniture.placed.length < 3 ? [...s.furniture.placed, id] : s.furniture.placed;
    set({ dust: s.dust - cost, furniture: { owned, placed } });
    get().checkAchievements();
    return true;
  },

  placeFurniture: (id) => {
    const s = get();
    if (!s.furniture.owned.includes(id)) return false;
    if (s.furniture.placed.includes(id)) return false;
    if (s.furniture.placed.length >= 3) return false;
    set({ furniture: { ...s.furniture, placed: [...s.furniture.placed, id] } });
    return true;
  },

  unplaceFurniture: (id) => {
    const s = get();
    if (!s.furniture.placed.includes(id)) return false;
    set({ furniture: { ...s.furniture, placed: s.furniture.placed.filter((f) => f !== id) } });
    return true;
  },

  feedCard: (cardId) => {
    const s = get();
    if (!buildActionState(s, 'card', cardId).ok) return false;
    set(applyBuildAction(s, 'card', cardId, buildActionBonus(s.furniture.placed)));
    return true;
  },

  padFragments: () => {
    const s = get();
    if (!buildActionState(s, 'fragment').ok) return false;
    set(applyBuildAction(s, 'fragment', undefined, buildActionBonus(s.furniture.placed)));
    return true;
  },

  payDust: () => {
    const s = get();
    if (!buildActionState(s, 'dust').ok) return false;
    set(applyBuildAction(s, 'dust', undefined, buildActionBonus(s.furniture.placed)));
    return true;
  },

  levelUp: () => {
    const s = get();
    const next = applyLevelUp(s);
    if (!next) return false;
    set(next);
    get().checkAchievements();
    return true;
  },

  exchangeItem: (itemId) => {
    const s = get();
    const def = ITEMS[itemId];
    if (!def || s.fragments < def.fragmentCost) return false;
    set({
      fragments: s.fragments - def.fragmentCost,
      items: { ...s.items, [itemId]: (s.items[itemId] ?? 0) + 1 },
    });
    return true;
  },

  buyFragments: (count = 1) => {
    const s = get();
    const cost = count * FRAGMENT_DUST_RATE;
    if (count <= 0 || s.dust < cost) return false;
    set({ dust: s.dust - cost, fragments: s.fragments + count });
    return true;
  },

  sellFragments: (count = 1) => {
    const s = get();
    if (count <= 0 || s.fragments < count) return false;
    set({ dust: s.dust + count * FRAGMENT_DUST_RATE, fragments: s.fragments - count });
    return true;
  },

  checkVisitor: () => {
    const now = Date.now();
    const s = get();
    if (s.trip) {
      if (s.visitor) set({ visitor: null });
      return;
    }
    if (s.visitor) {
      if (now < s.visitor.leavesAt) return;
      const delay = (nextVisitorDelay(hashSeed(`${now}-next-visitor`)) / Math.max(1, s.timeScale))
        * collectMods(s, { now, season: seasonOf(now), weather: weatherOf(now) }).visitor.delayFactor;
      runHooks('visitorLeave', makeFeatureApi(), { visitor: s.visitor, reason: s.visitor.displeased ? 'displeased' : 'timeout' });
      set({ visitor: null, visitorNextAt: now + delay });
      return;
    }
    if (now < s.visitorNextAt) return;
    const seed = hashSeed(`${now}-visitor-${s.stats.visits}`);
    const friendId = pickVisitor(s.furniture.placed, seed);
    const visitMs = Math.max(60_000, 240_000 / Math.max(1, s.timeScale));
    const visitor = { friendId, arrivedAt: now, leavesAt: now + visitMs, greeted: false, fed: false };
    set({
      visitor,
      visitorNextAt: now + visitMs + nextVisitorDelay(seed) / Math.max(1, s.timeScale),
    });
    runHooks('visitorSpawn', makeFeatureApi(), { visitor });
  },

  greetVisitor: () => {
    const s = get();
    const visitor = s.visitor;
    if (!visitor || visitor.greeted) return null;
    const friend = FRIENDS[visitor.friendId];
    const gift = visitorGift(visitor.friendId, hashSeed(`${visitor.arrivedAt}-${visitor.friendId}`));
    const line = friend.lines[hashSeed(`${visitor.arrivedAt}-line`) % friend.lines.length];
    set({
      visitor: { ...visitor, greeted: true },
      dust: s.dust + gift.dust,
      fragments: s.fragments + gift.fragments,
      stats: {
        ...s.stats,
        visits: s.stats.visits + 1,
        gifts: s.stats.gifts + 1,
        dust: s.stats.dust + gift.dust,
      },
      friends: { ...s.friends, [visitor.friendId]: s.friends[visitor.friendId] + 1 },
    });
    get().bumpMonthly({ visits: 1, dust: gift.dust });
    get().checkAchievements();
    runHooks('visitorGreet', makeFeatureApi(), { visitor, dust: gift.dust, fragments: gift.fragments });
    return { friendName: friend.name, line, ...gift };
  },

  feedVisitor: (feedId) => {
    const now = Date.now();
    const s = get();
    const visitor = s.visitor;
    if (!visitor || !visitor.greeted || visitor.fed) return null;

    const pantry = { ...s.pantry };
    const meals = { ...s.meals };
    const items = { ...s.items };
    if (isMealId(feedId)) {
      if ((meals[feedId] ?? 0) <= 0) return null;
      meals[feedId] -= 1;
    } else if (feedId === 'tea' || feedId === 'seal') {
      if ((items[feedId] ?? 0) <= 0) return null;
      items[feedId] -= 1;
    } else {
      if ((pantry[feedId] ?? 0) <= 0) return null;
      pantry[feedId] -= 1;
    }

    const friend = FRIENDS[visitor.friendId];
    const gift = feedVisitorGift(visitor.friendId, feedId, hashSeed(`${visitor.arrivedAt}-feed-${feedId}`));
    const line = gift.favorite
      ? friend.favoriteLine
      : friend.lines[hashSeed(`${visitor.arrivedAt}-feed-line`) % friend.lines.length];
    set({
      pantry,
      meals,
      items: gift.clover ? { ...items, clover: (items.clover ?? 0) + 1 } : items,
      dust: s.dust + gift.dust,
      fragments: s.fragments + gift.fragments,
      visitor: {
        ...visitor,
        fed: true,
        leavesAt: now + Math.max(15_000, 20_000 / Math.max(1, s.timeScale)),
      },
      stats: {
        ...s.stats,
        gifts: s.stats.gifts + 1,
        feeds: s.stats.feeds + 1,
        dust: s.stats.dust + gift.dust,
      },
      friends: { ...s.friends, [visitor.friendId]: s.friends[visitor.friendId] + 1 },
      lastSeenAt: now,
    });
    get().bumpMonthly({ dust: gift.dust });
    get().checkAchievements();
    runHooks('visitorFeed', makeFeatureApi(), { visitor, feedId, favorite: gift.favorite, dust: gift.dust, fragments: gift.fragments, clover: gift.clover });
    return { friendName: friend.name, line, ...gift };
  },

  dismissVisitor: () => {
    const now = Date.now();
    const s = get();
    if (!s.visitor) return;
    runHooks('visitorLeave', makeFeatureApi(), { visitor: s.visitor, reason: 'dismiss' });
    const delay = nextVisitorDelay(hashSeed(`${now}-next-visitor`)) / Math.max(1, s.timeScale);
    set({ visitor: null, visitorNextAt: now + delay });
  },

  checkAchievements: () => {
    const s = get();
    const result = evaluateAchievements(s);
    if (result.unlocked.length === 0) return [];
    set({
      achievements: [...s.achievements, ...result.unlocked.map((a) => a.id)],
      dust: s.dust + result.dust,
      fragments: s.fragments + result.fragments,
      stats: { ...s.stats, dust: s.stats.dust + result.dust },
    });
    return result.unlocked;
  },

  hydrateSave: (save) => {
    set({ ...normalizeSave(save), booted: true });
  },

  setTimeScale: (n) => set({ timeScale: Math.max(1, n) }),

  resetSave: () => {
    const fresh = createInitialSave(Date.now());
    set({ ...fresh, booted: true });
  },
}));

// 任何数据变化即写入本地存档（动作函数会被 JSON 忽略）
useGame.subscribe((s) => {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(saveOf(s)));
  } catch {
    /* 存储不可用时静默失败，游戏仍可继续 */
  }
});

// 供 UI 使用
export function currentArriveAt(): number | null {
  const s = useGame.getState();
  return s.trip ? arriveAt(s.trip, s.timeScale) : null;
}

export function tripsLeftToday(now = Date.now()): number {
  const s = useGame.getState();
  if (s.daily.date !== localDateKey(now)) return DAILY_TRIP_LIMIT;
  return Math.max(0, DAILY_TRIP_LIMIT - s.daily.trips);
}

export const SHOP_BUILD_COSTS = { fragments: BUILD_FRAGMENTS_COST, dust: BUILD_DUST_COST };
