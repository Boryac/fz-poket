import { describe, expect, it } from 'vitest';
import { DESTINATION_BY_ID, MEALS, POSTCARDS, POSTCARD_BY_ID, SEEDS } from '../src/game/data';
import {
  advanceDustJar,
  albumProgress,
  applyBuildAction,
  applyLevelUp,
  buildActionBonus,
  canDepart,
  createInitialSave,
  evaluateAchievements,
  feedVisitorGift,
  hashSeed,
  isFoodPack,
  localDateKey,
  mulberry32,
  nextVisitorDelay,
  packDurationFactor,
  pickRandomTrip,
  pickVisitor,
  planJourney,
  plotReadyAt,
  plotRemainingMs,
  resolveTrip,
  seedYieldRange,
  splitMailLoot,
  travelDurationFactor,
  unlockURIfReady,
  visitorGift,
  VISITOR_MAX_DELAY_MS,
  VISITOR_MIN_DELAY_MS,
} from '../src/game/logic';
import type { ItemId, Journey, LootEntry } from '../src/game/types';

const T0 = 1_800_000_000_000;
const HOUR = 3_600_000;

describe('PRNG', () => {
  it('同种子稳定', () => {
    const a = mulberry32(hashSeed('trip-1'));
    const b = mulberry32(hashSeed('trip-1'));
    expect([a(), a(), a()]).toEqual([b(), b(), b()]);
  });
});

describe('初始存档', () => {
  it('新玩家没有任何资源，菜园空地、家具为空', () => {
    const s = createInitialSave(T0);
    expect(s.dust).toBe(0);
    expect(s.fragments).toBe(0);
    expect(s.items).toEqual({ food: 0, umbrella: 0, map: 0, tea: 0, seal: 0, clover: 0 });
    expect(s.garden.plots).toEqual([null, null, null]);
    expect(s.garden.seeds).toEqual({ greens: 0, radish: 0, pumpkin: 0 });
    expect(s.pantry).toEqual({ greens: 0, radish: 0, pumpkin: 0 });
    expect(s.meals).toEqual({ guobianhu: 0, luobofan: 0, nanguatang: 0, fotiaoqiang: 0 });
    expect(s.furniture).toEqual({ owned: [], placed: [] });
    expect(s.mailbox).toEqual([]);
    expect(s.achievements).toEqual([]);
    expect(s.visitor).toBeNull();
    expect(s.newbieGiftClaimed).toBe(false);
  });
});

