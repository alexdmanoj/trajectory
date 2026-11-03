import { useLaunch } from './launch';
import { useWeather } from './weather';

/** Surface wind speed the simulation is using: the forecast's if one is applied, otherwise the slider's. */
export function useEffectiveWind(): number {
  const applied = useWeather((s) => s.applied);
  const manual = useLaunch((s) => s.windSpeed);
  return applied ? applied.hour.windSpeed : manual;
}
