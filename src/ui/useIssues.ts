import { useSyncExternalStore } from 'react';
import { diagnose, type Issue } from '../engine/doctor';
import { settledRocket, useDrag } from '../store/drag';
import { useDesign } from '../store/design';
import { useFlight } from '../store/flight';
import { useSettings } from '../store/settings';

let cache: { rocket: unknown; flight: unknown; th: unknown; units: unknown; issues: Issue[] } | null = null;

/** The Design Doctor's findings for the current design. Worked out once per change and shared by everything that shows them. */
export function currentIssues(): Issue[] {
  const rocket = settledRocket(), flight = useFlight.getState().result, { thresholds: th, units } = useSettings.getState();
  if (cache && cache.rocket === rocket && cache.flight === flight && cache.th === th && cache.units === units) return cache.issues;
  const issues = diagnose(rocket, flight, th, units);
  cache = { rocket, flight, th, units, issues };
  return issues;
}

function subscribe(cb: () => void) {
  const offs = [useDesign.subscribe(cb), useDrag.subscribe(cb), useFlight.subscribe(cb), useSettings.subscribe(cb)];
  return () => offs.forEach((o) => o());
}

export const useIssues = (): Issue[] => useSyncExternalStore(subscribe, currentIssues, currentIssues);
