import { analyze } from './analysis';
import { parentRadius } from './geometry';
import { landerOf } from './lander';
import type { BodyTube, FinSet, MassObject, Parachute, Parent, Rocket } from './model';
import type { SimResult } from './sim';
import { finalConfiguration, planStaging } from './staging';

/**
 * Electronics bay and radio control: a flight computer or altimeter, a battery, an arming switch, a GPS with a telemetry radio, a radio control
 * receiver and servos that move small tabs on the fins.
 *
 * In a design it is a weight with `kind: 'ebay'` plus the fields below. In the simulated flight it decides things: it notices the launch and the
 * highest point, opens the parachute, and does none of that when it has no power or is not connected. It is a simulation only. There is no
 * software here for a real rocket, nothing in it steers by itself (the sticks do, moved by a person), and it says nothing about ejection charges.
 * The weights, currents and ranges are typical figures, not measurements. See docs/ELECTRONICS.md for every assumption.
 */
const clamp = (v: number, lo: number, hi: number) => Math.min(Math.max(v, lo), hi);

export const isBay = (c: { type: string; kind?: string }): c is MassObject => c.type === 'mass' && c.kind === 'ebay';
/** The electronics bay of a rocket, if it has one, and the body part that carries it. */
export function bayOf(r: Rocket): { bay: MassObject; host: Parent; stageIndex: number } | null {
  for (let i = 0; i < r.stages.length; i++) for (const host of r.stages[i]!.components) for (const c of host.children) if (isBay(c)) return { bay: c, host, stageIndex: i };
  return null;
}

// ---------- the hardware ----------
export type BayComputer = 'none' | 'altimeter' | 'computer';
export const BAY_DEFAULT = {
  bayComputer: 'computer' as BayComputer, bayBattery: 500, baySwitch: true, bayRadio: true, bayRadioRange: 2000, bayReceiver: false, bayRcRange: 800,
  bayServos: false, bayTab: 0.2, bayThrow: 10, bayServo: 0.1, bayWait: 20, bayClear: true,
} as const;
/** Everything in the bay, with the typical figure where the design says nothing. */
export function bayParts(c: MassObject) {
  return {
    computer: c.bayComputer ?? BAY_DEFAULT.bayComputer, battery: c.bayBattery ?? BAY_DEFAULT.bayBattery, armSwitch: c.baySwitch ?? BAY_DEFAULT.baySwitch,
    radio: c.bayRadio ?? BAY_DEFAULT.bayRadio, radioRange: c.bayRadioRange ?? BAY_DEFAULT.bayRadioRange,
    receiver: c.bayReceiver ?? BAY_DEFAULT.bayReceiver, rcRange: c.bayRcRange ?? BAY_DEFAULT.bayRcRange,
    servos: c.bayServos ?? BAY_DEFAULT.bayServos, tab: c.bayTab ?? BAY_DEFAULT.bayTab, throw: c.bayThrow ?? BAY_DEFAULT.bayThrow, servo: c.bayServo ?? BAY_DEFAULT.bayServo,
    wait: c.bayWait ?? BAY_DEFAULT.bayWait, clear: c.bayClear ?? BAY_DEFAULT.bayClear,
  };
}
export const canSteer = (c: MassObject): boolean => { const p = bayParts(c); return p.receiver && p.servos; };

/** Two lithium cells in a row. Everything runs from this one battery. */
const VOLTS = 7.4, WH_PER_KG = 130, USABLE = 0.8;
/** Typical weights, kg. */
const KG = { altimeter: 0.009, computer: 0.015, armSwitch: 0.004, radio: 0.02, receiver: 0.006, servo: 0.011, wires: 0.004 };
/** Typical current from the battery, mA: always on, and per servo while it moves. */
const MA = { altimeter: 12, computer: 45, radio: 120, receiver: 60, servo: 8, servoMoving: 220 };
/** Without an arming switch everything is on from the moment the battery is plugged in, while the rocket is still being put together: this many minutes more. */
export const NO_SWITCH_EXTRA = 40;

