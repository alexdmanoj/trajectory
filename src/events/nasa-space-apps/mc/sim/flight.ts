import { airDensity, soundSpeed, spinBoost, type Body, type Site } from '../data/bodies';
import { G0, groupsOf, fairingMass, planRocket, thrustAt, type Group, type RocketSpec } from './rocket';

/** What a launch has to achieve. Heights are above the ground. */
export interface Goal {
  kind: 'suborbital' | 'orbit' | 'escape';
  /** Lowest point of the orbit, m. */
  rpMin?: number;
  /** Highest point of the orbit, m. */
  raMin?: number;
  /** Energy to spare, as C3 in km²/s² (speed² at infinity); for flights that leave the planet. */
  c3Min?: number;
}

export interface Ascent {
  /** Height at which the rocket starts to tip over, m. */
  kickAlt: number;
  /** How far it tips, degrees from vertical. */
  kickDeg: number;
  /** Throttle (0.4–1) while the air pressure is highest. */
  maxQThrottle: number;
  /** How steeply the flight computer climbs on the way to the target height once the air is thin (1 = a steady climb, more = loftier, less = flatter). */
  climb: number;
}
export const DEFAULT_ASCENT: Ascent = { kickAlt: 300, kickDeg: 4, maxQThrottle: 0.75, climb: 1.5 };

export interface FlightSetup { body: Body; site: Site; az: number; goal: Goal; gLimit: number; ascent: Ascent }

export type Outcome = 'success' | 'no-liftoff' | 'structure' | 'overload' | 'crash' | 'short' | 'timeout';
export interface FlightEvent { t: number; label: string; kind: 'stage' | 'info' | 'warn' | 'goal' }
export interface Orbit { rp: number; ra: number; ecc: number; period: number; c3: number }
export interface FlightResult {
  outcome: Outcome; success: boolean; reason: string;
  orbit: Orbit | null;
  events: FlightEvent[];
  /** Telemetry, one sample about every second. */
  t: number[]; alt: number[]; speed: number[]; mass: number[]; q: number[]; g: number[]; stage: number[]; thrust: number[];
  /** Positions (x, y) in m from the planet's centre, for drawing. */
  path: Array<[number, number]>;
  /** The time of each point in `path`, s. */
  pathT: number[];
  /** Position and velocity at the end, relative to the planet's centre (m, m/s). */
  final: { x: number; y: number; vx: number; vy: number };
  maxQ: { q: number; t: number; alt: number }; maxG: number;
  /** Speed lost to gravity and to drag along the way, and propellant left in the last stage, m/s and kg. */
  lossGravity: number; lossDrag: number;
  propLeft: number; leftoverDv: number; massAtCutoff: number;
  duration: number;
  /** Speed gained over the ground at cutoff, m/s. */
  finalSpeed: number;
}

interface V { x: number; y: number }
const len = (v: V) => Math.hypot(v.x, v.y);

/** Orbit from a position and velocity relative to the planet's centre. ra, rp are radii. */
export function elements(p: V, v: V, mu: number): { rp: number; ra: number; ecc: number; energy: number; a: number } {
  const r = len(p), sp = len(v);
  const energy = (sp * sp) / 2 - mu / r;
  const h = p.x * v.y - p.y * v.x;
  const ecc = Math.sqrt(Math.max(1 + (2 * energy * h * h) / (mu * mu), 0));
  if (energy >= -1e-3) { const rp = (h * h) / (mu * (1 + ecc)); return { rp, ra: Infinity, ecc, energy, a: Infinity }; }
  const a = -mu / (2 * energy);
  return { rp: a * (1 - ecc), ra: a * (1 + ecc), ecc, energy, a };
}

/** Drag coefficient against Mach number: a rocket's nose-first value, with the bump at the speed of sound. */
function cdOf(mach: number) {
  const T: Array<[number, number]> = [[0, 0.28], [0.8, 0.3], [1.0, 0.5], [1.3, 0.5], [2, 0.4], [3, 0.32], [5, 0.26], [10, 0.22]];
  if (mach >= 10) return 0.22;
  let i = 0; while (i < T.length - 2 && mach > T[i + 1]![0]) i++;
  const [m0, c0] = T[i]!, [m1, c1] = T[i + 1]!;
  return c0 + ((c1 - c0) * Math.min(Math.max((mach - m0) / (m1 - m0), 0), 1));
}

