// 季节与天气：只依赖真实日期（不受演示倍率影响），纯函数可测。
import { hashSeed } from './logic';
import { localDateKey } from './logic';
import type { Season, WeatherKind } from './types';

/** 真实月份 → 四季（3-5 春 / 6-8 夏 / 9-11 秋 / 12-2 冬） */
export function seasonOf(now: number): Season {
  const m = new Date(now).getMonth() + 1;
  if (m >= 3 && m <= 5) return '春';
  if (m >= 6 && m <= 8) return '夏';
  if (m >= 9 && m <= 11) return '秋';
  return '冬';
}

export const WEATHER_LABEL: Record<WeatherKind, string> = {
  sunny: '晴',
  cloudy: '阴',
  rain: '雨',
  fog: '雾',
  wind: '风',
};

/** 每日确定性天气：同一天气结果稳定；季节影响权重。 */
export function weatherOf(now: number): WeatherKind {
  const season = seasonOf(now);
  const r = hashSeed(`weather-${localDateKey(now)}`) / 4294967296;
  // [晴, 阴, 雨, 雾, 风] 累计分布
  const table: Record<Season, number[]> = {
    春: [0.34, 0.58, 0.86, 0.94, 1],
    夏: [0.46, 0.66, 0.9, 0.94, 1],
    秋: [0.4, 0.66, 0.84, 0.94, 1],
    冬: [0.3, 0.62, 0.78, 0.92, 1],
  };
  const cum = table[season];
  const kinds: WeatherKind[] = ['sunny', 'cloudy', 'rain', 'fog', 'wind'];
  for (let i = 0; i < cum.length; i++) {
    if (r < cum[i]) return kinds[i];
  }
  return 'wind';
}