/** Weight from what is in it: the boards, the battery, and the plywood sled with its two end discs (kg). `fins` is how many fins carry a servo. */
export function bayMass(c: MassObject, fins = 4): number {
  const p = bayParts(c), d = c.diameter, L = c.length;
  return KG.wires + 1.4 * d * L + 3.2 * d * d + (p.battery * VOLTS) / 1000 / WH_PER_KG + (p.computer === 'none' ? 0 : KG[p.computer])
    + (p.armSwitch ? KG.armSwitch : 0) + (p.radio ? KG.radio : 0) + (p.receiver ? KG.receiver : 0) + (p.servos ? KG.servo * fins : 0);
}
/** Current while it waits on the pad, mA: the typed-in figure, or a typical one for what is in it. */
export function bayDraw(c: MassObject, fins = 4): number {
  if (c.bayCurrent !== undefined) return Math.max(c.bayCurrent, 0);
  const p = bayParts(c);
  return (p.computer === 'none' ? 0 : MA[p.computer]) + (p.radio ? MA.radio : 0) + (p.receiver ? MA.receiver : 0) + (p.servos ? MA.servo * fins : 0);
}
/** How long the battery lasts, and how much of it is left at launch (0 to 1) after the wait on the pad. */
export function bayPower(c: MassObject, fins = 4): { minutes: number; draw: number; onFor: number; left: number } {
  const p = bayParts(c), draw = bayDraw(c, fins), usable = p.battery * USABLE, minutes = draw > 0 ? (usable / draw) * 60 : Infinity;
  const onFor = p.wait + (p.armSwitch ? 0 : NO_SWITCH_EXTRA);
  return { minutes, draw, onFor, left: p.battery <= 0 ? 0 : draw > 0 ? clamp(1 - onFor / minutes, 0, 1) : 1 };
}

export const bayPreset = (rc = false): Partial<MassObject> => {
  const c = { kind: 'ebay', ...BAY_DEFAULT, bayReceiver: rc, bayServos: rc, bayWeighed: false, length: 0.1, diameter: 0.03 } as Partial<MassObject>;
  return { ...c, mass: Math.round(bayMass(c as MassObject) * 1000) / 1000 };
};
/** What is in the bay, as a list in words. */
export function bayList(c: MassObject, fins = 4): string[] {
  const p = bayParts(c);
  return [...(p.computer === 'none' ? [] : [p.computer === 'altimeter' ? 'altimeter' : 'flight computer']), `${p.battery} mAh battery`, ...(p.armSwitch ? ['arming switch'] : []),
    ...(p.radio ? ['GPS and telemetry radio'] : []), ...(p.receiver ? ['radio control receiver'] : []), ...(p.servos ? [`${fins} servos`] : [])];
}
/** Back to the typical weight and current for what is in it. */
export function typicalBay(c: MassObject, fins = 4): void { c.bayWeighed = false; delete c.bayCurrent; c.mass = Math.round(bayMass(c, fins) * 1000) / 1000; }
/** The parts and sizes that set the estimated weight. */
export const BAY_SIZES = ['bayComputer', 'bayBattery', 'baySwitch', 'bayRadio', 'bayReceiver', 'bayServos', 'length', 'diameter'];
/** After an edit of a bay: its weight follows what is in it, until a weight is typed in. */
export function reweighBay(c: MassObject, changed: string[], fins = 4): void {
  if (changed.includes('mass')) c.bayWeighed = true;
  else if (!c.bayWeighed && changed.some((k) => BAY_SIZES.includes(k))) c.mass = Math.round(bayMass(c, fins) * 1000) / 1000;
}

/** The fins the servos move: the lowest set on the stage that carries the bay. */
export function steeredFins(r: Rocket): FinSet | null {
  const found = bayOf(r);
  if (!found || !canSteer(found.bay)) return null;
  const sets = r.stages[found.stageIndex]!.components.flatMap((p) => p.children).filter((c): c is FinSet => c.type === 'fins' && c.count >= 3);
  return sets[sets.length - 1] ?? null;
}
export const steers = (r: Rocket): boolean => steeredFins(r) !== null;

const chuteOf = (r: Rocket): Parachute | null => r.stages.flatMap((s) => s.components.flatMap((p) => p.children)).find((c): c is Parachute => c.type === 'parachute') ?? null;

