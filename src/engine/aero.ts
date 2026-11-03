import type { Analysis } from './analysis';

/** Galejs's body-lift constant, and the angle past which fin lift stops growing (20 degrees), both as in OpenRocket. */
export const BODY_LIFT_K = 1.1;
export const FIN_STALL = (20 * Math.PI) / 180;

export interface AeroAt {
  /** Lift slope (lift per radian) and where the lift acts, as the flight dynamics feel them (fins stalled). */
  cn: number; cp: number;
  /** The centre of pressure OpenRocket reports at this angle: it weighs the fins as if they had not stalled. */
  cpReported: number;
  s0: number; s1: number; s2: number;
}

/**
 * The lift a rocket makes at an angle of attack, the way OpenRocket works it out: the Barrowman lift of each part, plus the lift of every
 * body part from its side area (Galejs), and fin lift that stops growing past the stall angle. Each part counts with a weight, and the centre
 * of pressure is the weighted mean of where they act. At small angles this is exactly the plain Barrowman lift slope and centre of pressure.
 * `s0`, `s1`, `s2` are the sums of the weights, of weight × position and of weight × position², for the damping of the pitching motion.
 */
export function makeAero(a: Analysis): (alpha: number, mach: number) => AeroAt {
  const aRef = Math.PI * (a.refDiameter / 2) ** 2;
  const bodies = a.parts.filter((p) => p.plan).map((p) => ({ lin: p.cnAlpha, cpLin: p.cp, ratio: (BODY_LIFT_K * p.plan!.area) / aRef, center: p.plan!.center }));
  const fins = a.parts.filter((p) => !p.plan && p.type === 'fins' && p.cnAlpha !== 0).map((p) => ({ cn: p.cnAlpha, cp: p.cp }));
  const other = a.parts.filter((p) => !p.plan && p.type !== 'fins' && p.cnAlpha !== 0).map((p) => ({ cn: p.cnAlpha, cp: p.cp }));
  return (alpha, mach) => {
    const sa = Math.sin(alpha), sinc = alpha > 1e-6 ? sa / alpha : 1;
    const mul = mach < 0.05 && alpha > Math.PI / 4 ? (mach / 0.05) ** 2 : 1;
    let s0 = 0, s1 = 0, s2 = 0, extra = 0, extraMoment = 0;
    const add = (w: number, x: number) => { s0 += w; s1 += w * x; s2 += w * x * x; };
    for (const b of bodies) { add(b.lin * sinc, b.cpLin); add(mul * b.ratio * sa * sinc, b.center); }
    const stall = alpha > FIN_STALL ? FIN_STALL / alpha : 1;
    for (const f of fins) { add(f.cn * stall, f.cp); extra += f.cn * (1 - stall); extraMoment += f.cn * (1 - stall) * f.cp; }
    for (const f of other) add(f.cn, f.cp);
    return { cn: s0, cp: s0 > 1e-9 ? s1 / s0 : a.cp, cpReported: s0 + extra > 1e-9 ? (s1 + extraMoment) / (s0 + extra) : a.cp, s0, s1, s2 };
  };
}
