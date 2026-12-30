import { analyze } from './analysis';
import { flutterCheck } from './checks';
import { finSpan, setFinSpan } from './geometry';
import { simulateFlight, type FlightOptions } from './flight';
import type { BodyTube, FinSet, MotorMount, NoseCone, Parachute, Rocket } from './model';
import { makeComponent, motorMounts, type MassObject } from './model';
import { applyMotor, MOTORS, type Motor } from './motors';
import type { Kind } from './units';

/**
 * "What if" tools: sweep one design number across a range and see what happens to height and stability, and compare motors
 * in the same rocket. Every point is a full simulation of the design with the one change, nothing is extrapolated.
 */

const kids = (r: Rocket) => r.stages.flatMap((s) => s.components.flatMap((p) => p.children));
const finsOf = (r: Rocket) => kids(r).find((c): c is FinSet => c.type === 'fins' && !c.glide); // a glider's wing and tail need trimming after every change: they are not swept
const noseOf = (r: Rocket) => r.stages[0]!.components.find((c): c is NoseCone => c.type === 'nose');
const tubeOf = (r: Rocket) => r.stages.flatMap((s) => s.components).find((c): c is BodyTube => c.type === 'tube');
const chuteOf = (r: Rocket) => kids(r).find((c): c is Parachute => c.type === 'parachute');
export const mountOf = (r: Rocket) => kids(r).find((c): c is MotorMount => c.type === 'motor') ?? motorMounts(r)[0]?.mount;

export interface SweepParam {
  id: string; label: string; tip: string;
  kind?: Kind; // what the number measures: a length (default) or a mass
  get: (r: Rocket) => number | null; // SI units, or null when the design has no such part
  set: (r: Rocket, v: number) => void;
  range?: (r: Rocket, current: number) => SweepRange; // where to look when the usual half-to-one-and-a-half-times does not fit
}

/** The nose weight: the mass inside the nose cone, which the person can add or take away to balance the rocket. */
const weightOf = (r: Rocket): MassObject | undefined => noseOf(r)?.children.find((c): c is MassObject => c.type === 'mass');

export const SWEEP_PARAMS: SweepParam[] = [
  {
    id: 'ballast', label: 'Nose weight', kind: 'mass',
    tip: 'Weight in the nose cone. More of it moves the balance point forward (more stable) but makes the rocket heavier, so it flies lower. Use it to find the least weight that keeps the rocket stable.',
    get: (r) => (noseOf(r) ? weightOf(r)?.mass ?? 0 : null),
    set: (r, v) => {
      const n = noseOf(r); if (!n) return;
      let w = weightOf(r);
      if (v < 0.0002) { n.children = n.children.filter((c) => c !== w); return; }
      if (!w) { w = makeComponent('mass') as MassObject; Object.assign(w, { name: 'Nose weight', anchor: 'bottom', offset: 0, length: Math.max(n.baseDiameter * 0.6, 0.01), diameter: n.baseDiameter * 0.7 }); n.children.push(w); }
      w.mass = v;
    },
    range: (r, now) => { const rest = analyze(r).mass - now; return { min: 0, max: Math.max(rest * 0.5, 0.01) }; },
  },
  { id: 'fin-span', label: 'Fin span', tip: 'How far the fins stick out from the body. Bigger fins are more stable but add drag and can flutter.', get: (r) => { const f = finsOf(r); return f ? finSpan(f) : null; }, set: (r, v) => { const f = finsOf(r); if (f) setFinSpan(f, v); } },

  { id: 'fin-root', label: 'Fin root chord', tip: 'The length of the fin where it meets the body.', get: (r) => finsOf(r)?.rootChord ?? null, set: (r, v) => { const f = finsOf(r); if (!f) return; if (f.shape === 'freeform' && f.points?.length) { const k = v / f.rootChord; f.points = f.points.map(([x, y]) => [x * k, y] as [number, number]); } f.rootChord = v; f.tipChord = Math.min(f.tipChord, v); } },
  { id: 'fin-thickness', label: 'Fin thickness', tip: 'Thicker fins resist flutter but add drag and weight.', get: (r) => finsOf(r)?.thickness ?? null, set: (r, v) => { const f = finsOf(r); if (f) f.thickness = v; } },
  { id: 'nose-length', label: 'Nose cone length', tip: 'A longer nose cone cuts through the air with less drag and moves the balance point forward.', get: (r) => noseOf(r)?.length ?? null, set: (r, v) => { const n = noseOf(r); if (n) n.length = v; } },
  { id: 'tube-length', label: 'Body length', tip: 'A longer body is heavier but its fins sit further back, which adds stability.', get: (r) => tubeOf(r)?.length ?? null, set: (r, v) => { const t = tubeOf(r); if (t) t.length = v; } },
  { id: 'chute-diameter', label: 'Parachute size', tip: 'A bigger parachute lands slower but drifts further in wind. It does not change how high the rocket flies.', get: (r) => chuteOf(r)?.diameter ?? null, set: (r, v) => { const c = chuteOf(r); if (c) c.diameter = v; } },
];

export const availableParams = (r: Rocket): SweepParam[] => SWEEP_PARAMS.filter((p) => p.get(r) !== null);

export interface SweepPoint {
  value: number; ok: boolean;
  apogee: number; margin: number; maxVelocity: number; landingSpeed: number; /** straight-down part */ descentSpeed: number; drift: number; mass: number;
  flutterMargin: number | null; // smallest margin over all fins, null when there are no fins
}

export interface SweepRange { min: number; max: number }
/** A sensible range to explore: from half to one and a half times the current value, with a floor so thicknesses do not reach zero. */
export function defaultRange(current: number, r?: Rocket, param?: SweepParam): SweepRange {
  if (r && param?.range) return param.range(r, current);
  return { min: current * 0.5, max: current * 1.6 };
}