/** Where the free room in its tube is: behind the parachute, in front of the motor. */
export function bayRoom(r: Rocket): { tube: BodyTube; from: number; to: number; inside: number } | null {
  const found = bayOf(r);
  if (!found || found.host.type !== 'tube') return null;
  const tube = found.host, kids = tube.children.filter((c) => c.id !== found.bay.id);
  const front = (c: { anchor: 'top' | 'bottom'; offset: number }, len: number) => (c.anchor === 'top' ? c.offset : tube.length - len - c.offset);
  let from = 0.03, to = tube.length; // room for the nose cone's shoulder
  for (const c of kids) if (c.type === 'parachute') from = Math.max(from, front(c, c.packedLength) + c.packedLength + 0.005);
  for (const c of kids) if (c.type === 'mass' && c.kind === 'cansat') from = Math.max(from, front(c, c.length) + c.length + 0.005);
  for (const c of kids) if (c.type === 'motor') to = Math.min(to, front(c, c.motorLength) - 0.005);
  return { tube, from, to, inside: tube.outerDiameter - 2 * tube.thickness };
}
/** Put the bay behind the parachute, so nothing is in the way when the parachute comes out, and make it as wide as the tube. */
export function placeBay(r: Rocket): void {
  const found = bayOf(r), room = bayRoom(r);
  if (!found) return;
  if (!room) { found.bay.diameter = Math.max(parentRadius(found.host, found.host.length / 2) * 1.7, 0.01); return; }
  const { bay } = found;
  bay.diameter = Math.max(Math.round((room.inside - 0.001) * 2000) / 2000, 0.01);
  if (room.to - room.from < bay.length && room.to - room.from >= 0.06) bay.length = Math.floor((room.to - room.from) * 200) / 200;
  bay.anchor = 'top'; bay.offset = room.from;
  reweighBay(bay, ['length'], steeredFins(r)?.count);
}
/** Lengthen the tube until the bay fits behind the parachute, then put it there. */
export function makeRoomForBay(r: Rocket): void {
  const found = bayOf(r), room = bayRoom(r);
  if (!found || !room) return;
  const short = found.bay.length - (room.to - room.from);
  if (short > 0) room.tube.length = Math.ceil((room.tube.length + short) * 200) / 200;
  placeBay(r);
}

// ---------- steering ----------
/**
 * How much of a fin's lift a tab along its back edge makes per radian it is turned, against turning the whole fin: thin-aerofoil theory for a
 * plain flap, times 0.7 for the gap, the short span and the thick air near the fin's root. `share` is the tab's part of the fin's chord.
 */
export function tabEffect(share: number): number {
  const s = clamp(share, 0, 1), th = Math.acos(2 * s - 1);
  return 0.7 * (1 - (th - Math.sin(th)) / Math.PI);
}

/** The sticks over time: at `t` seconds, how far they point along the two directions fixed to the rocket (-1 to 1), and whether the parachute switch is on. Each entry holds until the next one. */
export type StickLog = Array<[t: number, a: number, b: number, chute: 0 | 1]>;

export type BayFault = 'none' | 'switch' | 'flat' | 'wire' | 'radio';
/** What can go wrong with this bay, for the list in the 3D flight. */
export function bayFaults(c: MassObject): Array<{ id: BayFault; label: string }> {
  const p = bayParts(c);
  return [
    { id: 'none', label: 'Nothing' },
    ...(p.armSwitch ? [{ id: 'switch' as const, label: 'Arming switch left off' }] : []),
    { id: 'flat', label: 'Flat battery' },
    { id: 'wire', label: 'Parachute not connected' },
    ...(p.receiver || p.radio ? [{ id: 'radio' as const, label: 'Radio signal lost after 2 s' }] : []),
  ];
}

/** What the bay thinks is going on: a code for each moment of the flight. */
export const STAGE_WORDS = ['Off', 'Waiting for launch', 'Climbing', 'Past the top', 'Parachute out'] as const;
/** The bay at each moment of the flight record, in step with its other lists. */
export interface BayTrack {
  /** index into STAGE_WORDS */ stage: number[]; /** charge left, 0 to 1 */ charge: number[];
  /** strength of the signal to the receiver and from the telemetry radio, 0 (lost) to 1 */ rc: number[]; tele: number[];
  /** how far the tabs are turned, along the two directions fixed to the rocket, degrees */ a: number[]; b: number[];
  /** how far the first of those directions is turned round the body from the plane the rocket is drawn in, radians */ twist: number[];
}
export interface BayResult {
  /** Was there power when it was launched? */ on: boolean;
  /** Why the parachute was not opened by the electronics, in plain words. Empty when they did, or when it is not up to them. */ why: string;
  /** When it noticed the launch, noticed the top and opened the parachute, s; -1 for never. */ liftT: number; topT: number; openT: number;
  /** What opened the parachute. 'pilot' is a guess in a prediction without anybody at the sticks. */ by: '' | 'computer' | 'radio' | 'pilot' | 'motor';
  /** Speed when the parachute opened, m/s. */ openSpeed: number;
  /** Charge left at launch and at the end, 0 to 1. */ left: number; leftEnd: number;
  /** When the receiver lost the sticks before the parachute was out, and when the telemetry was lost, s; -1 for never. */ rcLost: number; teleLost: number;
  /** The telemetry was only lost once the rocket was down, or nearly. */ teleLow: boolean;
  /** Furthest from the pad in a straight line, m. */ far: number;
}

