import { groundOf, type Terrain } from './ground';
import { FIN_STALL, makeAero, type AeroAt } from './aero';
import { analyze, type Analysis } from './analysis';
import { canCdA, isCanSat } from './cansat';
import { parentRadius } from './geometry';
import { bayOf, bayParts, makeBay, steeredFins, tabEffect, type BayFault, type StickLog } from './electronics';
import { airframe, CIRCLE, wingOf, type Act, type Airframe } from './glider';
import { isLander, kitDrag, makeLander, type LandingFault } from './lander';
import { recoveryCdA, type MassObject, type Parachute, type Rocket } from './model';
import { thrustAt, type Motor } from './motors';
import { makeDragModel } from './drag';
import { makeRoll, type RollModel } from './roll';
import { planetAtmosphere, type Planet } from './planet';
import { EMPTY, isa, surfaceAtmosphere, type FlightTrack, type GlideResult, type SimResult, type StagingInfo } from './sim';
import { configurations, planStaging, type Cut, type MotorSlot } from './staging';
import { planeBearingOf, windInPlane, type WindLevel } from './windprofile';

/**
 * Full-flight simulator: 3 degrees of freedom in the vertical plane that contains the wind
 * (downrange x, altitude z, pitch angle θ). Handles the launch rail, weathercocking, wind that grows
 * with height, motor burn, coast, parachute deployment events, descent and landing drift.
 * Staging and strap-on boosters are handled by working out, before the flight, the rocket as it is after each let-go (its own mass,
 * balance, lift and drag) and switching between them at the right times. See docs/PHYSICS.md and docs/STAGING.md.
 */
export interface FlightOptions {
  railLength: number; // m
  siteAltitude: number; // m above sea level
  windSpeed: number; // m/s measured at 10 m, blowing toward +x
  windExponent: number; // power-law shear, 1/7 over open ground
  /** A measured or forecast wind profile. When given it replaces windSpeed/windExponent and may change direction with height. */
  windProfile?: WindLevel[];
  /** Air at the pad (temperature K, pressure Pa), e.g. from a forecast. When given, siteAltitude is ignored. */
  surface?: { T0: number; p0: number };
  launchAngle: number; // degrees from vertical, positive = tilted toward launchDirection
  /** Which way the rod leans: degrees clockwise, seen from above, from straight into the wind (0, the default). 180 leans with the wind. */
  launchDirection?: number;
  apogeeOnly?: boolean; // stop at apogee (fast; used for motor tables)
  motor?: Motor; // use this motor's data instead of the catalog entry (what-if, imports); with several motors it replaces the first one
  fast?: boolean; // coarser time steps (about 2x faster, apogee within about 0.5%): used by the optimizer
  track?: boolean; // also return the full flight state every 0.02 s (for 3D playback)
  /** Idealised stability: trust the calculated centre of pressure and give a rocket with a margin of 1 or more no disturbance, as OpenRocket does. Default false (realistic). */
  idealStability?: boolean;
  /** Multiplier on the pitch damping (for tuning against OpenRocket); default PITCH_DAMPING_FACTOR. */
  dampingFactor?: number;
  /** Fly on another world: its gravity and air. Missing means Earth with the standard atmosphere, exactly as before. */
  planet?: Planet;
  /** Only for a rocket with a propeller landing kit: what goes wrong on the way down, and a number that picks the gusts and the position error (0: a perfect position). */
  landingFault?: LandingFault;
  landingSeed?: number;
  /** The real ground round the pad. Without it the ground is level everywhere. */
  terrain?: Terrain;
  /** Only for a rocket with an electronics bay: what goes wrong with it, and how the sticks were moved. Without `sticks` nobody steers, and a parachute that only a pilot can open is taken to be opened just after the top. */
  bayFault?: BayFault;
  sticks?: StickLog;
}
/** The furthest the launch rod can lean from straight up, degrees. */
export const MAX_TILT = 85;
/** The furthest the NAR's model rocket safety code lets it lean; its high-power code says 20. */
export const SAFE_TILT = 30;
export const DEFAULT_FLIGHT: FlightOptions = { railLength: 1, siteAltitude: 0, windSpeed: 0, windExponent: 1 / 7, launchAngle: 0 };

const G0 = 9.80665;
/**
 * Multiplier on the classic (Barrowman-style) pitch damping. With the textbook value the rocket cocks into the wind too far
 * in winds above about 6 m/s compared with OpenRocket (tested at 2, 4.5, 9 and 14 m/s, docs/VALIDATION.md). Tripling it matches
 * OpenRocket to within 5% on apogee and landing distance up to 9 m/s. OpenRocket itself multiplies its damping by 3 for the
 * same reason ("higher damping yields much more realistic apogee turn"). Not verified against real flights.
 */
export const PITCH_DAMPING_FACTOR = 1;
/** A rocket whose centre of pressure is ahead of its balance point beyond this angle of attack tumbles (OpenRocket's stall angle). */
const TUMBLE_ANGLE = (17.5 * Math.PI) / 180;
type State = [number, number, number, number, number, number, number, number]; // x, z, vx, vz, θ, ω, y (sideways), vy

type Vec = [number, number, number];
const dot = (a: Vec, b: Vec) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const unit = (a: Vec): Vec => { const l = Math.hypot(...a) || 1; return [a[0] / l, a[1] / l, a[2] / l]; };

/** What a motor does over time: cumulative impulse, to burn the propellant down in step with the thrust. */
function burnModel(motor: Motor) {
  const burn = motor.curve[motor.curve.length - 1]![0];
  const casing = (motor.totG - motor.propG) / 1000;
  const propKg = motor.propG / 1000;
  const cum: number[] = [0];
  for (let i = 1; i < motor.curve.length; i++) cum.push(cum[i - 1]! + ((motor.curve[i]![1] + motor.curve[i - 1]![1]) / 2) * (motor.curve[i]![0] - motor.curve[i - 1]![0]));
  const total = cum[cum.length - 1]! || 1;
  const impulseAt = (t: number) => {
    if (t >= burn) return total;
    const c = motor.curve;
    let lo = 0, hi = c.length - 1;
    while (hi - lo > 1) { const mid = (lo + hi) >> 1; if (c[mid]![0] <= t) lo = mid; else hi = mid; }
    const [t0, f0] = c[lo]!, [t1, f1] = c[hi]!;
    const f = t1 === t0 ? f0 : f0 + ((f1 - f0) * (t - t0)) / (t1 - t0);
    return cum[lo]! + ((f0 + f) / 2) * (t - t0);
  };
  return { burn, casing, propKg, total, impulseAt };
}

interface SlotInfo { slot: MotorSlot; model: ReturnType<typeof burnModel>; cg: number }
/** The rocket as it is between two let-go moments. */
interface Cfg {
  t0: number; label: string; rocket: Rocket; a: Analysis; dragFn: ReturnType<typeof makeDragModel>;
  d: number; aRef: number; L: number; Lext: number; cp: number; cnA: number; bodyArea: number;
  /** Pitching inertia of everything but the motors about the nose tip (kg m²): each part counts as a uniform rod, plus the width of the body. */
  iDry: number;
  /** Lift slope, centre of pressure and the moment of the lift about a point, at an angle of attack: grows with the body's side area, and the fins stall. */
  aero: (alpha: number, mach: number) => AeroAt;
  /** How far forward the centre of pressure is moved because the stability margin is under 1 caliber (m). */
  cpShift: number;
  dry: number; dryMoment: number; motors: SlotInfo[];
  /** The forces on a glider, and the weight of everything but the motors times its height above the axis (kg m, and kg m² with the height squared). */
  air: Airframe | null; dryHigh: number; dryHigh2: number;
  /** What turns it about its long axis, and what resists that. */
  roll: RollModel;
  removedStageIds: string[]; removedStrapOnIds: string[];
}

export function simulateFlight(r: Rocket, opt: FlightOptions = DEFAULT_FLIGHT): SimResult {
  const run = flightSteps(r, opt, false);
  return run.next().value as SimResult; // it does not stop on the way
}

/** A flight that is worked out while it is watched, so that somebody can steer it. The same flight as `simulateFlight` gives with the same sticks. */
export interface LiveFlight {
  /** How far it has been worked out, s. */
  readonly t: number;
  /** The flight so far: its lists grow as it goes on. The highest point is at Infinity until it is reached. */
  readonly result: SimResult;
  readonly done: boolean;
  /** Work it out up to at least `t`, or to the end. */
  to(t: number): void;
}
export function startFlight(r: Rocket, opt: FlightOptions): LiveFlight {
  const run = flightSteps(r, { ...opt, track: true }, true);
  let at = 0, result: SimResult = EMPTY, done = false;
  const next = () => { const n = run.next(); if (n.done) { done = true; result = n.value; } else { at = n.value.t; result = n.value.out; } };
  next();
  return { get t() { return at; }, get done() { return done; }, get result() { return done || result.apogeeTime ? result : { ...result, apogeeTime: Infinity }; }, to(t) { while (!done && at < t) next(); } };
}

