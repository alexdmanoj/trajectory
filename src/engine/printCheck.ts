import { analyze } from './analysis';
import { diagnose, type Issue } from './doctor';
import { DEFAULT_FLIGHT, simulateFlight, type FlightOptions } from './flight';
import { isGlider } from './glider';
import type { PrintPlate, Shell } from './stl';
import { readiness, type Level } from './health';
import { makeComponent, motorMounts, type Component, type MassObject, type Rocket } from './model';
import { DEFAULT_THRESHOLDS, type Thresholds } from './thresholds';
import { makeFmt } from './fmt';
import type { UnitSystem } from './units';

/** What the design is expected to do as drawn, and what it is expected to do as printed in PLA. */
export interface PrintCheck {
  /** Weight without the motor: as designed, and as printed (solid PLA, so an upper bound), grams. */
  designG: number; printedG: number;
  /** Stability margin in calibers, as designed and as printed. */
  margin0: number; margin1: number;
  /** Peak height and straight-down landing speed; null when the design has no motor to fly. */
  apogee0: number | null; apogee1: number | null; landing0: number | null; landing1: number | null;
}

const STRUCTURE = ['nose', 'tube', 'fins', 'lug', 'transition'];
const MIN_WALL_M = 0.0012;

/** The kind of weight object that stands for the plastic only the print has: motor mount, screw cap, twist lock, ribs. */
export const PRINTED = 'printed';
const extrasOf = (r: Rocket): MassObject | undefined => r.stages.flatMap((s) => s.components.flatMap((p) => p.children)).find((c): c is MassObject => c.type === 'mass' && c.kind === PRINTED);
/** True once a design carries its printed weights (see asPrinted). */
export const isPrinted = (r: Rocket): boolean => !!extrasOf(r);
const grams = (r: Rocket, only: string[] | null) => analyze(r).parts.filter((p) => (only ? only.includes(p.type) : p.type !== 'motor')).reduce((t, p) => t + p.mass, 0) * 1000;

/**
 * The same rocket with the weights of its print: PLA in the printer's thinnest wall (1.2 mm), plus one weight for everything the print has that the drawing
 * does not (caps, threads, pins, ribs), placed where the print file has it. Only the weight and its balance change: the shape is the same. A part whose weight
 * the person typed in keeps it, and a tube that was weighed already has the extras in it.
 */
export function asPrinted(rocket: Rocket, print: PrintWeight): Rocket {
  const { printed, motorTube, extraG, weighed } = plain(rocket, print.solidG);
  if (extraG > 0 && !weighed) {
    const host = motorTube ?? printed.stages[0]?.components[0], m = makeComponent('mass') as MassObject, length = 0.02;
    const up = host ? Math.min(Math.max(print.fromTail - length / 2, 0), Math.max(host.length - length, 0)) : 0;
    Object.assign(m, { name: 'Printed extras', kind: PRINTED, anchor: 'top', offset: host ? Math.max(host.length - length - up, 0) : 0, mass: extraG / 1000, length, diameter: 0.01, comment: 'The motor mount, screw cap and locking joints that the print kit adds.' });
    host?.children.push(m);
  }
  return printed;
}

/** The design in PLA with walls that print, without the extras, and how much the extras weigh. */
function plain(rocket: Rocket, solidG: number) {
  const printed: Rocket = structuredClone(rocket);
  for (const s of printed.stages) for (const p of s.components) p.children = p.children.filter((c) => !(c.type === 'mass' && c.kind === PRINTED));
  const toPla = (c: Component) => {
    if (c.type === 'strapon') { for (const p of c.components) { toPla(p); p.children.forEach(toPla); } return; } // boosters and pods are printed too
    if (!('material' in c)) return;
    (c as { material: string }).material = 'pla'; delete (c as { density?: number }).density;
    if ('thickness' in c) (c as { thickness: number }).thickness = Math.max((c as { thickness: number }).thickness, MIN_WALL_M);
  };
  for (const s of printed.stages) for (const c of s.components) { toPla(c); c.children.forEach(toPla); }
  const tubes = printed.stages.flatMap((s) => s.components).filter((c) => c.type === 'tube');
  // a body only just wider than its motor is not printed thicker inside: the kit swells it into a collar round the motor instead (that plastic is in the extras)
  for (const t of tubes) for (const k of t.children) if (k.type === 'motor' && t.type === 'tube') t.thickness = Math.max(Math.min(t.thickness, (t.outerDiameter - k.motorDiameter) / 2), 0.0001);
  const motorTube = tubes.find((c) => c.children.some((k) => k.type === 'motor')) ?? tubes[tubes.length - 1];
  return { printed, motorTube, extraG: Math.max(solidG - grams(printed, STRUCTURE), 0), weighed: tubes.some((c) => c.massOverride !== undefined) };
}

