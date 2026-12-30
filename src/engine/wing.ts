import { finTrapezoid } from './geometry';
import type { FinSet } from './model';

/**
 * Lift and drag of one flying surface of a glider: its wing, its tailplane or its upright fin. See docs/GLIDING.md.
 *
 * Boost gliders fly at chord Reynolds numbers of about 15,000 to 60,000, far below any full-size aircraft. There a wing makes less lift for each
 * degree, and far more drag for its lift, than the textbook formulas say. The two numbers that carry that (`slopeFactor` and `suction`) are set from
 * flights of a small balsa glider that were measured with cameras (Uhlig and Selig, AIAA 2011-3659, Reynolds number 14,100).
 */

export type GlideRole = 'wing' | 'tail' | 'fin';
/** Is this fin set a wing, tailplane or upright fin of a glider? */
export const isGlide = (f: { type: string; glide?: GlideRole }): boolean => f.type === 'fins' && f.glide !== undefined;

export interface Surface {
  id: string; role: GlideRole;
  /** Area seen square on (m²), tip to tip width (m) and the ratio width² / area. */
  S: number; b: number; AR: number;
  /** Mean aerodynamic chord, and how far behind the front of the root its quarter point is, m. */
  mac: number; quarter: number;
  /** Tilt of the line through the middle of the chords, as a tangent. */
  tanMid: number;
  /** Lift slope in air that does not stick (1/rad), before the correction for small size. */
  slope: number;
  /** Height of the arch of the section, as a part of the chord. */
  camber: number;
  /** Radians the tips are higher than the root, and radians the front edge points down (a tailplane's "up elevator"). */
  dihedral: number; tilt: number;
  /** The tilt only appears once the glide starts; until then it has this one. */
  popUp: boolean; tiltUp: number;
  clMax: number; clMin: number;
  /** How much the leading-edge suction grows with size: a rounded, streamlined section keeps more of it than a flat sheet. */
  grows: number;
  thickness: number;
}

const DEG = Math.PI / 180;
const clamp = (v: number, a: number, b: number) => Math.min(Math.max(v, a), b);

/** Lift slope of a wing of finite width with swept chords (Helmbold's formula with DATCOM's sweep term), 1/rad. */
export const finiteSlope = (AR: number, tanMid: number): number => (2 * Math.PI * AR) / (2 + Math.sqrt(4 + AR * AR * (1 + tanMid * tanMid)));

/** The share of that slope a real wing keeps at a chord Reynolds number: measured 0.72 to 0.74 at 15,000 and about 0.8 at 22,000, close to 1 above 100,000. */
export const slopeFactor = (Re: number): number => clamp(0.73 + 0.3 * Math.log10(Math.max(Re, 1000) / 15000), 0.6, 0.97);

/** The share of the leading-edge suction that is kept. With all of it the lift costs only the induced drag; with none the lift leans back as far as the wing does. */
export const suction = (Re: number, grows: number): number => clamp(0.44 + grows * Math.log10(Math.max(Re, 1000) / 15000), 0.35, 0.9);

/** The least drag of a thin section at a chord Reynolds number (both faces, against the area of one). Below about 100,000 it is far above plain skin friction. */
export const leastDrag = (Re: number): number => 0.022 * Math.pow(Math.max(Re, 1000) / 25000, -0.4);
/** Drag of joints, hooks and rough edges in the glide, on the wing's area: what the two measured gliders had beyond their skin and edges. */
export const JOINTS = 0.01;
/** How much of the textbook gain of an arched section is counted on: a cautious figure, not a measured one. */
const ARCH = 0.6;

