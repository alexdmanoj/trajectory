import { isBuiltMotor } from './customMotor';
import { analyze } from './analysis';
import { finTrapezoid } from './geometry';
import { isa, type SimResult } from './sim';
import { recoveryCdA, walk, type FinSet, type Parachute, type Rocket } from './model';
import { planStaging } from './staging';

/**
 * Safety checks on a design: fin flutter, fin strength, parachute opening load, and which certification the motor needs.
 * The numbers are engineering estimates from published formulas and typical material values, not test results.
 */

export interface MaterialStrength { gShear: number; /* Pa */ bending: number; /* Pa */ note: string }
/** Typical handbook-style values. Real fins vary with grain, glue, finish and layup: treat these as rough. */
export const MATERIAL_STRENGTH: Record<string, MaterialStrength> = {
  balsa: { gShear: 0.15e9, bending: 15e6, note: 'varies a lot with grain and density' },
  basswood: { gShear: 0.7e9, bending: 50e6, note: '' },
  'birch-ply': { gShear: 0.65e9, bending: 55e6, note: 'good plywood; hobby ply can be much weaker' },
  fiberglass: { gShear: 3.5e9, bending: 250e6, note: 'G10 / FR4 sheet' },
  carbon: { gShear: 5e9, bending: 450e6, note: 'depends strongly on layup' },
  aluminum: { gShear: 26e9, bending: 200e6, note: '' },
  abs: { gShear: 0.8e9, bending: 35e6, note: '' },
  pla: { gShear: 1.2e9, bending: 40e6, note: '3D prints are weaker across the layers' },
  polystyrene: { gShear: 0.9e9, bending: 35e6, note: '' },
  cardboard: { gShear: 0.25e9, bending: 15e6, note: '' },
  phenolic: { gShear: 2e9, bending: 70e6, note: '' },
};
const strengthOf = (material: string): MaterialStrength => MATERIAL_STRENGTH[material] ?? MATERIAL_STRENGTH.balsa!;

// ---------- fin flutter ----------
/**
 * Flutter speed of a trapezoidal fin (NACA TN 4197, as used in rocketry):
 * Vf = a · sqrt( G / ( 1.337·AR³·P·(λ+1) / (2·(AR+2)·(t/c)³) ) )
 * with aspect ratio AR = span²/area of one fin, taper λ = tip/root, root chord c, thickness t, local pressure P, speed of sound a.
 */
export function flutterSpeed(f: Pick<FinSet, 'rootChord' | 'tipChord' | 'span' | 'thickness'>, gShear: number, pressure: number, soundSpeed: number): number {
  const area = ((f.rootChord + f.tipChord) / 2) * f.span;
  const ar = (f.span * f.span) / area;
  const lambda = f.tipChord / f.rootChord;
  const tc = f.thickness / f.rootChord;
  const denom = (1.337 * ar ** 3 * pressure * (lambda + 1)) / (2 * (ar + 2) * tc ** 3);
  return soundSpeed * Math.sqrt(gShear / denom);
}

export interface FlutterResult {
  finId: string; finName: string; material: string;
  minMargin: number; // flutter speed ÷ actual speed, smallest over the flight
  atTime: number; atAltitude: number; speedThen: number; flutterThen: number;
  safe: boolean; // margin ≥ 1.5
  note: string;
}

/**
 * Every fin set on the rocket (including those on lower stages and on strap-on boosters) with the time it is let go: a fin that falls away
 * with its stage is only checked up to then.
 */
export function finsWithLifetimes(r: Rocket, flight: SimResult): Array<{ fin: FinSet; until: number }> {
  const out: Array<{ fin: FinSet; until: number }> = [];
  const configs = flight.staging?.configs ?? [];
  for (const e of walk(r)) {
    if (e.c.type !== 'fins') continue;
    const gone = configs.find((c) => c.removedStageIds.includes(e.stage.id) || (e.strapOn ? c.removedStrapOnIds.includes(e.strapOn.id) : false));
    out.push({ fin: e.c, until: gone ? gone.t0 : Infinity });
  }
  return out;
}

export function flutterCheck(r: Rocket, flight: SimResult, siteAltitude = 0): FlutterResult[] {
  if (!flight.ok || !flight.t.length) return [];
  const out: FlutterResult[] = [];
  for (const { fin: c, until } of finsWithLifetimes(r, flight)) {
    const mat = strengthOf(c.material);
    let best = { margin: Infinity, t: 0, z: 0, v: 0, vf: 0 };
    for (let i = 0; i < flight.t.length; i++) {
      if (flight.t[i]! > until) break;
      const v = flight.vel[i]!, z = flight.alt[i]!;
      if (v < 25) continue;
      const air = isa(siteAltitude + z);
      const p = air.rho * 287.053 * air.T;
      const vf = flutterSpeed({ ...finTrapezoid(c), thickness: c.thickness }, mat.gShear, p, air.a);
      const m = vf / v;
      if (m < best.margin) best = { margin: m, t: flight.t[i]!, z, v, vf };
    }
    if (!Number.isFinite(best.margin)) continue;
    out.push({ finId: c.id, finName: c.name, material: c.material, minMargin: best.margin, atTime: best.t, atAltitude: best.z, speedThen: best.v, flutterThen: best.vf, safe: best.margin >= 1.5, note: mat.note });
  }
  return out;
}

