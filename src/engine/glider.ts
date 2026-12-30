import { makeAero } from './aero';
import { analyze, type Analysis } from './analysis';
import { makeDragModel } from './drag';
import { parentRadius } from './geometry';
import { densityOf, makeComponent, type BodyTube, type FinSet, type MassObject, type NoseCone, type Parent, type Rocket, type StrapOn } from './model';
import { finalConfiguration, planStaging } from './staging';
import { coefficients, isGlide, JOINTS, leastDrag, surfaceOf, type Surface } from './wing';

/**
 * Boost gliders: they climb like a rocket and glide back down on their wings instead of a parachute. This file works out the forces on such a
 * glider at any angle to the air (`airframe`, used for the whole flight from the launch rod to the ground), and what they mean for the design
 * before it flies: where it has to balance, how fast it glides and how steeply it comes down (`glideOf`). See docs/GLIDING.md for the sources, what
 * was compared with real gliders and what was not.
 *
 * Directions: "nose" is forward, "back" is up out of the glider's back, "right" is toward its right wing tip. Heights off the axis of the
 * fuselage are measured toward the back. Along the fuselage everything counts from the tip of the nose toward the tail, as everywhere else.
 */

const G = 9.80665, DEG = Math.PI / 180;
/** Width of the circle a glider flies when nothing else is chosen, m. */
export const CIRCLE = 40;

const mainParents = (r: Rocket): Parent[] => r.stages.flatMap((s) => s.components);
export const glideParts = (r: Rocket): Array<{ f: FinSet; host: Parent }> => mainParents(r).flatMap((host) => host.children.flatMap((c) => (c.type === 'fins' && isGlide(c) ? [{ f: c, host }] : [])));
/** The wing of a glider, or null: a rocket with a wing comes down gliding. */
export const wingOf = (r: Rocket): FinSet | null => glideParts(r).find((g) => g.f.glide === 'wing')?.f ?? null;
export const isGlider = (r: Rocket): boolean => wingOf(r) !== null;
/** The engine pod that the ejection charge pushes off, if there is one. */
export const podOf = (r: Rocket): StrapOn | null => mainParents(r).flatMap((p) => p.children).find((c): c is StrapOn => c.type === 'strapon' && c.mode === 'booster' && !!c.atEjection && !c.neverSeparates) ?? null;

/** How high above the axis of the fuselage each part sits (toward the back), m. Parts that are not listed sit on the axis. */
function heights(r: Rocket): Map<string, number> {
  const out = new Map<string, number>();
  for (const p of mainParents(r)) for (const c of p.children) {
    if (c.type === 'strapon') {
      const n = Math.max(1, Math.round(c.count));
      let up = 0;
      for (let k = 0; k < n; k++) up += Math.sin((c.angle ?? 0) * DEG + (2 * Math.PI * k) / n) / n;
      for (const sp of c.components) { out.set(sp.id, up * c.radialOffset); for (const sc of sp.children) out.set(sc.id, up * c.radialOffset); }
    } else if (c.type === 'fins' && isGlide(c)) {
      const R = parentRadius(p, p.length / 2);
      out.set(c.id, c.glide === 'fin' ? Math.sin((c.angle ?? 0) * DEG) * (R + 0.4 * c.span) : 0.45 * c.span * Math.sin((c.dihedral ?? 0) * DEG));
    }
  }
  return out;
}

/** The air as the glider meets it, and how it turns. Speeds are those of the glider through the air. */
export interface Flow {
  /** Speed toward the nose, the back and the right wing tip, m/s. */
  nose: number; back: number; right: number;
  /** How fast the nose turns toward the back and toward the right wing tip, rad/s. */
  pitch: number; yaw: number;
  rho: number; mu: number; mach: number;
  /** The balance point: behind the tip of the nose, and above the axis, m. */
  cg: number; high: number;
  /** Has a tailplane that pops up done so? */
  popped: boolean;
  /** Zero-lift drag coefficient on `aRef`, from the drag model of the rocket. */
  cd0: number;
}
export interface Act {
  /** Push toward the nose, the back and the right, N. */
  nose: number; back: number; right: number;
  /** Turning moment of the nose toward the back and toward the right, N·m. */
  pitch: number; yaw: number;
  /** The part of the push that the wing carries, N. */
  wing: number;
}

