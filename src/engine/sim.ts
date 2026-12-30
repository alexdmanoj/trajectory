import { analyze } from './analysis';
import { makeDragModel } from './drag';
import { getMotor, thrustAt } from './motors';
import type { BayResult, BayTrack } from './electronics';
import type { LandingResult } from './lander';
import type { Rocket } from './model';

/** International Standard Atmosphere (troposphere + lower stratosphere), SI. */
export function isa(alt: number): { rho: number; T: number; a: number } {
  const h = Math.max(alt, 0);
  let T: number, p: number;
  if (h <= 11000) { T = 288.15 - 0.0065 * h; p = 101325 * Math.pow(T / 288.15, 5.25588); }
  else { T = 216.65; p = 22632 * Math.exp((-9.80665 * (h - 11000)) / (287.053 * T)); }
  return { rho: p / (287.053 * T), T, a: Math.sqrt(1.4 * 287.053 * T) };
}

/** Zero-lift drag coefficient at 17 m/s (Mach 0.05) at sea level, for quick comparisons. The full model is in drag.ts. */
export function dragBase(r: Rocket): number {
  return makeDragModel(r)({ speed: 17, altitude: 0, mach: 17 / 340.3, density: 1.225, temperature: 288.15 });
}

/** Air at a height above the launch site given measured conditions at the pad (temperature K, pressure Pa), with the standard lapse rate. */
export function surfaceAtmosphere(z: number, T0: number, p0: number): { rho: number; T: number; a: number } {
  const T = Math.max(T0 - 0.0065 * z, 180); // below the pad (a launch from a hill) the air is warmer and thicker
  const p = p0 * Math.pow(T / T0, 5.25588);
  return { rho: p / (287.053 * T), T, a: Math.sqrt(1.4 * 287.053 * T) };
}

/** Full flight state sampled every 0.02 s (only filled when requested), used for playback. */
export interface FlightTrack {
  t: number[]; x: number[]; z: number[]; vx: number[]; vz: number[];
  y: number[]; // sideways distance (m) to the right of the climb direction; non-zero only when the wind changes direction with height or the rod leans across it
  vy: number[]; // sideways speed
  th: number[]; // pitch from vertical toward +x (rad)
  lean: number[]; // how far the nose points out of the plane of the climb, to the right of it (rad)
  aoa: number[]; // degrees
  thrust: number[]; mach: number[]; stab: number[]; // stability margin in calibers
  phase: number[]; // 0 on rail, 1 powered/coast, 2 tumbling, 3 under parachute, 4 falling on its propellers (or waiting for them), 5 braking to land, 6 gliding on its wings
  chute: number[]; // parachute opening 0..1
  /** Distance from the centre of gravity back to the tail of the rocket as it is at this moment (the tail moves up when a stage lets go). */
  cgTail: number[];
  /** Which configuration of the rocket is flying (index into `staging.configs`). */
  cfg: number[];
  /** Push of the landing propellers, as a share of the most they make (0 without them). */
  props: number[];
  /** Only for a rocket whose fins are set at an angle: how far it has turned about its long axis (rad) and how fast it turns (rad/s). */
  roll?: number[]; spin?: number[];
  /** Only for a rocket with an electronics bay. */
  bay?: BayTrack;
  /** Only for a glider: which way its nose and its back point (x along the wind, y to the right of it, z up), as six lists: nose x, y, z, back x, y, z. */
  att?: number[][];
}

/** How a glider came down. */
export interface GlideResult {
  /** When and how high above the pad it began to glide, and for how long it did, s and m. */
  t: number; height: number; time: number;
  /** Averages over the glide once it has settled: speed through the air, sinking speed (m/s), and metres forward through the air for each metre down. */
  speed: number; sink: number; ratio: number;
  /** The most the wing had to carry during the whole flight: newtons, and as a multiple of the weight, and when. */
  load: number; loadG: number; loadAt: number;
  /** How far the nose had swung round from where the rod pointed when the last motor burned out, degrees (360 is a whole loop). */
  arc: number;
  /** How it met the ground: `landed` on its belly, `hard` (steep or fast), or `crashed` into it. */
  outcome: 'landed' | 'hard' | 'crashed';
}

/** What staging and strap-on sets did during the flight. */
export interface StagingInfo {
  /** The rocket as it is from each let-go onward; the first entry is the whole rocket at launch. */
  configs: Array<{ t0: number; label: string; removedStageIds: string[]; removedStrapOnIds: string[]; margin: number; mass: number }>;
  motors: Array<{ mountId: string; tIgn: number; burn: number; count: number; stageIndex: number; strapOnId: string | null; /** where the motor's tail is, from the nose tip */ x: number }>;
  /** Parts that fell away, each flown on its own to the ground. */
  drops: Array<{
    t: number; label: string; stageIds: string[]; strapOnIds: string[]; count: number; mass: number; hasChute: boolean;
    /** Set when this is a CanSat that was let out, with the straight-down part of its landing speed. */
    canId?: string; descentSpeed?: number;
    landingSpeed: number; landingX: number; landingT: number; /** how far its nose pointed out of the plane of the climb when it let go, rad */ lean?: number; path: Array<{ t: number; x: number; y: number; z: number; th: number }>;
  }>;
}

