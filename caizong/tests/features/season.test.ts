// 季节天气特性测试：修正方向、确定性、chip 纯函数、mods 管线合并。
import { describe, expect, it } from 'vitest';
import { collectMods, registerMods, resetModsForTest } from '../../src/game/modifiers';
import { seasonOf, weatherOf } from '../../src/game/calendar';
import { WEATHER_LABEL } from '../../src/game/calendar';
import { chipData, WEATHER_MODS, WEATHER_TIP } from '../../src/features/season/logic';
import { createInitialSave } from '../../src/game/logic';
import type { Season, WeatherKind } from '../../src/game/types';

const T0 = 1_800_000_000_000;
const HOUR = 3_600_000;

describe('各天气修正方向', () => {
  it('雨：soakFactor 1.6、setbackDelta +0.04', () => {
    expect(WEATHER_MODS.rain.soakFactor).toBe(1.6);
    expect(WEATHER_MODS.rain.setbackDelta).toBe(0.04);
  });

  it('雾：setbackDelta +0.06、encounterDelta -0.05', () => {
    expect(WEATHER_MODS.fog.setbackDelta).toBe(0.06);
    expect(WEATHER_MODS.fog.encounterDelta).toBe(-0.05);
  });

  it('风：durationFactor 0.95、tierBias 第三档 +0.04', () => {
    expect(WEATHER_MODS.wind.durationFactor).toBe(0.95);
    expect(WEATHER_MODS.wind.tierBias).toEqual([0, 0, 0.04]);
  });

  it('晴：rarityTilt +0.05；阴：全中性', () => {
    expect(WEATHER_MODS.sunny.rarityTilt).toBe(0.05);
    // 阴只对旅途数值中性；当季明信片加成（seasonBoost 1.6）所有天气一致
    const neutral = { tierBias: [0, 0, 0], durationFactor: 1, rarityTilt: 0, seasonBoost: 1.6, encounterDelta: 0, soakFactor: 1, setbackDelta: 0 };
    expect(WEATHER_MODS.cloudy).toEqual(neutral);
  });

  it('所有天气给当季明信片 seasonBoost 1.6', () => {
    for (const w of Object.keys(WEATHER_MODS) as WeatherKind[]) {
      expect(WEATHER_MODS[w].seasonBoost).toBe(1.6);
    }
  });
});

describe('mods 管线合并', () => {
  it('season 注册后 collectMods 按当前天气生效', () => {
    resetModsForTest();
    registerMods('season', (_save, ctx) => ({ travel: WEATHER_MODS[ctx.weather] }));
    const save = createInitialSave(T0);
    const rain = collectMods(save, { now: T0, season: '春' as Season, weather: 'rain' });
    expect(rain.travel.soakFactor).toBe(1.6);
    expect(rain.travel.setbackDelta).toBe(0.04);
    expect(rain.travel.seasonBoost).toBe(1.6);

    const wind = collectMods(save, { now: T0, season: '春' as Season, weather: 'wind' });
    expect(wind.travel.durationFactor).toBe(0.95);
    expect(wind.travel.tierBias).toEqual([0, 0, 0.04]);
    resetModsForTest();
  });
});

describe('季节天气确定性', () => {
  it('同一天天气确定，跨天有分布', () => {
    const day = new Date(2026, 6, 15).getTime();
    expect(weatherOf(day)).toBe(weatherOf(day + 60_000));
    const kinds = new Set<string>();
    for (let d = 0; d < 60; d++) kinds.add(weatherOf(day + d * 24 * HOUR));
    expect(kinds.size).toBeGreaterThanOrEqual(3);
  });

  it('季节按真实月份划分', () => {
    expect(seasonOf(new Date(2026, 2, 15).getTime())).toBe('春');
    expect(seasonOf(new Date(2026, 11, 15).getTime())).toBe('冬');
  });

  it('五种天气都有一句话影响说明', () => {
    for (const w of Object.keys(WEATHER_LABEL) as WeatherKind[]) {
      expect(typeof WEATHER_TIP[w]).toBe('string');
      expect(WEATHER_TIP[w].length).toBeGreaterThan(0);
    }
  });
});

describe('chip 纯函数', () => {
  it('有进行中旅途时用出发时定下的季节/天气', () => {
    const data = chipData(T0, '秋' as Season, 'fog');
    expect(data).toEqual({ season: '秋', weather: 'fog' });
  });

  it('没有旅途时用真实日期当下季节/天气', () => {
    const now = new Date(2026, 6, 15).getTime();
    const data = chipData(now, undefined, undefined);
    expect(data.season).toBe(seasonOf(now));
    expect(data.weather).toBe(weatherOf(now));
  });
});