export interface Airframe {
  a: Analysis; aRef: number;
  surfaces: Array<Surface & { /** where a quarter of its chord is, behind the tip of the nose */ x: number; z: number }>;
  wing: Surface & { x: number; z: number };
  heights: Map<string, number>;
  act(f: Flow): Act;
  /** Yawing inertia of the width of the wing and tailplane, on top of what the parts' places along the fuselage give, kg m². */
  extraYaw: number;
}

const viscosity = (T: number) => (1.458e-6 * Math.pow(T, 1.5)) / (T + 110.4);

/** The forces on a rocket with a wing, as it is between two let-go moments. Null for a rocket without one. */
export function airframe(r: Rocket, a: Analysis = analyze(r)): Airframe | null {
  const list = glideParts(r);
  if (!list.some((g) => g.f.glide === 'wing')) return null;
  const aRef = Math.PI * (a.refDiameter / 2) ** 2, up = heights(r), at = new Map(a.parts.map((p) => [p.id, p]));
  const surfaces = list.map(({ f, host }) => {
    const x0 = at.get(f.id)?.x ?? 0, R = parentRadius(host, Math.min(Math.max(x0 - (a.layout[host.id]?.x ?? 0) + f.rootChord / 2, 0), host.length)), s = surfaceOf(f, R);
    return { ...s, x: x0 + s.quarter, z: up.get(f.id) ?? 0 };
  });
  const wing = surfaces.filter((s) => s.role === 'wing').reduce((p, q) => (q.S > p.S ? q : p));
  const ids = new Set(surfaces.map((s) => s.id));
  const body = makeAero({ ...a, parts: a.parts.filter((p) => !ids.has(p.id)) });

  // Drag that the rocket's own drag model leaves out at walking speed: thin wings this small have at least `leastDrag`. Worked out once, by size of the air's effect.
  const drag = makeDragModel(r, 'normal', (_p, by) => { shares = by; });
  let shares: Record<string, number> = {};
  const area = new Map(list.map(({ f }) => [f.id, surfaceOf(f, 0).S]));
  const speeds = [1, 2, 3, 4, 5, 6.5, 8, 10, 13, 17, 23, 30, 45, 70], mu0 = viscosity(288.15), pods: number[] = [];
  const missing = speeds.map((v) => {
    const all = drag({ speed: v, altitude: 0, mach: v / 340.3, density: 1.225, temperature: 288.15 });
    pods.push(Object.entries(shares).reduce((z, [id, cd]) => z + (ids.has(id) ? 0 : cd * (up.get(id) ?? 0)), 0) / Math.max(all, 1e-9));
    return surfaces.reduce((sum, s) => sum + Math.max(area.get(s.id)! * leastDrag((1.225 * v * s.mac) / mu0) - (shares[s.id] ?? 0) * aRef, 0), JOINTS * wing.S * Math.min(Math.max((23 - v) / 13, 0), 1));
  });
  const lookup = (list2: number[], v: number) => {
    if (v <= speeds[0]!) return list2[0]!;
    for (let i = 1; i < speeds.length; i++) if (v <= speeds[i]!) return list2[i - 1]! + ((list2[i]! - list2[i - 1]!) * (v - speeds[i - 1]!)) / (speeds[i]! - speeds[i - 1]!);
    return list2[list2.length - 1]!;
  };

  const act = (f: Flow): Act => {
    const out: Act = { nose: 0, back: 0, right: 0, pitch: 0, yaw: 0, wing: 0 };
    const V = Math.hypot(f.nose, f.back, f.right);
    if (V < 1e-4) return out;
    const half = 0.5 * f.rho, size = f.rho / f.mu;
    // fuselage, nose cones, pods and any ordinary fins: they push against the sideways part of the air
    const cross = Math.hypot(f.back, f.right), angle = Math.atan2(cross, f.nose), b = body(angle, f.mach);
    if (cross > 1e-6) {
      const N = half * V * V * aRef * angle, bx = f.back / cross, rx = f.right / cross, arm = (b.s1 - f.cg * b.s0) * N;
      out.back -= N * b.s0 * bx; out.right -= N * b.s0 * rx; out.pitch += arm * bx; out.yaw += arm * rx;
    }
    const slow = half * V * aRef * (b.s2 - 2 * f.cg * b.s1 + f.cg * f.cg * b.s0);
    out.pitch -= slow * f.pitch; out.yaw -= slow * f.yaw;
    // skin and edges of everything
    const like = (V * size * mu0) / 1.225, D = half * V * V * (aRef * f.cd0 + lookup(missing, like)), dn = (D * f.nose) / V;
    out.nose -= dn; out.back -= (D * f.back) / V; out.right -= (D * f.right) / V; out.pitch += (lookup(pods, like) - f.high) * dn;
    // the wing first: its downwash reaches a tailplane behind it
    let wash = 0;
    const press = (s: (typeof surfaces)[number]) => {
      const upright = s.role === 'fin', l = s.x - f.cg, side = upright ? f.right - f.yaw * l : f.back - f.pitch * l;
      const vs = Math.hypot(f.nose, side);
      if (vs < 1e-4) return;
      const angle2 = Math.atan2(-side, f.nose), Re = size * vs * s.mac;
      const c = coefficients(s, angle2 - (s.role === 'tail' ? (s.x > wing.x ? wash : 0) + (s.popUp && !f.popped ? s.tiltUp : s.tilt) : 0), Re), qS = half * vs * vs * s.S;
      if (s === wing) wash = (2 * c.cl) / (Math.PI * s.AR);
      const cn = f.nose / vs, cs = side / vs, along = qS * (-c.cl * cs - c.cd * cn), across = qS * (c.cl * cn - c.cd * cs), arm = l + (c.at - 0.25) * s.mac;
      out.nose += along;
      if (upright) { out.right += across; out.yaw -= arm * across; }
      else { out.back += across; out.pitch += -arm * across - (s.z - f.high) * along + qS * s.mac * c.cm; if (s.role === 'wing') out.wing += across; }
    };
    press(wing);
    for (const s of surfaces) if (s !== wing) press(s);
    return out;
  };

  let extraYaw = 0;
  for (const s of surfaces) if (s.role !== 'fin') extraYaw += ((at.get(s.id)?.mass ?? 0) * s.b * s.b) / 12;
  return { a, aRef, surfaces, wing, heights: up, act, extraYaw };
}