/** What a print weighs: all of it if solid (g), and where the plastic that the drawing does not have balances, m up from the tail of the tube with the motor. */
export interface PrintWeight { solidG: number; fromTail: number }

/** Volume (mm3) and balance height above the plate (mm) of a printed piece. */
function solidOf(shells: Shell[]): { v: number; z: number } {
  let v = 0, z = 0, low = Infinity;
  for (const t of shells) for (let i = 0; i < t.length; i += 9) {
    const [ax, ay, az, bx, by, bz, cx, cy, cz] = t.slice(i, i + 9) as [number, number, number, number, number, number, number, number, number];
    const q = (ax * (by * cz - bz * cy) - ay * (bx * cz - bz * cx) + az * (bx * cy - by * cx)) / 6;
    v += q; z += (q * (az + bz + cz)) / 4; low = Math.min(low, az, bz, cz);
  }
  return { v, z: v > 1e-9 ? z / v - low : 0 };
}

/**
 * Weigh a print from its own file. The piece that holds the motor stands on its back end, so its balance height is the distance from the tail: what it weighs beyond
 * the plain wall and fins of the drawing is the motor mount, thread and lock. The cap is at the tail, and what is left (thicker walls, joints,
 * lettering) is in the part of the tube ahead of that piece.
 */
export function printWeight(rocket: Rocket, plate: PrintPlate): PrintWeight {
  const { printed, motorTube, extraG } = plain(rocket, plate.solidMassG);
  const PLA = 1.24e-3; // g per cubic mm
  if (!motorTube || extraG <= 0) return { solidG: plate.solidMassG, fromTail: 0.02 };
  const can = plate.pieces.find((p) => p.name.startsWith(motorTube.name) && p.name.includes('fin can')) ?? plate.pieces.find((p) => p.name.includes('fin can'));
  const cap = plate.pieces.find((p) => p.name.includes('motor cap')), len = motorTube.length * 1000;
  let mass = 0, moment = 0; // of the extras found so far: g, and g times mm up from the tail
  const add = (g: number, at: number) => { mass += g; moment += g * at; };
  if (cap) add(solidOf(cap.shells).v * PLA, 7);
  if (can) {
    const s = solidOf(can.shells), h = Math.min(can.h, len), a = analyze(printed), tube = a.parts.find((p) => p.id === motorTube.id)!, top = tube.cg * 1000 - len / 2;
    add(s.v * PLA, s.z); add((-tube.mass * 1000 * h) / len, h / 2);
    for (const c of motorTube.children) {
      const p = a.parts.find((q) => q.id === c.id), at = p ? top + len - p.cg * 1000 : Infinity;
      if (p && STRUCTURE.includes(c.type) && at < h) add(-p.mass * 1000, at);
    }
  }
  if (extraG > mass) add(extraG - mass, ((can ? Math.min(can.h, len) : 0) + len) / 2);
  return { solidG: plate.solidMassG, fromTail: mass > 0.5 ? Math.min(Math.max(moment / mass, 10), len - 10) / 1000 : len / 2000 };
}

/** Fly the design twice: as drawn, and as the printed parts would be. */
export function printCheck(rocket: Rocket, print: PrintWeight): PrintCheck {
  const printed = asPrinted(rocket, print), a0 = analyze(rocket);
  const a2 = analyze(printed);
  const hasMotor = rocket.stages.some((s) => s.components.some((c) => c.children.some((k) => k.type === 'motor' && !!k.motorId)));
  const f0 = hasMotor ? simulateFlight(rocket) : null, f1 = hasMotor ? simulateFlight(printed) : null;
  const ok = (f: typeof f0) => (f && f.ok !== false && f.apogee > 0 ? f : null);
  const g0 = ok(f0), g1 = ok(f1);
  return {
    designG: grams(rocket, null), printedG: grams(printed, null),
    margin0: a0.margin, margin1: a2.margin,
    apogee0: g0 ? g0.apogee : null, apogee1: g1 ? g1.apogee : null,
    landing0: g0 ? g0.descentSpeed : null, landing1: g1 ? g1.descentSpeed : null,
  };
}