/** Fin thickness (m) that gives a flutter margin of at least `target` (searching up to 3× thicker), or null if not reachable. */
export function thicknessForFlutter(r: Rocket, finId: string, flight: SimResult, target = 1.6): number | null {
  const probe = structuredClone(r);
  const fin = probe.stages.flatMap((s) => s.components.flatMap((p) => p.children)).find((c): c is FinSet => c.id === finId);
  if (!fin) return null;
  const base = fin.thickness;
  for (let k = 1; k <= 3; k += 0.05) {
    fin.thickness = base * k;
    const res = flutterCheck(probe, flight).find((x) => x.finId === finId);
    if (res && res.minMargin >= target) return fin.thickness;
  }
  return null;
}

// ---------- fin strength ----------
export interface FinStrength {
  finName: string; material: string; rootStress: number; strength: number; safetyFactor: number; load: number; peakQ: number;
  level: 'ok' | 'warn' | 'danger';
}
/**
 * Bending stress at the fin root from the air load at peak dynamic pressure and a design angle of attack
 * (default 6°, covering wind and gusts). The lift acts about 40% of the way out the fin. This ignores the glue joint,
 * which is often the weakest part.
 */
export function finStrengthCheck(r: Rocket, flight: SimResult, alphaDeg = 6): FinStrength[] {
  if (!flight.ok) return [];
  const a = analyze(r);
  const aRef = Math.PI * (a.refDiameter / 2) ** 2;
  const out: FinStrength[] = [];
  let peakQ = 0;
  for (const { fin: c, until } of finsWithLifetimes(r, flight)) {
    {
      // the highest air pressure it meets while it is still on the rocket
      peakQ = 0;
      for (let i = 0; i < flight.t.length && flight.t[i]! <= until; i++) { const air = isa(flight.alt[i]!); peakQ = Math.max(peakQ, 0.5 * air.rho * flight.vel[i]! ** 2); }
      const part = a.parts.find((q) => q.id === c.id);
      if (!part) continue;
      const perFin = (part.cnAlpha / (c.count * (part.count ?? 1))) * aRef * peakQ * ((alphaDeg * Math.PI) / 180);
      const moment = perFin * 0.4 * finTrapezoid(c).span;
      const z = (c.rootChord * c.thickness ** 2) / 6;
      const stress = moment / z;
      const strength = strengthOf(c.material).bending;
      const sf = strength / stress;
      out.push({ finName: c.name, material: c.material, rootStress: stress, strength, safetyFactor: sf, load: perFin, peakQ, level: sf < 1.5 ? 'danger' : sf < 3 ? 'warn' : 'ok' });
    }
  }
  return out;
}

// ---------- parachute opening load ----------
export interface ShockLoad { speed: number; force: number; recommended: number; note: string }
/** Estimated peak force when the parachute opens: drag of the open canopy at the opening speed, times 1.8 for the opening snatch. */
export function shockLoad(r: Rocket, flight: SimResult): ShockLoad | null {
  if (!flight.ok) return null;
  const chute = r.stages.flatMap((s) => s.components.flatMap((p) => p.children)).find((c): c is Parachute => c.type === 'parachute');
  const ev = flight.events.find((e) => /parachute/i.test(e.label));
  if (!chute || !ev) return null;
  let speed = 0;
  for (let i = 0; i < flight.t.length; i++) if (flight.t[i]! >= ev.t) { speed = flight.vel[i]!; break; }
  const z = (() => { for (let i = 0; i < flight.t.length; i++) if (flight.t[i]! >= ev.t) return flight.alt[i]!; return 0; })();
  const air = isa(z);
  const force = 1.8 * 0.5 * air.rho * speed * speed * recoveryCdA(chute);
  return { speed, force, recommended: Math.max(force * 3, 100), note: 'Pick a shock cord, its knots and the attachment points rated for at least 3 times this load. A very early or very late ejection raises it.' };
}

