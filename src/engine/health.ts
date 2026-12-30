/**
 * The Design Doctor's full report: every check it makes, passed or not, with the measured value and the target, plus what a fix would change
 * and a way to apply all the one-click fixes together. `doctor.ts` stays the source of the findings; this only arranges and measures them.
 */
import { analyze, willTumble } from './analysis';
import { flutterCheck } from './checks';
import { diagnose, type Issue } from './doctor';
import { makeFmt } from './fmt';
import { glideOf, wingOf } from './glider';
import { landerOf } from './lander';
import { liftOf } from './liftLimits';
import type { MotorMount, Parachute, Rocket } from './model';
import { motorMounts } from './model';
import type { SimResult } from './sim';
import { DEFAULT_THRESHOLDS, type Thresholds } from './thresholds';
import type { UnitSystem } from './units';

export type CheckId = 'motor' | 'stability' | 'rail' | 'twr' | 'flutter' | 'recovery' | 'timing' | 'field' | 'glide' | 'lift' | 'print' | 'other';
export type Status = 'fail' | 'warn' | 'note' | 'pass' | 'wait';
/** A scale from `min` to `max` with the wanted band marked, and where this design sits on it. In the check's own unit. */
export interface Meter { value: number; min: number; max: number; good: [number, number] }
export interface Check { id: CheckId; label: string; status: Status; value: string; target?: string; meter?: Meter; issues: Issue[]; partId?: string; why?: string }

/** Which check a finding belongs under. A finding that matches nothing goes under "other", so none is ever hidden. */
const GROUPS: Array<[CheckId, RegExp]> = [
  ['motor', /^(no-motor|motor-fit|overpowered|weak|never-lights|single-|uncertified)/],
  ['stability', /^(unstable|overstable|no-fins|tumble|stage-stability|stage-overstable|stage-nofins|order)/],
  ['rail', /^(rail|airstart)/],
  ['twr', /^twr/],
  ['lift', /^too-heavy/],
  ['print', /^print-/],
  ['flutter', /^flutter/],
  ['glide', /^glide-(?!land)/],
  ['recovery', /^(glide-land|no-chute|chute-|no-deploy|land-|bay-(power|chute))/],
  ['timing', /^delay/],
  ['field', /^(drift|drop)/],
];
export const checkOf = (issueId: string): CheckId => GROUPS.find(([, re]) => re.test(issueId))?.[0] ?? 'other';

const RANK: Record<Status, number> = { fail: 0, warn: 1, note: 2, wait: 3, pass: 4 };
const fromSeverity = { error: 'fail', warn: 'warn', info: 'note', ok: 'pass' } as const;

/** A speed to one decimal at most: more would claim a precision the estimate does not have. */
export const roughSpeed = (units: UnitSystem, v: number) => makeFmt(units).speed(v).replace(/^-?\d+(\.\d+)?/, (n) => String(Number(Number(n).toFixed(1))));

const parts = (r: Rocket) => r.stages.flatMap((s) => s.components.flatMap((p) => p.children));

function opensWhen(c: Parachute, mount: MotorMount | undefined, units: UnitSystem): string {
  const f = makeFmt(units), d = c.deploy;
  if (d.event === 'apogee') return 'At the highest point';
  if (d.event === 'altitude') return `At ${f.dist(d.value)} on the way down`;
  if (d.event === 'delay') return `${d.value} s after the highest point`;
  if (d.event === 'timer') return `${d.value} s after liftoff`;
  if (d.event === 'separation') return 'When the stage lets go';
  return mount?.delay !== undefined ? `Motor charge, ${mount.delay} s delay` : 'Motor ejection charge';
}

