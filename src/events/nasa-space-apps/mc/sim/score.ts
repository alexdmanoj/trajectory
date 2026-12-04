import { getSite, inclinationFor, azAllowed } from '../data/bodies';
import type { McMission } from '../data/missions';
import type { FlightResult } from './flight';
import type { RocketPlan } from './rocket';
import type { SatEval } from './satellite';

export interface Check { id: 'orbit' | 'tilt' | 'budget' | 'stretch' | 'safe'; label: string; need: string; have: string; pass: boolean | null }
export interface Grade {
  checks: Check[];
  success: boolean;
  stars: 0 | 1 | 2 | 3;
  score: number;
  /** Total spent: launch plus satellite, $M. */
  spend: number;
  parts: { orbit: number; budget: number; saving: number; performance: number; stretch: number };
  rank: string;
  stretchMet: boolean;
}

export const incOf = (m: McMission, siteId: string, az: number) => inclinationFor(getSite(siteId).lat, az);

const m1 = (v: number) => `$${v >= 10 ? v.toFixed(0) : v.toFixed(1)}M`;

export function gradeFlight(m: McMission, f: FlightResult | null, plan: RocketPlan, sat: SatEval | null, siteId: string, az: number): Grade {
  const spend = plan.cost + (sat ? sat.cost : 0);
  const checks: Check[] = [];
  const site = getSite(siteId);
  const inc = incOf(m, siteId, az);
  const incOk = !m.incl || Math.abs(inc - m.incl.deg) <= m.incl.tol;
  const flown = f !== null;
  const reached = !!f && f.success;
  checks.push({ id: 'orbit', label: m.goal.kind === 'suborbital' ? 'Reach the height' : m.goal.kind === 'escape' ? 'Reach escape energy (C3)' : 'Reach the target orbit', need: goalText(m), have: !flown ? 'not flown yet' : f!.success ? f!.reason : f!.outcome === 'short' ? 'short of the target' : f!.outcome.replace('-', ' '), pass: !flown ? null : reached });
  if (m.incl) checks.push({ id: 'tilt', label: 'Orbit tilt (inclination)', need: `${m.incl.deg}° ± ${m.incl.tol}°`, have: `${inc.toFixed(1)}° (heading ${((az % 360) + 360) % 360 | 0}°)`, pass: incOk && azAllowed(site, az) });
  checks.push({ id: 'budget', label: 'Budget', need: `at most ${m1(m.budget)}`, have: m1(spend), pass: spend <= m.budget + 1e-9 });
  if (sat) checks.push({ id: 'safe', label: 'Satellite can fly', need: 'fits and works', have: sat.invalid ? 'not flightworthy' : `science ${(sat.science * 100).toFixed(0)}%`, pass: !sat.invalid });
  const tiltOk = (!m.incl || (incOk && azAllowed(site, az)));
  const satOk = !sat || !sat.invalid;
  const success = reached && tiltOk && satOk;
  let stretchMet = false;
  const s = m.stretch;
  if (success && f) {
    if (s.kind === 'cost') stretchMet = spend <= s.value;
    else if (s.kind === 'margin') stretchMet = f.leftoverDv >= s.value;
    else if (s.kind === 'science') stretchMet = !!sat && sat.science >= s.value;
    else if (s.kind === 'apogee') stretchMet = !!f.orbit && f.orbit.ra >= s.value;
  }
  checks.push({ id: 'stretch', label: 'Stretch goal', need: s.text, have: success && f ? (stretchMet ? 'achieved' : 'not yet') : '—', pass: success ? stretchMet : null });
  const budgetOk = spend <= m.budget + 1e-9;
  const parts = { orbit: 0, budget: 0, saving: 0, performance: 0, stretch: 0 };
  if (success) {
    parts.orbit = 400;
    if (budgetOk) { parts.budget = 150; parts.saving = Math.round(100 * Math.min(Math.max(1 - spend / m.budget, 0), 0.6) / 0.6); }
    parts.performance = Math.round(200 * (sat ? sat.science : Math.min((f?.leftoverDv ?? 0) / (s.kind === 'margin' ? s.value : 300), 1)));
    if (stretchMet) parts.stretch = 150;
  } else if (f) {
    // partial credit for getting part of the way: how much of the target energy the rocket reached
    parts.orbit = Math.round(150 * progressOf(m, f));
  }
  const score = Math.min(parts.orbit + parts.budget + parts.saving + parts.performance + parts.stretch, 1000);
  const stars = (success ? 1 + (budgetOk ? 1 : 0) + (budgetOk && stretchMet ? 1 : 0) : 0) as 0 | 1 | 2 | 3;
  return { checks, success, stars, score, spend, parts, rank: rankFor(score, success, stars), stretchMet };
}

export const progressOf = (m: McMission, f: FlightResult): number => {
  if (!f.orbit) return 0;
  const o = f.orbit;
  if (m.goal.kind === 'suborbital') return Math.min(Math.max(o.ra / (m.goal.raMin ?? 1), 0), 1);
  if (m.goal.kind === 'escape') return Math.min(Math.max((o.c3 + 60) / ((m.goal.c3Min ?? 8) + 60), 0), 1);
  return Math.min(Math.max((Math.min(o.ra, 1e8) + Math.max(o.rp, 0) * 2) / ((m.goal.raMin ?? 1) + (m.goal.rpMin ?? 0) * 2), 0), 1);
};

export function goalText(m: McMission): string {
  const g = m.goal; const km = (v: number) => `${(v / 1000).toLocaleString('en-US', { maximumFractionDigits: 0 })} km`;
  if (g.kind === 'suborbital') return `an apogee of at least ${km(g.raMin ?? 0)}`;
  if (g.kind === 'escape') return `C3 of at least ${g.c3Min} km²/s², low point above ${km(g.rpMin ?? 0)}`;
  return `an orbit with its low point above ${km(g.rpMin ?? 0)} and high point above ${km(g.raMin ?? 0)}`;
}

export function rankFor(score: number, success: boolean, stars: number): string {
  if (!success) return score >= 100 ? 'Cadet' : 'Launch pad trainee';
  if (stars === 3 && score >= 900) return 'Flight Director';
  if (stars === 3) return 'Senior Flight Engineer';
  if (stars === 2) return 'Mission Engineer';
  return 'Flight Engineer';
}

/** Career title from the total number of stars earned. */
export function careerTitle(stars: number): string {
  if (stars >= 33) return 'Chief Engineer';
  if (stars >= 24) return 'Flight Director';
  if (stars >= 15) return 'Senior Flight Engineer';
  if (stars >= 8) return 'Mission Engineer';
  if (stars >= 3) return 'Flight Engineer';
  return 'Cadet';
}