/** Evaluate one value of one parameter on a copy of the rocket. */
export function evaluatePoint(r: Rocket, param: SweepParam, value: number, opt: FlightOptions): SweepPoint {
  const probe = structuredClone(r);
  param.set(probe, value);
  const a = analyze(probe);
  const flight = simulateFlight(probe, { ...opt, fast: true });
  const fl = flight.ok ? flutterCheck(probe, flight) : [];
  return {
    value, ok: flight.ok, apogee: flight.apogee, margin: a.margin, maxVelocity: flight.maxVelocity, landingSpeed: flight.landingSpeed, descentSpeed: flight.descentSpeed, drift: flight.drift, mass: a.mass,
    flutterMargin: fl.length ? Math.min(...fl.map((f) => f.minMargin)) : null,
  };
}

export function runSweep(r: Rocket, param: SweepParam, range: SweepRange, steps: number, opt: FlightOptions): SweepPoint[] {
  const out: SweepPoint[] = [];
  for (let i = 0; i < steps; i++) out.push(evaluatePoint(r, param, range.min + ((range.max - range.min) * i) / (steps - 1), opt));
  return out;
}

export type SweepGoal = { kind: 'max-apogee' } | { kind: 'target-apogee'; metres: number } | { kind: 'soft-landing'; metresPerSecond: number };

export interface Constraints { minMargin: number; maxMargin: number; minFlutter: number }
export const DEFAULT_CONSTRAINTS: Constraints = { minMargin: 1, maxMargin: 2.5, minFlutter: 1.5 };

/** True when a point keeps the rocket stable, flutter-safe and able to fly. */
export const isAcceptable = (p: SweepPoint, c: Constraints = DEFAULT_CONSTRAINTS): boolean =>
  p.ok && p.margin >= c.minMargin && p.margin <= c.maxMargin && (p.flutterMargin === null || p.flutterMargin >= c.minFlutter);

/** Index of the best acceptable point for the goal, or -1 when none qualifies. */
export function bestPoint(points: SweepPoint[], goal: SweepGoal, c: Constraints = DEFAULT_CONSTRAINTS): number {
  let best = -1, bestScore = Infinity;
  points.forEach((p, i) => {
    if (!isAcceptable(p, c)) return;
    const score = goal.kind === 'max-apogee' ? -p.apogee : goal.kind === 'target-apogee' ? Math.abs(p.apogee - goal.metres) : Math.abs(p.descentSpeed - goal.metresPerSecond);
    if (score < bestScore) { bestScore = score; best = i; }
  });
  return best;
}

// ---------- motors ----------
export interface MotorRow {
  motor: Motor; ok: boolean; reason?: string;
  apogee: number; maxVelocity: number; maxAccel: number; railExitSpeed: number; thrustToWeight: number; margin: number; mass: number;
  coastTime: number; // from burnout to the highest point, the ideal ejection delay
  delayFit: number | null; // the offered delay closest to the ideal, in seconds
  stable: boolean;
}

/** Motors that physically fit the rocket's main body tube. */
export function motorsThatFit(r: Rocket, includeOutOfProduction = false): Motor[] {
  const tube = tubeOf(r);
  if (!tube) return [];
  const inner = tube.outerDiameter - 2 * tube.thickness;
  return MOTORS.filter((m) => m.dia / 1000 <= inner + 1e-6 && m.len / 1000 <= tube.length && (includeOutOfProduction || !m.oop));
}

const delaysOf = (m: Motor): number[] => (m.delays ?? '').split(/[,\s]+/).map(Number).filter((n) => Number.isFinite(n) && n > 0);

export function evaluateMotor(r: Rocket, motor: Motor, opt: FlightOptions, apogeeOnly = true): MotorRow {
  const probe = structuredClone(r);
  const mount = mountOf(probe);
  if (!mount) return { motor, ok: false, reason: 'The design has no motor mount.', apogee: 0, maxVelocity: 0, maxAccel: 0, railExitSpeed: 0, thrustToWeight: 0, margin: 0, mass: 0, coastTime: 0, delayFit: null, stable: false };
  applyMotor(mount, motor);
  const a = analyze(probe);
  const f = simulateFlight(probe, { ...opt, fast: true, apogeeOnly });
  const coast = f.ok ? Math.max(0, f.apogeeTime - f.burnout) : 0;
  const offered = delaysOf(motor);
  const fit = offered.length && f.ok ? offered.reduce((b, d) => (Math.abs(d - coast) < Math.abs(b - coast) ? d : b)) : null;
  return {
    motor, ok: f.ok, reason: f.reason, apogee: f.apogee, maxVelocity: f.maxVelocity, maxAccel: f.maxAccel, railExitSpeed: f.railExitSpeed, thrustToWeight: f.thrustToWeight,
    margin: a.margin, mass: a.mass, coastTime: coast, delayFit: fit, stable: a.margin >= 1 && a.margin <= 2.5,
  };
}

/** Rows sorted by closeness to the target height; unusable motors (too weak, unstable, leaves the rail too slowly) go last. */
export function rankForApogee(rows: MotorRow[], targetMetres: number): MotorRow[] {
  const usable = (m: MotorRow) => m.ok && m.stable && m.railExitSpeed >= 12 && m.thrustToWeight >= 4;
  return [...rows].sort((a, b) => {
    if (usable(a) !== usable(b)) return usable(a) ? -1 : 1;
    return Math.abs(a.apogee - targetMetres) - Math.abs(b.apogee - targetMetres);
  });
}
export const isUsable = (m: MotorRow): boolean => m.ok && m.stable && m.railExitSpeed >= 12 && m.thrustToWeight >= 4;
