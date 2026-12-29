import { TUBES } from '../../data/parts';
import { analyze } from '../analysis';
import { chuteForDescent } from '../recovery';
import {
  getMaterial, makeComponent, motorWith, uid,
  type BodyTube, type FinSet, type LaunchLug, type MassObject, type NoseCone, type NoseShape, type Parachute, type Rocket,
} from '../model';
import { applyMotor, type Motor } from '../motors';

/**
 * A template design is described by a short vector of numbers in [0, 1] (the "genome"). Each number maps to a
 * design choice, so the optimizer can search a smooth space. `buildFromGenome` turns it into a real, editable rocket.
 */
export const GENES = ['noseShape', 'noseRatio', 'bodyRatio', 'finCount', 'rootChord', 'tipTaper', 'span', 'sweep', 'ballast', 'descent'] as const;
export type Genome = number[]; // length GENES.length, each in [0, 1]
export const GENOME_LENGTH = GENES.length;

const NOSES: NoseShape[] = ['ogive', 'conical', 'haack', 'ellipsoid', 'parabolic'];
const lerp = (a: number, b: number, t: number) => a + (b - a) * Math.min(Math.max(t, 0), 1);

export interface Decoded {
  noseShape: NoseShape; noseRatio: number; bodyRatio: number; finCount: 3 | 4;
  rootD: number; tipTaper: number; spanD: number; sweepFrac: number; ballastFrac: number; descent: number;
}
export function decode(g: Genome): Decoded {
  return {
    noseShape: NOSES[Math.min(Math.floor(g[0]! * NOSES.length), NOSES.length - 1)]!,
    noseRatio: lerp(2.5, 6, g[1]!),
    bodyRatio: lerp(7, 22, g[2]!),
    finCount: g[3]! < 0.5 ? 3 : 4,
    rootD: lerp(1.4, 3.2, g[4]!), // root chord in body diameters
    tipTaper: lerp(0, 1, g[5]!), // tip chord as a fraction of the root chord
    spanD: lerp(0.8, 2.6, g[6]!), // span in body diameters
    sweepFrac: lerp(0, 1, g[7]!), // sweep as a fraction of root chord
    ballastFrac: lerp(0, 0.5, g[8]!), // nose weight as a fraction of the rest of the rocket
    descent: lerp(4, 6, g[9]!), // target descent speed, m/s
  };
}

/** A sensible starting design (a plain three-fin tapered rocket). */
export const BASELINE_GENOME: Genome = [0, 0.5, 0.4, 0, 0.5, 0.5, 0.45, 0.4, 0.05, 0.5];

export interface TubeChoice { id: string; name: string; od: number; wall: number; material: string }

/** Smallest standard tube whose inside is wide enough for the motor. */
export function fitTube(motorDiaMm: number): TubeChoice {
  const need = motorDiaMm / 1000; // nominal motor diameter: standard tubes are made with a hair of clearance
  const sorted = [...TUBES].sort((a, b) => a.od - b.od);
  const t = sorted.find((q) => q.od - 2 * q.wall >= need) ?? sorted[sorted.length - 1]!;
  return { id: t.id, name: t.brand.startsWith('Common') ? t.name : `${t.brand} ${t.name}`, od: t.od, wall: t.wall, material: t.material };
}

/**
 * The tube a template is built on. Small motors take the smallest standard tube that holds them. High-power motors (over 160 N·s) get a
 * fiberglass tube that grows with the impulse (about 54 mm for an H, 75 to 98 mm for a J, 6 in for a big K or L), because the same
 * motor in a skinny cardboard tube would be a missile: far past the speed of sound, with fins that cannot survive it.
 */
