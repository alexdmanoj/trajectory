import { useMemo } from 'react';
import { readiness, type Readiness } from '../engine/health';
import { makeFmt } from '../engine/fmt';
import { hourLabel, suitability } from '../engine/weather';
import { useFlight } from '../store/flight';
import { useSettings } from '../store/settings';
import { useWeather } from '../store/weather';
import { useIssues } from './useIssues';

/**
 * One answer to "is it safe to launch?": the Design Doctor's findings, the simulated flight and, when a forecast is applied, the wind.
 * Shared by the stats bar and the Checks panel so the two can never disagree.
 */
export function useReadiness(): Readiness {
  const issues = useIssues();
  const flight = useFlight((s) => s.result);
  const applied = useWeather((w) => w.applied);
  const th = useSettings((s) => s.thresholds);
  const units = useSettings((s) => s.units);
  return useMemo(() => {
    const f = makeFmt(units);
    const wind = applied ? suitability(applied.hour, th.windLimit) : null;
    const note = applied && wind && wind.level !== 'good'
      ? { poor: wind.level === 'poor', text: `${wind.level === 'poor' ? 'Too windy' : 'Breezy'} on ${hourLabel(applied.hour.time)}: ${f.wind(applied.hour.windSpeed)}, gusts ${f.wind(applied.hour.gust)} (your limit is ${f.wind(th.windLimit)})` }
      : null;
    return readiness(issues, flight, note, !!applied);
  }, [issues, flight, applied, th, units]);
}
