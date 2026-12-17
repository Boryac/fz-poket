import { describe, expect, it } from 'vitest';
import {
  HUB_LANTERNS_STORAGE_KEY,
  HUB_SCROLL,
  HUB_STAGE_ACT1,
  STAGE_CAM_DIST,
  STAGE_CAM_FOV,
  STAGE_PLATE_OVERSCAN,
  anchorFor,
  anchorToWorld,
  computeStageLayout,
  deriveUnlockedActs,
  isHotspotUnlocked,
  loadDailyLanterns,
  localDateKey,
  lockedActHint,
  parseDailyLanterns,
  resolveHubQuality,
  saveDailyLanterns,
  summarizeCollection,
  type HubAnchor,
  type StorageLike,
} from '@/data/hub';
import type { StoryFile } from '@/types';

function makeFile(): StoryFile {
  return {
    version: 'test',
    acts: [1, 2, 3, 4, 5].map((no) => ({
      id: `act${no}`,
      no,
      title: `第${no}幕`,
      summary: '',
      scene: { bg: `act${no}-bg-landscape.webp`, tone: '' },
      unlocks: no === 1 ? ['open', 'collection'] : no === 2 ? ['shop', 'exchange'] : no === 4 ? ['battle'] : no === 5 ? ['growth'] : [],
      entryRewards: [],
      beats: [],
      steps: [],
    })) as StoryFile['acts'],
  };
}

function inUnit(anchor: HubAnchor): boolean {
  return anchor.u >= 0 && anchor.u <= 1 && anchor.v >= 0 && anchor.v <= 1;
}

describe('灯箱配置（act1 纵切片）', () => {
  it('五幕卷签齐全，只有第一幕已实现', () => {
    expect(HUB_SCROLL).toHaveLength(5);
    expect(HUB_SCROLL.map((e) => e.act)).toEqual([1, 2, 3, 4, 5]);
    expect(HUB_SCROLL.filter((e) => e.implemented)).toHaveLength(1);
    expect(HUB_SCROLL[0].implemented).toBe(true);
  });

  it('act1 热点横竖屏两套锚点都在画心内，且路由/解锁键合法', () => {
    expect(HUB_STAGE_ACT1.hotspots).toHaveLength(3);
    const ids = HUB_STAGE_ACT1.hotspots.map((h) => h.id);
    expect(new Set(ids).size).toBe(3);
    for (const hotspot of HUB_STAGE_ACT1.hotspots) {
      expect(inUnit(hotspot.anchor.landscape)).toBe(true);
      expect(inUnit(hotspot.anchor.portrait)).toBe(true);
      if (hotspot.requires) {
        expect(['open', 'collection', 'shop', 'exchange', 'battle', 'growth']).toContain(hotspot.requires);
      }
      if (hotspot.route) {
        expect(hotspot.route.startsWith('/play/')).toBe(true);
      }
    }
    // 横竖屏必须分开配置（至少布局不同的热点确实不同，不能整表复用一套坐标）
    expect(
      HUB_STAGE_ACT1.hotspots.some(
        (h) => h.anchor.landscape.u !== h.anchor.portrait.u || h.anchor.landscape.v !== h.anchor.portrait.v,
      ),
    ).toBe(true);
    const kinds = HUB_STAGE_ACT1.hotspots.map((h) => h.kind);
    expect(kinds).toEqual(expect.arrayContaining(['packs', 'collection', 'divination']));
  });

  it('3 盏可交互灯笼有横竖两套锚点且 id 唯一', () => {
    expect(HUB_STAGE_ACT1.lanterns).toHaveLength(3);
    expect(new Set(HUB_STAGE_ACT1.lanterns.map((l) => l.id)).size).toBe(3);
    for (const lantern of HUB_STAGE_ACT1.lanterns) {
      expect(inUnit(lantern.anchor.landscape)).toBe(true);
      expect(inUnit(lantern.anchor.portrait)).toBe(true);
    }
  });

  it('锚点→世界坐标与画心平面对齐', () => {
    expect(anchorToWorld({ u: 0.5, v: 0.5 }, 16, 9)).toEqual([0, 0, 0]);
    expect(anchorToWorld({ u: 0, v: 0 }, 16, 9)).toEqual([-8, 4.5, 0]);
    expect(anchorFor({ landscape: { u: 0.1, v: 0.2 }, portrait: { u: 0.3, v: 0.4 } }, 'portrait')).toEqual({ u: 0.3, v: 0.4 });
  });
});

describe('舞台布局与 overscan', () => {
  const visibleH = 2 * STAGE_CAM_DIST * Math.tan((STAGE_CAM_FOV * Math.PI) / 360);

  it('横屏 16:9 时画心按 1.04× overscan 覆盖视口', () => {
    const { plateW, plateH, cover } = computeStageLayout(16 / 9, 'landscape');
    const expectedCover = (visibleH / 9) * STAGE_PLATE_OVERSCAN;
    expect(cover).toBeCloseTo(expectedCover, 6);
    expect(plateW).toBeCloseTo(16 * expectedCover, 5);
    expect(plateH).toBeCloseTo(9 * expectedCover, 5);
    expect(cover).toBeGreaterThanOrEqual(STAGE_PLATE_OVERSCAN * 0.99);
  });

  it('竖屏 9:16 时画心按 1.04× overscan 覆盖视口', () => {
    const { plateW, plateH, cover } = computeStageLayout(9 / 16, 'portrait');
    const expectedCover = (visibleH / 16) * STAGE_PLATE_OVERSCAN;
    expect(cover).toBeCloseTo(expectedCover, 6);
    expect(plateW).toBeCloseTo(9 * expectedCover, 5);
    expect(plateH).toBeCloseTo(16 * expectedCover, 5);
  });

  it('任意宽高比下画心都大于等于视口（不露黑边）', () => {
    for (const aspect of [0.4, 0.5625, 0.75, 1, 4 / 3, 16 / 10, 16 / 9, 21 / 9]) {
      const orientation = aspect >= 1 ? 'landscape' : 'portrait';
      const { plateW, plateH } = computeStageLayout(aspect, orientation);
      const visibleW = visibleH * aspect;
      expect(plateW).toBeGreaterThanOrEqual(visibleW);
      expect(plateH).toBeGreaterThanOrEqual(visibleH);
    }
  });
});

