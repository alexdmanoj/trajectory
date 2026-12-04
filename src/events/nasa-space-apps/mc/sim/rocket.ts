import { airDensity, BODIES, type Body } from '../data/bodies';
import { getEngine, PROP_DENSITY, PROP_PRICE, STRUCTURE_FRACTION, type Engine } from '../data/engines';

export const G0 = 9.80665;

/** One stage in a stack: an engine type, how many, and how much propellant its tanks hold (solid motors carry their own fixed load). */
export interface StageSpec { engineId: string; count: number; propellantKg: number }
/** Strap-on boosters burning alongside the first stage from liftoff, and dropped when empty. */
export interface BoosterSpec { engineId: string; boosters: number; enginesEach: number; propellantKg: number }
export type Grade = 'light' | 'standard' | 'heavy';
export interface RocketSpec { name?: string; diameter: number; grade: Grade; boosters: BoosterSpec | null; stages: StageSpec[] }

/** Tank wall: lighter ones save weight but can break at Max-Q (the moment of greatest air pressure on the rocket). */
export const GRADES: Record<Grade, { label: string; mass: number; qLimit: number; blurb: string }> = {
  light: { label: 'Light', mass: 0.82, qLimit: 36_000, blurb: 'Thin walls: 18% less structure, but it breaks at lower air pressure.' },
  standard: { label: 'Standard', mass: 1, qLimit: 45_000, blurb: 'Typical launch-vehicle tank walls.' },
  heavy: { label: 'Heavy', mass: 1.3, qLimit: 60_000, blurb: 'Thick walls: 30% more structure, and it shrugs off Max-Q.' },
};

/** A burning unit: the engines of a stage or the whole set of boosters, as the simulator uses it. */
export interface Group {
  label: string; engine: Engine; n: number;
  prop: number; dry: number;
  thrustSL: number; thrustVac: number; mdot: number;
  liquid: boolean; minThr: number;
  boosters: boolean;
}

export function makeGroup(label: string, engineId: string, n: number, propEach: number, units: number): Group {
  const e = getEngine(engineId);
  const sf = STRUCTURE_FRACTION[e.propellant];
  if (e.solid) {
    const total = n; // motors
    return { label, engine: e, n: total, prop: total * e.solid.prop, dry: total * e.solid.dry, thrustSL: total * e.thrustSL, thrustVac: total * e.thrustVac, mdot: (total * e.thrustVac) / (e.ispVac * G0), liquid: false, minThr: 1, boosters: false };
  }
  const prop = propEach * units;
  const dryStruct = prop * sf + 0.002 * prop + 25 * units;
  return { label, engine: e, n, prop, dry: n * e.mass + dryStruct, thrustSL: n * e.thrustSL, thrustVac: n * e.thrustVac, mdot: (n * e.thrustVac) / (e.ispVac * G0), liquid: true, minThr: e.minThrottle, boosters: false };
}

/** The burning groups of a rocket in order: boosters (if any) first, then each stage. The structure of the tank walls follows the chosen grade. */
export function groupsOf(spec: RocketSpec): Group[] {
  const gm = GRADES[spec.grade].mass;
  const out: Group[] = [];
  const fix = (g: Group): Group => (g.liquid ? { ...g, dry: g.dry + g.prop * STRUCTURE_FRACTION[g.engine.propellant] * (gm - 1) } : g);
  if (spec.boosters && spec.boosters.boosters > 0) {
    const b = spec.boosters; const e = getEngine(b.engineId);
    const g = e.solid ? makeGroup('Boosters', b.engineId, b.boosters, 0, b.boosters) : makeGroup('Boosters', b.engineId, b.boosters * b.enginesEach, b.propellantKg, b.boosters);
    out.push({ ...fix(g), boosters: true });
  }
  spec.stages.forEach((s, i) => out.push(fix(makeGroup(`Stage ${i + 1}`, s.engineId, Math.max(1, Math.round(s.count)), s.propellantKg, 1))));
  return out;
}

