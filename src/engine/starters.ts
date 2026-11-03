import { analyze } from './analysis';
import {
  makeComponent, motorWith, uid, type BodyTube, type FinSet, type LaunchLug, type MassObject, type NoseCone, type Parachute, type Rocket,
} from './model';
import { MOTORS, pickMotor, type Motor } from './motors';
import { chuteForDescent } from './recovery';

export interface Starter {
  id: string; title: string; blurb: string; level: string; od: number; wall: number; material: string;
  bodyRatio: number; motor: () => Motor | undefined; chute: number; fins: number;
}

const IN = 0.0254;
export const STARTERS: Starter[] = [
  { id: 'mini', title: 'Mini rocket', blurb: 'Tiny, cheap and quick to build. Flies a few hundred feet.', level: 'Beginner', od: 0.736 * IN, wall: 0.0003, material: 'cardboard', bodyRatio: 9, motor: () => pickMotor('B', 18, ['Estes']) ?? pickMotor('A', 18, ['Estes']), chute: 0.25, fins: 3 },
  { id: 'classic', title: 'Classic sport rocket', blurb: 'The everyday hobby rocket. Great first build and first flight.', level: 'Beginner', od: 0.976 * IN, wall: 0.0005, material: 'cardboard', bodyRatio: 8, motor: () => pickMotor('C', 18, ['Estes']), chute: 0.3, fins: 3 },
  { id: 'big', title: 'Big and slow', blurb: 'Wide body, gentle flight, easy to see and recover.', level: 'Beginner', od: 2.215 * IN, wall: 0.0006, material: 'cardboard', bodyRatio: 6, motor: () => pickMotor('D', 24, ['Estes']), chute: 0.6, fins: 4 },
  { id: 'mid', title: 'Mid-power', blurb: 'Fast and high on a 29 mm motor. Needs a larger field.', level: 'Intermediate', od: 1.637 * IN, wall: 0.0005, material: 'cardboard', bodyRatio: 10, motor: () => pickMotor('F', 29, ['AeroTech', 'Cesaroni']), chute: 0.6, fins: 3 },
  { id: 'l1', title: 'High-power (Level 1)', blurb: 'Fiberglass 54 mm airframe on an H motor. Requires certification.', level: 'Advanced', od: 2.15 * IN, wall: 0.0016, material: 'fiberglass', bodyRatio: 10, motor: () => MOTORS.filter((m) => m.cls === 'H' && m.dia === 38 && !m.oop && m.avgN >= 250 && m.maker !== 'Loki').sort((a, b) => a.impNs - b.impNs)[0] ?? pickMotor('H', 38, ['AeroTech', 'Cesaroni']), chute: 1.2, fins: 4 },
];

/**
 * Bring the stability margin to the target (calibers): if the rocket is over-stable, shrink the fins;
 * if it is under-stable, add nose weight.
 */
export function tuneStability(r: Rocket, target = 1.6): void {
  const nose = r.stages[0]!.components[0] as NoseCone;
  const body = r.stages[0]!.components.find((p): p is BodyTube => p.type === 'tube')!;
  const fin = body.children.find((c): c is FinSet => c.type === 'fins');
  const ref = analyze(r).refDiameter;

  if (fin && analyze(r).margin > target) {
    const full = { span: fin.span, root: fin.rootChord, tip: fin.tipChord, sweep: fin.sweep };
    let lo = 0.15, hi = 1; // scale factor on fin size
    const apply = (k: number) => Object.assign(fin, { span: full.span * k, rootChord: full.root * k, tipChord: full.tip * k, sweep: full.sweep * k });
    for (let i = 0; i < 40; i++) { const mid = (lo + hi) / 2; apply(mid); if (analyze(r).margin > target) hi = mid; else lo = mid; }
    apply((lo + hi) / 2);
  }

  let weight = nose.children.find((c): c is MassObject => c.type === 'mass');
  if (analyze(r).margin < target - 0.02) {
    if (!weight) { weight = makeComponent('mass') as MassObject; Object.assign(weight, { name: 'Nose weight', anchor: 'bottom', offset: 0 }); nose.children.push(weight); }
    weight.length = Math.max(ref * 0.6, 0.01);
    weight.diameter = ref * 0.7;
    let lo = 0, hi = 3; // kg
    weight.mass = 0;
    for (let i = 0; i < 40; i++) {
      weight.mass = (lo + hi) / 2;
      if (analyze(r).margin > target) hi = weight.mass; else lo = weight.mass;
    }
    weight.mass = (lo + hi) / 2;
  }
}

export function buildStarter(s: Starter): Rocket {
  const d = s.od;
  const nose = makeComponent('nose', d) as NoseCone;
  nose.length = d * 3.5;
  nose.thickness = Math.max(0.0012, d * 0.05);
  const body = makeComponent('tube', d) as BodyTube;
  body.length = d * s.bodyRatio;
  body.thickness = s.wall;
  body.material = s.material;
  const fin = makeComponent('fins') as FinSet;
  Object.assign(fin, { count: s.fins, rootChord: d * 2.2, tipChord: d * 1.0, span: d * 1.6, sweep: d * 1.1, thickness: Math.max(0.002, d * 0.1), material: s.material === 'fiberglass' ? 'fiberglass' : 'balsa' });
  const lug = makeComponent('lug') as LaunchLug;
  lug.offset = d * 2.5; lug.length = Math.max(0.02, d); lug.outerDiameter = d < 0.03 ? 0.0048 : 0.0085;
  const chute = makeComponent('parachute') as Parachute;
  chute.diameter = s.chute; chute.packedLength = Math.min(body.length * 0.4, d * 3);
  body.children.push(chute, fin, lug, motorWith(s.motor()));
  const r: Rocket = { id: uid(), name: s.title, stages: [{ id: uid(), name: 'Sustainer', components: [nose, body] }] };
  tuneStability(r);
  const m = analyze(r).mass - (s.motor()?.propG ?? 0) / 1000;
  chute.diameter = Math.round(chuteForDescent(m, chute.cd, 5.5) * 20) / 20; // ~5.5 m/s, nearest 5 cm
  tuneStability(r); // the parachute's weight moved the balance point a little
  return r;
}

/** Minimal blank design: nose cone + body tube + an empty motor mount. No fins, no motor choice, no parachute. */
export function blankRocket(): Rocket {
  const nose = makeComponent('nose') as NoseCone;
  const body = makeComponent('tube') as BodyTube;
  const mount = motorWith(undefined);
  mount.designation = 'No motor chosen';
  body.children.push(mount);
  return { id: uid(), name: 'Untitled rocket', stages: [{ id: uid(), name: 'Sustainer', components: [nose, body] }] };
}
