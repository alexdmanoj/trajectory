import { altimeterOf, autoShoulderMm } from './altimeter';
import type { BodyTube, MassObject, NoseCone, Parachute, Rocket } from './model';
import { chuteForDescent } from './recovery';
import type { SimResult } from './sim';

/**
 * CanSats: a small satellite the size of a drinks can that a rocket carries up and lets out, and that comes down under its own parachute.
 * In a design it is a weight with `kind: 'cansat'` plus the fields below. Its weight includes its parachute.
 *
 * The limits are copied from the published rule books named in `source`. Competitions change them, so the app always says to check the current ones.
 */
export type CanRules = 'esa' | 'us' | 'custom';
export interface CanRuleSet {
  label: string; diameter: number; length: number; massMin: number; massMax: number;
  /** Slowest and fastest descent allowed, m/s, and what to aim for. */
  slow: number; fast: number; aim: number;
  /** The acceleration it has to survive, in g. */
  shock: number; source: string;
}
const mm = (v: number) => v / 1000;
export const CAN_RULES: Record<Exclude<CanRules, 'custom'>, CanRuleSet> = {
  esa: { label: 'European CanSat (ESA)', diameter: mm(66), length: mm(115), massMin: 0.3, massMax: 0.35, slow: 6, fast: 12, aim: 9.5, shock: 20, source: 'ESA’s CanSat requirements and the CanSat Malta 2025–26 guide' },
  us: { label: 'US CanSat Competition 2026', diameter: mm(136), length: mm(305), massMin: 0.99, massMax: 1.01, slow: 12, fast: 15, aim: 14, shock: 30, source: 'the CanSat Competition Guide 2026, Rev 1.0' },
};
export const canRulesOf = (c: MassObject): CanRuleSet | null => (c.canRules === 'custom' ? null : CAN_RULES[c.canRules ?? 'esa'] ?? null);

export const isCanSat = (c: { type: string; kind?: string }): c is MassObject => c.type === 'mass' && c.kind === 'cansat';
export const canSatsOf = (r: Rocket): MassObject[] => r.stages.flatMap((s) => s.components.flatMap((p) => p.children)).filter((c): c is MassObject => isCanSat(c));

export const CAN_CD = 0.8;
export const canCd = (c: MassObject): number => c.canCd ?? CAN_CD;
export const canChute = (c: MassObject): number => c.canChute ?? 0;
export const canPacked = (c: MassObject): number => (canChute(c) > 0 ? c.canPacked ?? mm(45) : 0);
/** Drag area (Cd × area) of its open parachute. */
export const canCdA = (c: MassObject): number => canCd(c) * Math.PI * (canChute(c) / 2) ** 2;
/** Parachute width for the descent speed its rules aim for, to the nearest 5 mm, in the air at the pad (sea level when left out). */
export const canChuteFor = (c: MassObject, air?: number): number => Math.round(chuteForDescent(c.mass, canCd(c), canRulesOf(c)?.aim ?? 9.5, air) * 200) / 200;

/** Everything that changes when a set of rules is picked: its size, weight and parachute. */
export function canPreset(rules: CanRules): Partial<MassObject> {
  const q = rules === 'custom' ? CAN_RULES.esa : CAN_RULES[rules];
  const c: Partial<MassObject> = { kind: 'cansat', canRules: rules };
  if (rules === 'custom') return c;
  const mass = rules === 'esa' ? 0.33 : 1;
  return { ...c, diameter: q.diameter, length: q.length, mass, canPacked: rules === 'esa' ? mm(45) : mm(60), canCd: CAN_CD, canChute: canChuteFor({ mass, canRules: rules } as MassObject) };
}

/** Room left round it in the tube, so it slides out: 1.5 mm each side. */
export const CAN_PLAY = mm(3);

