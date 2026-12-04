import type { SimResult } from '../../engine/sim';
import type { Mission } from './missions';

export interface Check {
  id: 'apogee' | 'payload' | 'budget' | 'stability' | 'landing';
  label: string;
  /** What the mission asks, in words ("at least 1,200 m"). */
  need: string;
  /** What this design does. */
  have: string;
  /** null while it is not known yet (no flight result). */
  pass: boolean | null;
  /** 0..1: how close this design is to the line (1 once it passes). */
  progress: number;
  /** Points this check earns, and what it could earn. */
  points: number; max: number;
  /** One plain sentence on how to fix it; set only while the check is failing. */
  fix?: string;
}

export interface Inputs {
  margin: number;
  costUsd: number;
  payloadG: number;
  flight: Pick<SimResult, 'ok' | 'apogee' | 'landingSpeed' | 'descentSpeed' | 'deployed'> | null;
}

/** What to do when a requirement fails, in plain words. */
export const FIX: Record<Check['id'], string> = {
  apogee: 'Not high enough. Pick a motor with more total impulse (a later letter, like H to I), or make the rocket lighter.',
  payload: 'Too little payload. Type the grams in the Payload box, or press “Fill”.',
  budget: 'Too expensive. Try a smaller motor, cheaper materials or a smaller parachute. Open “Cost” to see what costs most.',
  stability: 'Too wobbly. Add nose weight or make the fins bigger, so the balance point (CG) sits well ahead of the air-push point (CP).',
  landing: 'Lands too hard. Make the parachute bigger so it comes down slower.',
};

export const SCORE_MAX = { apogee: 300, payload: 150, stability: 150, landing: 150, budget: 150, bonus: 100 } as const;

const m0 = (v: number) => Math.round(v).toLocaleString('en-US');
const clamp01 = (x: number) => Math.min(Math.max(x, 0), 1);

export function evaluate(mission: Mission, i: Inputs): { checks: Check[]; score: number; bonus: number; success: boolean; rank: string; known: boolean } {
  const f = i.flight && i.flight.ok ? i.flight : null;
  const checks: Check[] = [];

  const ap = f ? f.apogee : null;
  const apPass = ap === null ? null : ap >= mission.apogee;
  const apProg = ap === null ? 0 : clamp01(ap / mission.apogee);
  checks.push({ id: 'apogee', label: 'Highest point (apogee)', need: `at least ${m0(mission.apogee)} m`, have: ap === null ? 'not flown yet' : `${m0(ap)} m`, pass: apPass, progress: apProg, points: apPass ? SCORE_MAX.apogee : SCORE_MAX.apogee * apProg ** 2 * 0.9, max: SCORE_MAX.apogee });

  const payPass = i.payloadG >= mission.payloadG - 0.5;
  const payProg = clamp01(i.payloadG / mission.payloadG);
  checks.push({ id: 'payload', label: 'Payload weight', need: `at least ${m0(mission.payloadG)} g`, have: `${m0(i.payloadG)} g`, pass: payPass, progress: payProg, points: payPass ? SCORE_MAX.payload : SCORE_MAX.payload * payProg * 0.8, max: SCORE_MAX.payload });

  const budPass = i.costUsd <= mission.budget + 0.005;
  const over = Math.max(i.costUsd - mission.budget, 0) / mission.budget;
  checks.push({ id: 'budget', label: 'Budget', need: `at most $${m0(mission.budget)}`, have: `$${m0(i.costUsd)}`, pass: budPass, progress: budPass ? 1 : clamp01(1 - over), points: budPass ? SCORE_MAX.budget : SCORE_MAX.budget * clamp01(1 - over * 2), max: SCORE_MAX.budget });

  const stabPass = i.margin >= mission.stability - 1e-6;
  const stabProg = clamp01(i.margin / mission.stability);
  checks.push({ id: 'stability', label: 'Stability', need: `at least ${mission.stability} cal`, have: `${i.margin.toFixed(2)} cal`, pass: stabPass, progress: stabProg, points: stabPass ? SCORE_MAX.stability : SCORE_MAX.stability * Math.max(stabProg, 0) * 0.5, max: SCORE_MAX.stability });

  if (mission.safeLanding === null) {
    checks.push({ id: 'landing', label: 'Landing', need: 'ballistic: not judged', have: f ? `${m0(f.landingSpeed)} m/s on impact` : 'not flown yet', pass: f ? true : null, progress: 1, points: f ? SCORE_MAX.landing : 0, max: SCORE_MAX.landing });
  } else {
    const v = f ? f.landingSpeed : null;
    const lp = v === null ? null : v <= mission.safeLanding;
    const lprog = v === null ? 0 : clamp01(mission.safeLanding / Math.max(v, 1e-6));
    checks.push({ id: 'landing', label: 'Safe landing', need: `no faster than ${mission.safeLanding} m/s`, have: v === null ? 'not flown yet' : `${v.toFixed(1)} m/s`, pass: lp, progress: lp ? 1 : lprog, points: lp ? SCORE_MAX.landing : SCORE_MAX.landing * lprog * lprog * 0.6, max: SCORE_MAX.landing });
  }

  for (const c of checks) if (c.pass === false) c.fix = FIX[c.id];
  const known = f !== null;
  const allPass = checks.every((c) => c.pass === true);
  // a bonus for passing everything with money left over: all of it for a free rocket, none for spending the whole budget
  const bonus = allPass ? SCORE_MAX.bonus * clamp01((mission.budget - i.costUsd) / mission.budget) : 0;
  const score = known ? Math.round(Math.min(checks.reduce((t, c) => t + c.points, 0) + bonus, 1000)) : 0;
  return { checks, score, bonus: Math.round(bonus), success: allPass, rank: rankFor(score, allPass), known };
}

export function rankFor(score: number, success: boolean): string {
  if (success && score >= 900) return 'Flight Director';
  if (success && score >= 800) return 'Senior Flight Engineer';
  if (success) return 'Mission Engineer';
  if (score >= 600) return 'Flight Engineer';
  if (score >= 300) return 'Cadet Engineer';
  return 'Launch Pad Trainee';
}
