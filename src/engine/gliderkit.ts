import { trimGlider, glideParts, podOf, wingOf } from './glider';
import { makeComponent, motorWith, uid, type BodyTube, type FinSet, type LaunchLug, type NoseCone, type Parachute, type Rocket, type StrapOn } from './model';
import { findMotor } from './motors';

/**
 * Ready-made glider parts, sized by the rules of thumb in Estes' technical report TR-4 (Boost Gliders): a tailplane of about 30% of the wing's
 * area, a fin of 5 to 10% of it, about 2.4 chords of fuselage between wing and tailplane, and a pylon of about 3/4 inch for a standard motor.
 */
const mm = (v: number) => v / 1000;
/** Light contest balsa, kg/m³. Wings are cut from the lightest sheet, so this is lighter than the usual figure. */
const LIGHT_BALSA = 130;
const BALSA = '#ecd9b2', SPRUCE = '#cfae7c', NAVY = '#1f3f7a';

export function makeWing(span = mm(460), root = mm(90)): FinSet {
  const w = makeComponent('fins') as FinSet;
  return Object.assign(w, {
    name: 'Wing', glide: 'wing', color: BALSA, count: 2, angle: 0, rootChord: root, tipChord: root * 0.67, span: span / 2, sweep: root * 0.2, thickness: root / 14, density: LIGHT_BALSA,
    crossSection: 'airfoil', dihedral: 10, camber: 3, circle: 40, anchor: 'top', offset: mm(95),
  } satisfies Partial<FinSet>);
}
export function makeTail(wing: FinSet): FinSet {
  const t = makeComponent('fins') as FinSet, area = 0.28 * wing.span * (wing.rootChord + wing.tipChord), chord = Math.sqrt(area / 4);
  return Object.assign(t, {
    name: 'Tailplane', glide: 'tail', color: BALSA, count: 2, angle: 0, rootChord: chord * 1.1, tipChord: chord * 0.9, span: chord * 2, sweep: chord * 0.15, thickness: mm(3), density: LIGHT_BALSA,
    crossSection: 'rounded', tilt: 2, anchor: 'bottom', offset: mm(12),
  } satisfies Partial<FinSet>);
}
/** The upright fin goes under the fuselage, out of the exhaust of a pod that rides on top of it. */
export function makeFin(wing: FinSet, below = true): FinSet {
  const f = makeComponent('fins') as FinSet, area = 0.08 * wing.span * (wing.rootChord + wing.tipChord), chord = Math.sqrt(area / 1.1);
  return Object.assign(f, {
    name: 'Fin', glide: 'fin', color: NAVY, count: 1, angle: below ? 270 : 90, rootChord: chord * 1.2, tipChord: chord * 0.8, span: chord * 1.1, sweep: chord * 0.4, thickness: mm(2), density: LIGHT_BALSA,
    crossSection: 'rounded', anchor: 'bottom', offset: 0,
  } satisfies Partial<FinSet>);
}

/** A glider without its engine pod: a small nose, a wooden stick, the wing, the tailplane and the fin. */
export function gliderKit(): { nose: NoseCone; boom: BodyTube } {
  const d = mm(6), nose = makeComponent('nose', d) as NoseCone, boom = makeComponent('tube', d) as BodyTube;
  Object.assign(nose, { name: 'Nose block', color: SPRUCE, length: mm(16), material: 'basswood', filled: true } satisfies Partial<NoseCone>);
  Object.assign(boom, { name: 'Fuselage', color: SPRUCE, length: mm(440), material: 'basswood', filled: true } satisfies Partial<BodyTube>);
  const wing = makeWing();
  boom.children.push(wing, makeTail(wing), makeFin(wing));
  return { nose, boom };
}

/** An engine pod for a glider: a nose cone, a tube with a motor and a small parachute, on a pylon. The ejection charge pushes it off. */
export function podKit(fuselage: number, motor = 'B6', delay?: number): StrapOn {
  const d = mm(18.7), gap = mm(9), nose = makeComponent('nose', d) as NoseCone, tube = makeComponent('tube', d) as BodyTube;
  Object.assign(nose, { name: 'Pod nose', color: NAVY, length: mm(45), material: 'balsa', filled: true } satisfies Partial<NoseCone>);
  Object.assign(tube, { name: 'Pod tube', length: mm(135), thickness: mm(0.35) } satisfies Partial<BodyTube>);
  const pylon = Object.assign(makeComponent('fins') as FinSet, { name: 'Pylon', color: BALSA, count: 1, angle: 180, rootChord: mm(80), tipChord: mm(80), span: gap, sweep: 0, thickness: mm(3), material: 'balsa', anchor: 'bottom', offset: mm(20) } satisfies Partial<FinSet>);
  const lug = Object.assign(makeComponent('lug') as LaunchLug, { length: mm(40), angle: 0, offset: mm(50) } satisfies Partial<LaunchLug>);
  const chute = Object.assign(makeComponent('parachute') as Parachute, { name: 'Pod parachute', diameter: mm(180), packedLength: mm(35), offset: mm(12), deploy: { event: 'ejection', value: 0 } } satisfies Partial<Parachute>);
  const m = motorWith(findMotor('Estes', motor));
  if (delay !== undefined) m.delay = delay;
  tube.children.push(pylon, lug, chute, m);
  return {
    id: uid(), type: 'strapon', name: 'Engine pod', mode: 'booster', atEjection: true, count: 1, angle: 90, radialOffset: fuselage / 2 + gap + d / 2,
    separationDelay: 0, anchor: 'top', offset: mm(-90), components: [nose, tube],
  };
}

export type GlidePart = 'wing' | 'tail' | 'fin' | 'pod';
/**
 * Add a wing, a tailplane, an upright fin or an engine pod to a design, sized for what is already there, and return its id. A glider has one of each:
 * asking for another one returns the one it has.
 */
export function addGlidePart(r: Rocket, part: GlidePart): string | null {
  const has = part === 'pod' ? podOf(r)?.id : glideParts(r).find((g) => g.f.glide === part)?.f.id;
  if (has) return has;
  const wing = wingOf(r), tubes = r.stages[0]!.components.filter((p): p is BodyTube => p.type === 'tube');
  const host = tubes.find((t) => t.children.some((c) => c.id === wing?.id)) ?? tubes.sort((a, b) => b.length - a.length)[0];
  if (!host) return null;
  if (part === 'pod') { const p = podKit(host.outerDiameter, 'B6', 4); host.children.push(p); return p.id; }
  // a wing about as wide as the body is long, and the others to match it
  const root = Math.min(Math.max(host.length * 0.2, mm(40)), mm(160));
  const f = part === 'wing' ? makeWing(root * 5.1, root) : part === 'tail' ? makeTail(wing ?? makeWing(root * 5.1, root)) : makeFin(wing ?? makeWing(root * 5.1, root));
  if (part === 'wing') f.offset = host.length * 0.21;
  host.children.push(f);
  if (glideParts(r).some((g) => g.f.glide === 'tail') && wingOf(r)) trimGlider(r);
  return f.id;
}