/** How far above the axis the balance point is, when each motor weighs `motor(id)` now. */
export function highOf(air: Airframe, motor: (id: string) => number | undefined): number {
  let m = 0, z = 0;
  for (const p of air.a.parts) { const w = motor(p.id) ?? p.mass; m += w; z += w * (air.heights.get(p.id) ?? 0); }
  return m > 0 ? z / m : 0;
}

// ---- the glide, before it flies ----

export type GlideState = 'good' | 'stalls' | 'dives' | 'unstable';
export interface GlideDesign {
  /** `unstable`: the balance point is behind the neutral point, so nothing holds the nose. `dives` and `stalls`: stable, but no speed at which it glides. */
  state: GlideState;
  /** Weight of what glides (without the pod, motors burned out), kg, and where it balances, from the tip of the nose, m. */
  mass: number; cg: number;
  /** The part that glides. */
  rocket: Rocket;
  /** Wing area (m²), span (m), aspect ratio, mean chord (m), and where that chord starts, from the tip of the nose (m). */
  area: number; span: number; aspect: number; chord: number; front: number;
  /** Where the balance point and the neutral point are, as a part of the mean chord behind its front, and the distance between them. */
  balance: number; neutral: number; margin: number;
  /** Tail volumes and Rawdon's spiral number, as in MIT's basic aircraft design rules. Zero where there is no such surface. */
  tailVolume: number; finVolume: number; spiral: number;
  /** The steady glide in still air near sea level: speed (m/s), angle of the wing to the air (rad), lift coefficient, metres forward for each metre down, and metres down each second. */
  speed: number; alpha: number; cl: number; ratio: number; sink: number;
  /** Lift coefficient in the glide as a part of the most the wing can make. */
  near: number;
  /** Weight on each square metre of wing, kg. */
  loading: number;
}

