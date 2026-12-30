import type { Analysis } from './analysis';
import { finOutline, finSpan, finTrapezoid, parentRadius } from './geometry';
import type { Component, FinSet, Parent, Rocket } from './model';
import { clusterSpots } from './plume';

/**
 * Spin about the long axis. Fins set at an angle (cant) push the rocket round, and the same fins resist it, because a spinning fin meets
 * the air at an angle that grows with its distance from the axis. Both follow OpenRocket's technical documentation (Niskanen, chapter 3.2.3),
 * checked against OpenRocket 24.12 in tests/openrocket-roll.test.ts.
 */

const STALL = (20 * Math.PI) / 180, SPIN_STALL = (15 * Math.PI) / 180, STRIPS = 48;
const SUBSONIC = 0.9, SUPERSONIC = 1.5;

interface SpinFins {
  count: number; // fins in the whole rocket that are like this one
  /** Radians. A fin set at more than its stall angle pushes no harder than one at that angle; without this limit the spin would run away. */
  cant: number;
  /** Body radius where they sit, and the distance from the body to the middle of the fin's area, m. */
  r: number; mid: number;
  span: number; area: number; diagonal: number; // m, m², and the length of the line that joins the middles of the root and the tip
  carry: number; // how much more lift the body beside the fin adds
  chords: number[]; // chord of each strip from the root out
  sum: number; // ∫ chord × (distance from the axis)² over the span, m⁴
  /** Only on strap-on sets: how far their axis is from the rocket's, and their whole lift slope × area, m². */
  offset: number; lift: number;
}

export interface RollModel {
  /** Some fin is set at an angle, so the rocket spins as it climbs. */
  readonly spins: boolean;
  /** Moment of inertia about the long axis of everything but the motors, kg m². */
  readonly dry: number;
  /** The same for one kilogram of a motor mount's motors (all of the copies). */
  motor(mountId: string): number;
  /** The turning moment from the cant, N m. */
  drive(rho: number, V: number, mach: number, alpha: number): number;
  /** The moment that resists a spin of `p` rad/s, N m. It always has the sign of `p`. */
  damping(p: number, rho: number, V: number, mach: number): number;
  /** The spin and the angle turned after `dt` seconds, with `inertia` the whole rocket's. Exact while the air stays the same, so it never blows up however light the rocket is. */
  step(p: number, dt: number, inertia: number, rho: number, V: number, mach: number, alpha: number): { p: number; angle: number };
}

/** Chord of a fin at each of the strips from the root (at the inner edge of the strip) to the tip. */
function chordsOf(f: FinSet, span: number): number[] {
  const poly = finOutline(f), out: number[] = [];
  for (let i = 0; i < STRIPS; i++) {
    const y = ((i + 0.5) * span) / STRIPS;
    let lo = Infinity, hi = -Infinity;
    for (let k = 0; k < poly.length; k++) {
      const [x1, y1] = poly[k]!, [x2, y2] = poly[(k + 1) % poly.length]!;
      if ((y1 <= y) === (y2 <= y)) continue;
      const x = x1 + ((y - y1) / (y2 - y1)) * (x2 - x1);
      lo = Math.min(lo, x); hi = Math.max(hi, x);
    }
    out.push(hi > lo ? hi - lo : 0);
  }
  return out;
}

/** Radius of gyration squared about its own axis: the moment of inertia of one kilogram of the part, m². */
function gyration(c: Component, host: Parent | null, at: number): number {
  const ring = (d: number, t: number) => { const ro = d / 2, ri = Math.max(ro - t, 0); return (ro * ro + ri * ri) / 2; };
  switch (c.type) {
    case 'tube': return ring(c.outerDiameter, c.filled ? c.outerDiameter : c.thickness);
    case 'nose': case 'transition': {
      const N = 64;
      let vol = 0, mom = 0;
      for (let i = 0; i < N; i++) {
        const a = parentRadius(c, (i * c.length) / N), b = parentRadius(c, ((i + 1) * c.length) / N), ro = (a + b) / 2;
        const ri = c.filled ? 0 : Math.max(ro - (c.thickness * Math.hypot(c.length / N, b - a)) / (c.length / N), 0);
        vol += ro ** 2 - ri ** 2; mom += (ro ** 4 - ri ** 4) / 2;
      }
      return vol > 0 ? mom / vol : 0;
    }
    case 'fins': {
      const span = finSpan(c), R = host ? parentRadius(host, at) : 0, chords = chordsOf(c, span);
      let a = 0, m = 0;
      chords.forEach((w, i) => { const y = R + ((i + 0.5) * span) / STRIPS; a += w; m += w * y * y; });
      return a > 0 ? m / a : R * R;
    }
    case 'tubefins': { const R = (host ? parentRadius(host, at) : 0) + c.outerDiameter / 2; return R * R + ring(c.outerDiameter, c.thickness); }
    case 'lug': case 'railbutton': { const R = (host ? parentRadius(host, at) : 0) + c.outerDiameter / 2; return R * R; }
    case 'ring': return (c.outerDiameter ** 2 + c.innerDiameter ** 2) / 8;
    case 'innertube': return ring(c.outerDiameter, c.thickness);
    case 'mass': return c.diameter ** 2 / 8;
    case 'parachute': return host ? (parentRadius(host, at) * 0.8) ** 2 / 2 : 0;
    case 'motor': { const spots = clusterSpots(Math.max(1, Math.round(c.cluster ?? 1)), c.motorDiameter); return c.motorDiameter ** 2 / 8 + spots.reduce((s, [x, y]) => s + x * x + y * y, 0) / spots.length; }
    case 'strapon': return 0; // its parts are counted one by one
  }
}