/** How far below the target low point still counts as on target, m. */
const TOL = 1000;
const clamp = (x: number, a: number, b: number) => Math.min(Math.max(x, a), b);
/** Lowest fraction of its thrust a burning group can give: one engine only throttles down to its minimum, a cluster can also shut engines down one by one. */
const lowest = (g: Group) => g.minThr / Math.max(g.liquid ? g.n : 1, 1);
const COAST = 2.0; // seconds between one stage dropping and the next lighting

/**
 * Fly a rocket from the pad to the goal. Two-dimensional (up and downrange): the plane is fixed by the launch heading, and the planet's spin
 * adds the pad's own speed along that heading. Steering: straight up, tip over by a chosen angle, follow the air stream (a "gravity turn": no
 * sideways push on the rocket) through the thick air, then a closed-loop steer that climbs to the target height and builds speed sideways.
 * Real rockets do the same in three steps; the flight computer is simpler than a real one.
 */
export function flyAscent(spec: RocketSpec, payload: number, s: FlightSetup): FlightResult {
  const { body, goal, gLimit, ascent } = s;
  const R = body.radius, mu = body.mu;
  const groups: Group[] = groupsOf(spec).map((g) => ({ ...g }));
  const plan = planRocket(spec, payload, body);
  const qLimit = plan.qLimit;
  const area = Math.PI * (spec.diameter / 2) ** 2;
  const events: FlightEvent[] = [];
  const out: FlightResult = {
    outcome: 'timeout', success: false, reason: '', orbit: null, events, t: [], alt: [], speed: [], mass: [], q: [], g: [], stage: [], thrust: [], path: [], pathT: [], final: { x: 0, y: 0, vx: 0, vy: 0 },
    maxQ: { q: 0, t: 0, alt: 0 }, maxG: 0, lossGravity: 0, lossDrag: 0, propLeft: 0, leftoverDv: 0, massAtCutoff: 0, duration: 0, finalSpeed: 0,
  };

  const boost = groups.find((g) => g.boosters) ?? null;
  const core = groups.filter((g) => !g.boosters);
  let ci = 0; // index of the burning core stage
  let fairing = fairingMass(spec.diameter), fairingOn = true;
  const wet = (g: Group) => g.prop + g.dry;
  let attached = new Set<Group>(groups);
  const massNow = () => payload + (fairingOn ? fairing : 0) + [...attached].reduce((t, g) => t + wet(g), 0);

  const v0 = spinBoost(body, s.site.lat, s.az);
  let p: V = { x: 0, y: R }, v: V = { x: v0, y: 0 };
  let t = 0, coastUntil = 0;
  const atmoVel = (pos: V): V => { const r = len(pos); const u = { x: pos.y / r, y: -pos.x / r }; const k = (v0 / R) * r; return { x: u.x * k, y: u.y * k }; };

  const startMass = massNow();
  if (plan.liftoffTwr < 1) {
    out.outcome = 'no-liftoff'; out.reason = `Thrust is ${plan.liftoffTwr.toFixed(2)} times the weight. The rocket sits on the pad. Add thrust (more engines or boosters) or reduce mass.`;
    out.mass.push(startMass); out.t.push(0); out.alt.push(0); out.speed.push(0); out.q.push(0); out.g.push(0); out.stage.push(0); out.thrust.push(0); out.path.push([p.x, p.y]); out.pathT.push(0);
    return out;
  }
  events.push({ t: 0, label: `Liftoff. ${(plan.liftoffTwr).toFixed(2)} × weight in thrust`, kind: 'info' });

  const goalRp = (goal.rpMin ?? 0) + R, hGoal = goal.rpMin ?? 0;
  const kickT = 8;
  let tKick: number | null = null;
  let handed = false;
  let maxQHold = false;
  let overload = 0, lossG = 0, lossD = 0;
  let lastSample = -1, lastPath = -10;
  let burnoutLogged = false;
  let ended = false;
  let prevQ = 0;

  const sample = (thrustN: number, gNow: number, q: number, force = false) => {
    if (!force && t - lastSample < 1 - 1e-9) return;
    lastSample = t;
    out.t.push(t); out.alt.push(len(p) - R); out.speed.push(len(v)); out.mass.push(massNow()); out.q.push(q); out.g.push(gNow); out.stage.push(ci); out.thrust.push(thrustN);
    if (t - lastPath >= 2 || force) { out.path.push([p.x, p.y]); out.pathT.push(t); lastPath = t; }
  };

  const finishOrbit = () => {
    const e = elements(p, v, mu);
    const c3 = (2 * e.energy) / 1e6;
    out.orbit = { rp: e.rp - R, ra: e.ra === Infinity ? Infinity : e.ra - R, ecc: e.ecc, period: e.a === Infinity ? Infinity : 2 * Math.PI * Math.sqrt((e.a ** 3) / mu), c3 };
    return e;
  };

  const MAXT = goal.kind === 'suborbital' ? 1500 : 3000;
  let dt = 0.1;
  while (!ended && t < MAXT) {
    const r = len(p), h = r - R;
    const rh: V = { x: p.x / r, y: p.y / r }, th: V = { x: rh.y, y: -rh.x };
    const vAir: V = (() => { const w = atmoVel(p); return { x: v.x - w.x, y: v.y - w.y }; })();
    const va = len(vAir);
    const rho = airDensity(body, h);
    const q = 0.5 * rho * va * va;
    const mass = massNow();
    const coasting = t < coastUntil;

    // ---- engines on right now
    const active: Group[] = [];
    if (!coasting) { if (boost && attached.has(boost) && boost.prop > 1e-6) active.push(boost); const c = core[ci]; if (c && c.prop > 1e-6) active.push(c); }
    const thrustAtP = (g: Group) => thrustAt(g, rho);
    let thrN = 0, mdot = 0, aT = 0, thr = 1;
    if (active.length) {
      // throttle: down through Max-Q, and never more than the payload can stand
      let cmd = 1;
      if (q > 14_000 && q >= prevQ - 1) maxQHold = true;
      if (maxQHold && q < 9_000) maxQHold = false;
      if (maxQHold) cmd = Math.min(cmd, ascent.maxQThrottle);
      const full = active.reduce((a, g) => a + thrustAtP(g), 0);
      const solidF = active.filter((g) => !g.liquid).reduce((a, g) => a + thrustAtP(g), 0);
      const liqF = full - solidF;
      const amax = gLimit * G0;
      if (full / mass > amax && liqF > 0) cmd = Math.min(cmd, Math.max((amax * mass - solidF) / liqF, 0));
      for (const g of active) {
        const gt = g.liquid ? clamp(cmd, lowest(g), 1) : 1;
        thrN += thrustAtP(g) * gt;
        mdot += g.mdot * gt; // propellant use follows chamber flow: it scales with the throttle only
      }
      thr = cmd;
      aT = thrN / mass;
    }

    // ---- steering
    let dir: V;
    if (tKick === null && h >= ascent.kickAlt) tKick = t;
    const goalLoop = goal.kind !== 'suborbital';
    if (!handed && goalLoop && tKick !== null && (q < 1500 || body.airTop === 0) && h > (body.airTop > 0 ? (body.id === 'earth' ? 40_000 : 3_000) : ascent.kickAlt + 400)) handed = true;
    if (handed) {
      const el = elements(p, v, mu);
      const vr = v.x * rh.x + v.y * rh.y, vt = v.x * th.x + v.y * th.y;
      if (el.rp >= goalRp - TOL * 0.3 || aT <= 0) { const sp = len(v) || 1; dir = { x: v.x / sp, y: v.y / sp }; }
      else {
        // climb at the rate that would put the rocket at the target height just as the speed is right (the climb rate shrinks to zero at cutoff)
        const burnLeft = core.slice(ci).reduce((a, g) => a + g.prop / g.mdot, 0);
        const vGoal = Math.sqrt(mu / goalRp);
        const tgo = Math.max(Math.min(burnLeft, Math.max((vGoal - vt) / Math.max(aT, 0.1), 5)), 8);
        const vrd = clamp((ascent.climb * (hGoal - h)) / tgo, -120, 1800);
        const gEff = mu / (r * r) - (vt * vt) / r;
        const sin = clamp((((vrd - vr) / 6) + gEff) / Math.max(aT, 1e-3), -0.6, 0.98);
        const cos = Math.sqrt(1 - sin * sin);
        dir = { x: th.x * cos + rh.x * sin, y: th.y * cos + rh.y * sin };
      }
    } else if (tKick === null) dir = rh;
    else if (t - tKick < kickT) {
      const f = (t - tKick) / kickT; const ph = (ascent.kickDeg * Math.PI / 180) * Math.sin(f * Math.PI / 2);
      dir = { x: rh.x * Math.cos(ph) + th.x * Math.sin(ph), y: rh.y * Math.cos(ph) + th.y * Math.sin(ph) };
    } else if (va > 25) dir = { x: vAir.x / va, y: vAir.y / va };
    else dir = rh;

    // ---- accelerations and a step
    dt = coasting ? Math.min(0.1, coastUntil - t) : h > 100_000 && aT > 0 ? 0.2 : 0.1;
    if (active.length) dt = Math.min(dt, Math.max(active.reduce((m, g) => Math.min(m, g.prop / Math.max(g.mdot * (g.liquid ? clamp(thr, lowest(g), 1) : 1), 1e-9)), Infinity), 1e-3));
    const dragF = (pos: V, vel: V) => {
      const rr = len(pos), hh = rr - R;
      const rho2 = airDensity(body, hh);
      if (rho2 <= 0) return { x: 0, y: 0, mag: 0 };
      const w = atmoVel(pos); const vx = vel.x - w.x, vy = vel.y - w.y; const sp = Math.hypot(vx, vy);
      const area2 = area + (boost && attached.has(boost) ? 0.45 * Math.PI * (spec.diameter * 0.35) ** 2 * (spec.boosters?.boosters ?? 0) : 0);
      const D = 0.5 * rho2 * sp * cdOf(sp / soundSpeed(body, hh)) * area2 * sp;
      return sp > 0 ? { x: -(D * vx) / sp, y: -(D * vy) / sp, mag: D } : { x: 0, y: 0, mag: 0 };
    };
    const accel = (pos: V, vel: V, m: number): V => {
      const rr = len(pos);
      const gr = mu / (rr * rr);
      const d = dragF(pos, vel);
      return { x: -(gr * pos.x) / rr + (thrN * dir.x + d.x) / m, y: -(gr * pos.y) / rr + (thrN * dir.y + d.y) / m };
    };
    const dm = mdot * dt;
    const m1 = Math.max(mass - dm, 1);
    const a1 = accel(p, v, mass);
    const pp: V = { x: p.x + v.x * dt, y: p.y + v.y * dt }, vp: V = { x: v.x + a1.x * dt, y: v.y + a1.y * dt };
    const a2 = accel(pp, vp, m1);
    const vNew: V = { x: v.x + 0.5 * (a1.x + a2.x) * dt, y: v.y + 0.5 * (a1.y + a2.y) * dt };
    const pNew: V = { x: p.x + 0.5 * (v.x + vNew.x) * dt, y: p.y + 0.5 * (v.y + vNew.y) * dt };

    // losses (gravity, drag) in m/s
    const gAlong = (mu / (r * r)) * ((v.x * rh.x + v.y * rh.y) / Math.max(len(v), 1e-6));
    if (thrN > 0) { lossG += Math.max(gAlong, 0) * dt; lossD += (dragF(p, v).mag / mass) * dt; }

    // burn propellant
    if (mdot > 0) {
      let rest = dm;
      for (const g of active) { const use = Math.min(g.prop, dm * (g.mdot * (g.liquid ? clamp(thr, lowest(g), 1) : 1)) / mdot); g.prop -= use; rest -= use; }
    }
    const gNow = aT / G0;
    if (gNow > out.maxG) out.maxG = gNow;
    if (q > out.maxQ.q) out.maxQ = { q, t, alt: h };
    if (gNow > gLimit * 1.03 && thrN > 0) overload += dt; else overload = Math.max(overload - dt, 0);
    prevQ = q;
    sample(thrN, gNow, q);

    p = pNew; v = vNew; t += dt;

    // ---- events
    if (boost && attached.has(boost) && boost.prop <= 1e-6) { attached.delete(boost); events.push({ t, label: 'Boosters burned out and dropped', kind: 'stage' }); }
    const c = core[ci];
    if (c && c.prop <= 1e-6 && attached.has(c)) {
      const last = ci === core.length - 1;
      if (!last) { attached.delete(c); events.push({ t, label: `${c.label} burned out, separation`, kind: 'stage' }); ci++; coastUntil = t + COAST; events.push({ t: t + COAST, label: `${core[ci]!.label} ignition`, kind: 'stage' }); }
      else if (!burnoutLogged) { burnoutLogged = true; events.push({ t, label: `${c.label} out of propellant`, kind: 'warn' }); }
    }
    if (fairingOn && len(p) - R >= body.fairingAlt && t > 20) { fairingOn = false; events.push({ t, label: 'Fairing jettison', kind: 'stage' }); }

    // ---- failures
    const hNow = len(p) - R;
    if (q > qLimit && !ended) { out.outcome = 'structure'; out.reason = `The rocket broke up at Max-Q: the air pushed on it with ${(q / 1000).toFixed(0)} kPa at ${(hNow / 1000).toFixed(1)} km up, more than its structure (${(qLimit / 1000).toFixed(0)} kPa) can take. Throttle down through Max-Q, tip over more gently, use heavier tank walls, or make it less tall and thin.`; events.push({ t, label: 'Structural failure at Max-Q', kind: 'warn' }); ended = true; }
    else if (overload > 3) { out.outcome = 'overload'; out.reason = `The payload was crushed: the acceleration reached ${gNow.toFixed(1)} g and this payload takes at most ${gLimit.toFixed(1)} g. Use fewer or smaller engines on the stage that burns out last, or a lower-thrust engine.`; events.push({ t, label: 'Payload overload', kind: 'warn' }); ended = true; }
    else if (hNow < -1 && t > 5) { out.outcome = 'crash'; out.reason = `The rocket fell back and hit the ground ${(t).toFixed(0)} s after liftoff. It ran out of thrust before it had enough speed.`; events.push({ t, label: 'Impact', kind: 'warn' }); ended = true; }

    // ---- goal
    if (!ended && thrN > 0 && (len(p) - R) > Math.max(body.airTop * 0.8, 1000)) {
      const e = elements(p, v, mu);
      let ok = false;
      if (goal.kind === 'orbit') ok = e.rp - R >= (goal.rpMin ?? 0) - TOL && (e.ra === Infinity || e.ra - R >= (goal.raMin ?? 0));
      else if (goal.kind === 'escape') ok = e.rp - R >= (goal.rpMin ?? 0) - TOL && (2 * e.energy) / 1e6 >= (goal.c3Min ?? 0);
      else ok = e.ra === Infinity || e.ra - R >= (goal.raMin ?? 0);
      if (ok) { ended = true; events.push({ t, label: goal.kind === 'suborbital' ? 'Cutoff: reached the target height' : 'Engine cutoff: target orbit reached', kind: 'goal' }); }
    }
    // everything burned out?
    if (!ended && !active.length && !coasting && ci === core.length - 1 && (core[ci]?.prop ?? 0) <= 1e-6) {
      // coast on to the high point (or hit the ground) and judge what orbit it is in
      const e = elements(p, v, mu);
      if (goal.kind === 'suborbital' || e.rp < R) {
        // ballistic coast ends at the high point
        let tt = 0; let pp2 = { ...p }, vv = { ...v };
        const stepC = 1;
        while (tt < 4000) {
          const rr = len(pp2); const gr = mu / (rr * rr);
          const ax = -(gr * pp2.x) / rr, ay = -(gr * pp2.y) / rr;
          vv = { x: vv.x + ax * stepC, y: vv.y + ay * stepC }; pp2 = { x: pp2.x + vv.x * stepC, y: pp2.y + vv.y * stepC };
          tt += stepC;
          if (vv.x * pp2.x + vv.y * pp2.y < 0 && tt > 1) break;
          if (len(pp2) < R) break;
        }
        p = pp2; v = vv; t += tt;
      }
      ended = true;
    }
  }

  sample(0, 0, 0, true);
  out.duration = t;
  out.final = { x: p.x, y: p.y, vx: v.x, vy: v.y };
  const el = finishOrbit();
  out.massAtCutoff = massNow();
  out.finalSpeed = len(v);
  out.lossGravity = lossG; out.lossDrag = lossD;
  const last = core[core.length - 1]!;
  out.propLeft = (ci === core.length - 1 || attached.has(last)) ? Math.max(last.prop, 0) : 0;
  out.leftoverDv = out.propLeft > 0 ? (last.thrustVac / last.mdot) * Math.log(out.massAtCutoff / (out.massAtCutoff - out.propLeft)) : 0;

  if (out.outcome === 'timeout' || out.reason === '') {
    const ra = el.ra === Infinity ? Infinity : el.ra - R, rp = el.rp - R;
    const goalOk = (() => {
      if (goal.kind === 'orbit') return rp >= (goal.rpMin ?? 0) - TOL && (ra === Infinity || ra >= (goal.raMin ?? 0) - 1);
      if (goal.kind === 'escape') return rp >= (goal.rpMin ?? 0) - TOL && (2 * el.energy) / 1e6 >= (goal.c3Min ?? 0) - 1e-6;
      return ra === Infinity || ra >= (goal.raMin ?? 0) - 1;
    })();
    if (goalOk) { out.outcome = 'success'; out.success = true; out.reason = goal.kind === 'suborbital' ? `Reached ${(ra / 1000).toFixed(0)} km.` : goal.kind === 'escape' ? `Left with a C3 of ${(2 * el.energy / 1e6).toFixed(1)} km²/s².` : `In orbit: ${(rp / 1000).toFixed(0)} by ${(ra / 1000).toFixed(0)} km.`; }
    else {
      out.outcome = 'short';
      // how much speed was missing: compare with the speed the goal needs at this point
      const rr = len(p);
      const need = goal.kind === 'orbit' ? Math.sqrt(mu * (2 / rr - 1 / ((goalRp + R + (goal.raMin ?? 0)) / 2))) : goal.kind === 'escape' ? Math.sqrt(((goal.c3Min ?? 0) * 1e6) + (2 * mu) / rr) : 0;
      const short = Math.max(need - len(v), 0);
      const apTxt = ra === Infinity ? 'escape' : `${(ra / 1000).toFixed(0)} km`;
      out.reason = goal.kind === 'suborbital'
        ? `Burned out with a high point of ${apTxt}; the target is ${((goal.raMin ?? 0) / 1000).toFixed(0)} km. It needs more thrust, more propellant or less weight.`
        : rp < 0
          ? `Out of propellant before reaching orbit: the rocket would fall back to the ground. It was about ${Math.round(short)} m/s of speed short. Add fuel to the upper stages, choose a more efficient upper-stage engine, or carry less.`
          : `Burned out in an orbit of ${(rp / 1000).toFixed(0)} by ${apTxt}, short of the target (${((goal.rpMin ?? 0) / 1000).toFixed(0)} by ${((goal.raMin ?? 0) / 1000).toFixed(0)} km${goal.kind === 'escape' ? `, C3 ${goal.c3Min}` : ''}). ${short > 20 ? `About ${Math.round(short)} m/s more speed was needed.` : 'It was just short.'}`;
    }
  }
  return out;
}