/** The part of the rocket that glides, with its motors burned out: its weight and balance point, along the fuselage and above the axis. */
function gliding(r: Rocket): { rocket: Rocket; air: Airframe; mass: number; cg: number; high: number; dragFn: ReturnType<typeof makeDragModel> } | null {
  const plan = planStaging(r), rocket = finalConfiguration(r, plan).rocket, a = analyze(rocket), air = airframe(rocket, a);
  if (!air) return null;
  const spent = new Map(plan.slots.map((s) => [s.mount.id, (s.count * (s.motor.totG - s.motor.propG)) / 1000]));
  let mass = 0, mom = 0;
  for (const p of a.parts) { const w = spent.get(p.id) ?? p.mass; mass += w; mom += w * p.cg; }
  return { rocket, air, mass, cg: mass > 0 ? mom / mass : 0, high: highOf(air, (id) => spent.get(id)), dragFn: makeDragModel(rocket) };
}

/** What the glider does in a steady glide, or why it does not reach one. Null for a rocket without a wing. */
export function glideOf(r: Rocket): GlideDesign | null {
  const g = gliding(r);
  if (!g || !(g.mass > 0)) return null;
  const { air, mass, cg, high } = g, w = air.wing, rho = 1.225, T = 288.15, mu = viscosity(T), weight = mass * G;
  const at = (alpha: number, V: number) => air.act({ nose: V * Math.cos(alpha), back: -V * Math.sin(alpha), right: 0, pitch: 0, yaw: 0, rho, mu, mach: V / 340.3, cg, high, popped: true, cd0: g.dragFn({ speed: V, altitude: 0, mach: V / 340.3, density: rho, temperature: T }) });
  const split = (f: Act, alpha: number) => ({ lift: f.back * Math.cos(alpha) + f.nose * Math.sin(alpha), drag: f.back * Math.sin(alpha) - f.nose * Math.cos(alpha) });
  let V = Math.sqrt((2 * weight) / (rho * w.S * 0.6)), alpha = NaN, state: GlideState = 'good';
  for (let round = 0; round < 12; round++) {
    // the angle at which nothing turns the nose, and at which a small push is turned back
    let found = NaN, prev = at(-15 * DEG, V).pitch, up = prev > 0, down = prev < 0;
    for (let d = -14.5; d <= 32; d += 0.5) {
      const now = at(d * DEG, V).pitch;
      if (now > 0) up = true; if (now < 0) down = true;
      if (prev > 0 && now <= 0) { let lo = (d - 0.5) * DEG, hi = d * DEG; for (let i = 0; i < 30; i++) { const mid = (lo + hi) / 2; if (at(mid, V).pitch > 0) lo = mid; else hi = mid; } found = (lo + hi) / 2; break; }
      prev = now;
    }
    if (!Number.isFinite(found)) { state = up && !down ? 'stalls' : 'dives'; break; }
    alpha = found;
    const { lift, drag } = split(at(alpha, V), alpha), R = Math.hypot(lift, drag), next = V * Math.sqrt(weight / Math.max(R, 1e-9));
    if (lift <= 0 || next > 60) { state = 'dives'; break; }
    if (Math.abs(next - V) < 1e-4) break;
    V = next;
  }
  const a0 = state === 'good' ? alpha : 3 * DEG, V0 = state === 'good' ? V : Math.sqrt((2 * weight) / (rho * w.S * 0.6)), h = 0.5 * DEG;
  // the margin is read where the wing works normally (a lift coefficient of about 0.4), not close to the stall, where it would say nothing
  const am = w.camber * -2 + 0.4 / (w.slope * 0.8), lo = at(am - h, V0), hi = at(am + h, V0), slope = (split(hi, am + h).lift - split(lo, am - h).lift) / (2 * h);
  const front = w.x - w.mac / 4, margin = -(hi.pitch - lo.pitch) / (2 * h) / Math.max(slope * w.mac, 1e-9), balance = (cg - front) / w.mac;
  const now = split(at(a0, V0), a0), qS = 0.5 * rho * V0 * V0 * w.S, cl = now.lift / qS;
  if (state === 'good') {
    const near = cl / w.clMax;
    if (margin <= 0) state = 'unstable'; else if (near > 0.97) state = 'stalls'; else if (now.lift / now.drag < 1.2) state = 'dives';
  } else if (margin <= 0) state = 'unstable';
  const tails = air.surfaces.filter((s) => s.role === 'tail'), fins = air.surfaces.filter((s) => s.role === 'fin');
  const finArm = fins.length ? fins.reduce((s, f) => s + f.S * (f.x - cg), 0) / fins.reduce((s, f) => s + f.S, 0) : 0;
  const use = state === 'good' || state === 'stalls' ? cl : 0.6;
  return {
    state, mass, cg, rocket: g.rocket, area: w.S, span: w.b, aspect: w.AR, chord: w.mac, front, balance, neutral: balance + margin, margin,
    tailVolume: tails.reduce((s, t) => s + (t.S * (t.x - cg)) / (w.S * w.mac), 0), finVolume: fins.reduce((s, f) => s + (f.S * (f.x - cg)) / (w.S * w.b), 0),
    spiral: finArm > 0 ? ((finArm / w.b) * (w.dihedral / DEG + sweepAsDihedral(w))) / Math.max(use, 0.1) : 0,
    speed: V0, alpha: a0, cl, ratio: now.lift / Math.max(now.drag, 1e-9), sink: (V0 * now.drag) / Math.max(Math.hypot(now.lift, now.drag), 1e-9), near: cl / w.clMax, loading: mass / w.S,
  };
}
/** Ten degrees of sweep steady the roll about as much as one degree of dihedral (Estes TR-4). */
const sweepAsDihedral = (w: Surface) => Math.max(Math.atan(w.tanMid) / DEG, 0) / 10;