/** `print`: the weight ready to fly of the same rocket as a 3D print (kg), when that has been worked out. */
export function healthChecks(r: Rocket, flight: SimResult | null, th: Thresholds, units: UnitSystem, issues: Issue[] = diagnose(r, flight, th, units), print: number | null = null): Check[] {
  const f = makeFmt(units);
  const a = analyze(r);
  const ok = flight?.ok ? flight : null;
  const chute = parts(r).find((c): c is Parachute => c.type === 'parachute');
  const mounts = motorMounts(r);
  const mount = mounts.find((m) => m.mount.motorId)?.mount;
  const fins = parts(r).find((c) => c.type === 'fins');
  const mine = (id: CheckId) => issues.filter((i) => i.severity !== 'ok' && checkOf(i.id) === id);

  const make = (id: CheckId, label: string, value: string | null, extra: Partial<Check> = {}): Check => {
    const found = mine(id);
    const worst = found.map((i) => fromSeverity[i.severity]).sort((x, y) => RANK[x] - RANK[y])[0];
    return { id, label, value: value ?? '—', status: worst ?? (value === null ? 'wait' : 'pass'), issues: found, partId: found.find((i) => i.partId)?.partId, ...extra };
  };

  const out: Check[] = [];
  out.push(make('motor', 'Motor', mount ? mount.designation : 'None chosen', { partId: (mount ?? mounts[0]?.mount)?.id }));
  const lift = liftOf(r), scale = units === 'imperial' ? 35.274 : 1000; // the meter counts in ounces or grams
  if (lift) out.push(make('lift', 'Takeoff weight', f.mass(a.mass), {
    target: `${f.mass(lift.limit)} or less for ${lift.count > 1 ? `these ${lift.count} motors` : `the ${lift.name}`}`, partId: lift.mountId,
    meter: { value: a.mass * scale, min: 0, max: lift.limit * scale * 1.6, good: [0, lift.limit * scale] },
  }));
  const wing = landerOf(r) ? null : wingOf(r), top = Math.max(4, th.maxMargin * 1.6);
  out.push(make('stability', wing ? 'Stability on the way up' : 'Stability', `${a.margin.toFixed(2)} cal`, {
    target: wing ? `${th.minMargin} cal or more` : `${th.minMargin} to ${th.maxMargin} cal`, partId: fins?.id,
    meter: { value: a.margin, min: 0, max: top, good: [th.minMargin, wing ? top : th.maxMargin] },
  }));
  out.push(make('rail', 'Speed off the rail', ok ? roughSpeed(units, ok.railExitSpeed) : null, {
    target: `${roughSpeed(units, th.railMin)} or more`,
    meter: ok ? { value: ok.railExitSpeed, min: 0, max: th.railMin * 2, good: [th.railMin, th.railMin * 2] } : undefined,
  }));
  out.push(make('twr', 'Thrust-to-weight', ok ? `${ok.thrustToWeight.toFixed(1)} : 1` : null, {
    target: `${th.twrMin} : 1 or more`,
    meter: ok ? { value: ok.thrustToWeight, min: 0, max: th.twrMin * 3, good: [th.twrMin, th.twrMin * 3] } : undefined,
  }));
  if (fins) {
    const worst = ok ? flutterCheck(r, ok).sort((x, y) => x.minMargin - y.minMargin)[0] : undefined;
    const m = worst?.minMargin;
    out.push(make('flutter', wing ? 'Wing and fin flutter margin' : 'Fin flutter margin', m === undefined || !Number.isFinite(m) ? null : m > 10 ? 'over 10×' : `${m.toFixed(1)}×`, {
      target: `${th.minFlutter}× or more`, partId: worst?.finId ?? fins.id,
      meter: m !== undefined && Number.isFinite(m) ? { value: m, min: 0, max: th.minFlutter * 3, good: [th.minFlutter, th.minFlutter * 3] } : undefined,
    }));
  }
  const kit = landerOf(r)?.kit, land = ok?.landing;
  const fall = ok && ok.deployed && ok.descentSpeed > 0 ? ok.descentSpeed : null;
  if (kit) {
    const word = land ? { landed: 'Lands upright', hard: 'Hits hard', tipped: 'Tips over', crashed: 'Crashes', parachute: 'Saved by its parachute' }[land.outcome] : null;
    out.push(make('recovery', 'Propeller landing', word === null ? null : `${word}, ${roughSpeed(units, land!.down)}`, { target: `Upright, at ${roughSpeed(units, 1.5)} or less`, partId: kit.id }));
  } else if (wing) {
    const g = glideOf(r), s = ok?.glide;
    out.push(make('glide', 'Glide', !g ? null : g.state !== 'good' ? { stalls: 'Stalls', dives: 'Dives', unstable: 'Balances too far back' }[g.state] : `${g.ratio.toFixed(1)} : 1, sinks at ${roughSpeed(units, g.sink)}`, {
      partId: wing.id, target: 'Balanced 5 to 15% of the chord ahead of neutral',
      meter: g && g.state !== 'unstable' ? { value: g.margin * 100, min: 0, max: 30, good: [5, 15] } : undefined,
    }));
    out.push(make('recovery', 'Landing', ok ? (s ? `${{ landed: 'On its belly', hard: 'Hits hard', crashed: 'Crashes' }[s.outcome]}, ${roughSpeed(units, ok.descentSpeed)} down` : 'Not in a glide') : null, { target: `Gliding, at ${roughSpeed(units, 2.5)} down or less`, partId: wing.id }));
  } else out.push(make('recovery', 'Landing speed', !chute ? 'No parachute' : fall !== null ? roughSpeed(units, fall) : null, {
    target: `${roughSpeed(units, th.landingWarn)} or less`, partId: chute?.id,
    meter: chute && fall !== null ? { value: fall, min: 0, max: th.landingDanger * 1.6, good: [0, th.landingWarn] } : undefined,
  }));
  if (chute && !kit) out.push(make('timing', 'Parachute opens', opensWhen(chute, mount, units), { partId: chute.id }));
  const tumbles = willTumble(a.margin, th);
  out.push(make('field', 'Distance from the pad', ok && ok.flightTime > 0 && !tumbles ? f.dist(ok.drift) : null,
    { partId: chute?.id, ...(ok && tumbles ? { status: 'note' as const, why: 'This rocket would tumble, so where it lands can’t be predicted.' } : {}) }));
  if (print !== null) out.push(make('print', 'If you 3D print it', f.mass(print), { why: mine('print').length ? undefined : 'Printed in PLA it weighs this much ready to fly, and it still passes the checks.' }));
  const other = mine('other');
  if (other.length) out.push(make('other', 'Other', `${other.length} to look at`));
  // a finding about a rocket that cannot fly yet must still show, whatever the flight says
  return out;
}