/** One or two plain sentences about what printing in PLA does to the flight, or null when the difference is small. */
export function printCheckNote(c: PrintCheck): string | null {
  const heavier = c.printedG > c.designG * 1.15 + 3, less = c.margin1 < Math.min(c.margin0, 1) - 0.15;
  if (!heavier && !less) return null;
  const h = c.apogee0 !== null && c.apogee1 !== null ? ` It should reach about ${Math.round(c.apogee1)} m instead of ${Math.round(c.apogee0)} m${c.landing1 !== null && c.landing0 !== null ? ` and land at ${c.landing1.toFixed(1)} m/s instead of ${c.landing0.toFixed(1)}` : ''}.` : '';
  const st = c.margin1 < 1 ? ` Its stability drops to ${c.margin1.toFixed(2)} calibers (from ${c.margin0.toFixed(2)})${c.margin1 < 0.5 ? ': that is too low to fly safely, so add nose weight or print the fins and tail lighter' : ''}.` : '';
  return `Printed in PLA this weighs up to ${Math.round(c.printedG)} g without the motor, not the ${Math.round(c.designG)} g of the design.${h}${st}`;
}

/** One rocket's numbers for the side-by-side table: weight ready to fly (kg), stability, and the flight where there is one. */
export interface PrintNumbers { mass: number; margin: number; rail: number | null; apogee: number | null; landing: number | null }
export interface PrintVerdict {
  /** What asPrinted needs to turn the design into its print. */
  weight: PrintWeight;
  drawn: PrintNumbers; printed: PrintNumbers;
  /** The Design Doctor's answer for the printed rocket, and what it found wrong. */
  level: Level; problems: string[];
  /** False when the design already weighs and balances about what its print does. */
  differs: boolean;
}

/** Judge the rocket the printer would make, with the same checks, wind and air as the design on screen. */
export function printVerdict(rocket: Rocket, weight: PrintWeight, opts: FlightOptions = DEFAULT_FLIGHT, th: Thresholds = DEFAULT_THRESHOLDS, units: UnitSystem = 'metric'): PrintVerdict {
  const printed = asPrinted(rocket, weight), f0 = simulateFlight(rocket, opts), f1 = simulateFlight(printed, opts);
  const nums = (r: Rocket, f: typeof f0): PrintNumbers => { const a = analyze(r); return { mass: a.mass, margin: a.margin, rail: f.ok ? f.railExitSpeed : null, apogee: f.ok ? f.apogee : null, landing: f.ok && f.deployed && f.descentSpeed > 0 ? f.descentSpeed : null }; };
  const drawn = nums(rocket, f0), now = nums(printed, f1), issues = diagnose(printed, f1, th, units);
  return {
    weight, drawn, printed: now, level: readiness(issues, f1, null).level,
    problems: issues.filter((i) => i.severity === 'error' || i.severity === 'warn').sort((a, b) => Number(b.severity === 'error') - Number(a.severity === 'error')).map((i) => i.title),
    differs: now.mass > drawn.mass * 1.1 + 0.002 || now.margin < drawn.margin - 0.15,
  };
}

/** Rockets a hobby printer could make: a glider cannot be printed, and nobody prints a body for a motor wider than 29 mm. */
export const printable = (r: Rocket): boolean => { const m = motorMounts(r); return !isGlider(r) && m.length > 0 && m.every((x) => x.mount.motorDiameter <= 0.0295); };

/** A note for the Design Doctor when the design is fine as drawn or not, but its print would not be ready to launch. Null when there is nothing to say. */
export function printIssue(v: PrintVerdict, units: UnitSystem = 'metric'): Issue | null {
  if (!v.differs || v.level === 'go' || v.level === 'none') return null;
  const f = makeFmt(units);
  return {
    id: 'print-heavy', severity: 'info', title: 'A 3D print of this is not ready to launch',
    detail: `The print kit makes every wall at least ${f.small(MIN_WALL_M)} thick in solid plastic and adds a motor mount and locking joints. Printed, this rocket weighs up to ${f.mass(v.printed.mass)} ready to fly, not ${f.mass(v.drawn.mass)}. ${v.problems.slice(0, 3).map((p) => `${p}.`).join(' ')} If you are going to print it, switch to the printed weights, then fix what the checks find.`,
    fixes: [{ label: 'Switch to the printed weights', apply: (d) => { Object.assign(d, asPrinted(d, v.weight)); } }],
  };
}
