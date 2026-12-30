import type { Component } from './model';

/**
 * The range each part dimension may take. A typo like 1e9 mm, or a drag that runs off the screen, must not be able to ruin a design, so every
 * edit is clamped to these. The limits are generous (a 600 mm body, a 6 m tube, a 50 kg weight): they only stop the absurd.
 */
export interface Range { min: number; max: number; integer?: boolean }

const L = (max: number, min = 0.0005): Range => ({ min, max });
const COUNT = (max: number, min = 1): Range => ({ min, max, integer: true });

const BY_KEY: Record<string, Range> = {
  length: L(6), thickness: L(0.05, 0.00005), diameter: L(0.6, 0.001), baseDiameter: L(0.6, 0.002), outerDiameter: L(0.6, 0.002), innerDiameter: { min: 0, max: 0.6 },
  foreDiameter: { min: 0, max: 0.6 }, aftDiameter: { min: 0, max: 0.6 },
  rootChord: L(1.5, 0.002), tipChord: { min: 0, max: 1.5 }, span: L(1, 0.002), sweep: { min: -0.5, max: 1.5 },
  count: COUNT(12), cluster: COUNT(12), separation: L(2, 0.002), baseHeight: L(0.05), flangeHeight: L(0.05), height: L(0.1), screwHeight: { min: 0, max: 0.1 },
  tabLength: { min: 0, max: 1.5 }, tabHeight: { min: 0, max: 0.3 }, tabShift: { min: 0, max: 1.5 }, filletRadius: { min: 0, max: 0.05 },
  lineLength: { min: 0, max: 10 }, lineCount: { min: 0, max: 64, integer: true }, surfaceDensity: { min: 0.001, max: 2 }, lineDensity: { min: 0.00001, max: 0.5 },
  cgOverride: { min: -1, max: 6 }, cdOverride: { min: 0, max: 5 },
  mass: { min: 0, max: 50 }, massOverride: { min: 0, max: 100 }, loadedMass: { min: 0, max: 100 }, propellantMass: { min: 0, max: 100 },
  motorDiameter: L(0.3, 0.005), motorLength: L(2, 0.01), packedLength: L(1, 0.005), cd: { min: 0.2, max: 2.5 },
  offset: { min: -2, max: 6 }, radialOffset: { min: 0, max: 1 }, separationDelay: { min: 0, max: 60 }, delay: { min: 0, max: 60 }, angle: { min: -360, max: 360 }, cant: { min: -45, max: 45 }, density: { min: 1, max: 25000 }, param: { min: 0, max: 5 },
};

/** Per-part exceptions to the general table. */
const BY_TYPE: Record<string, Record<string, Range>> = {
  nose: { length: L(2), thickness: L(0.05, 0.00005) },
  transition: { length: L(2) },
  lug: { length: L(0.3), outerDiameter: L(0.05, 0.002) },
  railbutton: { outerDiameter: L(0.05, 0.002), innerDiameter: L(0.05, 0.001) },
  parachute: { diameter: L(6, 0.02), stripLength: L(10, 0.05), stripWidth: L(1, 0.005) },
  mass: { length: L(1), diameter: L(0.6, 0.001), canChute: { min: 0, max: 6 }, canCd: { min: 0.2, max: 2.5 }, canPacked: { min: 0, max: 1 }, canHeight: { min: 1, max: 20000 }, landProps: COUNT(8, 4), landProp: L(0.8, 0.03), landPush: { min: 0.1, max: 500 }, landBattery: { min: 0.1, max: 2000 }, landFeet: { min: 0.01, max: 2 }, landHeight: { min: 1, max: 20000 }, bayBattery: { min: 0, max: 20000 }, bayRadioRange: { min: 10, max: 200000 }, bayRcRange: { min: 10, max: 50000 }, bayTab: { min: 0.05, max: 0.5 }, bayThrow: { min: 1, max: 30 }, bayServo: { min: 0.02, max: 1 }, bayWait: { min: 0, max: 600 }, bayCurrent: { min: 0, max: 20000 } },
  ring: { length: L(0.1) },
  fins: { thickness: L(0.03, 0.0001), count: COUNT(12), dihedral: { min: -10, max: 45 }, camber: { min: 0, max: 12 }, tilt: { min: -15, max: 15 }, tiltUp: { min: -15, max: 15 }, circle: { min: 0, max: 1000 }, twist: { min: -10, max: 10 } },
  tubefins: { length: L(1), count: COUNT(12, 2) },
};

/**
 * Experimental "no limits" mode (a Settings switch). The ranges above stop being enforced: only what would break the maths stays
 * (nothing negative or zero where a size must exist, and a very large ceiling instead of the usual one). Results far outside real rockets mean little.
 */
let noLimits = false;
export const setNoLimits = (on: boolean): void => { noLimits = on; };
export const isNoLimits = (): boolean => noLimits;
/** The ceiling in no-limits mode: a million metres or kilograms is far past anything real, yet still safe for the arithmetic. */
export const HUGE = 1e6;
/** How many fins, tubes or lines the drawing can still show in no-limits mode. */
export const COUNT_HUGE = 500;

function relaxed(r: Range): Range {
  if (r.integer) return { min: r.min, max: Math.max(r.max, COUNT_HUGE), integer: true };
  return { min: r.min < 0 ? -HUGE : r.min, max: Math.max(r.max, HUGE) };
}

export const rangeFor = (type: Component['type'] | string, key: string): Range | undefined => {
  const r = BY_TYPE[type]?.[key] ?? BY_KEY[key];
  // a nose cone's shape number is the one thing that stays: its formulas divide by zero past the end of the range
  return r && noLimits && key !== 'param' ? relaxed(r) : r;
};

/** Clamp a value into its range (rounding whole numbers). Returns the value and whether it had to change. */
export function clampValue(type: Component['type'] | string, key: string, v: number): { value: number; clamped: boolean } {
  const r = rangeFor(type, key);
  if (!Number.isFinite(v)) return { value: r ? r.min : 0, clamped: true };
  if (!r) return { value: v, clamped: false };
  let out = Math.min(Math.max(v, r.min), r.max);
  if (r.integer) out = Math.round(out);
  return { value: out, clamped: out !== v };
}

/** Clamp every number in a patch for one part (freeform fin corners included). */
export function clampPatch(type: Component['type'] | string, patch: Record<string, unknown>): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(patch)) {
    if (typeof v === 'number') out[k] = clampValue(type, k, v).value;
    else if (k === 'points' && Array.isArray(v)) out[k] = (v as Array<[number, number]>).map(([x, y]) => (noLimits ? [Math.min(Math.max(x, -HUGE), HUGE), Math.min(Math.max(y, 0.0005), HUGE)] : [Math.min(Math.max(x, -1.5), 1.5), Math.min(Math.max(y, 0.0005), 1)]) as [number, number]);
    else out[k] = v;
  }
  return out;
}