describe('旅途过程', () => {
  it('同一趟旅途计划稳定，片段按时间排在等待区间里', () => {
    const input = {
      destinationId: 'pingtan',
      durationMs: 4 * HOUR,
      departedAt: T0,
      packed: ['food', 'umbrella'] as ItemId[],
      timeScale: 1,
      seed: 123,
    };
    const a = planJourney(input);
    const b = planJourney(input);
    expect(a).toEqual(b);
    expect(a.steps.length).toBeGreaterThanOrEqual(3);
    for (const step of a.steps) {
      expect(step.at).toBeGreaterThan(T0);
      expect(step.at).toBeLessThan(T0 + input.durationMs);
    }
  });

  it('便当可以当作吃的，佛跳墙让旅途多走一段', () => {
    expect(isFoodPack('food')).toBe(true);
    expect(isFoodPack('guobianhu')).toBe(true);
    const base = {
      destinationId: 'yongtai',
      durationMs: 6 * HOUR,
      departedAt: T0,
      packed: ['food'] as ItemId[],
      timeScale: 1,
      seed: 777,
    };
    const plain = planJourney(base);
    const feast = planJourney({ ...base, packed: ['fotiaoqiang'] });
    expect(feast.steps.length).toBeGreaterThanOrEqual(plain.steps.length);
  });

  it('便当给旅途增加额外战利品', () => {
    const common = {
      destinationId: 'gulou',
      durationMs: 2 * HOUR,
      packed: ['food'] as ItemId[],
      ownedPostcards: [],
      visitedRegions: [],
      seed: 55,
    };
    const withMeal = resolveTrip({ ...common, packed: ['guobianhu'] });
    const withoutMeal = resolveTrip({ ...common, packed: ['food'] });
    expect(withMeal.length).toBeGreaterThan(withoutMeal.length);
  });

  it('四叶草让短途也保底一张明信片，而且不会淋雨', () => {
    const reached: Journey = { reached: true, soaked: false, companionId: null, steps: [] };
    for (let seed = 1; seed <= 40; seed++) {
      const loot = resolveTrip({
        destinationId: 'gulou',
        durationMs: 2 * HOUR,
        packed: ['food', 'clover'],
        ownedPostcards: [],
        visitedRegions: [],
        journey: reached,
        seed,
      });
      expect(loot.some((entry) => entry.kind === 'postcard')).toBe(true);
    }

    for (let seed = 1; seed <= 200; seed++) {
      const journey = planJourney({
        destinationId: 'mawei',
        durationMs: 4 * HOUR,
        departedAt: T0,
        packed: ['food', 'clover'],
        timeScale: 1,
        seed,
      });
      expect(journey.soaked).toBe(false);
    }
  });

  it('近处出行大多数能走到，不会被挫折劝退', () => {
    let reached = 0;
    for (let seed = 1; seed <= 150; seed++) {
      const journey = planJourney({
        destinationId: 'gulou',
        durationMs: 3 * HOUR,
        departedAt: T0,
        packed: ['food'],
        timeScale: 1,
        seed,
      });
      if (journey.reached) reached++;
    }
    expect(reached).toBeGreaterThan(120);
  });

  it('半路折返时不产明信片', () => {
    const journey = { reached: false, soaked: false, companionId: null, steps: [] };
    for (let seed = 1; seed <= 40; seed++) {
      const loot = resolveTrip({
        destinationId: 'pingtan',
        durationMs: 4 * HOUR,
        packed: ['food'],
        ownedPostcards: [],
        visitedRegions: [],
        journey,
        seed,
      });
      expect(loot.some((l) => l.kind === 'postcard')).toBe(false);
    }
  });

  it('明信片被拆成途中寄回的信，按风景发生时间送达', () => {
    const journey: Journey = {
      reached: true,
      soaked: false,
      companionId: null,
      steps: [
        { at: T0 + 1_000, kind: 'sight', title: '风景一', text: '' },
        { at: T0 + 2_000, kind: 'sight', title: '风景二', text: '' },
      ],
    };
    const loot: LootEntry[] = [
      { kind: 'postcard', postcardId: 'postcard-a' },
      { kind: 'postcard', postcardId: 'postcard-b' },
      { kind: 'dust', amount: 10 },
    ];
    const split = splitMailLoot(loot, journey, T0, 10_000);
    expect(split.loot.map((entry) => entry.kind)).toEqual(['dust']);
    expect(split.mail).toEqual([
      { postcardId: 'postcard-a', at: T0 + 1_000 },
      { postcardId: 'postcard-b', at: T0 + 2_000 },
    ]);
  });

  it('没有风景片段时，来信均匀排在等待时间里', () => {
    const journey: Journey = { reached: true, soaked: false, companionId: null, steps: [] };
    const split = splitMailLoot(
      [
        { kind: 'postcard', postcardId: 'postcard-a' },
        { kind: 'postcard', postcardId: 'postcard-b' },
      ],
      journey,
      T0,
      6_000,
    );
    expect(split.mail).toHaveLength(2);
    for (const letter of split.mail) {
      expect(letter.at).toBeGreaterThan(T0);
      expect(letter.at).toBeLessThan(T0 + 6_000);
    }
  });
});