export function makeRoll(r: Rocket, a: Analysis): RollModel {
  const dRef = a.refDiameter, aRef = Math.PI * (dRef / 2) ** 2;
  const mass = new Map(a.parts.map((p) => [p.id, p])), motors = new Map<string, number>(), fins: SpinFins[] = [];
  let dry = 0;
  const visit = (parents: Parent[], copies: number, offset: number) => {
    for (const p of parents) {
      const top = a.layout[p.id]?.x ?? 0;
      for (const c of [p, ...p.children] as Component[]) {
        if (c.type === 'strapon') { visit(c.components, Math.max(1, Math.round(c.count)), c.radialOffset); continue; }
        const part = mass.get(c.id);
        if (!part) continue;
        const own = c === p, at = own ? 0 : Math.min(Math.max(part.x + part.length / 2 - top, 0), p.length);
        const k = gyration(c, own ? null : p, at) + offset * offset;
        if (c.type === 'motor') motors.set(c.id, k); else dry += part.mass * k;
        if (c.type !== 'fins') continue;
        const span = finSpan(c), R = parentRadius(p, at), t = finTrapezoid(c), chords = chordsOf(c, span), dy = span / STRIPS;
        const area = chords.reduce((s, w) => s + w, 0) * dy;
        if (!(span > 0) || !(area > 0)) continue;
        fins.push({
          count: c.count * copies, cant: Math.max(-SPIN_STALL, Math.min(SPIN_STALL, ((c.cant ?? 0) * Math.PI) / 180)), r: R, span, area, chords, offset, lift: part.cnAlpha * aRef,
          mid: (chords.reduce((s, w, i) => s + w * (i + 0.5) * dy, 0) * dy) / area, diagonal: Math.hypot(t.span, t.sweep + (t.tipChord - t.rootChord) / 2),
          carry: 1 + R / (span + R), sum: chords.reduce((s, w, i) => s + w * (R + (i + 0.5) * dy) ** 2, 0) * dy,
        });
      }
    }
  };
  for (const st of r.stages) visit(st.components, 1, 0);

  /** Below Mach 0.9 and above 1.5 each has its own formula; in between, the two are blended, as OpenRocket does. */
  const blend = (mach: number, f: (m: number) => number): number => {
    if (mach <= SUBSONIC || mach >= SUPERSONIC) return f(mach);
    const k = (mach - SUBSONIC) / (SUPERSONIC - SUBSONIC);
    return f(SUBSONIC - 0.01) * (1 - k) + f(SUPERSONIC + 0.01) * k;
  };
  /** Lift slope × area of one fin, m². */
  const slope = (f: SpinFins, mach: number) => blend(mach, (m) => (m < 1 ? (2 * Math.PI * f.span ** 2) / (1 + Math.sqrt(1 + (1 - m * m) * ((f.span * f.diagonal) / f.area) ** 2)) : (2 * f.area) / Math.sqrt(m * m - 1)));
  const drive = (rho: number, V: number, mach: number, alpha: number) => {
    const q = 0.5 * rho * V * V, stall = alpha > STALL ? Math.max(1 - (alpha - STALL) / (STALL / 2), 0) : 1;
    let m = 0;
    for (const f of fins) if (f.cant) m += f.count * (f.mid + f.r) * slope(f, mach) * f.carry * f.cant;
    return q * m * stall;
  };
  const damping = (p: number, rho: number, V: number, mach: number) => {
    const w = Math.abs(p), v = Math.max(V, 0.1);
    let m = 0;
    for (const f of fins) {
      // near the top of the climb the tips of a rocket that still spins fast meet the air at more than their stall angle: each strip then pushes no harder than that
      const stalls = (w * (f.r + f.span)) / v > SPIN_STALL;
      const sum = stalls ? f.chords.reduce((s, c, i) => { const y = f.r + ((i + 0.5) * f.span) / STRIPS; return s + c * y * Math.min((w * y) / v, SPIN_STALL); }, 0) * (f.span / STRIPS) : (f.sum * w) / v;
      m += f.count * sum * blend(mach, (x) => (x < 1 ? (2 * Math.PI) / Math.sqrt(1 - x * x) : 2 / Math.sqrt(x * x - 1)));
      if (f.offset) m += f.lift * f.offset * Math.min((w * f.offset) / v, STALL); // a set beside the body is swept sideways through the air as the rocket turns
    }
    return Math.sign(p) * 0.5 * rho * v * v * m;
  };
  return {
    spins: fins.some((f) => f.cant !== 0), dry, motor: (id) => motors.get(id) ?? 0, drive, damping,
    step(p, dt, inertia, rho, V, mach, alpha) {
      const push = drive(rho, V, mach, alpha), at = Math.abs(p) > 0.1 ? p : 0.1 * (Math.sign(push) || 1);
      const rate = damping(at, rho, V, mach) / at / inertia; // 1/s: how fast the spin settles
      if (rate * dt < 1e-9) return { p: p + (push / inertia) * dt, angle: p * dt + ((push / inertia) * dt * dt) / 2 };
      const steady = push / inertia / rate, left = Math.exp(-rate * dt);
      return { p: steady + (p - steady) * left, angle: steady * dt + ((p - steady) * (1 - left)) / rate };
    },
  };
}
