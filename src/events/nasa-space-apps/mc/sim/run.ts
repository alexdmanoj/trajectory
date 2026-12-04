import { BODIES, getSite } from '../data/bodies';
import type { McMission } from '../data/missions';
import { flyAscent, tuneAscent, type Ascent, type FlightResult } from './flight';
import { planRocket, type RocketPlan, type RocketSpec } from './rocket';
import { evaluateSat, payloadMass, type SatDesign, type SatEval } from './satellite';
import { gradeFlight, type Grade } from './score';

export interface Run { plan: RocketPlan; sat: SatEval | null; payload: number; result: FlightResult | null; grade: Grade }

/** Everything that depends on a design before it flies: the mass to carry, the rocket-equation figures, the satellite check and the cost. */
export function prepare(m: McMission, spec: RocketSpec, satDesign: SatDesign | null): { plan: RocketPlan; sat: SatEval | null; payload: number } {
  const sat = m.payload.kind === 'cubesat' && satDesign ? evaluateSat(satDesign, m) : null;
  const payload = payloadMass(m, sat);
  const plan = planRocket(spec, payload, BODIES[m.body], m.gLimit);
  return { plan, sat, payload };
}

export function flySetup(m: McMission, siteId: string, az: number, ascent: Ascent) {
  return { body: BODIES[m.body], site: getSite(siteId), az, goal: m.goal, gLimit: m.gLimit, ascent };
}

export function runMission(m: McMission, spec: RocketSpec, satDesign: SatDesign | null, siteId: string, az: number, ascent: Ascent, tune = false): Run & { ascent: Ascent } {
  const { plan, sat, payload } = prepare(m, spec, satDesign);
  const setup = flySetup(m, siteId, az, ascent);
  let result: FlightResult | null = null, used = ascent;
  if (!(sat && sat.invalid)) {
    if (tune) { const t = tuneAscent(spec, payload, setup); result = t.result; used = t.ascent; }
    else result = flyAscent(spec, payload, setup);
  }
  return { plan, sat, payload, result, grade: gradeFlight(m, result, plan, sat, siteId, az), ascent: used };
}
