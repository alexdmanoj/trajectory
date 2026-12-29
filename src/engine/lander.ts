import type { AeroAt } from './aero';
import { analyze } from './analysis';
import { parentRadius } from './geometry';
import type { MassObject, Parent, Rocket } from './model';
import { finalConfiguration, planStaging } from './staging';

/**
 * Propeller landing (experimental): a ring of electric motors and propellers, a battery, a flight controller and legs that hold the rocket
 * upright from the top of its flight, let it fall tail first, brake it and set it down.
 *
 * In a design it is a weight with `kind: 'lander'` plus the fields below. It is a simulation only: there is no flight software here for a real
 * rocket, and nothing in this file has been compared with a real landing or with another simulator. See docs/LANDING.md for every assumption.
 */
type Vec = [number, number, number];
const dot = (a: Vec, b: Vec) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const unit = (a: Vec): Vec => { const l = Math.hypot(a[0], a[1], a[2]) || 1; return [a[0] / l, a[1] / l, a[2] / l]; };
const clamp = (v: number, lo: number, hi: number) => Math.min(Math.max(v, lo), hi);

export const isLander = (c: { type: string; kind?: string }): c is MassObject => c.type === 'mass' && c.kind === 'lander';
/** The landing kit of a rocket, if it has one, and the body part that carries it. */
export function landerOf(r: Rocket): { kit: MassObject; host: Parent; stageIndex: number } | null {
  for (let i = 0; i < r.stages.length; i++) for (const host of r.stages[i]!.components) for (const c of host.children) if (isLander(c)) return { kit: c, host, stageIndex: i };
  return null;
}

// ---------- the hardware ----------
/** Typical hobby figures, used for the estimated weight. Real parts differ: weigh yours and type the weight in. */
const BATTERY_WH_PER_KG = 130, BATTERY_W_PER_KG = 4000, USABLE = 0.8;
/** Electrical power needed compared with an ideal propeller: propeller, motor and speed controller together. */
const EFFICIENCY = 0.5;
/** Most push a hobby propeller usually makes, N per square metre of its diameter squared (a 5 inch one: about 12.5 N; the most powerful ones about 40% more). */
const PUSH_PER_D2 = 775;

export const LAND_DEFAULT = { landProps: 4, landProp: 0.127, landPush: 10, landBattery: 8, landFeet: 0.16 } as const;
export const kitProps = (c: MassObject): number => Math.max(3, Math.round(c.landProps ?? LAND_DEFAULT.landProps));
export const kitProp = (c: MassObject): number => c.landProp ?? LAND_DEFAULT.landProp;
export const kitPush = (c: MassObject): number => c.landPush ?? LAND_DEFAULT.landPush;
export const kitBattery = (c: MassObject): number => c.landBattery ?? LAND_DEFAULT.landBattery;
export const kitFeet = (c: MassObject): number => c.landFeet ?? LAND_DEFAULT.landFeet;

/** Weight from the sizes: motors with their propellers and speed controllers, arms and legs, flight controller with its sensors, and the battery (kg). */
export function kitMass(c: MassObject): number {
  const n = kitProps(c), push = kitPush(c);
  return n * (0.005 + 0.0052 * push) + 0.012 + 0.0016 * n * push + 0.045 + kitBattery(c) / BATTERY_WH_PER_KG;
}
/** Distance from the rocket's axis to each motor: the propellers clear the body and each other. */
export function armRadius(c: MassObject, bodyRadius: number): number {
  const d = kitProp(c);
  return Math.max(bodyRadius + d / 2 + 0.01, (1.06 * d) / (2 * Math.sin(Math.PI / kitProps(c))));
}
/** Largest push a propeller of this size usually makes, N. */
export const pushForProp = (d: number): number => PUSH_PER_D2 * d * d;
/** Smallest usual propeller for a push, to the nearest 5 mm. */
export const propForPush = (push: number): number => Math.ceil(Math.sqrt(push / PUSH_PER_D2) * 200) / 200;
/** Extra drag area (Cd × area, m²) in the airstream: arms, still propellers and legs. */
export function kitDrag(c: MassObject, bodyRadius: number, legLength: number): number {
  const n = kitProps(c), d = kitProp(c);
  const arms = 1.1 * n * Math.max(armRadius(c, bodyRadius) - bodyRadius, 0) * 0.008;
  const blades = 0.08 * n * Math.PI * (d / 2) ** 2;
  const out = Math.max(kitFeet(c) - bodyRadius, 0), sin = out / Math.max(Math.hypot(out, legLength), 1e-6);
  return arms + blades + 1.1 * 4 * Math.hypot(out, legLength) * 0.005 * sin * sin;
}
/** Electrical power (W) for a total push of `T` newtons. */
export const powerFor = (T: number, n: number, d: number, rho: number): number => (T <= 0 || rho <= 0 ? 0 : (T ** 1.5 / Math.sqrt(2 * rho * n * Math.PI * (d / 2) ** 2)) / EFFICIENCY);

