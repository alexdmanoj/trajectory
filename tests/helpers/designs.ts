import { analyze } from '../../src/engine/analysis';
import {
  makeComponent, motorWith, uid, type BodyTube, type FinSet, type LaunchLug, type MassObject, type NoseCone, type NoseShape, type Parachute, type RailButton, type Rocket, type Transition, type TubeFins,
} from '../../src/engine/model';
import { MOTORS, type Motor } from '../../src/engine/motors';
import { tuneStability } from '../../src/engine/starters';
import orMotors from '../../src/data/orMotors.json';

/** A small seeded random number generator, so the same designs come back on every run. */
export function rng(seed: number): () => number {
  let a = seed >>> 0;
  return () => { a = (a + 0x6d2b79f5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}

const IN_OR = orMotors as unknown as Record<string, [string, string, number]>;
const between = (r: () => number, lo: number, hi: number) => lo + (hi - lo) * r();
const pick = <T>(r: () => number, xs: readonly T[]): T => xs[Math.floor(r() * xs.length)]!;

/** Motors OpenRocket also has, with a thrust curve that is the same one (so any difference comes from the rocket, not the motor data). */
const USABLE = MOTORS.filter((m) => !m.oop && IN_OR[m.id] && IN_OR[m.id]![2] <= 0.03 && m.totG > 0 && m.curve.length > 3);

/** Body tube outer diameters (m) that fit a motor of this diameter (mm), with some choice. */
const TUBE_FOR: Record<number, number[]> = {
  13: [0.0185], 18: [0.0187, 0.0214, 0.0249], 24: [0.0249, 0.0297, 0.0337], 29: [0.0337, 0.0419, 0.0496], 38: [0.0496, 0.0546, 0.0643], 54: [0.0655, 0.0759, 0.0975],
};

export const NOSE_SHAPES: NoseShape[] = ['conical', 'ogive', 'ellipsoid', 'parabolic', 'power', 'haack'];

export interface Design { name: string; rocket: Rocket; cond: { railLength: number; windSpeed: number; launchAngle: number } }

export interface DesignOptions {
  /** Add the kinds of parts that are easy to get wrong: lugs, rail buttons, tube fins, freeform and elliptical fins. */
  extras?: boolean;
  /** Target stability margin (calibers). Default is random between 1.2 and 2.4. */
  margin?: number;
  windy?: boolean;
  /** Also use the advanced settings: shoulders, solid parts, transitions with shapes, fin tabs and fillets, parachute lines, overrides. */
  advanced?: boolean;
}

/** One random, sensible rocket. */
export function randomDesign(seed: number, opt: DesignOptions = {}): Design {
  const r = rng(seed);
  const motors = USABLE.filter((m) => TUBE_FOR[m.dia] && m.impNs < 700 && m.avgN > 3);
  const motor: Motor = pick(r, motors);
  const od = pick(r, TUBE_FOR[motor.dia]!);
  const nose = makeComponent('nose', od) as NoseCone;
  nose.shape = pick(r, NOSE_SHAPES);
  nose.length = od * between(r, 2.2, 5.5);
  nose.param = nose.shape === 'ogive' ? pick(r, [1, 0.5, 0.75]) : nose.shape === 'parabolic' ? pick(r, [0.5, 0.75, 1]) : nose.shape === 'power' ? pick(r, [0.5, 0.67, 0.75]) : nose.shape === 'haack' ? pick(r, [0, 1 / 3]) : 0;
  nose.thickness = Math.min(od * between(r, 0.03, 0.08), od / 2 - 0.0002);
  nose.material = pick(r, ['pla', 'abs', 'polystyrene', 'fiberglass', 'balsa']);
  nose.finish = pick(r, ['normal', 'smooth', 'unfinished', 'rough', 'polished', undefined]);
  const body = makeComponent('tube', od) as BodyTube;
  body.length = Math.max(od * between(r, 6, 22), motor.len / 1000 + 0.08);
  body.thickness = Math.min(od * between(r, 0.012, 0.05), od / 2 - 0.0002);
  body.material = pick(r, ['cardboard', 'phenolic', 'fiberglass', 'carbon', 'abs']);
  body.finish = pick(r, ['normal', 'smooth', 'unfinished', 'polished', undefined]);
  const fin = makeComponent('fins') as FinSet;
  const root = od * between(r, 1.5, 4.5);
  Object.assign(fin, {
    count: pick(r, [3, 3, 4, 4, 5, 6]), rootChord: root, tipChord: root * between(r, 0.1, 0.9), span: od * between(r, 0.7, 2.2), sweep: root * between(r, 0, 1),
    thickness: od * between(r, 0.05, 0.14), material: pick(r, ['balsa', 'basswood', 'birch-ply', 'fiberglass', 'carbon']), offset: od * between(r, 0, 0.3),
    crossSection: pick(r, ['square', 'rounded', 'airfoil']), finish: pick(r, ['normal', 'smooth', 'unfinished', undefined]),
  });
  let freeform = false;
  if (opt.extras) {
    const shape = pick(r, ['trapezoid', 'trapezoid', 'elliptical', 'freeform'] as const);
    fin.shape = shape;
    if (shape === 'freeform') { freeform = true; fin.shape = 'trapezoid'; } // sized as a trapezoid below, and given its outline at the end
    if (shape === 'elliptical') { fin.tipChord = 0; fin.sweep = 0; }
  }
  const chute = makeComponent('parachute') as Parachute;
  chute.diameter = between(r, 0.2, 1.0);
  chute.packedLength = Math.min(body.length * 0.35, od * 3);
  chute.deploy = pick(r, [{ event: 'ejection', value: 0 }, { event: 'apogee', value: 0 }] as const) as Parachute['deploy'];
  body.children.push(chute, fin, motorWith(motor));
  if (opt.extras) {
    if (r() < 0.5) { const lug = makeComponent('lug') as LaunchLug; lug.length = between(r, 0.015, 0.05); lug.outerDiameter = pick(r, [0.0048, 0.0064, 0.0085]); lug.offset = od * between(r, 2, 6); body.children.push(lug); }
    if (r() < 0.4) { const rb = makeComponent('railbutton') as RailButton; rb.count = pick(r, [1, 2]); rb.offset = od * between(r, 3, 8); rb.separation = between(r, 0.08, 0.2); body.children.push(rb); }
    if (r() < 0.12) { const tf = makeComponent('tubefins') as TubeFins; tf.count = pick(r, [3, 4, 6]); tf.length = od * between(r, 1, 3); tf.outerDiameter = od * between(r, 0.4, 0.7); body.children.push(tf); }
    if (r() < 0.4) { const m = makeComponent('mass') as MassObject; m.mass = between(r, 0.005, 0.05) * (od / 0.025); m.length = od; m.diameter = od * 0.8; m.offset = body.length * between(r, 0.1, 0.7); body.children.push(m); }
  }
  const parts: Array<NoseCone | BodyTube | Transition> = [nose, body];
  if (opt.advanced) {
    if (r() < 0.6) nose.aftShoulder = { length: od * between(r, 0.4, 1.2), diameter: od * between(r, 0.85, 0.97), thickness: between(r, 0.0006, 0.002), capped: r() < 0.5 };
    if (r() < 0.2) nose.filled = true;
    if (r() < 0.25) { body.cgOverride = body.length * between(r, 0.3, 0.7); }
    if (r() < 0.2) { chute.surfaceDensity = between(r, 0.04, 0.12); chute.lineCount = pick(r, [4, 6, 8, 12]); chute.lineLength = chute.diameter * between(r, 0.8, 1.6); chute.lineDensity = between(r, 0.001, 0.004); }
    if (r() < 0.5) { fin.tabLength = root * between(r, 0.3, 0.8); fin.tabHeight = od * between(r, 0.05, 0.3); fin.tabShift = root * between(r, 0, 0.2); }
    if (r() < 0.4) fin.filletRadius = between(r, 0.001, 0.004);
    if (r() < 0.3) fin.comment = 'a note';
    if (r() < 0.5) {
      // a wider upper tube, a transition down to the motor tube (with its own shape), and the fins and motor on the lower one
      const upper = makeComponent('tube', od * between(r, 1.15, 1.7)) as BodyTube;
      upper.length = body.length * between(r, 0.5, 1); upper.thickness = body.thickness; upper.material = body.material;
      nose.baseDiameter = upper.outerDiameter; nose.length = upper.outerDiameter * between(r, 2.2, 5); nose.thickness = Math.min(nose.thickness, upper.outerDiameter / 2 - 0.0002);
      const tr = makeComponent('transition', upper.outerDiameter) as Transition;
      tr.foreDiameter = upper.outerDiameter; tr.aftDiameter = od; tr.length = od * between(r, 0.8, 3); tr.thickness = Math.min(0.002, od / 2 - 0.0002); tr.material = 'abs';
      tr.shape = pick(r, ['conical', 'ogive', 'ellipsoid', 'parabolic', 'power', 'haack'] as const);
      tr.param = tr.shape === 'ogive' ? pick(r, [1, 0.5]) : tr.shape === 'parabolic' ? pick(r, [0.5, 1]) : tr.shape === 'power' ? pick(r, [0.5, 0.75]) : tr.shape === 'haack' ? pick(r, [0, 1 / 3]) : 0;
      if (r() < 0.5) tr.aftShoulder = { length: od * 0.6, diameter: od * 0.92, thickness: 0.0015, capped: false };
      body.children.splice(body.children.indexOf(chute), 1);
      upper.children.push(chute);
      parts.splice(1, 0, upper, tr);
    }
  }
  const rocket: Rocket = { id: uid(), name: `Random ${seed}`, stages: [{ id: uid(), name: 'Sustainer', components: parts as Rocket['stages'][number]['components'] }] };
  tuneStability(rocket, opt.margin ?? between(r, 1.2, 2.4));
  if (freeform) { fin.shape = 'freeform'; fin.points = [[fin.sweep + fin.tipChord, fin.span], [fin.sweep, fin.span * 0.9]]; } // the fin was sized as a trapezoid; now give it its own outline
  void analyze;
  const cond = opt.windy
    ? { railLength: pick(r, [1, 1.5, 2, 3]), windSpeed: pick(r, [2, 4, 6, 9]), launchAngle: pick(r, [0, 2, 5]) }
    : { railLength: pick(r, [1, 1.5, 2]), windSpeed: 0, launchAngle: 0 };
  return { name: rocket.name, rocket, cond };
}