describe('访客与成就', () => {
  it('猫窝会更容易招来小老鼠', () => {
    let withBed = 0;
    let withoutBed = 0;
    for (let seed = 1; seed <= 600; seed++) {
      if (pickVisitor(['catBed'], seed) === 'mouse') withBed++;
      if (pickVisitor([], seed) === 'mouse') withoutBed++;
    }
    expect(withBed).toBeGreaterThan(withoutBed);
  });

  it('串门间隔是 2–3 天，不是几分钟', () => {
    for (let seed = 1; seed <= 200; seed++) {
      const delay = nextVisitorDelay(seed);
      expect(delay).toBeGreaterThanOrEqual(VISITOR_MIN_DELAY_MS);
      expect(delay).toBeLessThanOrEqual(VISITOR_MAX_DELAY_MS);
    }
  });

  it('单只动物到访是稀有事件（乌龟/蜗牛明显少于蜜蜂）', () => {
    let bee = 0;
    let turtle = 0;
    let snail = 0;
    for (let seed = 1; seed <= 3000; seed++) {
      const pick = pickVisitor([], seed);
      if (pick === 'bee') bee++;
      if (pick === 'turtle') turtle++;
      if (pick === 'snail') snail++;
    }
    expect(turtle).toBeLessThan(bee / 2);
    expect(snail).toBeLessThan(bee / 2);
  });

  it('新档首次访客也在 2–3 天后', () => {
    const save = createInitialSave(T0);
    expect(save.visitorNextAt - T0).toBeGreaterThanOrEqual(VISITOR_MIN_DELAY_MS);
    expect(save.visitorNextAt - T0).toBeLessThanOrEqual(VISITOR_MAX_DELAY_MS);
  });

  it('访客礼物在区间内且稳定', () => {
    const a = visitorGift('turtle', 42);
    const b = visitorGift('turtle', 42);
    expect(a).toEqual(b);
    expect(a.dust).toBeGreaterThanOrEqual(12);
    expect(a.dust).toBeLessThanOrEqual(26);
  });

  it('招待最爱吃的食物回礼翻倍，普通食物不会', () => {
    const favorite = feedVisitorGift('bee', 'nanguatang', 99);
    const normal = feedVisitorGift('bee', 'radish', 99);
    expect(feedVisitorGift('bee', 'nanguatang', 99)).toEqual(favorite);
    expect(favorite.favorite).toBe(true);
    expect(normal.favorite).toBe(false);
    expect(favorite.dust).toBeGreaterThan(normal.dust);
    expect(favorite.fragments).toBeGreaterThan(normal.fragments);
  });

  it('达成条件才解锁成就', () => {
    const s = createInitialSave(T0);
    expect(evaluateAchievements(s).unlocked).toEqual([]);
    const trip = { ...s, stats: { ...s.stats, trips: 1 } };
    expect(evaluateAchievements(trip).unlocked.map((a) => a.id)).toContain('trip-1');
    const meal = { ...s, stats: { ...s.stats, meals: 1 } };
    expect(evaluateAchievements(meal).unlocked.map((a) => a.id)).toContain('meal-1');
    const fed = { ...s, stats: { ...s.stats, feeds: 3 } };
    expect(evaluateAchievements(fed).unlocked.map((a) => a.id)).toContain('feed-3');
  });
});

describe('pickRandomTrip', () => {
  it('等级 1 只会去近处，时长在 2-4 小时且为 15 分钟粒度', () => {
    for (let seed = 1; seed <= 200; seed++) {
      const t = pickRandomTrip(1, ['food'], seed);
      expect(DESTINATION_BY_ID.get(t.destinationId)!.tier).toBe(1);
      expect(t.durationMs).toBeGreaterThanOrEqual(2 * HOUR);
      expect(t.durationMs).toBeLessThanOrEqual(4 * HOUR);
      expect(t.durationMs % (15 * 60_000)).toBe(0);
    }
  });

  it('等级 2 不会去远端', () => {
    for (let seed = 1; seed <= 200; seed++) {
      const t = pickRandomTrip(2, ['food', 'umbrella'], seed);
      expect(DESTINATION_BY_ID.get(t.destinationId)!.tier).toBeLessThanOrEqual(2);
      expect(t.durationMs).toBeGreaterThanOrEqual(2 * HOUR);
      expect(t.durationMs).toBeLessThanOrEqual(5 * HOUR);
    }
  });

  it('等级 3 能覆盖三档，时长不超过 6 小时', () => {
    const tiers = new Set<number>();
    for (let seed = 1; seed <= 400; seed++) {
      const t = pickRandomTrip(3, ['food'], seed);
      tiers.add(DESTINATION_BY_ID.get(t.destinationId)!.tier);
      expect(t.durationMs).toBeGreaterThanOrEqual(2 * HOUR);
      expect(t.durationMs).toBeLessThanOrEqual(6 * HOUR);
    }
    expect([...tiers].sort()).toEqual([1, 2, 3]);
  });

  it('地图提高远端概率', () => {
    let withMap = 0;
    let withoutMap = 0;
    const n = 600;
    for (let seed = 1; seed <= n; seed++) {
      if (DESTINATION_BY_ID.get(pickRandomTrip(2, ['food', 'map'], seed).destinationId)!.tier === 3) withMap++;
      if (DESTINATION_BY_ID.get(pickRandomTrip(2, ['food'], seed).destinationId)!.tier === 3) withoutMap++;
    }
    // 等级 2 时地图让远端权重 +0.15，但仍受等级限制 → 两者都应为 0；地图只在等级 3 生效
    expect(withMap).toBe(0);
    expect(withoutMap).toBe(0);

    let farWithMap = 0;
    let farWithoutMap = 0;
    for (let seed = 1; seed <= n; seed++) {
      if (DESTINATION_BY_ID.get(pickRandomTrip(3, ['food', 'map'], seed).destinationId)!.tier === 3) farWithMap++;
      if (DESTINATION_BY_ID.get(pickRandomTrip(3, ['food'], seed).destinationId)!.tier === 3) farWithoutMap++;
    }
    expect(farWithMap).toBeGreaterThan(farWithoutMap);
  });
});