// ---------- certification ----------
export interface Certification {
  motorClass: string; totalImpulse: number; propellantMass: number; liftoffMass: number;
  category: 'model' | 'high-power' | 'beyond';
  level: 'none' | 'L1' | 'L2' | 'L3';
  needsCertification: boolean;
  /** A motor the person described themselves is installed: no club or code allows flying it. */
  uncertified: boolean;
  items: Array<{ text: string; status: 'ok' | 'info' | 'warn' }>;
}

/**
 * Which kind of rocket this is under the NAR / TRA codes, from the motor and weight. Thresholds are the commonly quoted ones
 * (model rocket: up to 160 N·s total impulse, 125 g propellant, 1500 g liftoff weight; Level 1: 160 to 640 N·s,
 * Level 2: 640 to 5120 N·s, Level 3: 5120 to 40960 N·s). Always check the current NAR and Tripoli codes and your local rules.
 */
export function certificationFor(r: Rocket): Certification | null {
  const a = analyze(r);
  const slots = planStaging(r).slots;
  if (!slots.length) return null;
  const impulse = slots.reduce((acc, s) => acc + s.motor.impNs * s.count, 0);
  const prop = slots.reduce((acc, s) => acc + s.motor.propG * s.count, 0), mass = a.mass * 1000;
  const biggest = slots.reduce((b, s) => (s.motor.impNs > b.motor.impNs ? s : b), slots[0]!);
  const motor = biggest.motor;
  const several = slots.length > 1 || slots.some((s) => s.count > 1);
  const items: Certification['items'] = [];
  const uncertified = slots.some((s) => isBuiltMotor(s.motor));
  if (uncertified) items.push({ text: 'This design uses a motor you described yourself. It is not a certified motor, so it can’t be flown at a model or high-power launch. Use these numbers for study, and choose a certified motor before you build.', status: 'warn' });
  let category: Certification['category'] = 'model', level: Certification['level'] = 'none';
  if (impulse > 40960) { category = 'beyond'; level = 'L3'; }
  else if (impulse > 5120) { category = 'high-power'; level = 'L3'; }
  else if (impulse > 640) { category = 'high-power'; level = 'L2'; }
  else if (impulse > 160 || prop > 125 || mass > 1500) { category = 'high-power'; level = 'L1'; }
  const needs = category !== 'model';
  if (several) {
    const list = slots.map((s) => `${s.count > 1 ? `${s.count} × ` : ''}${s.motor.name}`).join(', ');
    items.push({ text: `Motors: ${list}. Together ${impulse.toFixed(1)} N·s of total impulse and ${prop.toFixed(0)} g of propellant. The codes count everything installed in the rocket for one flight, so that total decides the class.`, status: 'info' });
  } else {
    items.push({ text: `Motor: class ${motor.cls}, ${impulse.toFixed(1)} N·s total impulse, ${prop ? prop.toFixed(0) + ' g' : 'unknown'} of propellant.`, status: 'info' });
  }
  // none of the club rules below apply to a motor that may not be flown at all
  if (uncertified) { /* the warning above is the whole answer */ }
  else if (category === 'model') {
    items.push({ text: 'Counts as a model rocket (up to 160 N·s, 125 g of propellant and 1500 g liftoff weight). No certification is needed under the NAR code.', status: 'ok' });
    items.push({ text: 'Fly at a field large enough for the motor (see the Landing zone window) and follow the NAR Model Rocket Safety Code.', status: 'info' });
  } else if (category === 'high-power') {
    items.push({ text: `High-power rocket. Flying it needs a ${level} certification from NAR or Tripoli (or a flyer who holds it), and a launch site with high-power permission.`, status: 'warn' });
    if (impulse <= 160 && (prop > 125 || mass > 1500)) items.push({ text: `The weight or propellant limits for a model rocket are exceeded (${mass > 1500 ? mass.toFixed(0) + ' g liftoff weight is over 1500 g' : prop.toFixed(0) + ' g propellant is over 125 g'}).`, status: 'warn' });
    items.push({ text: 'In the US, rockets over about 160 N·s of impulse also need airspace permission: clubs normally hold it for their launches. Ask the launch organiser.', status: 'info' });
  } else {
    items.push({ text: 'More than 40,960 N·s: beyond the ranges these checks cover. Expect formal approval requirements.', status: 'warn' });
  }
  if (several && !uncertified) items.push({ text: 'Staged and clustered rockets have their own rules about igniting several motors and about the upper stage: ask your club\'s range safety officer before you build.', status: 'info' });
  items.push({ text: `Liftoff weight is ${mass.toFixed(0)} g.`, status: mass > 1500 ? 'warn' : 'ok' });
  return { motorClass: several ? slots.map((s) => s.motor.cls).join('+') : motor.cls, totalImpulse: impulse, propellantMass: prop, liftoffMass: mass, category, level, needsCertification: needs, uncertified, items };
}
