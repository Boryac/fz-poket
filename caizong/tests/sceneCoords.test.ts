// 场景热点坐标健全性：坐标范围、方向完整性、kind 唯一、关键功能热点存在。
import { describe, expect, test } from 'vitest';
import { HOTSPOTS, hotspotAt } from '../src/game/sceneCoords';

const inRange = (c: { x: number; y: number }) => {
  expect(c.x).toBeGreaterThanOrEqual(0);
  expect(c.x).toBeLessThanOrEqual(1);
  expect(c.y).toBeGreaterThanOrEqual(0);
  expect(c.y).toBeLessThanOrEqual(1);
};

describe('场景热点坐标', () => {
  for (const scene of ['yard', 'indoor'] as const) {
    test(`${scene} 坐标全部在 [0,1] 且竖屏必填`, () => {
      for (const h of HOTSPOTS[scene]) {
        inRange(h.portrait);
        if (h.landscape) inRange(h.landscape);
      }
    });

    test(`${scene} kind 不重复`, () => {
      const kinds = HOTSPOTS[scene].map((h) => h.kind);
      expect(new Set(kinds).size).toBe(kinds.length);
    });
  }

  test('院子红门在竖横屏都存在（进屋的唯一入口）', () => {
    const door = hotspotAt('yard', 'door');
    expect(door).toBeDefined();
    expect(door?.landscape).toBeDefined();
  });

  test('室内红门竖屏存在（横屏走菜单切换场景）', () => {
    const door = hotspotAt('indoor', 'door');
    expect(door).toBeDefined();
    expect(door?.portrait).toBeDefined();
  });
});