/** The size and shape of a wing, tailplane or fin that stands on a body of radius `R`. */
export function surfaceOf(f: FinSet, R: number): Surface {
  const t = finTrapezoid(f), role = f.glide ?? 'fin', cr = t.rootChord, ct = t.tipChord, s = Math.max(t.span, 1e-4);
  const dihedral = role === 'fin' ? 0 : (f.dihedral ?? 0) * DEG, flat = Math.cos(dihedral);
  const mac = (2 / 3) * (cr + ct - (cr * ct) / Math.max(cr + ct, 1e-9)), yMac = (s * (cr + 2 * ct)) / (3 * Math.max(cr + ct, 1e-9));
  const panel = (s * (cr + ct)) / 2;
  // a pair of panels carries lift across the body between them; a single fin on a body acts as if it were half as tall again (the body and the tailplane close its foot)
  const pair = role !== 'fin';
  const S = pair ? 2 * panel * flat + 2 * R * cr : panel * Math.max(1, Math.round(f.count));
  const b = pair ? 2 * (s * flat + R) : s;
  const AR = pair ? (b * b) / S : (1.5 * s * s) / panel;
  const tanMid = (t.sweep + ct / 2 - cr / 2) / s;
  const camber = role === 'wing' ? clamp((f.camber ?? 0) / 100, -0.08, 0.12) : 0;
  const top = 0.8 + 8 * Math.abs(camber);
  return {
    id: f.id, role, S, b, AR, mac, quarter: (t.sweep * yMac) / s + mac / 4, tanMid, slope: finiteSlope(AR, tanMid) * flat, camber,
    dihedral, tilt: role === 'tail' ? (f.tilt ?? 0) * DEG : 0, popUp: role === 'tail' && !!f.popUp, tiltUp: (f.tiltUp ?? 0) * DEG,
    clMax: camber >= 0 ? Math.min(top, 1.3) : 0.65, clMin: camber >= 0 ? 0.65 : Math.min(top, 1.3),
    grows: f.crossSection === 'airfoil' ? 0.3 : f.crossSection === 'square' ? 0.1 : 0.2, thickness: f.thickness,
  };
}

/** The angle at which a section makes no lift: an arched one still lifts when it lies flat (thin aerofoil theory for a circular arc). */
export const zeroLift = (s: Surface): number => -2 * s.camber;

export interface Coefficients { cl: number; /** drag that comes with the lift, not the drag of the skin */ cd: number; /** where the force acts, as a part of the mean chord from its front */ at: number; /** nose-up moment that does not depend on the lift */ cm: number }

/**
 * Lift, the drag that comes with it, and where they act, at any angle to the air from straight on to backwards. Up to the stall the lift grows in
 * a straight line; there it levels off without a sudden drop, as the measured flights of small flat wings do; and past about 30 degrees the wing is
 * a flat plate standing in the wind.
 */
export function coefficients(s: Surface, alpha: number, Re: number): Coefficients {
  const k = slopeFactor(Re), a = s.slope * k, off = alpha - zeroLift(s), x = a * off, m = x >= 0 ? s.clMax : s.clMin;
  const kept = Math.pow(1 + Math.pow(Math.abs(x) / m, 6), -1 / 6), cl1 = x * kept;
  // Drag of lift: the induced part, plus the leading-edge suction that is lost. That suction comes only from the lift the arch of the section does not
  // make by itself, which is why arched wings do better at this size. With no arch and no suction this is lift times the tangent of the angle.
  const induced = cl1 / (Math.PI * s.AR), meets = alpha - induced, own = ARCH * 2 * s.camber * (a / Math.max(1 - a / (Math.PI * s.AR), 0.2)) * kept;
  const hold = suction(Re, s.grows) * kept;
  const cd1 = cl1 * induced + (1 - hold) * Math.abs(cl1 - own) * Math.tan(Math.min(Math.abs(meets), 1.2));
  const sa = Math.sin(alpha), cn = (1.2 * sa) / (0.56 + 0.44 * Math.abs(sa));
  const w = (() => { const v = clamp((Math.abs(alpha) - 0.32) / 0.3, 0, 1); return v * v * (3 - 2 * v); })();
  return {
    cl: cl1 * (1 - w) + cn * Math.cos(alpha) * w, cd: cd1 * (1 - w) + cn * sa * w,
    at: 0.25 + w * (0.15 + (0.1 * Math.abs(alpha)) / (Math.PI / 2)), cm: -Math.PI * s.camber * k * (1 - w),
  };
}

/** Share of the tailplane's change of angle that the wing's downwash takes away, for a lift slope `a` of the wing (twice the induced angle, far behind it). */
export const downwashSlope = (a: number, AR: number): number => Math.min((2 * a) / (Math.PI * AR), 0.9);
