import { describe, expect, it } from 'vitest';
import {
  BEHAVIOR_SPOTS,
  pickNextSpot,
  RETURN_SPOT,
  spotForHotspot,
  timeTintOf,
  YARD_STROLL_WAYPOINTS,
} from '../../src/game/caizongBehavior';

const inUnit = (v: number) => {
  expect(v).toBeGreaterThanOrEqual(0);
  expect(v).toBeLessThanOrEqual(1);
};

describe('菜总自主起居与场景融入点位', () => {
  it('全部行为点位的横竖屏坐标与宽比均合法', () => {
    expect(BEHAVIOR_SPOTS.length).toBeGreaterThanOrEqual(10);
    for (const s of BEHAVIOR_SPOTS) {
      inUnit(s.portrait.x);
      inUnit(s.portrait.y);
      inUnit(s.landscape.x);
      inUnit(s.landscape.y);
      expect(s.portraitWidth).toBeGreaterThan(10);
      expect(s.portraitWidth).toBeLessThan(30);
      expect(s.landscapeWidth).toBeGreaterThan(10);
      expect(s.landscapeWidth).toBeLessThan(25);
    }
    for (const orient of ['portrait', 'landscape'] as const) {
      for (const p of YARD_STROLL_WAYPOINTS[orient]) {
        inUnit(p.x);
        inUnit(p.y);
      }
      inUnit(RETURN_SPOT.yard[orient].x);
      inUnit(RETURN_SPOT.yard[orient].y);
      inUnit(RETURN_SPOT.indoor[orient].x);
      inUnit(RETURN_SPOT.indoor[orient].y);
    }
  });

  it('pickNextSpot 避免连续重复同一活动且遵守场景边界', () => {
    const first = pickNextSpot('indoor', 23, null, () => 0.01);
    expect(first.scene).toBe('indoor');
    expect(first.id).toBe('indoor_bed_sleep');

    const second = pickNextSpot('indoor', 23, first.id, () => 0.5);
    expect(second.scene).toBe('indoor');
    expect(second.id).not.toBe(first.id);
  });

  it('室内外热点正确映射对应生活姿态', () => {
    expect(spotForHotspot('indoor', 'bed')?.action).toBe('sleep');
    expect(spotForHotspot('indoor', 'stove')?.action).toBe('wait_stove');
    expect(spotForHotspot('indoor', 'mirror')?.action).toBe('groom');
    expect(spotForHotspot('indoor', 'pool')?.action).toBe('wash');
    expect(spotForHotspot('yard', 'waterfall')?.action).toBe('pond');
  });

  it('真实时段正确映射环境光影色温', () => {
    expect(timeTintOf(new Date(2026, 6, 1, 7, 0).getTime())).toBe('dusk');
    expect(timeTintOf(new Date(2026, 6, 1, 13, 0).getTime())).toBe('day');
    expect(timeTintOf(new Date(2026, 6, 1, 19, 0).getTime())).toBe('dusk');
    expect(timeTintOf(new Date(2026, 6, 1, 23, 0).getTime())).toBe('night');
  });
});