/** Thrust of a group in air of a given density: between its sea-level value (Earth air) and its vacuum value. */
export const thrustAt = (g: Group, rho: number) => g.thrustVac - (g.thrustVac - g.thrustSL) * Math.min(Math.max(rho / 1.225, 0), 1);

/** Nose fairing mass for a body this wide, kg (matches Electron's ~44 kg and Falcon's ~1.9 t). */
export const fairingMass = (diameter: number) => 60 * Math.pow(Math.PI * (diameter / 2) ** 2, 1.15);

export interface StagePlan {
  label: string; wet: number; dry: number; prop: number;
  thrustSL: number; thrustVac: number; isp: number;
  /** Speed change this stage adds in a vacuum, m/s. */
  dv: number; burn: number;
  /** Thrust over weight at ignition (on the body's ground for the first stage). */
  twr: number;
  engine: string; length: number;
  /** Acceleration just before this stage burns out, with its engines at their lowest setting, in g: payloads can only take so much. */
  gEnd: number;
}
export interface RocketPlan {
  stages: StagePlan[];
  liftoffMass: number; liftoffTwr: number; dvTotal: number;
  height: number; fineness: number; qLimit: number;
  cost: number; costLines: Array<{ what: string; usd: number }>;
  payload: number; fairing: number;
  warnings: string[];
}

const stageLength = (g: Group, diameter: number) => {
  const area = Math.PI * (diameter / 2) ** 2;
  const tank = g.engine.solid ? 0 : g.prop / (PROP_DENSITY[g.engine.propellant] * area * 0.92);
  return tank + 1.6 + (g.engine.solid ? 0 : 1.2);
};

