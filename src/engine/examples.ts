import { makeComponent, makeStrapOn, motorWith, uid, type BodyTube, type FinSet, type LaunchLug, type MassObject, type NoseCone, type Parachute, type Rocket } from './model';
import { canPreset, placeCan } from './cansat';
import { gliderKit, podKit } from './gliderkit';
import { trimGlider } from './glider';
import { bayPreset, makeRoomForBay, reweighBay } from './electronics';
import { fitLander, landerPreset, placeLander } from './lander';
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
  boosters.offset = mm(185); // forward of the core's fins, with room behind them to slide off
  const bf = bt.children.find((c): c is FinSet => c.type === 'fins');
  if (bf) { bf.material = 'fiberglass'; bf.thickness = mm(2); }
  const bp = makeComponent('parachute') as Parachute; bp.name = 'Booster streamer'; bp.diameter = 0.32; bp.deploy = { event: 'apogee', value: 0 }; bt.children.push(bp);
  body.children.push(boosters);
  return { id: uid(), name: 'Strap-on boosters example', stages: [{ id: uid(), name: 'Core', components: [nose, body] }] };
}

/**
 * A rocket that carries one 66 mm CanSat to a few hundred metres and lets it out at the top, on a single G motor. The CanSat is the European kind
 * (330 g with its own parachute); the rocket comes down on a parachute of its own.
 */
export function cansatExample(): Rocket {
  const d = mm(79);
  const nose = makeComponent('nose', d) as NoseCone;
  nose.name = 'Nose cone'; nose.length = d * 2.5; nose.material = 'pla'; nose.thickness = mm(1.6);
  const body = section('Body tube', d, 0.62, { root: 1.7, span: 1.05, thickness: mm(4) });
  body.thickness = mm(1.5); body.name = 'Body tube';
  const chute = makeComponent('parachute') as Parachute; chute.diameter = 0.6; chute.packedLength = mm(70); chute.deploy = { event: 'ejection', value: 0 };
  const lug = makeComponent('lug') as LaunchLug; lug.length = mm(60); lug.outerDiameter = mm(8.5); lug.offset = mm(330);
  const can = makeComponent('mass') as MassObject; Object.assign(can, { name: 'CanSat', ...canPreset('esa') });
  const motor = motorWith(findMotor('AeroTech', 'G80')); motor.delay = 7; // just after the top
  body.children.push(can, chute, lug, motor);
  const r: Rocket = { id: uid(), name: 'CanSat rocket example', stages: [{ id: uid(), name: 'Sustainer', components: [nose, body] }] };
  placeCan(r, can);
  return r;
}

/** A rocket that stands on four legs: propellers hold it upright from the top of the flight, brake it and set it down by the pad. Experimental, and a simulation only. */
export function landerExample(): Rocket {
  const d = mm(66);
  const nose = makeComponent('nose', d) as NoseCone;
  nose.name = 'Nose cone'; nose.length = d * 3; nose.material = 'pla'; nose.thickness = mm(1.4);
  noseWeight(nose, 110, d);
  const body = section('Body tube', d, 0.68, { root: 1.7, span: 1.25, thickness: mm(3) });
  body.name = 'Body tube'; body.thickness = mm(1);
  const lug = makeComponent('lug') as LaunchLug; lug.length = mm(50); lug.outerDiameter = mm(8); lug.offset = mm(300);
  const chute = makeComponent('parachute') as Parachute; chute.name = 'Backup parachute'; chute.diameter = 0.7; chute.packedLength = mm(70); chute.offset = mm(60);
  const kit = makeComponent('mass') as MassObject; Object.assign(kit, { name: 'Propeller landing', ...landerPreset() });
  body.children.push(chute, lug, motorWith(findMotor('AeroTech', 'G80')), kit);
  const r: Rocket = { id: uid(), name: 'Landing rocket example', stages: [{ id: uid(), name: 'Rocket', components: [nose, body] }] };
  placeLander(r); fitLander(r);
  return r;
}

/** A rocket with a flight computer that opens its parachute, and a receiver with servos on the fins, so it can be steered by hand on the way up. A simulation only. */
export function radioExample(): Rocket {
  const d = mm(66);
  const nose = makeComponent('nose', d) as NoseCone;
  nose.name = 'Nose cone'; nose.length = d * 3; nose.material = 'pla'; nose.thickness = mm(1.4);
  const body = section('Body tube', d, 0.72, { root: 1.5, span: 1, thickness: mm(3) });
  body.name = 'Body tube'; body.thickness = mm(1);
  for (const c of body.children) if (c.type === 'fins') c.count = 4; // two pairs: one for each stick direction
  const lug = makeComponent('lug') as LaunchLug; lug.length = mm(50); lug.outerDiameter = mm(8); lug.offset = mm(420);
  const chute = makeComponent('parachute') as Parachute; chute.diameter = 0.8; chute.packedLength = mm(80); chute.offset = mm(60); chute.deploy = { event: 'apogee', value: 0 };
  const bay = makeComponent('mass') as MassObject; Object.assign(bay, { name: 'Electronics bay', ...bayPreset(true) });
  body.children.push(chute, bay, lug, motorWith(findMotor('AeroTech', 'G64')));
  const r: Rocket = { id: uid(), name: 'Radio control example', stages: [{ id: uid(), name: 'Rocket', components: [nose, body] }] };
  makeRoomForBay(r); reweighBay(bay, ['diameter'], 4);
  return r;
}

/**
 * A boost glider: an engine pod on a short pylon carries it up, the ejection charge pushes the pod off, and it glides back down on its wing. The
 * proportions follow Estes' technical report TR-4; it is a starting point to see how gliders work, not a certified design.
 */
export function gliderExample(): Rocket {
  const { nose, boom } = gliderKit();
  boom.children.push(podKit(boom.outerDiameter, 'B6', 4));
  const r: Rocket = { id: uid(), name: 'Boost glider example', stages: [{ id: uid(), name: 'Glider', components: [nose, boom] }] };
  trimGlider(r);
  return r;
}

export const EXAMPLES = [
  { id: 'two-stage', title: 'Two-stage rocket', blurb: 'A booster lights first and lets go; the sustainer lights a moment later.', build: twoStageExample },
  { id: 'boosters', title: 'Strap-on boosters', blurb: 'Two boosters fire with the core and let go when they are empty.', build: boostersExample },
  { id: 'cansat', title: 'CanSat rocket', blurb: 'Carries a drinks-can satellite up and lets it out to fly down by itself.', build: cansatExample },
  { id: 'lander', title: 'Rocket that lands', blurb: 'Propellers hold it upright on the way down and set it on its legs. Experimental.', build: landerExample },
  { id: 'radio', title: 'Radio control rocket', blurb: 'A flight computer opens the parachute, and you steer the climb with a stick. Experimental.', build: radioExample },
  { id: 'glider', title: 'Boost glider', blurb: 'Goes up on a small engine pod, drops it, and glides down in circles on its wing.', build: gliderExample },
];
