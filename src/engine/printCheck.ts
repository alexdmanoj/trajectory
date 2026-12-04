import { analyze } from './analysis';
import { simulateFlight } from './flight';
import { makeComponent, type MassObject, type Rocket } from './model';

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

/**
 * Fly the design twice: as drawn, and as the printed parts would be: PLA in the printer's thinnest wall (1.2 mm), plus the weight of everything
 * else in the print (caps, threads, pins, ribs) that the drawing does not have. Only the weight and its balance change: the shape is the same.
 */
export function printCheck(rocket: Rocket, printedSolidG: number): PrintCheck {
  const printed: Rocket = structuredClone(rocket);
  for (const s of printed.stages) for (const c of s.components) {
    (c as { material: string }).material = 'pla';
    delete (c as { density?: number }).density;
    if ('thickness' in c) (c as { thickness: number }).thickness = Math.max((c as { thickness: number }).thickness, MIN_WALL_M);
    for (const k of c.children) if ('material' in k) {
      (k as { material: string }).material = 'pla'; delete (k as { density?: number }).density;
      if ('thickness' in k) (k as { thickness: number }).thickness = Math.max((k as { thickness: number }).thickness, MIN_WALL_M);
    }
  }
  const a0 = analyze(rocket), a1 = analyze(printed);
  const sum = (a: ReturnType<typeof analyze>, only: string[] | null) => a.parts.filter((p) => (only ? only.includes(p.type) : p.type !== 'motor')).reduce((t, p) => t + p.mass, 0) * 1000;
  const modelPla = sum(a1, STRUCTURE), extra = Math.max(printedSolidG - modelPla, 0);
  if (extra > 0) {
    const m = makeComponent('mass') as MassObject;
    Object.assign(m, { name: 'Printed extras', anchor: 'bottom', offset: 0, mass: extra / 1000, length: 0.02, diameter: 0.01 });
    const host = printed.stages[0]?.components.find((c) => c.type === 'tube') ?? printed.stages[0]?.components[0];
    host?.children.push(m);
  }
  const a2 = analyze(printed);
  const hasMotor = rocket.stages.some((s) => s.components.some((c) => c.children.some((k) => k.type === 'motor' && !!k.motorId)));
  const f0 = hasMotor ? simulateFlight(rocket) : null, f1 = hasMotor ? simulateFlight(printed) : null;
  const ok = (f: typeof f0) => (f && f.ok !== false && f.apogee > 0 ? f : null);
  const g0 = ok(f0), g1 = ok(f1);
  return {
    designG: sum(a0, null), printedG: sum(a2, null),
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
