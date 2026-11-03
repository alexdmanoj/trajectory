import { useMemo } from 'react';
import { suitability, hourLabel } from '../engine/weather';
import { makeFmt } from '../engine/fmt';
import { useChecks } from '../store/checks';
import { useFlight } from '../store/flight';
import { useSettings } from '../store/settings';
import { useWeather } from '../store/weather';
import { useIssues } from './useIssues';

type Level = 'go' | 'check' | 'stop' | 'none';

/**
 * One answer to "is it safe to launch?": the Design Doctor's findings, the simulated flight and, when a forecast is applied, the wind.
 * Red means something is likely to go wrong; yellow means look at it first; green means nothing was found (which is not a promise).
 */
export function ReadyBadge() {
  const issues = useIssues();
  const flight = useFlight((s) => s.result);
  const applied = useWeather((w) => w.applied);
  const th = useSettings((s) => s.thresholds);
  const units = useSettings((s) => s.units);
  const info = useMemo(() => {
    const f = makeFmt(units);
    const problems = issues.filter((i) => i.severity === 'error' || i.severity === 'warn');
    const errors = problems.filter((i) => i.severity === 'error');
    const wind = applied ? suitability(applied.hour, th.windLimit) : null;
    const windText = applied && wind && wind.level !== 'good' ? `${wind.level === 'poor' ? 'Too windy' : 'Breezy'} on ${hourLabel(applied.hour.time)}: ${f.wind(applied.hour.windSpeed)}, gusts ${f.wind(applied.hour.gust)} (your limit is ${f.wind(th.windLimit)})` : null;
    let level: Level, title: string, why: string;
    if (flight && !flight.ok && flight.reason?.includes('tumbles under thrust')) { level = 'stop'; title = 'Not ready to launch'; why = 'It tumbles under thrust in this wind'; }
    else if (!flight || !flight.ok) { level = 'none'; title = 'Not checked yet'; why = flight?.reason ?? 'Choose a motor to check this rocket.'; }
    else if (errors.length || wind?.level === 'poor') { level = 'stop'; title = 'Not ready to launch'; why = errors[0]?.title ?? windText ?? ''; }
    else if (problems.length || windText) { level = 'check'; title = 'Check before launching'; why = problems[0]?.title ?? windText ?? ''; }
    else { level = 'go'; title = 'Looks ready to launch'; why = 'No problems found with the design' + (applied ? ' or the forecast wind' : '') + '. Still follow the safety code.'; }
    const more = Math.max(problems.length - 1 + (windText && problems.length ? 1 : 0), 0);
    return { level, title, why, more };
  }, [issues, flight, applied, th, units]);
  const icon = info.level === 'go' ? '●' : info.level === 'check' ? '▲' : info.level === 'stop' ? '■' : '○';
  return (
    <button className={`stat ready ready-${info.level}`} onClick={() => useChecks.getState().openDialog('design')} title="Open the safety checks" aria-label={`${info.title}. ${info.why}`}>
      <div className="stat-label">Ready to launch?</div>
      <div className="stat-value"><span aria-hidden="true">{icon}</span> {info.title}</div>
      <div className="stat-sub">{info.why}{info.more > 0 ? ` (+${info.more} more)` : ''}</div>
    </button>
  );
}