/** Choose motors, propellers, battery and legs for a rocket that weighs `without` kg at landing without the kit and is `length` m long. */
export function sizeKit(c: MassObject, without: number, length: number, bodyRadius: number, gravity = 9.80665): Partial<MassObject> {
  const n = kitProps(c);
  const kit = { ...c } as MassObject;
  for (let i = 0; i < 40; i++) {
    const m = without + kitMass(kit);
    kit.landPush = Math.max(Math.ceil(((2.4 * m * gravity) / n) * 2) / 2, 1);
    kit.landProp = Math.max(Math.round(propForPush(kit.landPush) * 1.2 * 200) / 200, 0.05); // a little larger than it must be: slower air needs less power
    // enough for the peak draw, and for about half a minute of hovering
    const peak = powerFor(n * kit.landPush, n, kit.landProp, 1.225), hover = powerFor(m * gravity, n, kit.landProp, 1.225);
    kit.landBattery = Math.ceil(Math.max((1.1 * peak * BATTERY_WH_PER_KG) / BATTERY_W_PER_KG, (hover * 30) / 3600 / USABLE) * 2) / 2;
  }
  kit.landFeet = Math.ceil(Math.max(length * 0.24, bodyRadius + 0.06) * 100) / 100;
  return { landPush: kit.landPush, landProp: kit.landProp, landBattery: kit.landBattery, landFeet: kit.landFeet, mass: Math.round(kitMass(kit) * 1000) / 1000, landWeighed: false };
}
/** What a new kit starts with, before it is sized for the rocket it goes on. */
export const landerPreset = (): Partial<MassObject> => ({
  kind: 'lander', ...LAND_DEFAULT, landStart: 'top', landHome: true, landWeighed: false, length: 0.05, diameter: 0.02,
  mass: Math.round(kitMass({ kind: 'lander', ...LAND_DEFAULT } as unknown as MassObject) * 1000) / 1000,
});

/** Size the kit for the rocket it is on, as that rocket is when it comes down. */
export function fitLander(r: Rocket): void {
  const found = landerOf(r);
  if (!found) return;
  const plan = planStaging(r), final = finalConfiguration(r, plan).rocket, a = analyze(final), left = new Set(a.parts.map((p) => p.id));
  const spent = plan.slots.filter((s) => left.has(s.mount.id)).reduce((t, s) => t + s.mount.propellantMass * s.count, 0);
  const cans = a.parts.length ? final.stages.flatMap((s) => s.components.flatMap((p) => p.children)).filter((c) => c.type === 'mass' && c.kind === 'cansat').reduce((t, c) => t + (c as MassObject).mass, 0) : 0;
  Object.assign(found.kit, sizeKit(found.kit, Math.max(a.mass - (found.kit.massOverride ?? found.kit.mass) - spent - cans, 0.01), a.length, parentRadius(found.host, found.host.length / 2)));
}
/** Put the kit just ahead of the fins, near the tail. */
export function placeLander(r: Rocket): void {
  const found = landerOf(r);
  if (!found) return;
  const { kit, host } = found;
  kit.diameter = Math.max(parentRadius(host, host.length / 2) * 1.4, 0.005);
  const front = Math.min(host.length, ...host.children.map((c) => (c.type === 'fins' || c.type === 'tubefins' ? (c.anchor === 'top' ? c.offset : host.length - (c.type === 'fins' ? c.rootChord : c.length) - c.offset) : host.length)));
  kit.anchor = 'top'; kit.offset = Math.max(front - kit.length - 0.01, 0);
}