/** Search the steering settings one at a time (a few dozen test flights) and return the best, so people can start from a good flight and tune from there. */
export function tuneAscent(spec: RocketSpec, payload: number, s: FlightSetup): { ascent: Ascent; result: FlightResult } {
  const score = (r: FlightResult) => {
    if (r.success) return 1e9 + r.leftoverDv + r.propLeft * 0.001;
    if (r.outcome === 'structure' || r.outcome === 'overload' || r.outcome === 'no-liftoff') return -1e8 + (r.duration);
    const o = r.orbit; if (!o) return -1e7;
    const g = s.goal; const R = s.body.radius;
    const rpErr = Math.max((g.rpMin ?? 0) - o.rp, 0), raErr = g.kind === 'orbit' || g.kind === 'suborbital' ? Math.max((g.raMin ?? 0) - Math.min(o.ra, 1e10), 0) : Math.max(((g.c3Min ?? 0) - o.c3) * 1e5, 0);
    return -(rpErr + raErr) / 1000 - (o.rp < -R ? 1e5 : 0);
  };
  let cur: Ascent = { ...s.ascent };
  let best = { ascent: cur, result: flyAscent(spec, payload, { ...s, ascent: cur }) , score: 0 };
  best.score = score(best.result);
  const air = s.body.airTop > 0;
  const grid: Array<[keyof Ascent, number[]]> = [
    ['climb', [0.3, 0.6, 1, 1.5, 2.2, 3.2]],
    ['kickDeg', air ? [2, 3.5, 5, 7, 10] : [4, 8, 15, 25, 40]],
    ['kickAlt', [100, 300, 700]],
    ['maxQThrottle', air ? [0.6, 0.75, 0.9, 1] : [1]],
    ['climb', [0.3, 0.45, 0.7, 1, 1.5, 2.2, 3.2, 4.5]],
    ['kickDeg', air ? [2, 3, 4, 6, 8, 10, 14] : [6, 12, 20, 30, 45, 60]],
  ];
  for (const [key, vals] of grid) {
    for (const v of vals) {
      const a = { ...best.ascent, [key]: v };
      const r = flyAscent(spec, payload, { ...s, ascent: a });
      const sc = score(r);
      if (sc > best.score) best = { ascent: a, result: r, score: sc };
    }
  }
  return { ascent: best.ascent, result: best.result };
}