/** Problems first (worst at the top), then notes, then what has not been checked yet and what passed, each in the order they were made. */
export const sortChecks = (checks: Check[]): Check[] => checks.map((c, i) => [c, i] as const).sort(([a, i], [b, j]) => RANK[a.status] - RANK[b.status] || i - j).map(([c]) => c);

export type Level = 'go' | 'check' | 'stop' | 'none';
export interface Readiness { level: Level; title: string; why: string; more: number }

/** One answer to "is it safe to launch?". `wind` is a warning about the forecast wind, if one applies. */
export function readiness(issues: Issue[], flight: SimResult | null, wind: { poor: boolean; text: string } | null, hasForecast = false): Readiness {
  const problems = issues.filter((i) => i.severity === 'error' || i.severity === 'warn');
  const errors = problems.filter((i) => i.severity === 'error');
  const more = Math.max(problems.length - 1 + (wind && problems.length ? 1 : 0), 0);
  if (flight && !flight.ok && flight.reason?.includes('tumbles under thrust')) return { level: 'stop', title: 'Not ready to launch', why: 'It tumbles under thrust in this wind', more };
  if (!flight || !flight.ok) return { level: 'none', title: 'Not checked yet', why: flight?.reason ?? 'Choose a motor to check this rocket.', more };
  if (errors.length || wind?.poor) return { level: 'stop', title: 'Not ready to launch', why: errors[0]?.title ?? wind?.text ?? '', more };
  if (problems.length || wind) return { level: 'check', title: 'Check before launching', why: problems[0]?.title ?? wind?.text ?? '', more };
  return { level: 'go', title: 'Looks ready to launch', why: `No problems found with the design${hasForecast ? ' or the forecast wind' : ''}. Still follow the safety code.`, more };
}

// ---- what a fix would change ----

export interface Numbers { margin: number; mass: number; apogee: number | null; rail: number | null; landing: number | null; flutter: number | null }