export type KitCheck = { id: string; level: 'ok' | 'warn' | 'fail'; label: string; text: string };
export const OUTCOME_WORDS: Record<LandingOutcome, string> = { landed: 'Lands upright', hard: 'Lands hard', tipped: 'Tips over', crashed: 'Crashes', parachute: 'Saved by its parachute' };
/** Whether this kit can do the job, in plain words. `l` is the landing the simulator just flew, when there is one. */
export function kitChecks(r: Rocket, c: MassObject, l: LandingResult | undefined, f: { speed: (v: number) => string; len: (v: number) => string; /** a distance on the ground */ far: (v: number) => string }): KitCheck[] {
  const out: KitCheck[] = [], push = realPush(c), most = Math.min(push.rated, push.fed), fits = pushForProp(kitProp(c));
  if (l) {
    out.push({ id: 'landing', level: l.outcome === 'landed' ? 'ok' : l.outcome === 'hard' || l.outcome === 'parachute' ? 'warn' : 'fail', label: `${OUTCOME_WORDS[l.outcome]}.`, text: l.outcome === 'landed' ? `It touches down at ${f.speed(l.down)}, ${f.far(l.distance)} from its spot beside the pad` : l.why.replace(/\.$/, '') });
    const h = l.hover;
    out.push({ id: 'push', level: h <= 0.55 ? 'ok' : h <= 0.75 ? 'warn' : 'fail', label: 'Push.', text: h < 1 ? `Hovering takes ${Math.round(h * 100)}% of the ${most.toFixed(0)} N it can make${h <= 0.55 ? '' : '. Half or less leaves room to brake and steer'}` : `It cannot even hover: ${most.toFixed(0)} N is less than the rocket weighs` });
    out.push({ id: 'battery', level: l.used <= 0.6 ? 'ok' : l.used <= 0.85 ? 'warn' : 'fail', label: 'Battery.', text: l.used < 0.995 ? `The landing uses ${Math.max(Math.round(l.used * 100), 1)}% of what it can safely give` : 'It runs out before the rocket is down' });
  } else if (push.fed < 0.95 * push.rated) out.push({ id: 'battery', level: 'warn', label: 'Battery.', text: `It can feed ${push.fed.toFixed(0)} N of the ${push.rated.toFixed(0)} N the motors could make` });
  const over = kitPush(c) > 1.45 * fits;
  out.push({ id: 'prop', level: over ? 'warn' : 'ok', label: 'Propellers.', text: over ? `One this size usually makes about ${fits.toFixed(0)} N at most. Use about ${f.len(propForPush(kitPush(c)))}` : `The size suits ${kitPush(c)} N each` });
  const backup = r.stages.some((s) => s.components.some((p) => p.children.some((q) => q.type === 'parachute')));
  out.push({ id: 'backup', level: backup ? 'ok' : 'warn', label: 'Backup.', text: backup ? 'A parachute opens if the landing is lost high enough up' : 'No parachute to fall back on' });
  return out;
}
/** The sizes that set the estimated weight. */
export const KIT_SIZES = ['landProps', 'landProp', 'landPush', 'landBattery', 'landFeet'];
/** After an edit of a kit: its weight follows its sizes, until a weight is typed in. */
export function reweigh(c: MassObject, changed: string[]): void {
  if (changed.includes('mass')) c.landWeighed = true;
  else if (!c.landWeighed && changed.some((k) => KIT_SIZES.includes(k))) c.mass = Math.round(kitMass(c) * 1000) / 1000;
}

// ---------- the landing ----------
export type LandingFault = 'none' | 'late' | 'weak' | 'gps' | 'prop';
export const FAULTS: Array<{ id: LandingFault; label: string }> = [
  { id: 'none', label: 'Nothing' }, { id: 'late', label: 'Propellers start 1.5 s late' }, { id: 'weak', label: 'Weak battery (25% less push)' },
  { id: 'gps', label: 'Position lost (no GPS)' }, { id: 'prop', label: 'One propeller breaks' },
];
export type LandingOutcome = 'landed' | 'hard' | 'tipped' | 'crashed' | 'parachute';
export interface LandingResult {
  outcome: LandingOutcome;
  /** In plain words, what went wrong; empty when it landed. */
  why: string;
  down: number; side: number; /** degrees from upright */ tilt: number; /** from the spot it aims for, 5 m downwind of the pad */ distance: number;
  startT: number; startZ: number;
  /** The speed it is let fall at before it brakes, m/s. */
  fallSpeed: number;
  usedWh: number; /** share of the battery's usable energy */ used: number; peakW: number;
  /** Push needed to hover, as a share of the most the motors make. */
  hover: number;
}