describe('解锁推导（由剧情进度权威推导，不存内存）', () => {
  const file = makeFile();
  it('无进度 / 未进入 → 只有第一幕', () => {
    expect(deriveUnlockedActs(file, null)).toEqual([1]);
    expect(deriveUnlockedActs(null, null)).toEqual([1]);
  });
  it('进入第 N 幕 → 解锁到第 N 幕', () => {
    expect(deriveUnlockedActs(file, { actId: 'act1', beat: 0, skipped: false, steps: [], unlocks: [] })).toEqual([1]);
    expect(deriveUnlockedActs(file, { actId: 'act2', beat: 0, skipped: false, steps: [], unlocks: [] })).toEqual([1, 2]);
    expect(deriveUnlockedActs(file, { actId: 'act4', beat: 0, skipped: false, steps: [], unlocks: [] })).toEqual([1, 2, 3, 4]);
  });
  it('跳过剧情 → 五幕全开', () => {
    expect(deriveUnlockedActs(file, { actId: 'act1', beat: 0, skipped: true, steps: [], unlocks: [] })).toEqual([1, 2, 3, 4, 5]);
  });
  it('热点解锁键判定', () => {
    expect(isHotspotUnlocked({ requires: 'open' }, ['open', 'collection'])).toBe(true);
    expect(isHotspotUnlocked({ requires: 'open' }, ['collection'])).toBe(false);
    expect(isHotspotUnlocked({}, [])).toBe(true);
    expect(lockedActHint(3)).toBe('完成第2幕剧情后开启');
  });
});

describe('画质分级', () => {
  const env = { reducedMotion: false, webgl: true, coarsePointer: false };
  it('WebGL 不可用或 reduced-motion → low（纯 2D）', () => {
    expect(resolveHubQuality('auto', { ...env, webgl: false })).toBe('low');
    expect(resolveHubQuality('auto', { ...env, reducedMotion: true })).toBe('low');
    expect(resolveHubQuality('high', { ...env, reducedMotion: true })).toBe('low');
  });
  it('桌面 high / 触屏 medium', () => {
    expect(resolveHubQuality('auto', env)).toBe('high');
    expect(resolveHubQuality('auto', { ...env, coarsePointer: true })).toBe('medium');
  });
  it('弱设备/省流量降级', () => {
    expect(resolveHubQuality('auto', { ...env, coarsePointer: true, deviceMemory: 2 })).toBe('low');
    expect(resolveHubQuality('auto', { ...env, deviceMemory: 2 })).toBe('medium');
    expect(resolveHubQuality('auto', { ...env, saveData: true, coarsePointer: true })).toBe('low');
    expect(resolveHubQuality('auto', { ...env, hardwareConcurrency: 2 })).toBe('medium');
  });
  it('手动覆盖在能力允许时生效', () => {
    expect(resolveHubQuality('medium', env)).toBe('medium');
    expect(resolveHubQuality('high', { ...env, coarsePointer: true })).toBe('high');
  });
});

describe('每日点灯持久化', () => {
  function memStorage(): StorageLike & { data: Map<string, string> } {
    const data = new Map<string, string>();
    return {
      data,
      getItem: (key) => data.get(key) ?? null,
      setItem: (key, value) => {
        data.set(key, value);
      },
    };
  }
  const day1 = new Date(2026, 11, 17, 20, 0, 0);
  const day2 = new Date(2026, 11, 18, 8, 0, 0);

  it('按天保存并读取；跨天清空', () => {
    const storage = memStorage();
    expect(loadDailyLanterns(storage, day1)).toEqual([]);
    saveDailyLanterns(['lantern-1', 'lantern-3'], storage, day1);
    expect(localDateKey(day1)).toBe('2026-12-17');
    expect(storage.data.has(HUB_LANTERNS_STORAGE_KEY)).toBe(true);
    expect(loadDailyLanterns(storage, day1)).toEqual(['lantern-1', 'lantern-3']);
    expect(loadDailyLanterns(storage, day2)).toEqual([]);
  });

  it('过滤不存在的灯笼 id 与坏数据', () => {
    expect(parseDailyLanterns('{"date":"2026-12-17","ids":["lantern-1","bad","lantern-2"]}', '2026-12-17', ['lantern-1', 'lantern-2'])).toEqual(['lantern-1', 'lantern-2']);
    expect(parseDailyLanterns('not json', '2026-12-17', ['lantern-1'])).toEqual([]);
    expect(parseDailyLanterns('{"date":"2026-12-16","ids":["lantern-1"]}', '2026-12-17', ['lantern-1'])).toEqual([]);
  });
});

describe('收集摘要（灯箱内藏卡浮层）', () => {
  it('按 cardDefId 聚合数量，兼容 bootstrap 行（count 缺省 1）与 collection 行（count=N）', () => {
    const summary = summarizeCollection([
      { cardDefId: 'a', count: 1 },
      { cardDefId: 'a', count: 1 },
      { cardDefId: 'b', count: 3 },
      { cardDefId: 'c' },
    ]);
    expect(summary.unique).toBe(3);
    expect(summary.total).toBe(6);
    expect(summary.byCard[0]).toEqual({ cardDefId: 'b', count: 3 });
  });
});
