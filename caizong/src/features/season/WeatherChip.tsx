// 季节天气小牌：出发页显示「当季+今天天气」，旅途页显示「出发时定的季节+天气」。
import type { ReactElement } from 'react';
import { useGame } from '../../game/store';
import { useNow } from '../../hooks/useNow';
import { WEATHER_LABEL } from '../../game/calendar';
import type { WeatherKind } from '../../game/types';
import { InfoTip } from '../../components/InfoTip';
import { CloudSunIcon, FogIcon, RainIcon, SunIcon, WindIcon } from '../../components/Icons';
import { chipData, WEATHER_TIP } from './logic';

const WEATHER_ICON: Record<WeatherKind, (p: { size?: number }) => ReactElement> = {
  sunny: SunIcon,
  cloudy: CloudSunIcon,
  rain: RainIcon,
  fog: FogIcon,
  wind: WindIcon,
};

/** 出发页/旅途页共用：数据由 chipData 决定（旅途用出发时定下的季节/天气）。 */
export function WeatherChip() {
  const now = useNow();
  const trip = useGame((s) => s.trip);
  const { season, weather } = chipData(now, trip?.season, trip?.weather);
  const Icon = WEATHER_ICON[weather];
  return (
    <span className="cz-season-chip">
      <span className="cz-season-chip-season">{season}天</span>
      <Icon size={16} />
      <span className="cz-season-chip-weather">{WEATHER_LABEL[weather]}</span>
      <InfoTip text={WEATHER_TIP[weather]} label={WEATHER_LABEL[weather]} />
    </span>
  );
}
