import { useMemo } from 'react';
import { analyze } from '../../engine/analysis';
import type { SimResult } from '../../engine/sim';
import { useFlight } from '../../store/flight';
import { useSettledRocket } from '../../store/drag';
import { costOf } from './cost';
import { getMission } from './missions';
import { evaluate } from './scoring';
import { useNasa } from './store';

/** The live state of the mission as the design is edited: cost, payload, stability and (once the prediction is in) the flight. */
export function useMissionStatus(flightOverride?: SimResult | null) {
  const rocket = useSettledRocket();
  const predicted = useFlight((s) => s.result);
  const missionId = useNasa((s) => s.missionId);
  const flight = flightOverride === undefined ? predicted : flightOverride;
  return useMemo(() => {
    const mission = getMission(missionId);
    const cost = costOf(rocket);
    const a = analyze(rocket);
    const ev = evaluate(mission, { margin: a.margin, costUsd: cost.total, payloadG: cost.payloadG, flight });
    return { mission, cost, ev, rocket };
  }, [rocket, flight, missionId]);
}