/** What the rocket is like at this moment, worked out by the flight simulator. */
export interface LanderBody { m: number; cg: number; inertia: number; cpShift: number; aRef: number; bodyArea: number; tail: number; aero: (alpha: number, mach: number) => AeroAt }
/** Most push the kit can really make at sea level: the motors, or what the battery can feed them, whichever is less. */
export function realPush(c: MassObject): { rated: number; fed: number } {
  const n = kitProps(c), disk = n * Math.PI * (kitProp(c) / 2) ** 2, maxW = (kitBattery(c) / BATTERY_WH_PER_KG) * BATTERY_W_PER_KG;
  return { rated: n * kitPush(c), fed: (maxW * EFFICIENCY * Math.sqrt(2 * 1.225 * disk)) ** (2 / 3) };
}

export interface LanderEnv {
  G: number;
  air: (z: number) => { rho: number; a: number };
  wind: (z: number) => { x: number; y: number };
  fault: LandingFault;
  /** There is a parachute to fall back on, so a landing that is lost is given up while there is still height for it. */
  backup: boolean;
  /** Chooses the gusts and the position error; 0 means a position without error. */
  seed: number;
}
/** Position, speed, the way the nose points and how fast that turns: x along the wind, y to the right of it, z up. */
export interface LanderState { p: Vec; v: Vec; nose: Vec; swing: Vec }

const TAU = Math.PI * 2;
/** Height it waits at until it is over its landing spot, m. */
const HOLD = 6;
/** It aims for a spot this far downwind of the pad, m, so that it does not come down on the launch rod. */
const BESIDE = 5;
const frac = (v: number) => v - Math.floor(v);
const noise = (seed: number, k: number) => frac(Math.sin(seed * 12.9898 + k * 78.233) * 43758.5453);