/** Barometers need some height before they are sure, and accelerometers a hard push held for a moment. */
export const LIFT_HEIGHT = 20;
const LIFT_G = 2.5, LIFT_HOLD = 0.1, DROP = 1.5, SMOOTH = 0.15, COMPUTER_LAG = 0.1;
/** A receiver keeps the last stick position this long after the signal goes, then centres everything, s. */
export const FAILSAFE = 0.5;
/** An aerial close to the ground reaches only this share of its range. */
const LOW = 0.2, LOW_BELOW = 2;
/** Full signal at a sixteenth of the range, none at the range: the signal weakens with the square of the distance. */
export const signalAt = (distance: number, range: number): number => (distance >= range ? 0 : clamp((20 * Math.log10(range / Math.max(distance, 0.1))) / 24, 0.02, 1));
/** In a prediction with nobody at the sticks, the pilot opens the parachute this long after the top, s. */
const PILOT = 0.5;

export interface BayMoment { x: number; y: number; /** height above the pad and above the ground below it, m */ z: number; clear: number; vz: number; speed: number; /** what the rocket feels, in g */ felt: number; /** the motor is still pushing */ pushing: boolean }
export interface BayEnv { fault: BayFault; /** when the parachute is meant to open; null without one */ deploy: Parachute['deploy'] | null; sticks?: StickLog; fins: number }