/** Rocket-equation figures for a design carrying a payload (kg) off a given world, with no flight simulation. */
export function planRocket(spec: RocketSpec, payload: number, body: Body = BODIES.earth, gLimit = Infinity): RocketPlan {
  const gs = groupsOf(spec);
  const core = gs.filter((g) => !g.boosters), boost = gs.find((g) => g.boosters) ?? null;
  const fairing = fairingMass(spec.diameter);
  const warnings: string[] = [];
  const above = (i: number) => core.slice(i + 1).reduce((t, g) => t + g.prop + g.dry, 0) + payload + fairing;
  const stages: StagePlan[] = [];
  let dvTotal = 0;
  core.forEach((g, i) => {
    const up = above(i);
    const b = i === 0 ? boost : null;
    const m0 = g.prop + g.dry + up + (b ? b.prop + b.dry : 0);
    let dv: number, burn: number;
    if (b) {
      // boosters and the core burn together until one runs out; then the other carries on alone
      const mdA = g.mdot + b.mdot, F = g.thrustVac + b.thrustVac, ispA = F / mdA / G0;
      const tB = b.prop / b.mdot, tC = g.prop / g.mdot;
      const t1 = Math.min(tB, tC);
      const m1 = m0 - mdA * t1;
      dv = ispA * G0 * Math.log(m0 / m1);
      let m = m1; burn = t1;
      if (tB < tC) { m -= b.dry; const rem = g.prop - g.mdot * t1; const m2 = m - rem; dv += (g.thrustVac / g.mdot) * Math.log(m / m2); burn += rem / g.mdot; }
      else { m -= g.dry; /* the core ran dry first: the boosters carry on */ const rem = b.prop - b.mdot * t1; const m2 = m - rem; dv += (b.thrustVac / b.mdot) * Math.log(m / m2); burn += rem / b.mdot; }
    } else {
      const m1 = m0 - g.prop;
      dv = (g.thrustVac / g.mdot) * Math.log(m0 / m1);
      burn = g.prop / g.mdot;
    }
    const rho0 = airDensity(body, 0);
    const mEnd = Math.max(m0 - g.prop - (b ? b.prop : 0), 1);
    const lowF = g.thrustVac * (g.liquid ? g.minThr / Math.max(g.n, 1) : 1);
    const twr = (i === 0 ? thrustAt(g, rho0) + (b ? thrustAt(b, rho0) : 0) : g.thrustVac) / (m0 * (i === 0 ? body.mu / body.radius ** 2 : G0));
    dvTotal += dv;
    stages.push({ label: g.label, wet: g.prop + g.dry, dry: g.dry, prop: g.prop, thrustSL: thrustAt(g, rho0) + (b && i === 0 ? thrustAt(b, rho0) : 0), thrustVac: g.thrustVac + (b && i === 0 ? b.thrustVac : 0), isp: (g.thrustVac / g.mdot) / G0, dv, burn, twr, engine: g.engine.name, length: stageLength(g, spec.diameter), gEnd: lowF / mEnd / G0 });
  });
  const liftoffMass = gs.reduce((t, g) => t + g.prop + g.dry, 0) + payload + fairing;
  const first = core[0]!;
  const liftThrust = thrustAt(first, airDensity(body, 0)) + (boost ? thrustAt(boost, airDensity(body, 0)) : 0);
  const liftoffTwr = liftThrust / (liftoffMass * (body.mu / body.radius ** 2));
  const height = core.reduce((t, g) => t + stageLength(g, spec.diameter), 0) + 4;
  const fineness = height / spec.diameter;
  const slender = fineness > 18 ? Math.pow(18 / fineness, 1.2) : 1;
  const qLimit = GRADES[spec.grade].qLimit * slender;

  const lines: Array<{ what: string; usd: number }> = [];
  for (const g of gs) {
    lines.push({ what: `${g.label}: ${g.n} × ${g.engine.name}`, usd: g.n * g.engine.cost });
    if (!g.engine.solid) lines.push({ what: `${g.label}: tanks and structure (${(g.dry - g.n * g.engine.mass).toFixed(0)} kg)`, usd: 0.4 + 0.0008 * (g.dry - g.n * g.engine.mass) });
    lines.push({ what: `${g.label}: ${(g.prop / 1000).toFixed(1)} t propellant`, usd: (g.prop / 1000) * PROP_PRICE[g.engine.propellant] });
  }
  lines.push({ what: 'Fairing', usd: 0.0015 * fairing });
  lines.push({ what: 'Range, crew and integration', usd: 1.5 + 0.00005 * liftoffMass });
  const cost = lines.reduce((t, l) => t + l.usd, 0);

  if (liftoffTwr < 1) warnings.push(`Thrust is only ${liftoffTwr.toFixed(2)} times the weight at liftoff: it will not leave the pad. Add engines or boosters, or cut propellant or payload.`);
  else if (liftoffTwr < 1.2) warnings.push(`Liftoff thrust-to-weight is ${liftoffTwr.toFixed(2)}: it rises, but slowly, and wastes a lot of speed fighting gravity. Aim for 1.2 to 1.6.`);
  if (liftoffTwr > 2.6) warnings.push(`Liftoff thrust-to-weight is ${liftoffTwr.toFixed(2)}: very high. It will be at its limit of acceleration with a heavy payload and wastes fuel in drag.`);
  stages.forEach((st) => { if (st.gEnd > gLimit * 1.03) warnings.push(`${st.label} reaches ${st.gEnd.toFixed(1)} g just before it burns out, even with the engines turned down; this payload takes ${gLimit} g. Use a smaller engine or fewer engines on that stage.`); });
  if (fineness > 24) warnings.push(`This rocket is ${fineness.toFixed(0)} times as tall as it is wide: it will bend. Widen the body.`);
  const f0 = core[0]!.engine;
  if (f0.thrustSL === 0 && airDensity(body, 0) > 0.05) warnings.push(`${f0.name} is a vacuum engine: it makes no thrust in thick air, so it cannot be the first stage here.`);
  return { stages, liftoffMass, liftoffTwr, dvTotal, height, fineness, qLimit, cost, costLines: lines, payload, fairing, warnings };
}

/** Speed needed to reach a circular orbit at a height, m/s, and the real-world cost of getting there including losses (a rule of thumb). */
export const circularSpeed = (b: Body, h: number) => Math.sqrt(b.mu / (b.radius + h));