/** Bending strength along the grain (or along the layers), Pa: typical book values for each material; unlisted ones are not checked. */
const BENDS: Record<string, number> = { balsa: 21e6, basswood: 60e6, 'birch-ply': 50e6, fiberglass: 300e6, carbon: 600e6, pla: 60e6, abs: 60e6, polystyrene: 50e6, aluminum: 270e6 };
/** The lift (N) at which a solid wing would break at its root. Null when its material has no value here. Balsa varies by a factor of two or more from sheet to sheet. */
export function wingBreaks(r: Rocket): number | null {
  const g = glideParts(r).find((x) => x.f.glide === 'wing');
  const most = g && BENDS[g.f.material];
  if (!g || !most) return null;
  const s = surfaceOf(g.f, 0), f = g.f;
  // half the lift acts at about 0.44 of the half span; a solid streamlined section keeps about half of a rectangle's strength
  const section = (f.crossSection === 'airfoil' ? 0.08 : f.crossSection === 'square' ? 1 / 6 : 0.14) * f.rootChord * f.thickness ** 2;
  const strong = most * (f.material === 'balsa' ? Math.min(Math.max(densityOf(f) / 160, 0.4), 1.5) : 1);
  return (2 * strong * section) / (0.44 * (s.b / 2));
}

// ---- trimming ----

/** The balance that suits most free-flying gliders: this part of the mean chord between the balance point and the neutral point. */
export const GOOD_MARGIN = 0.08;
export const TRIM_WEIGHT = 'Trim weight';

