// 季节天气特性：纯函数。天气对旅途的修正方向表（registerMods 用）与 UI 文案。
import type { Season, WeatherKind } from '../../game/types';
import { seasonOf, weatherOf } from '../../game/calendar';

export interface SeasonWeatherMods {
  tierBias: [number, number, number];
  durationFactor: number;
  rarityTilt: number;
  seasonBoost: number;
  encounterDelta: number;
  soakFactor: number;
  setbackDelta: number;
}

/** 各天气的修正方向；缺省字段=中性。天气每天由真实日期确定（calendar.weatherOf）。 */
export const WEATHER_MODS: Record<WeatherKind, SeasonWeatherMods> = {
  sunny: { tierBias: [0, 0, 0], durationFactor: 1, rarityTilt: 0.05, seasonBoost: 1.6, encounterDelta: 0, soakFactor: 1, setbackDelta: 0 },
  cloudy: { tierBias: [0, 0, 0], durationFactor: 1, rarityTilt: 0, seasonBoost: 1.6, encounterDelta: 0, soakFactor: 1, setbackDelta: 0 },
  rain: { tierBias: [0, 0, 0], durationFactor: 1, rarityTilt: 0, seasonBoost: 1.6, encounterDelta: 0, soakFactor: 1.6, setbackDelta: 0.04 },
  fog: { tierBias: [0, 0, 0], durationFactor: 1, rarityTilt: 0, seasonBoost: 1.6, encounterDelta: -0.05, soakFactor: 1, setbackDelta: 0.06 },
  wind: { tierBias: [0, 0, 0.04], durationFactor: 0.95, rarityTilt: 0, seasonBoost: 1.6, encounterDelta: 0, soakFactor: 1, setbackDelta: 0 },
};

export interface ChipData {
  season: Season;
  weather: WeatherKind;
}

/** chip 展示数据：有进行中旅途用出发时定下的季节/天气，否则用真实日期当下值。 */
export function chipData(now: number, tripSeason: Season | undefined, tripWeather: WeatherKind | undefined): ChipData {
  return {
    season: tripSeason ?? seasonOf(now),
    weather: tripWeather ?? weatherOf(now),
  };
}

/** chip 上的一句话影响说明（InfoTip 展示用）。 */
export const WEATHER_TIP: Record<WeatherKind, string> = {
  sunny: '晴：明信片更容易带出稀有款。',
  cloudy: '阴：没有特别影响。',
  rain: '雨：更容易淋雨，也更容易遇挫折。',
  fog: '雾：遇朋友的概率下降，挫折变多。',
  wind: '风：走得快一点，更容易去远处。',
};