/** The bay in flight. The simulator calls `step` after every step of its own; the same flight with the same sticks gives the same answers. */
export function makeBay(bay: MassObject, env: BayEnv) {
  const p = bayParts(bay), power = bayPower(bay, env.fins), fault = env.fault === 'switch' && !p.armSwitch ? 'none' : env.fault;
  const has = p.computer !== 'none', steering = canSteer(bay) && env.fins >= 3;
  const event = env.deploy?.event, mine = event === 'apogee' || event === 'altitude' || event === 'delay' || event === 'timer';
  let charge = fault === 'flat' ? 0 : power.left, on = fault !== 'switch' && charge > 0;
  const started = on, left = charge;
  let liftT = -1, topT = -1, pushT = 0, smooth = 0, high = 0, downT = -1, realTop = -1;
  let rc = on && p.receiver ? 1 : 0, tele = on && p.radio ? 1 : 0, rcLost = -1, teleLost = -1, teleLow = false, quiet = 0, far = 0, a = 0, b = 0, frame = 0, fired = false, openT = -1, openSpeed = 0;
  let by: BayResult['by'] = '', wanted: '' | 'computer' | 'radio' | 'pilot' = '';
  const log = env.sticks, rate = 60 / Math.max(p.servo, 0.01); // degrees a second

  const link = (m: BayMoment, range: number, t: number): number => {
    if (fault === 'radio' && t >= 2) return 0;
    const d = Math.hypot(m.x, m.y, m.z);
    return signalAt(d, m.clear < LOW_BELOW && d > 30 ? range * LOW : range);
  };

  return {
    steering,
    /** Everything the electronics do in the `dt` seconds up to `t`. Says when the parachute is opened, or told to open with nothing connected. */
    step(t: number, dt: number, m: BayMoment): '' | 'open' | 'dud' {
      far = Math.max(far, Math.hypot(m.x, m.y, m.z));
      if (realTop < 0 && m.vz < 0 && t > 0.3) realTop = t;
      if (!on) { rc = tele = 0; return ''; }
      // ---- radio ----
      rc = p.receiver ? link(m, p.rcRange, t) : 0; tele = p.radio ? link(m, p.radioRange, t) : 0;
      if (p.receiver && rc <= 0 && rcLost < 0 && openT < 0) rcLost = t;
      if (p.radio && tele <= 0 && teleLost < 0) { teleLost = t; teleLow = m.clear < LOW_BELOW; }
      quiet = rc > 0 ? 0 : quiet + dt;
      if (log) while (frame + 1 < log.length && log[frame + 1]![0] <= t + 1e-9) { if (rc <= 0) break; frame++; }
      const now = log && log.length && log[frame]![0] <= t + 1e-9 ? log[frame]! : null;
      // ---- servos ----
      if (steering) {
        let ga = now && quiet < FAILSAFE ? now[1] : 0, gb = now && quiet < FAILSAFE ? now[2] : 0;
        const size = Math.hypot(ga, gb); if (size > 1) { ga /= size; gb /= size; }
        const go = (from: number, to: number) => from + clamp(to - from, -rate * dt, rate * dt), a0 = a, b0 = b;
        a = go(a, ga * p.throw); b = go(b, gb * p.throw);
        if (Math.abs(a - a0) + Math.abs(b - b0) > 1e-9) charge -= (MA.servoMoving * env.fins * dt) / 3600 / Math.max(p.battery * USABLE, 1e-9);
      }
      charge -= (power.draw * dt) / 3600 / Math.max(p.battery * USABLE, 1e-9);
      if (charge <= 0) { charge = 0; on = false; a = b = 0; return ''; } // the tabs spring back to the middle
      // ---- the computer: has it been launched, is it past the top? ----
      if (has) {
        smooth += (m.z - smooth) * Math.min(dt / SMOOTH, 1);
        if (liftT < 0) {
          pushT = m.felt >= LIFT_G ? pushT + dt : 0;
          if ((p.computer === 'computer' && pushT >= LIFT_HOLD) || smooth >= LIFT_HEIGHT) liftT = t;
        } else {
          high = Math.max(high, smooth);
          if (topT < 0) {
            if (p.computer === 'altimeter') { if (smooth < high - DROP) topT = t; }
            else { downT = m.vz < 0 && !m.pushing ? (downT < 0 ? t : downT) : -1; if (downT >= 0 && t - downT >= COMPUTER_LAG) topT = t; }
          }
        }
      }
      // ---- the parachute ----
      if (fired || !env.deploy) return '';
      if (has && mine && liftT >= 0) {
        const v = env.deploy.value;
        if (event === 'timer' ? t >= liftT + v : topT >= 0 && (event === 'apogee' || (event === 'delay' && t >= topT + v) || (event === 'altitude' && smooth <= v))) wanted = 'computer';
      }
      // while the motor pushes the switch does nothing: a parachute opened then would be torn off
      if (!wanted && now?.[3] && rc > 0 && p.receiver && !m.pushing) wanted = 'radio';
      if (!wanted && !log && !has && p.receiver && mine && rc > 0 && realTop >= 0) {
        const v = env.deploy.value;
        if (event === 'altitude' ? m.z <= v : t >= realTop + PILOT + (event === 'delay' ? v : 0)) wanted = 'pilot';
      }
      if (!wanted) return '';
      fired = true;
      if (fault === 'wire') return 'dud';
      by = wanted; openT = t; openSpeed = m.speed;
      return 'open';
    },
    /** The parachute was opened by something else (the motor's ejection charge, a stage letting go). */
    openedByMotor(t: number, speed: number) { if (by) return; by = 'motor'; openT = t; openSpeed = speed; fired = true; },
    /** How far the tabs are turned, radians, along the two directions fixed to the rocket. */
    get tabs(): [number, number] { return [(a * Math.PI) / 180, (b * Math.PI) / 180]; },
    get mine(): boolean { return mine; },
    record(k: BayTrack, twist = 0) {
      k.stage.push(!on ? 0 : openT >= 0 ? 4 : topT >= 0 ? 3 : liftT >= 0 ? 2 : 1);
      k.charge.push(charge); k.rc.push(rc); k.tele.push(tele); k.a.push(a); k.b.push(b); k.twist.push(twist);
    },
    result(): BayResult {
      const why = by || !env.deploy ? '' : !mine ? ''
        : fault === 'switch' ? 'The arming switch was left off, so nothing in the bay was on.'
          : p.battery <= 0 ? 'The bay has no battery.'
            : !started ? 'The battery was flat before launch.'
              : !on ? 'The battery ran flat in flight.'
                : fired ? 'The parachute was not connected, so nothing happened when it was told to open.'
                  : has && liftT < 0 ? `The ${p.computer === 'altimeter' ? 'altimeter' : 'flight computer'} never noticed the launch: this flight is too low and gentle for it.`
                    : !has && !p.receiver ? 'Nothing in the bay can tell when to open the parachute.'
                      : !has && rcLost >= 0 ? 'The radio lost the rocket, so the parachute switch did nothing.'
                        : !has && log ? 'The parachute switch was not used in time.'
                          : 'The moment set for the parachute never came.';
      return { on: started, why, liftT, topT, openT, by, openSpeed, left, leftEnd: charge, rcLost, teleLost, teleLow, far };
    },
  };
}