export function tubeForMotor(motor: Motor): TubeChoice {
  const base = fitTube(motor.dia);
  if (motor.impNs <= 160) return base;
  const minOd = 0.0112 * Math.pow(motor.impNs, 0.3), need = motor.dia / 1000;
  const sorted = [...TUBES].sort((a, b) => a.od - b.od);
  const t = sorted.find((q) => q.material === 'fiberglass' && q.od >= minOd && q.od - 2 * q.wall >= need) ?? sorted[sorted.length - 1]!;
  return { id: t.id, name: t.brand.startsWith('Common') ? t.name : `${t.brand} ${t.name}`, od: t.od, wall: t.wall, material: t.material };
}

const CLASS_ORDER = ['1/4A', '1/2A', 'A', 'B', 'C', 'D', 'E', 'F', 'G', 'H', 'I', 'J', 'K', 'L', 'M', 'N', 'O'];
export const classIndex = (cls: string) => (cls === '1/8A' ? -1 : Math.max(CLASS_ORDER.indexOf(cls), 0));

export interface BuildMeta { tube: TubeChoice; decoded: Decoded; cost: number; difficulty: number }

/** Rough build cost in US dollars, excluding the motor, recovery electronics and tools. */
export function estimateCost(r: Rocket): number {
  const a = analyze(r);
  let total = 4; // glue, paint, sandpaper
  for (const p of r.stages.flatMap((s) => s.components)) {
    const part = a.parts.find((q) => q.id === p.id);
    if (part) total += part.mass * getMaterial(p.material).costPerKg + (p.type === 'tube' ? 2 : 1);
    for (const c of p.children) {
      const q = a.parts.find((x) => x.id === c.id);
      if (!q) continue;
      if (c.type === 'fins') total += q.mass * getMaterial(c.material).costPerKg + 1.5;
      else if (c.type === 'parachute') total += 30 * Math.PI * (c.diameter / 2) ** 2 + 3; // canopy + shock cord
      else if (c.type === 'mass') total += q.mass * 12; // lead / steel shot
      else if (c.type === 'lug') total += 0.6;
    }
  }
  return Math.round(total * 100) / 100;
}

/** Build difficulty on a 0–100 scale (higher = harder). */
export function estimateDifficulty(motor: Motor, d: Decoded, tube: TubeChoice, hasBallast: boolean): number {
  let s = 8 + Math.max(classIndex(motor.cls), 0) * 3.2;
  if (classIndex(motor.cls) >= 9) s += 14; // high-power: certification and bigger forces
  if (tube.material === 'fiberglass') s += 14;
  if (tube.od > 0.07) s += 6;
  if (d.tipTaper < 0.97) s += 4; // tapered fins are harder to cut than rectangles
  if (d.sweepFrac > 0.35) s += 4;
  if (d.finCount === 4) s += 3;
  if (hasBallast) s += 4;
  if (d.noseShape === 'haack' || d.noseShape === 'parabolic') s += 3;
  return Math.round(Math.min(s, 100));
}

export const difficultyLabel = (n: number): 'Beginner' | 'Intermediate' | 'Advanced' => (n < 32 ? 'Beginner' : n < 58 ? 'Intermediate' : 'Advanced');

