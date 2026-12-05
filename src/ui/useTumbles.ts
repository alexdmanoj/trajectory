import { useMemo } from 'react';
import { analyze, willTumble } from '../engine/analysis';
import { useSettledRocket } from '../store/drag';
import { useSettings } from '../store/settings';

/** True when the rocket on screen is so unstable that heights and flight paths for it should be left out. */
export function useTumbles(): boolean {
  const rocket = useSettledRocket();
  const th = useSettings((s) => s.thresholds);
  return useMemo(() => willTumble(analyze(rocket).margin, th), [rocket, th]);
}