/** The flight, one step after another. With `live` it stops after each step of the free flight, to be told to go on. */
function* flightSteps(r: Rocket, opt: FlightOptions, live: boolean): Generator<{ t: number; out: SimResult }, SimResult, void> {
  const G = opt.planet?.gravity ?? G0;
  const plan = planStaging(r, opt.motor);
  if (!plan.slots.length) return { ...EMPTY, reason: 'Pick a motor to see predicted flight.' };
  if (plan.slots.every((s) => !(s.tIgn <= 1e-9))) return { ...EMPTY, reason: 'Nothing lights at launch: the bottom stage has no motor. Choose a motor for it.' };

  const models = new Map<string, ReturnType<typeof burnModel>>();
  for (const s of plan.slots) models.set(s.mount.id, burnModel(s.motor));

  // ---- the rocket after each let-go ----
  const cfgs: Cfg[] = configurations(r, plan.cuts).map((c) => {
    const a = analyze(c.rocket);
    const motors: SlotInfo[] = [];
    for (const slot of plan.slots) {
      const part = a.parts.find((p) => p.id === slot.mount.id);
      if (part) motors.push({ slot, model: models.get(slot.mount.id)!, cg: part.cg });
    }
    const d = a.refDiameter;
    const loaded = motors.reduce((acc, m) => acc + m.slot.mount.loadedMass * m.slot.count, 0);
    // Barrowman's centre of pressure is only good to about half a caliber. A design that passes the stability check by less than that
    // cannot be trusted to fly straight, so below a margin of 1 the simulator moves the CP forward by up to half a caliber (all of it at
    // 0.5 and below). Margins of 1 or more are untouched, so the comparison with OpenRocket is unaffected.
    const cpShift = opt.idealStability ? 0 : 0.5 * Math.min(Math.max((1 - a.margin) / 0.5, 0), 1);
    const aRef = Math.PI * (d / 2) ** 2;
    const air = airframe(c.rocket, a), high = (n: number) => (air ? a.parts.reduce((acc, p) => acc + (p.type === 'motor' ? 0 : p.mass * (air.heights.get(p.id) ?? 0) ** n), 0) : 0);
    const aero = makeAero(a); // the lift the rocket makes at an angle of attack (body lift, fin stall)
    return {
      t0: c.t0, label: c.label, rocket: c.rocket, a, dragFn: makeDragModel(c.rocket), d, aRef, L: a.length, aero, cpShift: cpShift * a.refDiameter,
      // Fins or hardware that stick out past the ends of the body lengthen the rocket's mass distribution: without this a short body with huge fins has far too little inertia and the equations blow up
      Lext: Math.max(a.length, ...a.parts.map((p) => p.x + p.length)),
      iDry: a.parts.filter((p) => p.type !== 'motor').reduce((acc, p) => acc + p.mass * (p.cg * p.cg + (p.length * p.length) / 12 + (d * d) / 16), 0),
      cp: a.cp - cpShift * a.refDiameter, cnA: Math.max(a.cnAlpha, 0.1), bodyArea: Math.max(0.6 * a.length * d, Math.PI * (d / 2) ** 2 * 2),
      dry: a.mass - loaded, dryMoment: a.mass * a.cg - motors.reduce((acc, m) => acc + m.slot.mount.loadedMass * m.slot.count * m.cg, 0), motors,
      air, roll: makeRoll(c.rocket, a), dryHigh: high(1), dryHigh2: high(2),
      removedStageIds: c.removedStageIds, removedStrapOnIds: c.removedStrapOnIds,
    };
  });
  let cur = 0; // which of them the rocket is now
  const first = cfgs[0]!, last = cfgs[cfgs.length - 1]!;
  const chute = last.rocket.stages.flatMap((sg) => sg.components.flatMap((p) => p.children)).find((c): c is Parachute => c.type === 'parachute');

  // A propeller landing kit on the part that flies to the top takes over from there, and a parachute is then only the backup
  const kitHost = last.rocket.stages.flatMap((sg) => sg.components).find((p) => p.children.some(isLander)), kit = kitHost?.children.find(isLander);
  const kitPart = kit && last.a.parts.find((p) => p.id === kit.id);
  let under = 0; // the ground below a rocket on its landing kit, above the pad, m
  const lander = kit && kitHost && kitPart ? (() => {
    const radius = parentRadius(kitHost, Math.min(Math.max(kitPart.cg - (last.a.layout[kitHost.id]?.x ?? 0), 0), kitHost.length));
    return makeLander(kit, radius, kitDrag(kit, radius, Math.max(last.a.length - kitPart.cg, 0)), { G, air: (z) => atmos(z + under), wind: (z) => windXY(z + under), fault: opt.landingFault ?? 'none', seed: opt.landingSeed ?? 0, backup: !!chute });
  })() : null;

  // A wing on the part that flies to the top: it glides down (glider.ts)
  const wing = lander ? null : wingOf(last.rocket), circle = wing?.circle ?? CIRCLE;
  let glide: GlideResult | null = null;

  // An electronics bay on the part that flies to the top: it opens the parachute, and its servos turn tabs on the fins
  const bay = bayOf(last.rocket)?.bay, tabFins = bay ? steeredFins(last.rocket) : null;
  const box = bay ? makeBay(bay, { fault: opt.bayFault ?? 'none', deploy: chute && !lander ? chute.deploy : null, sticks: opt.sticks, fins: tabFins?.count ?? 0 }) : null;
  const steer = !!box?.steering && !wing, tabShare = steer ? tabEffect(bayParts(bay!).tab) : 0;
  const tabParts = cfgs.map((c) => (steer ? c.a.parts.find((p) => p.id === tabFins!.id) ?? null : null));

  // CanSats on the part that flies to the top: let out with the parachute, or at a height on the way down
  const cans = last.rocket.stages.flatMap((sg) => sg.components.flatMap((p) => p.children)).filter((c): c is MassObject => isCanSat(c) && c.mass > 0);

  const slotMass = (m: SlotInfo, t: number) => m.slot.count * (m.model.casing + m.model.propKg * (1 - Math.min(m.model.impulseAt(Math.max(t - m.slot.tIgn, 0)) / m.model.total, 1)));
  const massOf = (c: Cfg, t: number) => { let m = c.dry; for (const s of c.motors) m += slotMass(s, t); return m; };
  const cgOf = (c: Cfg, t: number) => { let mm = c.dryMoment, m = c.dry; for (const s of c.motors) { const w = slotMass(s, t); mm += w * s.cg; m += w; } return mm / m; };
  const mass = (t: number) => massOf(cfgs[cur]!, t);
  const cgAt = (t: number) => cgOf(cfgs[cur]!, t);
  const thrust = (t: number) => { let f = 0; for (const s of cfgs[cur]!.motors) f += s.slot.count * thrustAt(s.slot.motor, t - s.slot.tIgn); return f; };

  const lit = plan.slots.filter((s) => Number.isFinite(s.tIgn));
  const lastBurn = Math.max(...lit.map((s) => s.tIgn + s.burn));
  const firstBurn = Math.max(...lit.filter((s) => s.tIgn <= 1e-9).map((s) => s.burn)); // how long the first motors burn: the rail phase gives up only after this
  const m0 = mass(0);
  const names = [...new Set(plan.slots.map((s) => `${s.motor.maker} ${s.motor.name}`))];
  const thrust0 = first.motors.filter((s) => s.slot.tIgn <= 1e-9).reduce((acc, s) => acc + s.slot.count * (s.slot.motor.maxN > 0 ? s.slot.motor.maxN : s.slot.motor.avgN), 0);

  const staging: StagingInfo = {
    configs: cfgs.map((c) => ({ t0: c.t0, label: c.label, removedStageIds: c.removedStageIds, removedStrapOnIds: c.removedStrapOnIds, margin: c.a.margin, mass: massOf(c, c.t0) })),
    motors: plan.slots.map((s) => {
      const part = first.a.parts.find((p) => p.id === s.mount.id);
      return { mountId: s.mount.id, tIgn: s.tIgn, burn: s.burn, count: s.count, stageIndex: s.stageIndex, strapOnId: s.strapOnId, x: part ? part.x + part.length : first.L };
    }),
    drops: [],
  };
  const out: SimResult = {
    ...EMPTY, t: [], alt: [], vel: [], range: [], lateral: [], events: [], ok: true, motorName: names.join(' + '),
    burnout: lastBurn, liftoffMass: m0, thrustToWeight: thrust0 / (m0 * G), staging,
  };

  // The climb is flown in the upright plane that runs along the wind. A rod that leans out of that plane needs all three dimensions, so
  // then the nose is a direction in space (x along the wind, y to the right of it, z up) and turns freely (`climb3` below).
  const lean0 = (opt.launchAngle * Math.PI) / 180, aim = ((opt.launchDirection ?? 0) * Math.PI) / 180;
  const prof = opt.windProfile && opt.windProfile.length ? [...opt.windProfile].sort((p, q) => p.z - q.z) : null;
  const planeBearing = prof ? planeBearingOf(prof) : 0;
  // Fins set at an angle spin the rocket. One that is steered is flown without spin: its sticks would mean nothing if it turned under them. A glider's rolling is worked out with its wing (`stepGlider`).
  const spins = !steer && !wing && cfgs.some((c) => c.roll.spins);
  const turningWind = !!prof && prof.some((l) => Math.abs(windInPlane(prof, l.z, planeBearing).cross) > 0.05);
  // All six ways a rocket can move are flown whenever something pushes it out of that plane or round its axis. Nothing does otherwise, and then the plane's three are the whole answer.
  let three = steer || !!wing || spins || turningWind || (Math.abs(Math.sin(aim)) > 1e-6 && Math.abs(Math.sin(lean0)) > 1e-9);
  let spin = 0, turned = 0; // how fast it turns about its long axis (rad/s; positive for fins with a positive cant, which is counterclockwise seen from behind), and how far it has turned (rad)
  let nose: Vec = three ? [-Math.sin(lean0) * Math.cos(aim), -Math.sin(lean0) * Math.sin(aim), Math.cos(lean0)] : [0, 0, 1];
  let swing: Vec = [0, 0, 0]; // how fast the nose is turning, 1/s
  // A glider stands on the rod with its belly to where the rod leans, or into the wind: turning into the wind then leaves it the right way up at the top
  let back: Vec = (() => { const h: Vec = Math.abs(Math.sin(lean0)) > 1e-9 ? [Math.cos(aim), Math.sin(aim), 0] : [1, 0, 0], d = dot(h, nose); return unit([h[0] - d * nose[0], h[1] - d * nose[1], h[2] - d * nose[2]]); })();
  let turning = { pitch: 0, yaw: 0 }; // how fast a glider's nose turns toward its back and toward its right wing tip, rad/s
  // The two directions the sticks push the nose in are fixed to the rocket: on the pad one points along the wind and the other to the right of it. They turn with the nose.
  let across: Vec = unit([1 - nose[0] * nose[0], -nose[0] * nose[1], -nose[0] * nose[2]]);
  let tabs: Vec | null = null; // which way the tabs turn the nose, as a direction in space as long as their angle in radians
  let twist = 0; // how far the first of them is turned round the body from the climb's plane, for the drawing; counted on past a full turn
  const other = (): Vec => [nose[1] * across[2] - nose[2] * across[1], nose[2] * across[0] - nose[0] * across[2], nose[0] * across[1] - nose[1] * across[0]];
  const setTabs = () => {
    const d = dot(across, nose); across = unit([across[0] - d * nose[0], across[1] - d * nose[1], across[2] - d * nose[2]]);
    const [a, b] = box!.tabs;
    if (!a && !b) { tabs = null; return; }
    const o = other();
    tabs = [a * across[0] + b * o[0], a * across[1] + b * o[1], a * across[2] + b * o[2]];
  };

  const trk: FlightTrack | null = opt.track ? { t: [], x: [], y: [], z: [], vx: [], vy: [], vz: [], th: [], lean: [], aoa: [], thrust: [], mach: [], stab: [], phase: [], chute: [], cgTail: [], cfg: [], props: [] } : null;
  if (trk) out.track = trk;
  if (trk && wing) trk.att = [[], [], [], [], [], []];
  if (trk && spins) { trk.roll = []; trk.spin = []; }
  if (trk && box) trk.bay = { stage: [], charge: [], rc: [], tele: [], a: [], b: [], twist: [] };
  const record = (tt: number, x: number, yy: number, z: number, vx: number, vz: number, th: number, aoa: number, mach: number, ph: number, ch: number, vy = 0) => {
    if (!trk) return;
    const c = cfgs[cur]!, cg = cgAt(tt);
    trk.t.push(tt); trk.x.push(x); trk.y.push(yy); trk.z.push(z); trk.vx.push(vx); trk.vz.push(vz); trk.vy.push(vy); trk.th.push(th); trk.lean.push(three ? Math.asin(Math.max(-1, Math.min(1, nose[1]))) : 0); trk.aoa.push(aoa);
    trk.thrust.push(thrust(tt)); trk.mach.push(mach); trk.stab.push((c.cp - cg) / c.d); trk.phase.push(ph); trk.chute.push(ch); trk.cgTail.push(c.L - cg); trk.cfg.push(cur); trk.props.push(lander && ph >= 4 ? lander.share() : 0);
    if (trk.att) [...nose, ...back].forEach((v, i) => trk.att![i]!.push(v));
    if (spins) { trk.roll!.push(turned); trk.spin!.push(spin); }
    if (box) {
      if (steer) { const e: Vec = [Math.cos(th), 0, -Math.sin(th)], now = Math.atan2(-dot(other(), e), dot(across, e)); twist += Math.atan2(Math.sin(now - twist), Math.cos(now - twist)); }
      box.record(trk.bay!, twist);
    }
  };

  out.planeBearing = planeBearing;
  /** Wind along the climb direction (x) and to the right of it (y), at height z. */
  const windXY = (z: number): { x: number; y: number } => {
    if (prof) { const w = windInPlane(prof, z, planeBearing); return { x: w.along, y: w.cross }; }
    return { x: opt.windSpeed * Math.min(Math.pow(Math.max(z, 1) / 10, opt.windExponent), 3), y: 0 };
  };
  const windAt = (z: number) => windXY(z).x;
  const land = opt.terrain ? groundOf(opt.terrain) : null, ahead = ((prof ? planeBearing : opt.terrain?.bearing ?? 0) * Math.PI) / 180, sinA = Math.sin(ahead), cosA = Math.cos(ahead);
  /** How high the ground is above the pad, at x along the wind and y to the right of it. */
  const ground = (x: number, y: number) => (land ? land(x * sinA + y * cosA, x * cosA - y * sinA) : 0);
  const th0 = three ? Math.atan2(nose[0], nose[2]) : Math.cos(aim) < 0 ? lean0 : (-opt.launchAngle * Math.PI) / 180; // tilt into the wind (wind blows toward +x)
  const up0 = Math.cos(three ? lean0 : th0); // how much of the rail's length is height
  const atmos = (z: number) => (opt.planet ? planetAtmosphere(opt.planet, z) : opt.surface ? surfaceAtmosphere(z, opt.surface.T0, opt.surface.p0) : isa(opt.siteAltitude + (land ? z : Math.max(z, 0))));
  if (!opt.planet) out.padAir = atmos(0).rho;

  // ---- phase 1: on the launch rail (1-D along the rail) ----
  let t = 0, s = 0, u = 0;
  const railDeriv = (tt: number, ss: number, uu: number): [number, number] => {
    const zz = ss * up0;
    const { rho, a: snd, T } = atmos(zz);
    const drag = 0.5 * rho * uu * Math.abs(uu) * first.aRef * first.dragFn({ speed: Math.abs(uu), altitude: zz, mach: Math.abs(uu) / snd, density: rho, temperature: T });
    const net = thrust(tt) - drag - mass(tt) * G * up0;
    if (ss <= 0 && uu <= 0 && net <= 0) return [0, 0]; // still sitting on the pad
    return [uu, net / mass(tt)];
  };
  const dtRail = opt.fast ? 0.005 : 0.002;
  let railStep = 0;
  while (s < opt.railLength && t < 10) {
    if (three) { if (railStep++ % 10 === 0) record(t, s * nose[0], s * nose[1], s * nose[2], u * nose[0], u * nose[2], th0, 0, Math.abs(u) / 340, 0, 0, u * nose[1]); }
    else if (railStep++ % 10 === 0) record(t, s * Math.sin(th0), 0, s * Math.cos(th0), u * Math.sin(th0), u * Math.cos(th0), th0, 0, Math.abs(u) / 340, 0, 0);
    const k1 = railDeriv(t, s, u), k2 = railDeriv(t + dtRail / 2, s + (dtRail / 2) * k1[0], u + (dtRail / 2) * k1[1]);
    const k3 = railDeriv(t + dtRail / 2, s + (dtRail / 2) * k2[0], u + (dtRail / 2) * k2[1]), k4 = railDeriv(t + dtRail, s + dtRail * k3[0], u + dtRail * k3[1]);
    s += (dtRail / 6) * (k1[0] + 2 * k2[0] + 2 * k3[0] + k4[0]);
    u += (dtRail / 6) * (k1[1] + 2 * k2[1] + 2 * k3[1] + k4[1]);
    t += dtRail;
    if (s < 0) { s = 0; u = Math.max(u, 0); } // the pad is under it
    if (t > firstBurn + 1 && u <= 0) { return { ...out, ok: false, reason: 'Motor is too weak to lift this rocket.' }; }
  }
  if (s < opt.railLength) return { ...out, ok: false, reason: 'Motor is too weak to lift this rocket.' };
  out.railExitSpeed = u;
  out.events.push({ t: 0, label: 'Ignition' }, { t, label: 'Leaves rail' });

  // ---- phase 2: free flight ----
  // A rocket whose centre of pressure is at or ahead of its centre of gravity amplifies any disturbance, and a barely stable one wobbles
  // for a long time. A perfect simulation with none would fly either dead straight, which no real rocket does, so give them a 1° nudge
  // at rail exit. Rockets with a margin of 1 or more are left alone.
  const nudge = (opt.idealStability ? first.a.margin < 0 : first.a.margin < 1) ? 0.0175 : 0;
  let st: State = [s * Math.sin(th0), s * Math.cos(th0), u * Math.sin(th0), u * Math.cos(th0), th0 + nudge, 0, 0, 0];
  if (three) {
    st = [s * nose[0], s * nose[2], u * nose[0], u * nose[2], th0, 0, s * nose[1], u * nose[1]];
    nose = unit([nose[0] + nudge, nose[1], nose[2]]);
  }
  let tumbled: { t: number; aoa: number } | null = null; // a stable design that loses its stability at a large angle in a strong wind
  const cdBody = 0.9;
  let phase: 'powered' | 'ballistic' | 'chute' | 'lander' | 'glide' = 'powered';
  let tApogee = -1, tDeploy = -1, maxAlt = 0, tMax = 0;
  /** Is a motor still really pushing? A rocket launched at a low angle can pass its highest point before burnout. */
  const pushing = (tt: number) => thrust(tt) > 0.1 * mass(tt) * G;
  let burnoutLogged = false;
  const deploy = chute?.deploy ?? { event: 'apogee' as const, value: 0 };
  // the ejection charge fires after the last motor of the stage that holds the parachute has burned out
  const holders = last.motors.length ? last.motors : plan.slots.map((slot) => ({ slot }));
  const ejections = holders.map((m) => m.slot.tIgn + m.slot.burn + m.slot.ejection).filter(Number.isFinite);
  const tEject = ejections.length ? Math.max(...ejections) : Infinity; // no motor of that stage ever lights, so no ejection charge ever fires
  // a parachute can open when the stage below it lets go (the payload section of a two-stage rocket); a rocket with no stage below uses the ejection charge
  const chuteStage = chute ? r.stages.findIndex((sg) => sg.components.some((p) => p.children.some((c) => c.id === chute.id))) : -1;
  const stageBelow = chuteStage >= 0 ? r.stages[chuteStage + 1] : undefined;
  const tSeparate = stageBelow ? (plan.cuts.find((c) => c.stageIds.includes(stageBelow.id))?.t ?? tEject) : tEject;
  const alphaMax = 0.6;

  const deriv = (tt: number, y: State): State => {
    const c = cfgs[cur]!;
    const [, z, vx, vz, th, om, , vy] = y;
    const m = mass(tt);
    const { rho, a: snd, T: tAir } = atmos(z);
    const wnd = windXY(z);
    const rx = vx - wnd.x, rz = vz;
    if (phase !== 'powered') {
      const ry = vy - wnd.y;
      const V = Math.hypot(rx, ry, rz);
      let cda = cdBody * c.bodyArea;
      if (phase === 'chute' && chute) {
        // as in OpenRocket, once a parachute is open the rocket's own drag is left out: the canopy takes over as it fills
        const ramp = Math.min(Math.max((tt - tDeploy) / 0.5, 0), 1);
        cda = cda * (1 - ramp * ramp) + recoveryCdA(chute) * ramp * ramp;
      }
      const k = 0.5 * rho * V * cda;
      return [vx, vz, (-k * rx) / m, (-k * rz) / m - G, 0, 0, vy, (-k * ry) / m];
    }
    const ax = Math.sin(th), az = Math.cos(th), nx = Math.cos(th), nz = -Math.sin(th);
    const Va = rx * ax + rz * az, Vn = rx * nx + rz * nz;
    const V = Math.hypot(Va, Vn);
    const q = 0.5 * rho * V * V;
    let alpha = Math.atan2(Vn, Math.max(Va, 1e-3));
    alpha = Math.max(-alphaMax, Math.min(alphaMax, alpha));
    const cd = c.dragFn({ speed: V, altitude: z, mach: V / snd, density: rho, temperature: tAir }) * (1 + 3 * alpha * alpha);
    const T = thrust(tt);
    const ae = c.aero(Math.abs(alpha), V / snd);
    const cnA = Math.max(ae.cn, 0.1), cpNow = ae.cp - c.cpShift;
    const Fa = T - q * c.aRef * cd; // along the rocket axis
    const Fn = -q * c.aRef * cnA * alpha; // sideways, along n
    const cg = cgOf(c, tt);
    // pitching inertia about the balance point: the rocket's parts and each motor's remaining weight, as rods
    let i0 = c.iDry;
    for (const s2 of c.motors) { const w = slotMass(s2, tt); const lm = s2.slot.mount.motorLength; i0 += w * (s2.cg * s2.cg + (lm * lm) / 12); }
    const inertia = Math.max(i0 - m * cg * cg, (m * c.d * c.d) / 4, 1e-7);
    const sumCn2 = ae.s2 - 2 * cg * ae.s1 + cg * cg * ae.s0;
    const damp = 0.5 * rho * V * c.aRef * sumCn2 * (opt.dampingFactor ?? PITCH_DAMPING_FACTOR);
    const omDot = ((cpNow - cg) * q * c.aRef * cnA * alpha - damp * om) / inertia;

    // Far from the flight path (an unstable rocket tumbling) the axis-aligned drag above would push along the velocity when the
    // tail leads. Blend to drag that always opposes the airflow, on the whole body's side-on area, between about 35° and 70°.
    const aTrue = Math.abs(Math.atan2(Vn, Va));
    const tumble = Math.min(Math.max((aTrue - 0.6) / 0.6, 0), 1);
    if (tumble > 0 && V > 1e-6) {
      const D = q * cdBody * c.bodyArea;
      const tx = T * ax - (D * rx) / V, tz = T * az - (D * rz) / V;
      return [vx, vz, ((1 - tumble) * (Fa * ax + Fn * nx) + tumble * tx) / m, ((1 - tumble) * (Fa * az + Fn * nz) + tumble * tz) / m - G, om, omDot, 0, 0];
    }
    return [vx, vz, (Fa * ax + Fn * nx) / m, (Fa * az + Fn * nz) / m - G, om, omDot, 0, 0];
  };

  /** The whole rocket's moment of inertia about its long axis at a moment, kg m². */
  const axialInertia = (c: Cfg, tt: number) => { let i = c.roll.dry; for (const s2 of c.motors) i += slotMass(s2, tt) * c.roll.motor(s2.slot.mount.id); return Math.max(i, 1e-9); };
  let gyro = 0; // its spin times that, for the step being flown: a spinning rocket turns sideways when it is pushed, as a gyroscope does. OpenRocket 24.12 leaves this out of its equations (docs/VALIDATION.md)
  /** `deriv` for the climb with all six ways to move: the same forces, with the nose free to turn any way. State: position, velocity, nose, swing. */
  const climb3 = (tt: number, y: number[]): number[] => {
    const c = cfgs[cur]!, z = y[2]!, m = mass(tt), wnd = windXY(z), { rho, a: snd, T: tAir } = atmos(z);
    const d: Vec = [y[6]!, y[7]!, y[8]!], e: Vec = [y[9]!, y[10]!, y[11]!], r3: Vec = [y[3]! - wnd.x, y[4]! - wnd.y, y[5]!];
    const Va = dot(r3, d), side: Vec = [r3[0] - Va * d[0], r3[1] - Va * d[1], r3[2] - Va * d[2]], Vn = Math.hypot(...side), V = Math.hypot(Va, Vn);
    const n: Vec = Vn > 1e-9 ? [side[0] / Vn, side[1] / Vn, side[2] / Vn] : [0, 0, 0];
    const q = 0.5 * rho * V * V, alpha = Math.min(alphaMax, Math.atan2(Vn, Math.max(Va, 1e-3))), T = thrust(tt);
    const cd = c.dragFn({ speed: V, altitude: z, mach: V / snd, density: rho, temperature: tAir }) * (1 + 3 * alpha * alpha);
    const ae = c.aero(alpha, V / snd), cnA = Math.max(ae.cn, 0.1), cg = cgOf(c, tt);
    const Fa = T - q * c.aRef * cd, Fn = -q * c.aRef * cnA * alpha;
    let i0 = c.iDry;
    for (const s2 of c.motors) { const w = slotMass(s2, tt), lm = s2.slot.mount.motorLength; i0 += w * (s2.cg * s2.cg + (lm * lm) / 12); }
    const inertia = Math.max(i0 - m * cg * cg, (m * c.d * c.d) / 4, 1e-7);
    const damp = (0.5 * rho * V * c.aRef * (ae.s2 - 2 * cg * ae.s1 + cg * cg * ae.s0) * (opt.dampingFactor ?? PITCH_DAMPING_FACTOR)) / inertia;
    const turn = ((ae.cp - c.cpShift - cg) * q * c.aRef * cnA * alpha) / inertia, e2 = dot(e, e); // the last keeps the nose one unit long
    const tumble = Math.min(Math.max((Math.abs(Math.atan2(Vn, Va)) - 0.6) / 0.6, 0), 1), D = V > 1e-6 ? (q * cdBody * c.bodyArea) / V : 0;
    const push = (i: 0 | 1 | 2) => ((1 - tumble) * (Fa * d[i] + Fn * n[i]) + tumble * (T * d[i] - D * r3[i])) / m;
    const g = gyro / inertia, o: Vec = g ? [d[1] * e[2] - d[2] * e[1], d[2] * e[0] - d[0] * e[2], d[0] * e[1] - d[1] * e[0]] : [0, 0, 0];
    const bend = (i: 0 | 1 | 2) => turn * n[i] - damp * e[i] - e2 * d[i] + g * o[i];
    const fin = tabParts[cur];
    if (tabs && fin) {
      // The tabs push the tail one way, which turns the nose the other way. They cost some drag, and do little once the air has let go of the fins.
      const w = q * c.aRef * fin.cnAlpha * tabShare * (1 - tumble) * (alpha > FIN_STALL ? FIN_STALL / alpha : 1), s: Vec = tabs, size2 = dot(s, s), arm = ((fin.cp - cg) * w) / inertia;
      const pushed = (i: 0 | 1 | 2) => push(i) - (w * (s[i] + size2 * d[i])) / m, bent = (i: 0 | 1 | 2) => bend(i) + arm * (s[i] - dot(s, d) * d[i]);
      return [y[3]!, y[4]!, y[5]!, pushed(0), pushed(1), pushed(2) - G, e[0], e[1], e[2], bent(0), bent(1), bent(2)];
    }
    return [y[3]!, y[4]!, y[5]!, push(0), push(1), push(2) - G, e[0], e[1], e[2], bend(0), bend(1), bend(2)];
  };
  /** One step of the climb in three dimensions. `st` keeps the position and speed for everything else. */
  const step3 = (dt: number) => {
    if (spins) {
      const c = cfgs[cur]!, { rho, a: snd } = atmos(st[1]), o = offNose(), V = o.ahead / Math.max(Math.cos(o.angle), 0.05), inertia = axialInertia(c, t);
      const n2 = c.roll.step(spin, dt, inertia, rho, Math.max(V, 0), Math.max(V, 0) / snd, o.angle);
      gyro = (inertia * (spin + n2.p)) / 2; spin = n2.p; turned += n2.angle;
      out.maxSpin = Math.max(out.maxSpin ?? 0, Math.abs(spin));
    }
    const y0 = [st[0], st[6], st[1], st[2], st[7], st[3], ...nose, ...swing], add = (k: number[], h: number) => y0.map((v, i) => v + h * k[i]!);
    const k1 = climb3(t, y0), k2 = climb3(t + dt / 2, add(k1, dt / 2)), k3 = climb3(t + dt / 2, add(k2, dt / 2)), k4 = climb3(t + dt, add(k3, dt));
    const y = y0.map((v, i) => v + (dt / 6) * (k1[i]! + 2 * k2[i]! + 2 * k3[i]! + k4[i]!));
    nose = unit([y[6]!, y[7]!, y[8]!]);
    const along = y[9]! * nose[0] + y[10]! * nose[1] + y[11]! * nose[2];
    swing = [y[9]! - along * nose[0], y[10]! - along * nose[1], y[11]! - along * nose[2]];
    const pitch = Math.atan2(nose[0], nose[2]), was = st[4]; // counted on past half a turn, so it never jumps
    st = [y[0]!, y[2]!, y[3]!, y[5]!, was + Math.atan2(Math.sin(pitch - was), Math.cos(pitch - was)), 0, y[1]!, y[4]!];
  };
  /** One step of the way down on propellers, with the rocket free to turn any way. */
  const stepLander = (dt: number) => {
    const c = cfgs[cur]!, m = massOf(c, t), cg = cgOf(c, t);
    let i0 = c.iDry;
    for (const s2 of c.motors) { const w = slotMass(s2, t), lm = s2.slot.mount.motorLength; i0 += w * (s2.cg * s2.cg + (lm * lm) / 12); }
    const body = { m, cg, inertia: Math.max(i0 - m * cg * cg, (m * c.d * c.d) / 4, 1e-7), cpShift: c.cpShift, aRef: c.aRef, bodyArea: c.bodyArea, tail: c.Lext - cg, aero: c.aero };
    under = ground(st[0], st[6]); // the kit measures its height from the ground below it
    const was = lander!.stage, n2 = lander!.step(t, dt, { p: [st[0], st[6], st[1] - under], v: [st[2], st[7], st[3]], nose, swing }, body);
    nose = n2.nose; swing = n2.swing;
    const pitch = Math.atan2(nose[0], nose[2]), th1 = st[4];
    st = [n2.p[0], n2.p[2] + under, n2.v[0], n2.v[2], th1 + Math.atan2(Math.sin(pitch - th1), Math.cos(pitch - th1)), 0, n2.p[1], n2.v[1]];
    if (lander!.stage !== was) out.events.push({ t, label: lander!.stage === 'fall' ? 'Propellers start' : 'Starts braking' });
    return body;
  };
  /** One step of a glider, from the end of the rod to the ground: under power, coasting and gliding are all the same forces. */
  const stepGlider = (dt: number) => {
    const c = cfgs[cur]!, air = c.air!, gliding = phase === 'glide', { rho, a: snd, T: tAir } = atmos(st[1]), mu = (1.458e-6 * Math.pow(tAir, 1.5)) / (tAir + 110.4), wnd = windXY(st[1]);
    const right = (n: Vec, b: Vec): Vec => [b[1] * n[2] - b[2] * n[1], b[2] * n[0] - b[0] * n[2], b[0] * n[1] - b[1] * n[0]];
    const V = Math.hypot(st[2] - wnd.x, st[7] - wnd.y, st[3]), cd0 = c.dragFn({ speed: V, altitude: st[1], mach: V / snd, density: rho, temperature: tAir });
    // The roll is not worked out from forces. While it climbs, the small twist between the wing halves turns it as a screw thread would (each half meets the air at the same
    // angle, on average over its width, when it rolls at 1.5 times the twist times the speed over the span). In the glide its dihedral is taken to bring it to the bank its circle needs, at a pace that goes with its speed.
    let roll = gliding ? 0 : (1.5 * (wing!.twist ?? 1) * (Math.PI / 180) * V) / air.wing.b;
    if (gliding) {
      const flat = Math.hypot(nose[0], nose[1]);
      if (flat > 0.05) {
        const top: Vec = [(-nose[2] * nose[0]) / flat, (-nose[2] * nose[1]) / flat, flat], side = right(nose, top);
        const bank = Math.atan2(dot(back, side), dot(back, top)), want = circle > 0 ? Math.min(Math.atan((2 * V * V) / (G * circle)), 0.7) : 0;
        roll = Math.min((0.1 * V) / air.wing.b, 4) * flat * Math.max(-1.5, Math.min(1.5, Math.atan2(Math.sin(want - bank), Math.cos(want - bank))));
      }
    }
    let felt: Act | null = null;
    const f = (tt: number, y: number[]): number[] => {
      const n: Vec = [y[6]!, y[7]!, y[8]!], b: Vec = [y[9]!, y[10]!, y[11]!], s = right(n, b), w2 = windXY(y[2]!), v: Vec = [y[3]! - w2.x, y[4]! - w2.y, y[5]!];
      const m = massOf(c, tt), cg = cgOf(c, tt);
      let i0 = c.iDry, up = c.dryHigh, up2 = c.dryHigh2, T = 0, lever = 0;
      for (const s2 of c.motors) {
        const w = slotMass(s2, tt), lm = s2.slot.mount.motorLength, h = air.heights.get(s2.slot.mount.id) ?? 0, push = s2.slot.count * thrustAt(s2.slot.motor, tt - s2.slot.tIgn);
        i0 += w * (s2.cg * s2.cg + (lm * lm) / 12); up += w * h; up2 += w * h * h; T += push; lever += push * h;
      }
      const high = up / m, about = Math.max(i0 - m * cg * cg, (m * c.d * c.d) / 4, 1e-7), pitchI = about + Math.max(up2 - m * high * high, 0), yawI = about + air.extraYaw;
      const act = air.act({ nose: dot(v, n), back: dot(v, b), right: dot(v, s), pitch: y[12]!, yaw: y[13]!, rho, mu, mach: V / snd, cg, high, popped: gliding, cd0 });
      felt ??= act;
      const F = (i: 0 | 1 | 2) => ((act.nose + T) * n[i] + act.back * b[i] + act.right * s[i]) / m, q = y[12]!, r2 = y[13]!;
      return [
        y[3]!, y[4]!, y[5]!, F(0), F(1), F(2) - G, q * b[0] + r2 * s[0], q * b[1] + r2 * s[1], q * b[2] + r2 * s[2],
        -q * n[0] + roll * s[0], -q * n[1] + roll * s[1], -q * n[2] + roll * s[2], (act.pitch - (lever - high * T)) / pitchI + r2 * roll, act.yaw / yawI - q * roll,
      ];
    };
    // at rocket speed a light glider swings and settles within a few thousandths of a second: more, shorter steps then
    const cgNow = cgOf(c, t), stiff = air.surfaces.reduce((acc, s) => acc + s.S * s.slope * Math.abs(s.x - cgNow), 0) + 2 * c.aRef * cgNow, inert = Math.max(c.iDry - c.dryMoment ** 2 / c.dry, 1e-7);
    const settle = (0.5 * rho * V * air.surfaces.reduce((acc, s) => acc + s.S * s.slope * (s.x - cgNow) ** 2, 0)) / inert;
    const parts = Math.min(Math.max(Math.ceil((dt * Math.max(settle, Math.sqrt((0.5 * rho * V * V * stiff) / inert))) / 0.7), 1), 40), h = dt / parts;
    let y0 = [st[0], st[6], st[1], st[2], st[7], st[3], ...nose, ...back, turning.pitch, turning.yaw];
    for (let i = 0; i < parts; i++) {
      const at = t + i * h, add = (k: number[], x: number) => y0.map((v, j) => v + x * k[j]!);
      const k1 = f(at, y0), k2 = f(at + h / 2, add(k1, h / 2)), k3 = f(at + h / 2, add(k2, h / 2)), k4 = f(at + h, add(k3, h));
      y0 = y0.map((v, j) => v + (h / 6) * (k1[j]! + 2 * k2[j]! + 2 * k3[j]! + k4[j]!));
      const n = unit([y0[6]!, y0[7]!, y0[8]!]), d = y0[9]! * n[0] + y0[10]! * n[1] + y0[11]! * n[2], b = unit([y0[9]! - d * n[0], y0[10]! - d * n[1], y0[11]! - d * n[2]]);
      y0.splice(6, 6, ...n, ...b);
    }
    nose = [y0[6]!, y0[7]!, y0[8]!]; back = [y0[9]!, y0[10]!, y0[11]!]; turning = { pitch: y0[12]!, yaw: y0[13]! };
    const pitch = Math.atan2(nose[0], nose[2]), was = st[4];
    st = [y0[0]!, y0[2]!, y0[3]!, y0[5]!, was + Math.atan2(Math.sin(pitch - was), Math.cos(pitch - was)), 0, y0[1]!, y0[4]!];
    const load = Math.abs((felt as Act | null)?.wing ?? 0);
    if (load > carried.load) carried = { load, g: load / (massOf(c, t) * G), t };
    swept += turning.pitch * dt;
  };
  /** The most a glider's wing had to carry so far, how far its nose has turned toward its back, and what it had done when it began to glide well. */
  let carried = { load: 0, g: 0, t: 0 }, swept = 0, arc = NaN, settled: { t: number; z: number } | null = null, far = 0;
  // the ejection charge pushes the pod off or, where the motor stays on, works whatever holds the tailplane flat
  const tGlide = last.motors.length ? Math.max(tEject, last.t0) : last.t0;
  /** The way the nose points, as x (along the wind), y (right of it) and z (up). */
  const pointing = (th: number): Vec => (three ? nose : [Math.sin(th), 0, Math.cos(th)]);
  /** How far off the nose the air comes from, radians, and the speed along the nose. */
  const offNose = (): { angle: number; ahead: number } => {
    const w = windXY(st[1]), r3: Vec = [st[2] - w.x, st[7] - w.y, st[3]], Va = dot(r3, nose);
    return { angle: Math.atan2(Math.hypot(r3[0] - Va * nose[0], r3[1] - Va * nose[1], r3[2] - Va * nose[2]), Va), ahead: Va };
  };

  // Everything that happens at a set moment: motors lighting (shown in the event list) and parts letting go (the rocket switches to its next configuration).
  type Moment = { t: number; label: string; cut?: Cut; cfg?: number };
  const moments: Moment[] = [
    ...plan.ignitions.map((i) => ({ t: i.t, label: i.label })),
    ...plan.cuts.map((cut, i) => ({ t: cut.t, label: cut.label, cut, cfg: i + 1 })),
  ].sort((p, q) => p.t - q.t);
  let mi = 0;
  const applyMoments = () => {
    while (mi < moments.length && moments[mi]!.t <= t + 1e-9) {
      const mo = moments[mi++]!;
      out.events.push({ t: mo.t, label: mo.label });
      if (mo.cut && mo.cfg !== undefined) {
        const before = cfgs[cur]!, after = cfgs[mo.cfg]!;
        const cgOld = cgOf(before, mo.t), cgNew = cgOf(after, mo.t);
        // The nose stays where it is: the centre of gravity (which is what the simulation moves) jumps along the axis to the new balance point
        const th = st[4], shift = cgOld - cgNew;
        const drop = simulateDrop(mo.cut, before, st, mo.t, cgOld);
        if (drop) staging.drops.push(drop);
        const p = pointing(th);
        st = [st[0] + p[0] * shift, st[1] + p[2] * shift, st[2], st[3], st[4], st[5], st[6] + p[1] * shift, st[7]];
        cur = mo.cfg;
      }
    }
  };

  // What falls away: flown on its own, as a tumbling body or under its own parachute if it has one, so the landing can be checked and drawn.
  const simulateDrop = (cut: Cut, before: Cfg, state: State, tc: number, cgOld: number): StagingInfo['drops'][number] | null => {
    const stagesGone = r.stages.filter((sg) => cut.stageIds.includes(sg.id) && !before.removedStageIds.includes(sg.id));
    let piece: { rocket: Rocket; x: number; count: number; isSet: boolean } | null = null;
    if (stagesGone.length) {
      const firstPart = stagesGone[0]!.components[0];
      piece = { rocket: { id: 'dropped', name: cut.label, stages: stagesGone }, x: firstPart ? (before.a.layout[firstPart.id]?.x ?? before.L) : before.L, count: 1, isSet: false };
    } else {
      const set = r.stages.flatMap((sg) => sg.components.flatMap((p) => p.children)).find((c) => c.type === 'strapon' && cut.strapOnIds.includes(c.id));
      if (set && set.type === 'strapon') piece = { rocket: { id: set.id, name: set.name, stages: [{ id: set.id, name: set.name, components: set.components }] }, x: before.a.layout[set.id]?.x ?? 0, count: Math.max(1, Math.round(set.count)), isSet: true };
    }
    if (!piece) return null;
    const ad = analyze(piece.rocket); // by its own width, not that of the rocket it came off
    const spent = plan.slots.filter((sl) => ad.parts.some((p) => p.id === sl.mount.id));
    const burnt = spent.reduce((acc, sl) => acc + (sl.mount.loadedMass - models.get(sl.mount.id)!.casing) * (sl.count / (piece!.isSet ? piece!.count : 1)), 0);
    const mDrop = Math.max(ad.mass - burnt, 0.001); // one piece, with its motors burned out
    const th = state[4], [nx, ny, nz] = pointing(th);
    // where the cut is on the axis, then where the centre of gravity of what fell away is, below it
    const cutX = state[0] + nx * (cgOld - piece.x), cutZ = state[1] + nz * (cgOld - piece.x);
    const x = cutX - nx * ad.cg, z = cutZ - nz * ad.cg, y = state[6] + ny * (cgOld - piece.x - ad.cg);
    const vx = state[2], vz = state[3], vy = state[7];
    const dMax = Math.max(ad.refDiameter, 0.01);
    const area = Math.max(0.6 * ad.length * dMax, Math.PI * (dMax / 2) ** 2 * 2);
    const dropChute = piece.rocket.stages.flatMap((sg) => sg.components.flatMap((p) => p.children)).find((c): c is Parachute => c.type === 'parachute');
    const down = fall({ x, z, y, vx, vz, vy }, th, tc, mDrop, area, dropChute ? recoveryCdA(dropChute) : 0, (Math.round(tc * 7) + cut.stageIds.length) % 2 ? 1 : -1, false, Math.min(Math.PI * (dMax / 2) ** 2, area));
    return {
      t: tc, label: cut.label, lean: three ? Math.asin(Math.max(-1, Math.min(1, ny))) : 0, stageIds: stagesGone.map((sg) => sg.id), strapOnIds: piece.isSet ? cut.strapOnIds : [], count: piece.count, mass: mDrop, hasChute: !!dropChute,
      landingSpeed: down.speed, landingX: down.x, landingT: down.t, path: down.path,
    };
  };

  /** Let the CanSats that are due out of the rocket: each flies down by itself, and the rocket carries on without its weight. */
  const releaseCans = () => {
    for (let i = cans.length - 1; i >= 0; i--) {
      const can = cans[i]!, z = st[1], byHeight = can.canRelease === 'height' && can.canHeight !== undefined;
      const open = tDeploy >= 0 || (lander ? tApogee >= 0 : false) || (!chute && t >= tEject); // nothing can come out before the rocket has opened
      if (!open || (byHeight && !(tApogee >= 0 && st[3] < 0 && z <= can.canHeight!))) continue;
      cans.splice(i, 1);
      const c = cfgs[cur]!, part = c.a.parts.find((p) => p.id === can.id);
      if (!part) continue;
      const th = st[4], ahead = cgOf(c, t) - part.cg, area = Math.max(can.length * can.diameter, Math.PI * (can.diameter / 2) ** 2);
      const p = pointing(th);
      const down = fall({ x: st[0] + p[0] * ahead, z: z + p[2] * ahead, y: st[6] + p[1] * ahead, vx: st[2], vz: st[3], vy: st[7] }, th, t, part.mass, area, canCdA(can), 1, true);
      staging.drops.push({
        t, label: `${can.name} let out`, stageIds: [], strapOnIds: [], count: 1, mass: part.mass, hasChute: canCdA(can) > 0,
        landingSpeed: down.speed, landingX: down.x, landingT: down.t, path: down.path, canId: can.id, descentSpeed: Math.abs(down.vz),
      });
      out.events.push({ t, label: `${can.name} let out` });
      const cgOld = cgOf(c, t);
      cfgs[cur] = { ...c, dry: Math.max(c.dry - part.mass, 1e-4), dryMoment: c.dryMoment - part.mass * part.cg };
      const shift = cgOld - cgOf(cfgs[cur]!, t); // the nose stays where it is, the balance point moves
      st = [st[0] + p[0] * shift, st[1] + p[2] * shift, st[2], st[3], st[4], st[5], st[6] + p[1] * shift, st[7]];
    }
  };

  /** Something that has left the rocket, on its way to the ground: tumbling, and under a parachute of drag area `chuteCdA` from the top of its flight on, or at once with `openNow` (a CanSat's opens as it is pushed out). It lets go nose first, with `endOn` facing the air, and is only side-on once it has turned a quarter of the way round. */
  const fall = (from: { x: number; z: number; y: number; vx: number; vz: number; vy: number }, th: number, tc: number, mDrop: number, area: number, chuteCdA: number, sgn: number, openNow = false, endOn = area) => {
    let { x, z, y, vx, vz, vy } = from;
    const path: StagingInfo['drops'][number]['path'] = [];
    const dts = 0.02;
    const turning = sgn * 1.4; // rad/s
    let tau = 0, opened = -1, upright = 0;
    const facing = () => (opened >= 0 ? upright + (th + turning * opened - upright) * Math.exp(-(tau - opened) * 1.5) : th + turning * tau);
    const accel = (sx: number[], at: number) => {
      const sz = sx[1]!, svx = sx[2]!, svz = sx[3]!, svy = sx[5]!;
      const { rho } = atmos(sz), w = windXY(sz);
      const rx = svx - w.x, ry = svy - w.y, V = Math.hypot(rx, ry, svz);
      let cda = cdBody * (endOn + (area - endOn) * Math.sin(Math.min(Math.abs(turning) * at, Math.PI / 2)));
      if (chuteCdA > 0 && opened >= 0) { const ramp = Math.min(Math.max((at - opened) / 0.5, 0), 1); cda += chuteCdA * ramp * ramp; }
      const k = (0.5 * rho * V * cda) / mDrop;
      return [svx, svz, -k * rx, -k * svz - G, svy, -k * ry];
    };
    while (tau < (land ? 1600 : 400) && z > ground(x, y) - 1) {
      if (tau < 1.5 || Math.round(tau / dts) % 5 === 0) path.push({ t: tc + tau, x, y, z: Math.max(z, ground(x, y)), th: facing() }); // the first moments are seen from close by
      if (chuteCdA > 0 && opened < 0 && (vz < 0 || openNow)) { opened = tau; upright = 2 * Math.PI * Math.round((th + turning * tau) / (2 * Math.PI)); } // it hangs from its nose, the shortest way round
      const s0 = [x, z, vx, vz, y, vy];
      const f1 = accel(s0, tau), f2 = accel(s0.map((v, i) => v + (dts / 2) * f1[i]!), tau + dts / 2), f3 = accel(s0.map((v, i) => v + (dts / 2) * f2[i]!), tau + dts / 2), f4 = accel(s0.map((v, i) => v + dts * f3[i]!), tau + dts);
      const n2 = s0.map((v, i) => v + (dts / 6) * (f1[i]! + 2 * f2[i]! + 2 * f3[i]! + f4[i]!));
      [x, z, vx, vz, y, vy] = n2 as [number, number, number, number, number, number];
      tau += dts;
    }
    path.push({ t: tc + tau, x, y, z: ground(x, y), th: Math.PI / 2 + Math.PI * Math.round(facing() / Math.PI - 0.5) }); // it ends up lying on the ground
    return { x, t: tc + tau, speed: Math.hypot(vx, vz, vy), vz, path };
  };

  const sampleEvery = 0.05;
  let nextSample = t;
  let nextTrack = t;
  let lastVz = st[3];
  let guard = 0;
  applyMoments(); // anything that was due before the rocket left the rail
  let wild = false; // steered so hard that it no longer points where it flies
  if (live) yield { t, out };
  while (t < (land ? 3000 : 1200) && guard++ < (land ? 400000 : 200000)) {
    let dt = phase === 'powered' ? (opt.fast ? 0.01 : 0.004) : phase === 'lander' ? 0.005 : 0.02;
    // every light-up and let-go falls on a step boundary, so no step mixes two versions of the rocket
    const next = moments[mi];
    let hit = false;
    if (next && next.t - t < dt + 1e-12 && next.t - t > 1e-12) { dt = next.t - t; hit = true; }
    const before = box ? [st[2], st[7], st[3]] : null;
    if (box && steer) setTabs();
    if (phase === 'lander') stepLander(dt);
    else if (wing && phase !== 'chute') { stepGlider(dt); if (settled) { const w = windXY(st[1]); far += Math.hypot(st[2] - w.x, st[7] - w.y) * dt; } }
    else if (three && phase === 'powered') step3(dt);
    else {
      const k1 = deriv(t, st);
      const add = (y: State, k: State, h: number): State => y.map((v, i) => v + h * k[i]!) as State;
      const k2 = deriv(t + dt / 2, add(st, k1, dt / 2));
      const k3 = deriv(t + dt / 2, add(st, k2, dt / 2));
      const k4 = deriv(t + dt, add(st, k3, dt));
      st = st.map((v, i) => v + (dt / 6) * (k1[i]! + 2 * k2[i]! + 2 * k3[i]! + k4[i]!)) as State;
    }
    if (tumbled) {
      const tb = tumbled as { t: number; aoa: number };
      return { ...out, ok: false, reason: `The rocket tumbles under thrust at ${(tb.t).toFixed(1)} s: pushed ${Math.round((tb.aoa * 180) / Math.PI)}° off its path (wind against a low speed off the rail), its body lift moves the centre of pressure ahead of the balance point. OpenRocket stops such a flight too. Use a longer rail, a stronger motor, more stability, or less wind.` };
    }
    if (!st.every(Number.isFinite)) return { ...EMPTY, ok: false, reason: 'The simulation could not follow this design: its parts are extreme (for example, fins many times larger than the body). Check the sizes.' };
    t = hit ? next!.t : t + dt;
    if (spins && phase !== 'powered') { spin *= Math.exp(-dt / 1.5); turned += spin * dt; } // on the way down the spin is not worked out: it dies away for the drawing only
    if (phase === 'powered' && !wing && !tumbled && thrust(t) > 0.01 && t > 0.05) {
      // OpenRocket stops a flight when the rocket is pushed past its stall angle while the thrust is on and the lift has moved ahead of the balance point
      const c = cfgs[cur]!, wz = windXY(st[1]!);
      const rx = st[2]! - wz.x, rz = st[3]!, th2 = st[4]!;
      const Va = rx * Math.sin(th2) + rz * Math.cos(th2), Vn = rx * Math.cos(th2) - rz * Math.sin(th2);
      const aoa = three ? Math.min(offNose().angle, Math.PI / 2) : Math.abs(Math.atan2(Vn, Math.max(Va, 1e-3)));
      if (aoa > TUMBLE_ANGLE && c.a.margin >= 1) {
        const speed2 = Math.hypot(rx, rz, three ? st[7]! - wz.y : 0), { a: snd2 } = atmos(st[1]!);
        if (c.aero(Math.min(aoa, Math.PI / 2), speed2 / snd2).cpReported < cgAt(t)) { if (steer && opt.sticks) { if (!wild) { wild = true; out.events.push({ t, label: 'Flies out of control' }); } } else tumbled = { t, aoa }; }
      }
    }

    const [x, z, vx, vz, th] = st;
    const yLat = st[6]!, floor = ground(x, yLat);
    const speed = three ? Math.hypot(vx, vz, st[7]!) : Math.hypot(vx, vz);
    const { a: snd } = atmos(z);
    out.maxVelocity = Math.max(out.maxVelocity, speed);
    out.maxMach = Math.max(out.maxMach, speed / snd);
    out.maxAccel = Math.max(out.maxAccel, (vz - lastVz) / dt);
    let aoaDeg = 0;
    if (phase === 'powered' || phase === 'glide') {
      const rz = vz, rx = vx - windAt(z);
      const Va = rx * Math.sin(th) + rz * Math.cos(th), Vn = rx * Math.cos(th) - rz * Math.sin(th);
      if (three) { const o = offNose(); if (o.ahead > 1) { aoaDeg = o.angle * (180 / Math.PI); out.maxAoA = Math.max(out.maxAoA, aoaDeg); } }
      else if (Va > 1) { aoaDeg = Math.abs(Math.atan2(Vn, Va)) * (180 / Math.PI); out.maxAoA = Math.max(out.maxAoA, aoaDeg); }
    }
    if (trk && t >= nextTrack) {
      record(t, x, yLat, Math.max(z, floor), vx, vz, th, aoaDeg, speed / snd, phase === 'powered' ? 1 : phase === 'ballistic' ? 2 : phase === 'lander' ? (lander!.stage === 'brake' && !lander!.gaveUp ? 5 : 4) : phase === 'glide' ? 6 : 3, phase === 'chute' ? Math.min(Math.max((t - tDeploy) / 0.5, 0), 1) : 0, st[7]!);
      nextTrack += 0.02;
    }
    lastVz = vz;
    if (z > maxAlt) { maxAlt = z; tMax = t; }
    if (!burnoutLogged && t >= lastBurn) { out.events.push({ t: lastBurn, label: 'Burnout' }); burnoutLogged = true; }

    if (t >= nextSample) { out.t.push(t); out.alt.push(Math.max(z, floor)); out.vel.push(speed); out.range.push(x); out.lateral.push(yLat); nextSample += sampleEvery; }

    // apogee: vertical speed turns negative after the climb has started
    if (tApogee < 0 && vz < 0 && t > 0.3) {
      tApogee = t;
      out.apogee = maxAlt; out.apogeeTime = t;
      out.events.push({ t, label: 'Apogee' });
      if (lander) {
        if (!three) { nose = [Math.sin(th), 0, Math.cos(th)]; swing = [st[5] * Math.cos(th), 0, -st[5] * Math.sin(th)]; three = true; }
        phase = 'lander';
      } else if (phase === 'powered' && !pushing(t) && !steer && !wing) phase = 'ballistic';
      if (opt.apogeeOnly) { out.flightTime = t; return out; }
    }
    if (phase === 'powered' && tApogee >= 0 && !pushing(t) && !steer && !wing) phase = 'ballistic'; // a rocket with tabs keeps flying on its fins, so it can still be steered
    if (wing) {
      if (Number.isNaN(arc) && t >= lastBurn) arc = Math.abs(swept) * (180 / Math.PI);
      if (phase === 'powered' && t >= last.t0 && (wing.glideStart === 'top' ? tApogee >= 0 : t >= tGlide)) {
        phase = 'glide'; out.events.push({ t, label: 'Starts to glide' });
        glide = { t, height: z, time: 0, speed: 0, sink: 0, ratio: 0, load: 0, loadG: 0, loadAt: 0, arc: 0, outcome: 'landed' };
      }
      // once it is on its way down and has had three seconds to pull level, its glide is measured
      if (glide && !settled && t > glide.t + 3 && vz < 0 && tApogee >= 0) settled = { t, z };
    }
    // the electronics see how the rocket moves, and may open the parachute
    let told: '' | 'open' | 'dud' = '';
    if (box) {
      told = box.step(t, dt, { x, y: yLat, z, clear: z - floor, vz, speed: Math.hypot(vx, vz, st[7]!), felt: Math.hypot((vx - before![0]!) / dt, (st[7]! - before![1]!) / dt, (vz - before![2]!) / dt + G) / G0, pushing: pushing(t) });
      if (told === 'dud') out.events.push({ t, label: 'Told to open: nothing connected' });
    }
    // parachute deployment events
    if (chute && lander) {
      if (phase === 'lander' && lander.gaveUp && vz < 0 && z - floor > 15) { phase = 'chute'; tDeploy = t; out.deployed = true; out.events.push({ t, label: 'Backup parachute opens' }); }
    } else if (chute && phase !== 'chute') {
      const due = deploy.event === 'ejection' ? t >= tEject
        : deploy.event === 'separation' ? t >= tSeparate
        : deploy.event === 'timer' ? t >= deploy.value
          : deploy.event === 'apogee' ? tApogee >= 0
            : deploy.event === 'delay' ? tApogee >= 0 && t >= tApogee + deploy.value
              : z <= deploy.value && vz < 0;
      if (told === 'open' || (due && !box?.mine)) {
        phase = 'chute'; tDeploy = t; out.deployed = true;
        if (told !== 'open') box?.openedByMotor(t, Math.hypot(vx, vz, st[7]!));
        out.events.push({ t, label: told === 'open' ? 'Parachute opens' : deploy.event === 'ejection' ? 'Ejection charge: parachute opens' : deploy.event === 'separation' ? 'Stage lets go: parachute opens' : 'Parachute opens' });
      }
    }
    if (cans.length) releaseCans();
    if (z <= floor) {
      if (land) out.landingHeight = floor;
      // so low a flight that the top was never noticed, or one that was still climbing on its motor after a dip
      if (tApogee < 0) { tApogee = tMax; out.apogee = maxAlt; out.apogeeTime = tMax; out.events.push({ t: tMax, label: 'Apogee' }); }
      else if (maxAlt > out.apogee + 0.01) { out.apogee = maxAlt; out.apogeeTime = tMax; const top = out.events.find((e) => e.label === 'Apogee'); if (top) top.t = tMax; }
      out.flightTime = t; out.landingSpeed = three ? speed : Math.hypot(speed, st[7]!); out.descentSpeed = Math.abs(vz); out.drift = Math.hypot(x, yLat);
      { const b = (planeBearing * Math.PI) / 180; out.landingEast = x * Math.sin(b) + yLat * Math.cos(b); out.landingNorth = x * Math.cos(b) - yLat * Math.sin(b); }
      if (glide && phase === 'glide') {
        const from = settled && t - settled.t > 1 ? settled : null, time = from ? t - from.t : 1, sink = from ? (from.z - z) / time : Math.abs(vz), ahead = from ? far / time : Math.hypot(vx, st[7]!);
        const w = windXY(z), meets = Math.hypot(vx - w.x, st[7]! - w.y, vz);
        out.glide = {
          ...glide, time: t - glide.t, speed: Math.hypot(ahead, sink), sink, ratio: sink > 0 ? ahead / sink : 0, load: carried.load, loadG: carried.g, loadAt: carried.t, arc: Number.isNaN(arc) ? 0 : arc,
          outcome: Math.abs(vz) < 2.5 && meets < 14 ? 'landed' : Math.abs(vz) < 6 && meets < 18 ? 'hard' : 'crashed',
        };
      }
      if (lander) {
        const c = cfgs[cur]!, m = massOf(c, t), cg = cgOf(c, t);
        let i0 = c.iDry; for (const s2 of c.motors) i0 += slotMass(s2, t) * s2.cg * s2.cg;
        out.landing = lander.touchdown({ p: [x, yLat, 0], v: [vx, st[7]!, vz], nose, swing }, { m, cg, inertia: Math.max(i0 - m * cg * cg, 1e-7), cpShift: 0, aRef: c.aRef, bodyArea: c.bodyArea, tail: c.Lext - cg, aero: c.aero }, phase === 'chute');
      }
      out.events.push({ t, label: 'Landing' });
      if (box) out.bay = box.result();
      out.t.push(t); out.alt.push(floor); out.vel.push(speed); out.range.push(x); out.lateral.push(yLat);
      if (trk && trk.t.length && trk.t[trk.t.length - 1]! >= t - 1e-9) { const i = trk.t.length - 1; trk.t[i] = t; trk.z[i] = floor; trk.vz[i] = 0; trk.vy[i] = 0; trk.x[i] = x; trk.y[i] = yLat; }
      else record(t, x, yLat, floor, vx, 0, th, 0, 0, phase === 'lander' ? 5 : phase === 'glide' ? 6 : phase === 'chute' ? 3 : phase === 'powered' && steer ? 1 : 2, phase === 'chute' ? 1 : 0);
      return out;
    }
    if (phase === 'powered' && t > lastBurn + 0.5 && speed < 0.5 && vz <= 0 && z - floor < 1) { out.ok = false; out.reason = 'Motor is too weak to lift this rocket.'; return out; }
    applyMoments();
    if (live) yield { t, out };
  }
  if (box) out.bay = box.result();
  out.reason = 'Flight did not finish (check parachute deployment settings).';
  return out;
}

export { simulateFlight as simulateAscent };