/** Build the rocket for a motor and genome. Stability is repaired (bigger fins, then nose weight, or smaller fins) into the allowed band. */
export function buildFromGenome(motor: Motor, g: Genome, opts: { minMargin?: number; maxMargin?: number } = {}): { rocket: Rocket; meta: BuildMeta } {
  const minMargin = opts.minMargin ?? 1.5, maxMargin = opts.maxMargin ?? 2.5;
  const d = decode(g);
  const tube = tubeForMotor(motor);
  const od = tube.od;
  const big = od > 0.045;

  const nose = makeComponent('nose', od) as NoseCone;
  Object.assign(nose, { name: 'Nose cone', shape: d.noseShape, length: d.noseRatio * od, thickness: Math.max(0.0012, od * 0.05), material: big ? 'fiberglass' : 'pla', param: d.noseShape === 'haack' ? 0 : 0.5 });

  const body = makeComponent('tube', od) as BodyTube;
  const motorLen = motor.len / 1000;
  body.length = Math.max(d.bodyRatio * od, motorLen + 3 * od);
  body.thickness = tube.wall;
  body.material = tube.material;
  body.name = tube.name;

  const fin = makeComponent('fins') as FinSet;
  const root = d.rootD * od;
  Object.assign(fin, {
    name: 'Fin set', count: d.finCount, rootChord: root, tipChord: root * d.tipTaper, span: d.spanD * od, sweep: root * d.sweepFrac,
    thickness: Math.max(0.002, od * 0.09), material: tube.material === 'fiberglass' ? 'fiberglass' : od > 0.04 ? 'birch-ply' : 'balsa',
  });

  const lug = makeComponent('lug') as LaunchLug;
  Object.assign(lug, { length: Math.max(0.02, od), outerDiameter: od < 0.03 ? 0.0048 : 0.0085, offset: od * 2.5 });

  const chute = makeComponent('parachute') as Parachute;
  chute.packedLength = Math.min(body.length * 0.45, od * 3.5);
  chute.diameter = 0.3; // sized below, once the weight is known
  const mount = motorWith(motor);
  applyMotor(mount, motor);
  body.children.push(chute, fin, lug, mount);

  const rocket: Rocket = { id: uid(), name: 'Template', stages: [{ id: uid(), name: 'Sustainer', components: [nose, body] }] };

  // nose weight from the genome, then repair stability
  const base = analyze(rocket).mass;
  let ballast: MassObject | null = null;
  const setBallast = (kg: number) => {
    if (kg < 0.0005) { nose.children = []; ballast = null; return; }
    if (!ballast) { ballast = makeComponent('mass') as MassObject; Object.assign(ballast, { name: 'Nose weight', anchor: 'bottom', offset: 0, length: Math.max(od * 0.6, 0.01), diameter: od * 0.7 }); nose.children = [ballast]; }
    ballast.mass = kg;
  };
  setBallast(d.ballastFrac * base);

  const scaleFins = (k: number) => Object.assign(fin, { rootChord: root * k, tipChord: root * d.tipTaper * k, span: d.spanD * od * k, sweep: root * d.sweepFrac * k });
  const lowTarget = minMargin + 0.05, highTarget = maxMargin - 0.08; // margins inside the band so the parachute's weight cannot push it out
  const repair = () => {
    let a = analyze(rocket);
    if (a.margin < lowTarget) {
      let k = 1;
      while (a.margin < lowTarget && k < 1.6) { k += 0.05; scaleFins(k); a = analyze(rocket); }
      if (a.margin < lowTarget) {
        let lo = (ballast as MassObject | null)?.mass ?? 0, hi = Math.max(base * 3, 0.05);
        for (let i = 0; i < 28; i++) { const mid = (lo + hi) / 2; setBallast(mid); if (analyze(rocket).margin >= lowTarget) hi = mid; else lo = mid; }
        setBallast(hi);
      }
    } else if (a.margin > highTarget) {
      let lo = 0.1, hi = 1;
      for (let i = 0; i < 26; i++) { const mid = (lo + hi) / 2; scaleFins(mid); if (analyze(rocket).margin > highTarget) hi = mid; else lo = mid; }
      scaleFins(hi);
    }
  };
  const sizeChute = () => {
    const landing = analyze(rocket).mass - motor.propG / 1000;
    chute.diameter = Math.max(0.15, Math.round(chuteForDescent(landing, chute.cd, d.descent) * 50) / 50);
  };
  repair();
  sizeChute();
  for (let i = 0; i < 2; i++) { const m = analyze(rocket).margin; if (m >= minMargin && m <= maxMargin) break; repair(); sizeChute(); }
  const hasBallast = ((ballast as MassObject | null)?.mass ?? 0) > 0.001;
  rocket.name = `${motor.maker} ${motor.name} on ${tube.name}`;
  return { rocket, meta: { tube, decoded: d, cost: estimateCost(rocket), difficulty: estimateDifficulty(motor, d, tube, hasBallast) } };
}
