import { makeComponent, makeStrapOn, motorWith, uid, type BodyTube, type FinSet, type MassObject, type NoseCone, type Parachute, type Rocket } from './model';
import { findMotor } from './motors';

const mm = (v: number) => v / 1000;

/** Weight in the nose, so the balance point is far enough forward. */
function noseWeight(nose: NoseCone, grams: number, dia: number): void {
  const w = makeComponent('mass') as MassObject;
  w.name = 'Nose weight'; w.mass = grams / 1000; w.length = mm(18); w.diameter = dia * 0.7; w.anchor = 'bottom'; w.offset = 0;
  nose.children.push(w);
}

/** A stage's tube with fins (and a parachute or streamer when asked), sized by its width. */
function section(name: string, dia: number, length: number, fin: { root: number; span: number; thickness?: number }): BodyTube {
  const t = makeComponent('tube', dia) as BodyTube;
  t.name = name; t.length = length; t.thickness = mm(0.6);
  const f = makeComponent('fins') as FinSet;
  f.name = `${name} fins`; f.count = 3; f.rootChord = dia * fin.root; f.tipChord = dia * fin.root * 0.45; f.span = dia * fin.span; f.sweep = dia * fin.root * 0.55; f.thickness = fin.thickness ?? mm(3); f.material = 'birch-ply';
  t.children.push(f);
  return t;
}

/**
 * A small two-stage rocket: a booster with an AeroTech F39 and a sustainer with an E12 that lights a moment after the booster lets go.
 * Both parts come down on their own parachutes. A starting point to see how staging works, not a certified design.
 */
export function twoStageExample(): Rocket {
  const d = mm(33.7); // BT-55
  const nose = makeComponent('nose', d) as NoseCone;
  nose.name = 'Nose cone'; nose.length = d * 3.5; nose.material = 'pla'; nose.thickness = mm(1.2);
  noseWeight(nose, 30, d);
    const upper = section('Sustainer tube', d, 0.26, { root: 2.3, span: 1.7, thickness: mm(3.5) });
  const chute = makeComponent('parachute') as Parachute; chute.diameter = 0.4; chute.deploy = { event: 'ejection', value: 0 };
  const um = motorWith(findMotor('Estes', 'E12')); um.delay = 6; um.ignition = { after: 'separation', delay: 0.3 };
  upper.children.push(chute, um);
  const lower = section('Booster tube', d, 0.2, { root: 2.6, span: 1.9, thickness: mm(3.5) });
  lower.name = 'Booster tube';
  const bc = makeComponent('parachute') as Parachute; bc.name = 'Booster parachute'; bc.diameter = 0.3; bc.deploy = { event: 'apogee', value: 0 };
  lower.children.push(bc, motorWith(findMotor('AeroTech', 'F39')));
  return {
    id: uid(), name: 'Two-stage example',
    stages: [{ id: uid(), name: 'Sustainer', components: [nose, upper] }, { id: uid(), name: 'Booster', components: [lower], separationDelay: 0 }],
  };
}

/** A rocket with two strap-on boosters that let go after they burn out, and a core motor that carries on to the top. */
export function boostersExample(): Rocket {
  const d = mm(56); // BT-70
  const nose = makeComponent('nose', d) as NoseCone;
  nose.name = 'Nose cone'; nose.length = d * 3.5; nose.material = 'pla'; nose.thickness = mm(2);
  noseWeight(nose, 85, d);
  const body = section('Core tube', d, 0.55, { root: 2.7, span: 1.8, thickness: mm(3) })
  for (const c of body.children) if (c.type === 'fins') c.material = 'fiberglass';;
  body.thickness = mm(0.8);
  const chute = makeComponent('parachute') as Parachute; chute.diameter = 0.6; chute.deploy = { event: 'ejection', value: 0 };
  const core = motorWith(findMotor('Estes', 'F15')); core.delay = 6;
  body.children.push(chute, core);
  const boosters = makeStrapOn('booster', d);
  boosters.count = 2; boosters.name = 'Strap-on boosters';
  const bt = boosters.components[1] as BodyTube;
  const m = bt.children.find((c) => c.type === 'motor');
  if (m) bt.children[bt.children.indexOf(m)] = motorWith(findMotor('AeroTech', 'F39'));
  const bn = boosters.components[0] as NoseCone; bn.length = bn.baseDiameter * 3;
  bt.length = 0.28; bt.outerDiameter = mm(26); bn.baseDiameter = mm(26); bn.length = mm(75);
  boosters.radialOffset = d / 2 + mm(26) / 2; boosters.separationDelay = 0.3;
  const bf = bt.children.find((c): c is FinSet => c.type === 'fins');
  if (bf) { bf.material = 'fiberglass'; bf.thickness = mm(2); }
  const bp = makeComponent('parachute') as Parachute; bp.name = 'Booster streamer'; bp.diameter = 0.32; bp.deploy = { event: 'apogee', value: 0 }; bt.children.push(bp);
  body.children.push(boosters);
  return { id: uid(), name: 'Strap-on boosters example', stages: [{ id: uid(), name: 'Core', components: [nose, body] }] };
}

export const EXAMPLES = [
  { id: 'two-stage', title: 'Two-stage rocket', blurb: 'A booster lights first and lets go; the sustainer lights a moment later.', build: twoStageExample },
  { id: 'boosters', title: 'Strap-on boosters', blurb: 'Two boosters fire with the core and let go when they are empty.', build: boostersExample },
];
