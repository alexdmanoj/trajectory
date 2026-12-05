/**
 * A what-if motor described by its casing size, weights and performance, for flying it in the simulator.
 * It says nothing about how a motor is made or whether one would hold together.
 */
import { impulseClass } from './io/eng';
import type { Motor } from './motors';

const G0 = 9.80665;
/** No solid motor does better than this (the 718 catalog motors are almost all under 242 s). */
export const MAX_ISP_S = 250;
/** Grams of propellant per cm³ of casing: solid propellant itself is about this dense, so a casing can't hold more. */
export const MAX_FILL = 1.8;

/** How thrust changes over the burn: [fraction of the burn time, thrust relative to the rest]. Only the shape matters. */
export const SHAPES = {
  steady: { label: 'Steady', points: [[0, 0], [0.05, 1], [0.9, 1], [1, 0]] },
  early: { label: 'Strong start', points: [[0, 0], [0.05, 1.5], [0.25, 1.15], [0.9, 0.75], [1, 0]] },
  building: { label: 'Builds up', points: [[0, 0], [0.05, 0.7], [0.88, 1.3], [1, 0]] },
} as const;
export type Shape = keyof typeof SHAPES;

export interface MotorSpec {
  name: string;
  /** Casing outside diameter and length, mm. */
  diaMm: number; lenMm: number;
  /** The whole motor ready to fly, and the part of it that burns away, g. */
  loadedG: number; propG: number;
  /** Average thrust over the burn, N, and how long it burns, s. */
  thrustN: number; burnS: number;
  /** Seconds from burnout to the ejection charge. */
  delayS: number;
  shape: Shape;
}

export const DEFAULT_SPEC: MotorSpec = { name: 'My motor', diaMm: 29, lenMm: 120, loadedG: 110, propG: 50, thrustN: 60, burnS: 1.5, delayS: 6, shape: 'steady' };

/** A starting description taken from a motor the rocket already has, so the form begins with something that fits. */
export function specFrom(m: Motor | undefined): MotorSpec {
  const burn = m?.curve[m.curve.length - 1]?.[0] ?? 0;
  if (!m || !(burn > 0)) return DEFAULT_SPEC;
  const to = (v: number, places: number) => Number(v.toFixed(places));
  const delay = m.delays.split(/[^0-9.]+/).map(Number).find((d) => d > 0);
  const spec: MotorSpec = { ...DEFAULT_SPEC, diaMm: m.dia, lenMm: m.len, loadedG: to(m.totG, 1), propG: to(m.propG, 1), thrustN: to(m.impNs / burn, 1), burnS: to(burn, 2), delayS: delay ?? DEFAULT_SPEC.delayS };
  return checkSpec(spec).problems.length ? DEFAULT_SPEC : spec;
}

export interface Derived { impulse: number; cls: string; isp: number; maxFillG: number; problems: string[] }

/** The numbers that follow from a description, and everything wrong with it. An empty `problems` means it can be flown. */
export function checkSpec(s: MotorSpec): Derived {
  const impulse = s.thrustN * s.burnS;
  const isp = s.propG > 0 ? impulse / ((s.propG / 1000) * G0) : 0;
  const maxFillG = MAX_FILL * Math.PI * (s.diaMm / 20) ** 2 * (s.lenMm / 10);
  const problems: string[] = [];
  const positive = [s.diaMm, s.lenMm, s.loadedG, s.propG, s.thrustN, s.burnS].every((v) => Number.isFinite(v) && v > 0);
  if (!positive) problems.push('Every size, weight, thrust and time has to be more than zero.');
  else {
    if (s.loadedG <= s.propG) problems.push('The loaded motor has to weigh more than its propellant, because the casing weighs something too.');
    if (s.propG > maxFillG) problems.push(`${round(s.propG)} g of propellant can’t fit in a ${round(s.diaMm)} × ${round(s.lenMm)} mm casing. At most about ${round(maxFillG)} g fits.`);
    if (isp > MAX_ISP_S) problems.push(`That is more push than this much propellant can give (${round(isp)} s specific impulse; real solid motors stay under about ${MAX_ISP_S} s). Lower the thrust or burn time, or check the propellant weight.`);
  }
  return { impulse: positive ? impulse : 0, cls: positive ? impulseClass(impulse) : '—', isp: positive ? isp : 0, maxFillG, problems };
}

const round = (v: number): string => (v >= 100 ? v.toFixed(0) : String(Number(v.toFixed(1))));
const hash = (s: string): string => { let h = 5381; for (let i = 0; i < s.length; i++) h = ((h << 5) + h + s.charCodeAt(i)) >>> 0; return h.toString(16).padStart(8, '0'); };

/** The thrust curve [s, N]: the chosen shape, scaled so the area under it is exactly average thrust × burn time. */
export function curveFor(s: Pick<MotorSpec, 'thrustN' | 'burnS' | 'shape'>): Array<[number, number]> {
  const shape = SHAPES[s.shape].points;
  let area = 0;
  for (let i = 1; i < shape.length; i++) area += ((shape[i]![1] + shape[i - 1]![1]) / 2) * (shape[i]![0] - shape[i - 1]![0]);
  const k = s.thrustN / area;
  return shape.map(([t, f]) => [t * s.burnS, f * k] as [number, number]);
}

/** Motors made here (rather than read from a maker's file) are marked by their id. */
export const isBuiltMotor = (m: Pick<Motor, 'id'>): boolean => m.id.startsWith('built-');

export function buildMotor(spec: MotorSpec): Motor | null {
  const d = checkSpec(spec);
  if (d.problems.length) return null;
  const s = { ...spec, name: spec.name.trim().slice(0, 24) || DEFAULT_SPEC.name };
  const curve = curveFor(s);
  return {
    id: `built-${hash(JSON.stringify([s.name, s.diaMm, s.lenMm, s.loadedG, s.propG, s.thrustN, s.burnS, s.delayS, s.shape]))}`,
    maker: 'Custom', name: s.name, cls: d.cls, dia: s.diaMm, len: s.lenMm, type: 'what-if',
    avgN: s.thrustN, maxN: Math.max(...curve.map((p) => p[1])), impNs: d.impulse, burn: s.burnS,
    totG: s.loadedG, propG: s.propG, delays: s.delayS > 0 ? String(s.delayS) : '', prop: '', cert: 'Not certified', oop: false, curve,
  };
}