export interface SimResult {
  ok: boolean; reason?: string;
  apogee: number; apogeeTime: number; maxVelocity: number; maxAccel: number; railExitSpeed: number;
  burnout: number; thrustToWeight: number; liftoffMass: number; motorName: string;
  t: number[]; alt: number[]; vel: number[]; range: number[]; lateral: number[];
  /** The fastest it turns about its long axis, rad/s. Only when its fins are set at an angle. */
  maxSpin?: number;
  /** How dense the air is at the pad, kg/m³ (a forecast, a high site): what a parachute has to be sized for. Not set on another world. */
  padAir?: number;
  // full-flight results
  flightTime: number; landingSpeed: number; /** straight-down part of the landing speed: what the parachute is sized for */ descentSpeed: number; drift: number; planeBearing: number; landingEast: number; landingNorth: number; /** how high the ground is where it came down, above the pad, m: only for a flight over real ground */ landingHeight?: number; maxMach: number; maxAoA: number; deployed: boolean;
  events: Array<{ t: number; label: string }>;
  track?: FlightTrack;
  staging?: StagingInfo;
  /** Only for a rocket with a propeller landing kit. */
  landing?: LandingResult;
  /** Only for a rocket with an electronics bay. */
  bay?: BayResult;
  /** Only for a glider that got to glide. */
  glide?: GlideResult;
}

export const EMPTY: SimResult = { ok: false, apogee: 0, apogeeTime: 0, maxVelocity: 0, maxAccel: 0, railExitSpeed: 0, burnout: 0, thrustToWeight: 0, liftoffMass: 0, motorName: '', t: [], alt: [], vel: [], range: [], lateral: [], flightTime: 0, landingSpeed: 0, descentSpeed: 0, drift: 0, planeBearing: 0, landingEast: 0, landingNorth: 0, maxMach: 0, maxAoA: 0, deployed: false, events: [] };

export interface VerticalOptions { railLength: number; siteAltitude: number; dt: number }
const DEFAULT_VERTICAL: VerticalOptions = { railLength: 1, siteAltitude: 0, dt: 0.005 };

/** Vertical (1-DOF) powered ascent + coast with RK4. Kept as a fast cross-check for the full simulator in flight.ts. */
export function simulateVertical(r: Rocket, opt: VerticalOptions = DEFAULT_VERTICAL): SimResult {
  const a = analyze(r);
  const motorPart = r.stages.flatMap((s) => s.components.flatMap((p) => p.children)).find((c) => c.type === 'motor');
  const motor = motorPart && motorPart.type === 'motor' ? getMotor(motorPart.motorId) : undefined;
  if (!motor) return { ...EMPTY, reason: 'Pick a motor to see predicted flight.' };

  const aRef = Math.PI * (a.refDiameter / 2) ** 2;
  const dragFn = makeDragModel(r);
  const propKg = motor.propG / 1000;
  const mDry = a.mass - (motorPart!.type === 'motor' ? motorPart!.loadedMass : 0) + (motor.totG - motor.propG) / 1000;
  const m0 = mDry + propKg;
  const burn = motor.curve[motor.curve.length - 1]![0];
  const mass = (t: number) => mDry + propKg * Math.max(1 - t / burn, 0);
  const g = 9.80665;
  const state = { t: 0, h: 0, v: 0 };
  const dt = opt.dt;

  const deriv = (t: number, h: number, v: number): [number, number] => {
    const { rho, a: sound, T } = isa(opt.siteAltitude + h);
    const cd = dragFn({ speed: Math.abs(v), altitude: h, mach: Math.abs(v) / sound, density: rho, temperature: T });
    const drag = 0.5 * rho * v * Math.abs(v) * cd * aRef;
    const thrust = thrustAt(motor, t);
    const onPad = h <= 0 && thrust < mass(t) * g;
    if (onPad) return [0, 0];
    return [v, (thrust - drag) / mass(t) - g];
  };

  const out: SimResult = { ...EMPTY, t: [], alt: [], vel: [], range: [], lateral: [], events: [], ok: true, motorName: `${motor.maker} ${motor.name}`, burnout: burn, liftoffMass: m0, thrustToWeight: (motor.maxN > 0 ? motor.maxN : motor.avgN) / (m0 * g) };
  let railSet = false;
  let lastV = 0;
  const sampleEvery = Math.max(1, Math.round(0.05 / dt));
  let n = 0;
  while (state.t < 400) {
    const { t, h, v } = state;
    const k1 = deriv(t, h, v);
    const k2 = deriv(t + dt / 2, h + (dt / 2) * k1[0], v + (dt / 2) * k1[1]);
    const k3 = deriv(t + dt / 2, h + (dt / 2) * k2[0], v + (dt / 2) * k2[1]);
    const k4 = deriv(t + dt, h + dt * k3[0], v + dt * k3[1]);
    state.h = h + (dt / 6) * (k1[0] + 2 * k2[0] + 2 * k3[0] + k4[0]);
    state.v = v + (dt / 6) * (k1[1] + 2 * k2[1] + 2 * k3[1] + k4[1]);
    state.t = t + dt;
    if (state.h < 0) state.h = 0;
    if (!railSet && state.h >= opt.railLength) { out.railExitSpeed = state.v; railSet = true; }
    out.maxVelocity = Math.max(out.maxVelocity, state.v);
    out.maxAccel = Math.max(out.maxAccel, (state.v - lastV) / dt);
    lastV = state.v;
    if (state.h > out.apogee) { out.apogee = state.h; out.apogeeTime = state.t; }
    if (n++ % sampleEvery === 0) { out.t.push(state.t); out.alt.push(state.h); out.vel.push(state.v); }
    if (state.v < 0 && state.t > burn) break; // apogee reached
    if (state.t > 3 && state.h <= 0 && state.v <= 0) { out.reason = 'Motor is too weak to lift this rocket.'; out.ok = false; break; }
  }
  return out;
}
