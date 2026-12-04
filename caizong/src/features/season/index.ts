// 季节天气特性入口：注册数值修正 + 出发页/旅途页天气小牌。
import { registerMods } from '../../game/modifiers';
import { registerSlot } from '../../features/slots';
import { WEATHER_MODS } from './logic';
import { WeatherChip } from './WeatherChip';
import './season.css';

registerMods('season', (_save, ctx) => ({
  travel: WEATHER_MODS[ctx.weather],
}));

registerSlot('trip', 10, WeatherChip);
registerSlot('tripAway', 10, WeatherChip);
