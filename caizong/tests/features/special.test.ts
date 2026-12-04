// v0.5 UR 联动 / 隐藏地点 / 特殊明信片与笔记。
import { describe, expect, it } from 'vitest';
import {
  SPECIAL_DESTINATIONS,
  SPECIAL_NOTES,
  SPECIAL_POSTCARDS,
  UR_CARDS,
  POSTCARDS,
} from '../../src/game/data';
import { albumProgress, createInitialSave, pickHiddenTrip, planJourney, resolveTrip } from '../../src/game/logic';
import { normalizeSave, saveOf } from '../../src/game/store';
import type { PackItem, SaveData } from '../../src/game/types';

const T0 = 1_800_000_000_000;
const HOUR = 3_600_000;
const HIDDEN = SPECIAL_DESTINATIONS[0];

const baseTrip = {
  destinationId: HIDDEN.id,
  durationMs: 5 * HOUR,
  packed: ['food'] as PackItem[],
  ownedPostcards: [] as string[],
  visitedRegions: [] as string[],
  seed: 123,
};

describe('UR 联动目录', () => {
  it('UR 卡指向存在的隐藏地点', () => {
    expect(UR_CARDS.length).toBeGreaterThan(0);
    for (const card of UR_CARDS) {
      expect(SPECIAL_DESTINATIONS.some((d) => d.id === card.sceneId)).toBe(true);
    }
  });

  it('奇遇明信片不属于常规图鉴，普通地点掉落不会出奇遇卡', () => {
    expect(SPECIAL_POSTCARDS.length).toBe(2);
    expect(SPECIAL_POSTCARDS.every((p) => p.album === 'special')).toBe(true);
    expect(POSTCARDS.filter((p) => p.album === 'architecture').length).toBe(26);
    expect(POSTCARDS.filter((p) => p.album === 'taste').length).toBe(9);
    const regularLoot = resolveTrip({
      destinationId: 'gulou',
      durationMs: 4 * HOUR,
      packed: ['food'],
      ownedPostcards: [],
      visitedRegions: [],
      seed: 7,
    });
    expect(regularLoot.some((entry) => entry.postcardId && SPECIAL_POSTCARDS.some((p) => p.id === entry.postcardId))).toBe(false);
  });
});

describe('隐藏地点概率', () => {
  it('未解锁时永远不会误入', () => {
    for (let seed = 1; seed <= 50; seed++) {
      expect(pickHiddenTrip([], {}, seed)).toBeNull();
    }
  });

  it('解锁后按种子概率命中，第一次比之后更高', () => {
    const firstHits = Array.from({ length: 200 }, (_, i) => pickHiddenTrip([HIDDEN.id], {}, i + 1)).filter(Boolean);
    const repeatHits = Array.from({ length: 200 }, (_, i) =>
      pickHiddenTrip([HIDDEN.id], { [HIDDEN.id]: 3 }, i + 1),
    ).filter(Boolean);
    expect(firstHits).toContain(HIDDEN.id);
    expect(firstHits.length).toBeGreaterThan(repeatHits.length);
  });
});

describe('隐藏地点剧情与掉落', () => {
  it('特殊剧情固定为船政夜航五段，带小乌龟同行', () => {
    const journey = planJourney({
      destinationId: HIDDEN.id,
      durationMs: 5 * HOUR,
      departedAt: T0,
      packed: ['food'],
      timeScale: 1,
      seed: 5,
    });
    expect(journey.steps).toHaveLength(5);
    expect(journey.companionId).toBe('turtle');
    expect(journey.steps.some((s) => s.title.includes('船政') || s.text.includes('船坞'))).toBe(true);
  });

  it('第一次带回第一张奇遇明信片与第一篇笔记，之后按顺序补齐', () => {
    const first = resolveTrip(baseTrip);
    expect(first.some((e) => e.kind === 'postcard' && e.postcardId === SPECIAL_POSTCARDS[0].id)).toBe(true);
    expect(first.some((e) => e.kind === 'note' && e.noteId === SPECIAL_NOTES[0].id)).toBe(true);

    const second = resolveTrip({
      ...baseTrip,
      ownedPostcards: [SPECIAL_POSTCARDS[0].id],
      specialVisits: { [HIDDEN.id]: 1 },
    });
    expect(second.some((e) => e.kind === 'postcard' && e.postcardId === SPECIAL_POSTCARDS[1].id)).toBe(true);
    expect(second.some((e) => e.kind === 'note' && e.noteId === SPECIAL_NOTES[1].id)).toBe(true);

    const third = resolveTrip({
      ...baseTrip,
      ownedPostcards: SPECIAL_POSTCARDS.map((p) => p.id),
      specialVisits: { [HIDDEN.id]: 2 },
    });
    expect(third.some((e) => e.kind === 'postcard')).toBe(false);
    expect(third.some((e) => e.kind === 'note' && e.noteId === SPECIAL_NOTES[2].id)).toBe(true);
  });
});

describe('v0.5 存档契约', () => {
  it('初始存档带 UR / 奇遇默认字段', () => {
    const s = createInitialSave(T0);
    expect(s.urCards).toEqual([]);
    expect(s.hiddenUnlocks).toEqual([]);
    expect(s.specialNotes).toEqual([]);
    expect(s.specialVisits).toEqual({});
  });

  it('旧档 normalize 后补齐，saveOf 往返不丢', () => {
    const old = createInitialSave(T0) as SaveData & Record<string, unknown>;
    for (const key of ['urCards', 'hiddenUnlocks', 'specialNotes', 'specialVisits']) delete old[key];
    const migrated = normalizeSave(old, T0);
    expect(migrated.urCards).toEqual([]);
    expect(migrated.hiddenUnlocks).toEqual([]);

    const s = createInitialSave(T0);
    s.urCards = [UR_CARDS[0].id];
    s.hiddenUnlocks = [HIDDEN.id];
    s.specialNotes = [SPECIAL_NOTES[0].id];
    s.specialVisits = { [HIDDEN.id]: 2 };
    const round = normalizeSave(JSON.parse(JSON.stringify(saveOf(s))) as SaveData, T0);
    expect(round.urCards).toEqual([UR_CARDS[0].id]);
    expect(round.hiddenUnlocks).toEqual([HIDDEN.id]);
    expect(round.specialNotes).toEqual([SPECIAL_NOTES[0].id]);
    expect(round.specialVisits?.[HIDDEN.id]).toBe(2);
  });

  it('奇遇册独立统计，不污染常规两册集齐', () => {
    const p = albumProgress([SPECIAL_POSTCARDS[0].id]);
    expect(p.special.owned).toBe(1);
    expect(p.special.total).toBe(2);
    expect(p.overall.owned).toBe(0);
    expect(p.bothComplete).toBe(false);
  });
});