export function numbersOf(r: Rocket, flight: SimResult, th: Thresholds = DEFAULT_THRESHOLDS): Numbers {
  const a = analyze(r);
  const ok = flight.ok ? flight : null;
  const flutter = ok ? Math.min(...flutterCheck(r, ok).map((x) => x.minMargin)) : NaN;
  return {
    margin: a.margin, mass: a.mass,
    apogee: ok && !willTumble(a.margin, th) ? ok.apogee : null,
    rail: ok ? ok.railExitSpeed : null,
    landing: ok && (ok.deployed || ok.landing) && ok.descentSpeed > 0 ? ok.descentSpeed : null,
    flutter: Number.isFinite(flutter) ? flutter : null,
  };
}

/** Stability, height and weight: the numbers that tell one stability choice from another, ready to set side by side. */
export function compareCells(n: Numbers, units: UnitSystem): [string, string, string] {
  const f = makeFmt(units);
  return [`${n.margin.toFixed(2)} cal`, n.apogee === null ? '—' : f.dist(n.apogee), f.mass(n.mass)];
}

/** Limits a choice would newly cross, in words, so that fixing one thing does not quietly break another. */
export function sideEffects(before: Numbers, after: Numbers, th: Thresholds, units: UnitSystem): string[] {
  const out: string[] = [];
  const flutters = (n: Numbers) => n.flutter !== null && n.flutter < th.minFlutter;
  const hard = (n: Numbers) => n.landing !== null && n.landing > th.landingWarn;
  if (flutters(after) && !flutters(before)) out.push(`Fins could flutter: their margin drops to ${after.flutter!.toFixed(1)}×, below ${th.minFlutter}×.`);
  if (hard(after) && !hard(before)) out.push(`Lands harder: ${roughSpeed(units, after.landing!)}.`);
  return out;
}

export interface Change { label: string; from: string; to: string }

/** The numbers that read differently after the change, formatted. Nothing is listed that would show the same text twice. */
export function changes(before: Numbers, after: Numbers, units: UnitSystem): Change[] {
  const f = makeFmt(units);
  const times = (v: number) => (v > 10 ? 'over 10×' : `${v.toFixed(1)}×`);
  const rows: Array<[string, number | null, number | null, (v: number) => string]> = [
    ['Stability', before.margin, after.margin, (v) => `${v.toFixed(2)} cal`],
    ['Height', before.apogee, after.apogee, f.dist],
    ['Weight', before.mass, after.mass, f.mass],
    ['Off the rail', before.rail, after.rail, (v) => roughSpeed(units, v)],
    ['Landing', before.landing, after.landing, (v) => roughSpeed(units, v)],
    ['Fin flutter', before.flutter, after.flutter, times],
  ];
  return rows.flatMap(([label, a, b, fmt]) => {
    const from = a === null ? '—' : fmt(a), to = b === null ? '—' : fmt(b);
    return from === to ? [] : [{ label, from, to }];
  });
}

// ---- fix everything that has a one-click fix ----

export interface FixRun { rocket: Rocket; applied: string[]; remaining: Issue[] }

const score = (issues: Issue[]) => issues.reduce((s, i) => s + (i.severity === 'error' ? 10 : i.severity === 'warn' ? 1 : 0), 0);

/**
 * Apply one-click fixes one at a time, checking the design again after each (a fix often changes another number), until there are none left
 * to apply. Notes are left alone: they are choices, not problems. If the result is not better than the start, nothing is changed.
 */
export function fixAll(r: Rocket, simulate: (r: Rocket) => SimResult, th: Thresholds, units: UnitSystem, maxSteps = 8): FixRun {
  let current = structuredClone(r);
  let found = diagnose(current, simulate(current), th, units);
  const before = found;
  const applied: string[] = [];
  const tried = new Map<string, number>();
  for (let step = 0; step < maxSteps; step++) {
    const next = found.find((i) => (i.severity === 'error' || i.severity === 'warn') && i.fixes?.some((x) => x.apply) && (tried.get(i.id) ?? 0) < 2);
    if (!next) break;
    const fix = next.fixes!.find((x) => x.apply)!;
    tried.set(next.id, (tried.get(next.id) ?? 0) + 1);
    fix.apply!(current);
    applied.push(fix.label);
    found = diagnose(current, simulate(current), th, units);
  }
  if (!applied.length || score(found) >= score(before)) return { rocket: r, applied: [], remaining: before.filter((i) => i.severity === 'error' || i.severity === 'warn') };
  return { rocket: current, applied, remaining: found.filter((i) => i.severity === 'error' || i.severity === 'warn') };
}
