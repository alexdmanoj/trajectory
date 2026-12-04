import { BODIES, getSite, spinBoost } from '../data/bodies';
import type { McMission } from '../data/missions';

/** Typical speed lost to gravity, drag and steering on the way up, by world, m/s (the real numbers for Earth launchers are 1.3 to 1.8 km/s). */
const LOSSES = { earth: 1500, mars: 450, moon: 200 } as const;

/**
 * Rough speed change a rocket needs for a mission, in m/s: the speed of the target orbit, minus what the spinning ground already gives, plus
 * the usual losses. It is a rule of thumb to steer the design; the flight simulation is what counts.
 */
export function requiredDv(m: McMission, siteId: string, az: number): { dv: number; parts: Array<{ label: string; v: number }> } {
  const b = BODIES[m.body];
  const g = m.goal;
  const site = getSite(siteId);
  const spin = spinBoost(b, site.lat, az);
  const parts: Array<{ label: string; v: number }> = [];
  let speed = 0;
  if (g.kind === 'suborbital') {
    const h = g.raMin ?? 100_000;
    speed = Math.sqrt(2 * b.mu * (1 / b.radius - 1 / (b.radius + h)));
    parts.push({ label: `Climb to ${(h / 1000).toFixed(0)} km`, v: speed });
  } else {
    const rp = b.radius + (g.rpMin ?? 0);
    if (g.kind === 'escape') speed = Math.sqrt((2 * b.mu) / rp + (g.c3Min ?? 0) * 1e6);
    else { const ra = b.radius + (g.raMin ?? g.rpMin ?? 0); const a = (rp + Math.max(ra, rp)) / 2; speed = Math.sqrt(b.mu * (2 / rp - 1 / a)); }
    parts.push({ label: g.kind === 'escape' ? 'Speed to leave with the target C3' : 'Speed of the target orbit', v: speed });
  }
  parts.push({ label: `${b.name === 'the Moon' ? 'The Moon' : b.name}’s spin helps`, v: -spin });
  parts.push({ label: 'Gravity, drag and steering losses', v: LOSSES[m.body] * (g.kind === 'suborbital' ? 0.3 : 1) });
  return { dv: parts.reduce((t, p) => t + p.v, 0), parts };
}

/** What to try after each way a flight can go wrong, in plain words. */
export const FIXES: Record<string, string> = {
  short: 'It ran out of speed. Add fuel to the top stage, or use a more efficient upper-stage engine (the hydrogen ones are best).',
  structure: 'The air pressure broke it. Pick stronger tank walls, make it wider, or turn on autopilot so it throttles down at the strongest wind.',
  overload: 'The payload was crushed by too many g. Use fewer or smaller engines on the last stage, or add fuel so it is heavier at the end.',
  crash: 'It did not push hard enough to keep climbing. Add engines to the first stage.',
  'no-liftoff': 'Add engines until the push is at least 1.2 times the weight.',
  timeout: 'The flight ran too long without reaching the target.',
};