describe('resolveTrip', () => {
  const base: {
    destinationId: string;
    durationMs: number;
    packed: ItemId[];
    ownedPostcards: string[];
    visitedRegions: string[];
    seed: number;
  } = {
    destinationId: 'gulou',
    durationMs: 2 * HOUR,
    packed: ['food'],
    ownedPostcards: [],
    visitedRegions: [],
    seed: 123456,
  };

  it('同一趟结果稳定，且至少带回一件东西', () => {
    const a = resolveTrip({ ...base, packed: [...base.packed] });
    const b = resolveTrip({ ...base, packed: [...base.packed] });
    expect(a).toEqual(b);
    expect(a.length).toBeGreaterThan(0);
  });

  it('明信片只会来自目的地且不重复', () => {
    for (let seed = 1; seed <= 60; seed++) {
      const loot = resolveTrip({ ...base, durationMs: 6 * HOUR, packed: ['food', 'umbrella', 'map'], seed });
      const ids = loot.filter((l) => l.kind === 'postcard').map((l) => l.postcardId!);
      expect(new Set(ids).size).toBe(ids.length);
      for (const id of ids) {
        expect(DESTINATION_BY_ID.get('gulou')!.postcardIds).toContain(id);
        expect(POSTCARD_BY_ID.get(id)!.rarity).not.toBe('UR');
      }
    }
  });

  it('4 小时起且目的地还有可收集明信片时保底一张', () => {
    for (let seed = 1; seed <= 60; seed++) {
      const loot = resolveTrip({ ...base, durationMs: 4 * HOUR, packed: ['food', 'umbrella'], seed });
      expect(loot.some((l) => l.kind === 'postcard')).toBe(true);
    }
  });

  it('时间越长带回的条目越多', () => {
    const short = resolveTrip({ ...base, durationMs: 2 * HOUR, seed: 77 }).length;
    const long = resolveTrip({ ...base, durationMs: 6 * HOUR, seed: 77 }).length;
    expect(long).toBeGreaterThan(short);
  });

  it('目的地明信片集齐后不再产明信片', () => {
    const all = DESTINATION_BY_ID.get('taijiang')!.postcardIds;
    for (let seed = 1; seed <= 20; seed++) {
      const loot = resolveTrip({
        ...base,
        destinationId: 'taijiang',
        durationMs: 6 * HOUR,
        packed: ['food', 'umbrella', 'map'],
        ownedPostcards: all,
        visitedRegions: ['taijiang'],
        seed,
      });
      expect(loot.some((l) => l.kind === 'postcard')).toBe(false);
    }
  });

  it('猫窝额外带回尘', () => {
    const withBed = resolveTrip({ ...base, durationMs: 4 * HOUR, placedFurniture: ['catBed'], seed: 9 });
    const withoutBed = resolveTrip({ ...base, durationMs: 4 * HOUR, placedFurniture: [], seed: 9 });
    const sumDust = (loot: typeof withBed) =>
      loot.filter((l) => l.kind === 'dust').reduce((sum, l) => sum + (l.amount ?? 0), 0);
    expect(sumDust(withBed)).toBeGreaterThan(sumDust(withoutBed));
  });

  it('茉莉花茶额外带回 40 尘', () => {
    const withTea = resolveTrip({ ...base, durationMs: 2 * HOUR, packed: ['food', 'tea'], seed: 11 });
    const withoutTea = resolveTrip({ ...base, durationMs: 2 * HOUR, packed: ['food'], seed: 11 });
    const sumDust = (loot: typeof withTea) =>
      loot.filter((l) => l.kind === 'dust').reduce((sum, l) => sum + (l.amount ?? 0), 0);
    expect(sumDust(withTea) - sumDust(withoutTea)).toBe(40);
  });
});

describe('图鉴', () => {
  it('进度按册统计', () => {
    const p = albumProgress(['postcard-n-01-yushan-winter']);
    expect(p.taste.owned).toBe(1);
    expect(p.architecture.owned).toBe(0);
    expect(p.overall.total).toBe(36);
  });

  it('两册集齐才补发 UR', () => {
    const allButUR = POSTCARDS.filter((p) => p.album !== 'special' && p.rarity !== 'UR').map((p) => p.id);
    expect(unlockURIfReady(allButUR)).toBe('postcard-ur-01-aixinshu-winter');
    expect(unlockURIfReady(allButUR.slice(0, -1))).toBeNull();
  });
});