const hostOf = (r: Rocket, can: MassObject): BodyTube | null => {
  for (const s of r.stages) for (const p of s.components) if (p.type === 'tube' && p.children.some((c) => c.id === can.id)) return p;
  return null;
};
/** Length of what the part in front pushes into the top of this tube. */
function shoulderInto(r: Rocket, tube: BodyTube): number {
  const stage = r.stages.find((s) => s.components.includes(tube));
  const before = stage?.components[stage.components.indexOf(tube) - 1];
  if (!before || before.type !== 'nose') return 0;
  const n = before as NoseCone;
  return n.aftShoulder?.length ?? Math.max(autoShoulderMm(n.baseDiameter * 1000) / 1000, altimeterOf(n) ? mm(20) : 0);
}
/** Space needed in the tube that carries it, front to back, and the space there is. */
export function canSpace(r: Rocket, can: MassObject): { tube: BodyTube; inside: number; need: number; have: number; shoulder: number; chute: Parachute | null } | null {
  const tube = hostOf(r, can);
  if (!tube) return null;
  const shoulder = shoulderInto(r, tube), chute = tube.children.find((c): c is Parachute => c.type === 'parachute') ?? null;
  const motor = Math.max(0, ...tube.children.map((c) => (c.type === 'motor' ? c.motorLength : 0)));
  const others = tube.children.filter((c) => isCanSat(c) && c.id !== can.id).reduce((t, c) => t + (c as MassObject).length + canPacked(c as MassObject), 0);
  return {
    tube, shoulder, chute, inside: tube.outerDiameter - 2 * tube.thickness, have: tube.length,
    need: shoulder + canPacked(can) + can.length + others + (chute ? chute.packedLength + mm(10) : 0) + motor,
  };
}
/** Stand it behind the nose cone's shoulder with its own parachute in front, and the rocket's parachute behind it, so the charge pushes everything out. */
export function placeCan(r: Rocket, can: MassObject): void {
  const q = canSpace(r, can);
  if (!q) return;
  can.anchor = 'top'; can.offset = q.shoulder + canPacked(can);
  if (q.chute) { q.chute.anchor = 'top'; q.chute.offset = can.offset + can.length + mm(5); }
}
/** Widen the body and lengthen the tube until it fits, then put everything in order. */
export function makeRoomForCan(r: Rocket, id: string): void {
  const can = canSatsOf(r).find((c) => c.id === id), q = can ? canSpace(r, can) : null;
  if (!can || !q) return;
  if (q.inside < can.diameter + CAN_PLAY) {
    const was = q.tube.outerDiameter, od = Math.ceil((can.diameter + CAN_PLAY + 2 * q.tube.thickness) * 1000) / 1000;
    for (const s of r.stages) for (const p of s.components) {
      if (p.type === 'tube' && Math.abs(p.outerDiameter - was) < 1e-6) p.outerDiameter = od;
      if (p.type === 'nose' && Math.abs(p.baseDiameter - was) < 1e-6) { p.length *= Math.min(od / was, 1.6); p.baseDiameter = od; if (p.aftShoulder) p.aftShoulder.diameter = od - 2 * q.tube.thickness; }
    }
  }
  const now = canSpace(r, can)!;
  if (now.have < now.need) now.tube.length = Math.ceil(now.need * 100) / 100;
  placeCan(r, can);
}

export interface CanCheck { id: string; level: 'ok' | 'warn' | 'fail'; label: string; /** plain English, with the numbers */ text: string }
/** Every rule that can be checked from the design and its flight. `fmt` turns metres, kilograms and m/s into the person's units. */
export function canChecks(r: Rocket, can: MassObject, flight: SimResult | null, fmt: { len: (v: number) => string; mass: (v: number) => string; speed: (v: number) => string }): CanCheck[] {
  const out: CanCheck[] = [], q = canRulesOf(can), space = canSpace(r, can), e = 1e-6;
  if (q) {
    const small = can.diameter <= q.diameter + e && can.length <= q.length + e;
    out.push({ id: 'size', level: small ? 'ok' : 'fail', label: 'Size', text: small ? `Fits the limit of ${fmt.len(q.diameter)} wide and ${fmt.len(q.length)} long` : `Larger than the limit of ${fmt.len(q.diameter)} wide and ${fmt.len(q.length)} long` });
    const okMass = can.mass >= q.massMin - e && can.mass <= q.massMax + e;
    out.push({ id: 'mass', level: okMass ? 'ok' : 'fail', label: 'Weight', text: `${fmt.mass(can.mass)}; the rules ask for ${fmt.mass(q.massMin)} to ${fmt.mass(q.massMax)}` });
  }
  if (!space) out.push({ id: 'fit', level: 'fail', label: 'Fit', text: 'It has to sit in a body tube to be let out' });
  else if (space.inside < can.diameter + mm(1)) out.push({ id: 'fit', level: 'fail', label: 'Fit', text: `The tube is only ${fmt.len(space.inside)} wide inside; it needs about ${fmt.len(can.diameter + CAN_PLAY)}` });
  else if (space.have < space.need - e) out.push({ id: 'fit', level: 'fail', label: 'Fit', text: `The tube is ${fmt.len(space.have)} long; the CanSat, both parachutes, the nose shoulder and the motor need ${fmt.len(space.need)}` });
  else out.push({ id: 'fit', level: 'ok', label: 'Fit', text: `Fits, with ${fmt.len(space.inside - can.diameter)} to spare across the tube` });
  if (canChute(can) <= 0) out.push({ id: 'descent', level: 'fail', label: 'Descent', text: 'It has no parachute of its own' });
  if (!flight?.ok) return out;
  const drop = flight.staging?.drops.find((d) => d.canId === can.id);
  if (!drop) { out.push({ id: 'release', level: 'fail', label: 'Release', text: 'It is never let out in this flight' }); return out; }
  if (canChute(can) > 0) {
    const v = drop.descentSpeed ?? drop.landingSpeed, slow = q?.slow ?? 0, fast = q?.fast ?? 12;
    out.push({ id: 'descent', level: v >= slow - 0.05 && v <= fast + 0.05 ? 'ok' : 'warn', label: 'Descent', text: q ? `Comes down at ${fmt.speed(v)}; the rules ask for ${fmt.speed(q.slow)} to ${fmt.speed(q.fast)}` : `Comes down at ${fmt.speed(v)}` });
  }
  const g = flight.maxAccel / 9.80665;
  if (q) out.push({ id: 'shock', level: g <= q.shock ? 'ok' : 'warn', label: 'Launch force', text: `Up to ${g.toFixed(0)} g on the way up; it has to survive ${q.shock} g` });
  return out;
}