/** The angle to hold a pop-up tailplane at on the way up, so that the glider neither climbs toward its back nor its belly: no lift and no turning moment at once, degrees. */
function straightUp(r: Rocket, tail: FinSet): number {
  const had = tail.tiltUp, a = analyze(r), V = 40, rho = 1.225, mu = viscosity(288.15);
  const turns = (deg: number) => {
    tail.tiltUp = deg;
    const air = airframe(r, a);
    if (!air) return 0;
    const at = (alpha: number) => air.act({ nose: V * Math.cos(alpha), back: -V * Math.sin(alpha), right: 0, pitch: 0, yaw: 0, rho, mu, mach: V / 340.3, cg: a.cg, high: 0, popped: false, cd0: 0 });
    let lo = -0.2, hi = 0.2;
    for (let i = 0; i < 24; i++) { const mid = (lo + hi) / 2; if (at(mid).back < 0) lo = mid; else hi = mid; }
    return at((lo + hi) / 2).pitch;
  };
  let lo = -8, hi = 8;
  for (let i = 0; i < 16; i++) { const mid = (lo + hi) / 2; if (turns(mid) < 0) lo = mid; else hi = mid; }
  if (had === undefined) delete tail.tiltUp; else tail.tiltUp = had;
  return Math.round(((lo + hi) / 2) * 4) / 4;
}

/** The front of the part that glides: its nose cone, or its first tube. */
function noseOf(r: Rocket): NoseCone | BodyTube | null {
  const wing = wingOf(r);
  for (const st of r.stages) if (st.components.some((p) => p.children.some((c) => c.id === wing?.id))) return st.components.find((p): p is NoseCone | BodyTube => p.type === 'nose' || p.type === 'tube') ?? null;
  return null;
}

/**
 * Trim a glider the way a flyer does by hand: weight in the nose (or, when there is none left to take out, the wing further forward) until it balances
 * well, then the tailplane until it comes down as slowly as it can without being close to a stall. Changes the design; false when that cannot be done.
 */
export function trimGlider(r: Rocket, margin = GOOD_MARGIN): boolean {
  const wing = wingOf(r), host = noseOf(r);
  if (!wing || !host) return false;
  const tail = glideParts(r).find((g) => g.f.glide === 'tail')?.f;
  let ball = host.children.find((c): c is MassObject => c.type === 'mass' && c.name === TRIM_WEIGHT);
  const read = () => glideOf(r)?.margin ?? NaN;
  if (!ball) {
    ball = makeComponent('mass') as MassObject;
    const wide = host.type === 'nose' ? host.baseDiameter : host.outerDiameter;
    Object.assign(ball, { name: TRIM_WEIGHT, kind: 'ballast', mass: 0, length: Math.min(0.01, host.length * 0.4), diameter: wide * 0.8, anchor: host.type === 'nose' ? 'bottom' : 'top', offset: 0 });
    host.children.push(ball);
  }
  const solve = (set: (v: number) => void, lo: number, hi: number, rising: boolean) => { for (let i = 0; i < 36; i++) { const mid = (lo + hi) / 2; set(mid); if ((read() < margin) === rising) lo = mid; else hi = mid; } set((lo + hi) / 2); };
  const settle = () => {
    ball!.mass = 0;
    if (read() < margin) solve((v) => { ball!.mass = v; }, 0, 0.3, true);
    else if (read() > margin + 0.03) {
      // too heavy in front even without any weight: the wing goes forward to meet the balance point
      const from = wing.offset, way = wing.anchor === 'top' ? -1 : 1, home = glideParts(r).find((g) => g.f === wing)!.host;
      solve((v) => { wing.offset = from + way * v; }, 0, Math.max(wing.anchor === 'top' ? from : home.length - wing.rootChord - from, 0), false);
    }
  };
  settle();
  if (tail) {
    let best = tail.tilt ?? 0, sink = Infinity;
    for (let d = -2; d <= 8.01; d += 0.25) { tail.tilt = d; const g = glideOf(r); if (g && g.state === 'good' && g.near <= 0.8 && g.sink < sink) { sink = g.sink; best = d; } }
    tail.tilt = best;
    if (!Number.isFinite(sink)) { if (ball.mass < 5e-5) host.children = host.children.filter((c) => c !== ball) as typeof host.children; return false; }
  }
  if (tail?.popUp) tail.tiltUp = straightUp(r, tail);
  if (ball.mass < 5e-5) host.children = host.children.filter((c) => c !== ball) as typeof host.children;
  else ball.mass = Math.round(ball.mass * 1e5) / 1e5;
  return glideOf(r)?.state === 'good';
}