describe('菜园与家具', () => {
  it('作物按时间倍率成熟', () => {
    const plot = { seedId: 'greens' as const, plantedAt: T0 };
    expect(plotReadyAt(plot, 1)).toBe(T0 + SEEDS.greens.growMs);
    expect(plotReadyAt(plot, 60)).toBe(T0 + SEEDS.greens.growMs / 60);
    expect(plotRemainingMs(plot, T0 + 1000, 1)).toBe(SEEDS.greens.growMs - 1000);
  });

  it('茶桌让收成 +20%', () => {
    expect(seedYieldRange('pumpkin', [])).toEqual([SEEDS.pumpkin.yieldMin, SEEDS.pumpkin.yieldMax]);
    expect(seedYieldRange('pumpkin', ['teaTable'])).toEqual([
      Math.round(SEEDS.pumpkin.yieldMin * 1.2),
      Math.round(SEEDS.pumpkin.yieldMax * 1.2),
    ]);
  });

  it('灯笼加建设点、摇椅缩短出行', () => {
    expect(buildActionBonus([])).toBe(0);
    expect(buildActionBonus(['lantern'])).toBe(5);
    expect(travelDurationFactor([])).toBe(1);
    expect(travelDurationFactor(['rockingChair'])).toBe(0.9);
  });

  it('便当分量改变时长，佛跳墙让菜总更愿意走远', () => {
    expect(packDurationFactor(['food'])).toBe(1);
    expect(packDurationFactor(['guobianhu'])).toBe(MEALS.guobianhu.durationFactor);
    expect(packDurationFactor(['fotiaoqiang'])).toBe(MEALS.fotiaoqiang.durationFactor);
    expect(MEALS.fotiaoqiang.durationFactor).toBeGreaterThan(1);

    let farWithFeast = 0;
    let farPlain = 0;
    for (let seed = 1; seed <= 600; seed++) {
      if (DESTINATION_BY_ID.get(pickRandomTrip(3, ['fotiaoqiang'], seed).destinationId)!.tier === 3) farWithFeast++;
      if (DESTINATION_BY_ID.get(pickRandomTrip(3, ['food'], seed).destinationId)!.tier === 3) farPlain++;
    }
    expect(farWithFeast).toBeGreaterThan(farPlain);
  });
});

describe('出发与建设', () => {
  it('干粮必带、每日次数限制', () => {
    const s = createInitialSave(T0);
    expect(canDepart(s, [], T0).ok).toBe(false);
    expect(canDepart(s, ['food'], T0).ok).toBe(true);
    const tired = { ...s, daily: { date: localDateKey(T0), trips: 2 } };
    expect(canDepart(tired, ['food'], T0).ok).toBe(false);
    const trip = {
      ...s,
      trip: {
        id: 'trip-old',
        destinationId: 'gulou',
        durationMs: HOUR,
        departedAt: T0,
        packed: ['food'] as ItemId[],
        loot: [],
        mail: [],
        journey: { reached: true, soaked: false, companionId: null, steps: [] },
      },
    };
    expect(canDepart(trip, ['food'], T0).ok).toBe(false);
  });

  it('喂卡/垫碎片/交尘各 +20 建设点，灯笼再 +5', () => {
    const s = { ...createInitialSave(T0), cards: { 'card-n-01-yuwan': 1 }, fragments: 20, dust: 100 };
    const afterCard = applyBuildAction(s, 'card', 'card-n-01-yuwan');
    expect(afterCard.build).toBe(20);
    expect(afterCard.cards['card-n-01-yuwan']).toBe(0);
    expect(applyBuildAction(s, 'fragment').build).toBe(20);
    expect(applyBuildAction(s, 'dust').build).toBe(20);
    expect(applyBuildAction(s, 'dust', undefined, 5).build).toBe(25);
  });

  it('尘罐封顶', () => {
    const jar = advanceDustJar({ amount: 0, updatedAt: T0 }, T0 + 10 * 3600_000, 1);
    expect(jar.amount).toBe(240);
  });

  it('建设点达标才升级，升级后清空本级消耗', () => {
    expect(applyLevelUp({ shopLevel: 1, build: 79 })).toBeNull();
    expect(applyLevelUp({ shopLevel: 1, build: 80 })).toEqual({ shopLevel: 2, build: 0 });
    expect(applyLevelUp({ shopLevel: 2, build: 199 })).toBeNull();
    expect(applyLevelUp({ shopLevel: 2, build: 240 })).toEqual({ shopLevel: 3, build: 40 });
    expect(applyLevelUp({ shopLevel: 3, build: 999 })).toBeNull();
  });
});