// ---------- can it do the job? ----------
export type BayCheck = { id: string; level: 'ok' | 'warn' | 'fail'; label: string; text: string };
export const clock = (min: number): string => (!Number.isFinite(min) ? 'forever' : min >= 90 ? `${(min / 60).toFixed(min >= 600 ? 0 : 1)} hours` : `${Math.round(min)} min`);
/** Whether this bay can do the job, in plain words. `f` is the flight just simulated, when there is one. */
export function bayChecks(r: Rocket, f: SimResult | null, say: { far: (v: number) => string; speed: (v: number) => string; len: (v: number) => string }): BayCheck[] {
  const found = bayOf(r);
  if (!found) return [];
  const { bay } = found, p = bayParts(bay), out: BayCheck[] = [], chute = chuteOf(r), fins = steeredFins(r), n = fins?.count ?? 4;
  const power = bayPower(bay, n), has = p.computer !== 'none', name = p.computer === 'altimeter' ? 'altimeter' : 'flight computer', b = f?.ok ? f.bay : undefined;
  // power
  if (p.battery <= 0) out.push({ id: 'power', level: 'fail', label: 'Power.', text: 'There is no battery, so nothing in the bay works' });
  else {
    const extra = p.armSwitch ? '' : `, plus about ${NO_SWITCH_EXTRA} min while you put the rocket together, because it has no arming switch`;
    const text = `The battery lasts about ${clock(power.minutes)}. It is on for ${Math.round(p.wait)} min on the pad${extra}`;
    out.push({ id: 'power', level: power.left <= 0 ? 'fail' : power.left < 0.4 ? 'warn' : 'ok', label: 'Power.', text: power.left <= 0 ? `${text}: it is flat before launch` : power.left < 0.4 ? `${text}: little is left for the flight` : text });
  }
  // the parachute
  const e = chute?.deploy.event, mine = e === 'apogee' || e === 'altitude' || e === 'delay' || e === 'timer';
  if (landerOf(r)) out.push({ id: 'chute', level: 'ok', label: 'Parachute.', text: 'The propeller landing decides about it, as its backup' });
  else if (!chute) out.push({ id: 'chute', level: 'warn', label: 'Parachute.', text: 'There is none to open' });
  else if (!mine) out.push({ id: 'chute', level: 'ok', label: 'Parachute.', text: `${e === 'separation' ? 'The stage below opens it when it lets go' : 'The motor’s own charge opens it'}${p.receiver ? ', or you do, with the switch' : has ? `; the ${name} only watches` : ''}` });
  else if (!has && !p.receiver) out.push({ id: 'chute', level: 'fail', label: 'Parachute.', text: 'Nothing in the bay can open it. Add an altimeter, a flight computer or a receiver' });
  else if (b) out.push(b.why
    ? { id: 'chute', level: 'fail', label: 'Parachute.', text: `Stays shut. ${b.why.replace(/\.$/, '')}` }
    : b.by === 'pilot' ? { id: 'chute', level: 'warn', label: 'Parachute.', text: 'Only you can open it, with the switch. The numbers here take it that you do so half a second after the top' }
      : { id: 'chute', level: b.openSpeed > 30 ? 'warn' : 'ok', label: 'Parachute.', text: `The ${name} opens it at ${b.openT.toFixed(1)} s, going ${say.speed(b.openSpeed)}${b.openSpeed > 30 ? ': fast enough to tear a real one' : ''}` });
  // radio
  if (p.radio && b && b.on) out.push({ id: 'tele', level: b.teleLost >= 0 && !b.teleLow ? 'warn' : 'ok', label: 'Telemetry.', text: b.teleLost < 0 ? `It keeps in touch for the whole flight, up to ${say.far(b.far)} away`
    : b.teleLow ? 'It keeps in touch until the rocket is on the ground, where a radio reaches less far. You then have the last position it sent' : `The signal is lost at ${b.teleLost.toFixed(0)} s. You have the last position it sent` });
  if (p.receiver && b && b.on) out.push({ id: 'rc', level: b.rcLost >= 0 ? 'warn' : 'ok', label: 'Radio control.', text: b.rcLost >= 0 ? `The sticks lose the rocket at ${b.rcLost.toFixed(0)} s, and the tabs then centre by themselves` : `The rocket stays inside the ${say.far(p.rcRange)} reach until the parachute is out` });
  // steering
  if (p.servos && !p.receiver) out.push({ id: 'steer', level: 'fail', label: 'Steering.', text: 'The servos need a receiver to tell them what to do' });
  else if (p.servos && !fins) out.push({ id: 'steer', level: 'fail', label: 'Steering.', text: 'It needs at least three fins on the same stage, to carry the tabs' });
  else if (fins) {
    const trim = trimAngle(r);
    out.push(fins.cant ? { id: 'steer', level: 'warn', label: 'Steering.', text: 'The fins are set at an angle, which makes a real rocket spin. Then steering by hand hardly works; the simulation of a steered flight leaves the spin out' }
      : trim > 14 ? { id: 'steer', level: 'warn', label: 'Steering.', text: `Very sharp: full stick holds the nose about ${Math.round(trim)}° off its path. Turn the tabs less, or make them smaller` }
        : trim < 2 ? { id: 'steer', level: 'warn', label: 'Steering.', text: `Very weak: full stick holds the nose only ${trim.toFixed(1)}° off its path. Make the tabs larger or let them turn further` }
          : { id: 'steer', level: 'ok', label: 'Steering.', text: `Full stick holds the nose about ${Math.round(trim)}° off its path` });
  }
  // room
  const room = bayRoom(r);
  if (found.stageIndex > 0) out.push({ id: 'fit', level: 'fail', label: 'Place.', text: 'It is on a stage that falls away. Move it to the top stage' });
  else if (room && bay.diameter > room.inside + 1e-6) out.push({ id: 'fit', level: 'fail', label: 'Room.', text: `The tube is only ${say.len(room.inside)} wide inside` });
  else if (room && (room.to - room.from < bay.length - 1e-6 || Math.abs(positionOf(bay, room.tube) - clamp(positionOf(bay, room.tube), room.from - 0.002, Math.max(room.to - bay.length, room.from) + 0.002)) > 1e-6)) out.push({ id: 'fit', level: 'warn', label: 'Room.', text: 'It overlaps the parachute or the motor' });
  else if (bay.diameter < NARROW) out.push({ id: 'fit', level: 'warn', label: 'Room.', text: `The tube is only ${say.len(bay.diameter)} wide inside. Most boards and batteries need about ${say.len(NARROW)} or more` });
  else out.push({ id: 'fit', level: 'ok', label: 'Room.', text: room ? 'It fits behind the parachute, in front of the motor' : found.host.type === 'nose' ? 'It sits in the nose cone' : 'It sits in a transition' });
  return out;
}
/** Narrower than this, few real boards and batteries fit, m. */
const NARROW = 0.022;
const positionOf = (c: MassObject, tube: BodyTube): number => (c.anchor === 'top' ? c.offset : tube.length - c.length - c.offset);

/** The angle to its path that full stick holds the nose at, degrees: where the push of the tabs and the pull of the fins balance. The motor is taken as half used. */
export function trimAngle(r: Rocket): number {
  const fins = steeredFins(r), found = bayOf(r);
  if (!fins || !found) return 0;
  const a = analyze(finalConfiguration(r, planStaging(r)).rocket), part = a.parts.find((q) => q.id === fins.id), p = bayParts(found.bay);
  if (!part) return 0;
  const prop = a.parts.filter((q) => q.type === 'motor').reduce((t, q) => t + q.mass, 0) * 0.25, tail = a.length, m = a.mass - prop, cg = (a.mass * a.cg - prop * (tail - 0.04)) / m;
  const pull = a.cnAlpha * (a.cp - cg), push = part.cnAlpha * tabEffect(p.tab) * (part.cp - cg) * p.throw;
  return pull <= 0 ? 90 : clamp(push / pull, 0, 90);
}