export function makeLander(kit: MassObject, bodyRadius: number, kitCdA: number, env: LanderEnv) {
  const n = kitProps(kit), D = kitProp(kit), disk = n * Math.PI * (D / 2) ** 2, arm = armRadius(kit, bodyRadius);
  const wh = kitBattery(kit), usable = wh * USABLE * 3600, maxW = (wh / BATTERY_WH_PER_KG) * BATTERY_W_PER_KG;
  const rated = n * kitPush(kit) * (env.fault === 'weak' ? 0.75 : 1);
  const offset = env.seed ? [BESIDE + 1.2 * (noise(env.seed, 1) * 2 - 1), 1.2 * (noise(env.seed, 2) * 2 - 1)] : [BESIDE, 0];
  const home = kit.landHome !== false && env.fault !== 'gps';

  let push = 0, twist: Vec = [0, 0, 0]; // what the motors really give: they follow the orders with a short lag
  let steer: [number, number] = [0, 0], trim: Vec = [0, 0, 0]; // slow corrections that build up against a steady wind
  let joules = 0, peakW = 0, startT = -1, startZ = 0, fallSpeed = 0, badFor = 0, broken = false, dead = false, hover = 0, topZ = 0, apogeeT = -1;
  let steady = 0, cleared = false; // whether it is over its landing spot and still enough to come down
  let stage: 'wait' | 'fall' | 'brake' = 'wait', gaveUp = '';

  /** Wind with gusts: a quarter of the wind speed, coming and going over one to six seconds. */
  const windAt = (z: number, t: number): [number, number] => {
    const w = env.wind(z), size = 0.25 * Math.hypot(w.x, w.y);
    const g = (k: number) => (Math.sin((TAU * t) / 1.3 + TAU * noise(env.seed, k)) + 1.4 * Math.sin((TAU * t) / 2.9 + TAU * noise(env.seed, k + 1)) + 1.6 * Math.sin((TAU * t) / 6.1 + TAU * noise(env.seed, k + 2))) / 2.4;
    return [w.x + size * g(5), w.y + 0.6 * size * g(9)];
  };

  /** Move the rocket on by `dt` seconds. */
  const step = (t: number, dt: number, s: LanderState, b: LanderBody): LanderState => {
    if (apogeeT < 0) { apogeeT = t; topZ = s.p[2]; }
    const { m, inertia } = b, G = env.G, d = s.nose, z = s.p[2], { rho, a: snd } = env.air(z), w = windAt(z, t);

    // ---- the air on the body ----
    const rel: Vec = [s.v[0] - w[0], s.v[1] - w[1], s.v[2]];
    const Va = dot(rel, d), sideV: Vec = [rel[0] - Va * d[0], rel[1] - Va * d[1], rel[2] - Va * d[2]], Vn = Math.hypot(sideV[0], sideV[1], sideV[2]), V = Math.hypot(Va, Vn);
    const nx: Vec = Vn > 1e-9 ? [sideV[0] / Vn, sideV[1] / Vn, sideV[2] / Vn] : [0, 0, 0];
    const q = 0.5 * rho * V * V, off = Math.atan2(Vn, Math.abs(Va)), al = Math.min(off, 0.6);
    const ae = b.aero(al, V / snd), cn = Math.max(ae.cn, 0.1), cp = ae.cp - b.cpShift, broad = clamp((off - 0.6) / 0.6, 0, 1);
    const sideForce = q * ((1 - broad) * b.aRef * cn * al + broad * 0.9 * b.bodyArea * Math.sin(off));
    const axial = -Math.sign(Va) * q * Math.cos(off) ** 2 * (b.aRef * (Va < 0 ? 1.1 : 0.6) + kitCdA); // tail first, the flat back end leads
    const turn = ((cp - b.cg) * q * b.aRef * cn * al * (1 - 0.5 * broad)) / inertia; // swings the nose toward the way it is moving: the wrong way in a fall
    const damp = (0.5 * rho * V * b.aRef * (ae.s2 - 2 * b.cg * ae.s1 + b.cg * b.cg * ae.s0)) / inertia;

    // ---- the motors ----
    if (startT < 0 && !gaveUp) {
      const due = kit.landStart === 'height' ? z <= (kit.landHeight ?? 60) && s.v[2] < 0 : true;
      if (due && t >= apogeeT + (env.fault === 'late' ? 1.5 : 0) && (env.fault !== 'late' || kit.landStart !== 'height' || badFor++ > 1.5 / dt)) { startT = t; startZ = z; stage = 'fall'; badFor = 0; }
    }
    if (startT >= 0 && env.fault === 'prop' && !broken && z < 0.6 * Math.max(topZ, 1) && t > startT + 1) broken = true;
    const thin = rho / 1.225;
    // six or more can lose one and carry on, by also easing off the one opposite; with four there is nothing left to balance it
    let top = rated * thin * (broken ? (n >= 6 ? (n - 2) / n : 0.5) : 1);
    if (rho > 0) top = Math.min(top, (maxW * (env.fault === 'weak' ? 0.75 : 1) * EFFICIENCY * Math.sqrt(2 * rho * disk)) ** (2 / 3));
    // air streaming up through a propeller that is pushing up stirs itself into a ring, and part of the push is lost (vortex ring state)
    const own = Math.sqrt(Math.max(push, 0.05) / Math.max(2 * rho * disk, 1e-9)), up = Math.max(-Va, 0) / own;
    const ring = 1 - 0.25 * Math.exp(-(((up - 1) / 0.45) ** 2));
    hover = Math.max(hover, (m * G) / Math.max(top, 1e-6));

    let wantPush = 0, wantTwist: Vec = [0, 0, 0];
    const upright = d[2], on = startT >= 0 && !gaveUp && !dead;
    if (on) {
      // How fast it may fall: slow enough that the propellers can still turn it against the air, and that leaning still steers the right way
      const lever = Math.max(cp - b.cg, 0), base = 0.5 * m * G;
      const q1 = lever > 1e-4 ? (0.6 * 0.707 * arm * base) / (lever * b.aRef * cn * 0.35) : Infinity, q2 = base / (b.aRef * cn);
      if (!fallSpeed) fallSpeed = clamp(Math.sqrt((2 * Math.min(q1, q2)) / Math.max(rho, 1e-6)), 3, 25);
      const spare = clamp((0.6 * top) / m - G, 0.4, 14), aB = 0.7 * spare, touch = 0.5;
      // It stops a few metres up and waits there until it is over its spot and no longer sliding, unless the battery is running down
      const reachX = home ? offset[0]! - s.p[0] : 0, reachY = home ? offset[1]! - s.p[1] : 0;
      steady = Math.hypot(reachX, reachY) < 1.2 && Math.hypot(s.v[0], s.v[1]) < 0.5 ? steady + dt : 0;
      if (cleared && home && z > 2.5 && Math.hypot(s.v[0], s.v[1]) > 1.2 && joules < 0.6 * usable && t < startT + 120) cleared = false; // pushed off again: wait once more
      if (steady > 1 || env.fault === 'gps' || joules > 0.6 * usable || t > startT + 120) cleared = true;
      const hold = cleared ? 0 : Math.min(HOLD, 0.5 * topZ), room = z - 0.6 - hold;
      const vb = Math.sqrt((cleared ? touch * touch : 0) + 2 * aB * Math.max(room, 0)), want = !cleared && room < 0.5 ? clamp(-0.8 * room, -0.4, 1.5) : -Math.min(fallSpeed, vb), braking = vb < fallSpeed;
      if (braking && stage === 'fall') stage = 'brake';
      const airUp = axial * d[2] - sideForce * nx[2];
      const lift = m * (G + 3 * (want - s.v[2]) + (braking && room > 0.5 ? aB * clamp(s.v[2] / want, 0, 1) : 0)) - airUp;
      wantPush = upright > 0.5 ? clamp(lift / Math.max(upright, 0.8), 0.25 * m * G, 0.92 * top) : 0.35 * top;

      // Steering: lean toward where it wants to go. The air pushes a leaning body the other way, so less lean is used the faster it falls.
      const tx = reachX, ty = reachY, far = Math.hypot(tx, ty), vmax = Math.min(0.5 * far, 6) / Math.max(far, 1e-6);
      const ex = tx * vmax - s.v[0], ey = ty * vmax - s.v[1];
      const grip = push - 0.5 * rho * Va * Va * b.aRef * cn;
      let lean: [number, number] = [0, 0];
      if (env.fault !== 'gps' && grip > 0.25 * m * G) {
        const most = 0.4;
        lean = [((1.3 * ex + steer[0]) * m) / grip, ((1.3 * ey + steer[1]) * m) / grip];
        const l = Math.hypot(lean[0], lean[1]); if (l > most) lean = [(lean[0] * most) / l, (lean[1] * most) / l];
        else steer = [clamp(steer[0] + 0.4 * ex * dt, -3, 3), clamp(steer[1] + 0.4 * ey * dt, -3, 3)];
      }
      const aim = unit([lean[0], lean[1], 1]), along = dot(aim, d), perp: Vec = [aim[0] - along * d[0], aim[1] - along * d[1], aim[2] - along * d[2]];
      const size = Math.hypot(perp[0], perp[1], perp[2]), angle = Math.atan2(size, along), k = size > 1e-6 ? angle / size : 0;
      const err: Vec = [perp[0] * k, perp[1] * k, perp[2] * k];
      if (angle < 0.5) trim = [clamp(trim[0] + 45 * err[0] * dt, -30, 30), clamp(trim[1] + 45 * err[1] * dt, -30, 30), 0];
      wantTwist = [0, 1, 2].map((i) => 45 * err[i]! + trim[i]! - 12 * s.swing[i]!) as Vec;
      // turning force comes from speeding up one side and slowing the other, so there is none to spare at no push or at full push
      const most = (0.707 * arm * Math.max(Math.min(push, top - push), 0)) / inertia, ask = Math.hypot(wantTwist[0], wantTwist[1], wantTwist[2]);
      if (ask > most) wantTwist = wantTwist.map((v) => (v * most) / ask) as Vec;
      const w2 = powerFor(push, n, D, rho); peakW = Math.max(peakW, w2); joules += w2 * dt;
      if (joules > usable) { dead = true; gaveUp = 'The battery ran out before it was down.'; }
      // a landing that has been lost: lying over, or falling much faster than it should, although it is trying
      const sinking = z > HOLD && want - s.v[2] > 4, lying = upright < 0.35;
      badFor = t > startT + 2 && (sinking || lying) ? badFor + dt : 0;
      if (env.backup && badFor > 0.6) gaveUp = broken ? 'One propeller broke, and the others could not hold it.' : 'The propellers could not hold it upright against the air.';
    }
    const lag = 1 - Math.exp(-dt / 0.05), ramp = on ? clamp((t - startT) / 0.4, 0, 1) : 0;
    push += (wantPush * ramp - push) * lag;
    for (let i = 0; i < 3; i++) twist[i] = twist[i]! + (wantTwist[i]! - twist[i]!) * lag;
    if (dead || gaveUp) { push = 0; twist = [0, 0, 0]; }
    const real = push * ring;
    // four propellers with one gone: the push is off centre and nothing can balance it
    const tip = broken && n < 6 ? (0.35 * arm * push) / inertia : 0;

    // ---- move on ----
    const f = (i: 0 | 1 | 2) => ((real + axial) * d[i] - sideForce * nx[i]) / m - (i === 2 ? G : 0);
    const v: Vec = [s.v[0] + f(0) * dt, s.v[1] + f(1) * dt, s.v[2] + f(2) * dt];
    const p: Vec = [s.p[0] + ((s.v[0] + v[0]) / 2) * dt, s.p[1] + ((s.v[1] + v[1]) / 2) * dt, z + ((s.v[2] + v[2]) / 2) * dt];
    const e = [0, 1, 2].map((i) => (s.swing[i]! + (turn * nx[i]! + twist[i]! + (i === 0 ? tip : 0)) * dt) / (1 + damp * dt)) as Vec;
    const nose = unit([d[0] + e[0] * dt, d[1] + e[1] * dt, d[2] + e[2] * dt]), r = dot(e, nose);
    return { p, v, nose, swing: [e[0] - r * nose[0], e[1] - r * nose[1], e[2] - r * nose[2]] };
  };

  /** What happened when it touched the ground. */
  const touchdown = (s: LanderState, b: LanderBody, underChute: boolean): LandingResult => {
    const down = Math.max(-s.v[2], 0), side = Math.hypot(s.v[0], s.v[1]), tilt = Math.acos(clamp(s.nose[2], -1, 1));
    // Standing on four feet, it is weakest between two of them. A sideways speed at touchdown pivots it over the feet on that side.
    const foot = kitFeet(kit) * Math.SQRT1_2, h = Math.max(b.tail, 0.01), reach = Math.hypot(foot, h), k2 = b.inertia / b.m, beta = Math.atan2(foot, h);
    const spin = (side * h) / (reach * reach + k2), need = env.G * reach * (1 - Math.cos(Math.max(beta - tilt, 0)));
    const w = env.wind(Math.max(2 * h, 1)), blow = 0.5 * env.air(0).rho * (1.25 * Math.hypot(w.x, w.y)) ** 2 * 0.9 * b.bodyArea * h;
    const topples = 0.5 * (reach * reach + k2) * spin * spin >= need, blown = blow > b.m * env.G * foot;
    let outcome: LandingOutcome, why = '';
    if (underChute) { outcome = 'parachute'; why = `${gaveUp || 'The landing was given up.'} The backup parachute opened.`; }
    else if (down > 4 || tilt > 0.6 || startT < 0) {
      outcome = 'crashed';
      why = gaveUp || (broken && n < 6 ? `One propeller broke, and the other ${n - 1} could not hold it.` : startT < 0 ? 'The propellers never started: it does not come down through the height you set.' : tilt > 0.6 ? 'It was not upright when it reached the ground.' : hover > 0.75 ? 'The propellers are too weak to stop it in time.' : kit.landStart === 'height' ? 'The propellers started too low to stop it in time.' : 'It could not stop in time.');
    } else if (topples || blown) { outcome = 'tipped'; why = blown && !topples ? 'It landed, then the wind blew it over. Wider legs would hold it.' : side > 1 ? 'It was still sliding sideways when it touched down, and tipped over.' : 'It touched down and tipped over. Wider legs would hold it.'; }
    else if (down > 1.5 || tilt > 0.21) { outcome = 'hard'; why = down > 1.5 ? 'It stayed upright but hit the ground hard.' : 'It landed at an angle.'; }
    else outcome = 'landed';
    return { outcome, why, down, side, tilt: (tilt * 180) / Math.PI, distance: Math.hypot(s.p[0] - BESIDE, s.p[1]), startT, startZ, fallSpeed, usedWh: joules / 3600, used: usable > 0 ? joules / usable : 0, peakW, hover };
  };

  return {
    step, touchdown,
    /** Push now, as a share of the most the motors make. */
    share: () => (rated > 0 ? clamp(push / rated, 0, 1) : 0),
    push: () => push,
    get stage() { return stage; }, get gaveUp() { return gaveUp; }, get broken() { return broken; }, get started() { return startT >= 0; },
  };
}
