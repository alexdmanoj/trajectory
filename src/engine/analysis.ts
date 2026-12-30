import { altimeterOf, autoShoulderMm } from './altimeter';
import { DEFAULT_THRESHOLDS, type Thresholds } from './thresholds';
import { finOutline, finTrapezoid, noseRadius, parentRadius, polygonProps } from './geometry';
import { densityOf, recoveryMass, type Component, type Parent, type Rocket, type Shoulder } from './model';
import { downwashSlope, isGlide, slopeFactor, surfaceOf, type Surface } from './wing';

/** One component placed on the rocket. x is measured from the nose tip, in metres. */
export interface PlacedPart {
  id: string; name: string; type: Component['type'];
  x: number; length: number; mass: number; cg: number; // cg absolute
  cnAlpha: number; cp: number; // cp absolute (only meaningful if cnAlpha ≠ 0)
  parentId: string | null;
  /** How many identical copies this part stands for (strap-on boosters and pods): mass and lift already include all of them. */
  count?: number;
  /** Bodies only: the area seen from the side and where along the rocket its middle is, for the lift the body makes at an angle (Galejs, as in OpenRocket). */
  plan?: { area: number; center: number };
}

export interface Analysis {
  parts: PlacedPart[];
  length: number;
  refDiameter: number;
  mass: number;
  cg: number;
  cp: number;
  cnAlpha: number;
  /** Stability margin in calibers (body diameters). Positive = stable. */
  margin: number;
  /** Positions of each top-level parent (for drawing). For parts of a strap-on set, the position is measured from the nose tip of the main rocket too. */
  layout: Record<string, { x: number; length: number }>;
  /**
   * Only for a rocket with a wing (see glider.ts). It is steadied by different parts when it tips up or down (wing and tailplane) and when it swings
   * left or right (the upright fin): where the lift acts for each. `cp`, `cnAlpha` and `margin` are those of the less stable one.
   */
  glider?: { pitchCp: number; yawCp: number };
}

const STEPS = 200;
/** Chord Reynolds number of a glider's wing on the way up, for its lift slope there. */
const BOOST_RE = 2e5;
/** Fins in the same set shield each other a little from five up (OpenRocket's figures; more than eight is taken as 75%). */
const finInterference = (count: number): number => (count <= 4 ? 1 : count === 5 ? 0.948 : count === 6 ? 0.913 : count === 7 ? 0.854 : count === 8 ? 0.81 : 0.75);
/** Share of a flat plate's volume that a fin edge profile keeps (OpenRocket's figures). */
const FIN_VOLUME = { square: 1, rounded: 0.99, airfoil: 0.85 } as const;

/**
 * Mass and centre of gravity (from the top) of a hollow body of revolution, the way OpenRocket works it out: 128 slices, each a cone frustum
 * with the wall `thickness` measured across the slice, so a steep wall (near the tip of a nose cone) is thinner in radius than a flat one.
 * The base of a nose cone is open (its shoulder, if any, is a separate part).
 */
function shellProps(p: Parent, density: number): { mass: number; cg: number } {
  const t = p.type !== 'tube' && p.filled ? 1 : p.thickness, N = 128, l = p.length / N;
  const frustum = (a: number, b: number) => (Math.PI / 3) * l * (a * a + a * b + b * b);
  /** Distance from the a-end of a frustum to its centre. */
  const centre = (a: number, b: number) => { const d = a * a + a * b + b * b; return d > 0 ? (l * (a * a + 2 * a * b + 3 * b * b)) / (4 * d) : l / 2; };
  let vol = 0, mom = 0;
  for (let i = 0; i < N; i++) {
    const a = parentRadius(p, i * l), b = parentRadius(p, (i + 1) * l);
    const h = t * Math.hypot(l, b - a) / l;
    const ai = Math.max(a - h, 0), bi = Math.max(b - h, 0);
    const vo = frustum(a, b), vi = frustum(ai, bi);
    const dv = vo - vi;
    if (dv <= 0) continue;
    vol += dv;
    mom += vo * (i * l + centre(a, b)) - vi * (i * l + centre(ai, bi));
  }
  return { mass: vol * density, cg: vol > 1e-12 ? mom / vol : p.length / 2 };
}

/** Side-on (planform) area of a body of revolution, and the distance of its middle from the top. */
function planform(p: Parent): { area: number; center: number } {
  const N = 128, l = p.length / N;
  let area = 0, mom = 0;
  for (let i = 0; i < N; i++) { const x = (i + 0.5) * l, da = 2 * parentRadius(p, x) * l; area += da; mom += da * x; }
  return { area, center: area > 0 ? mom / area : p.length / 2 };
}

function noseCp(p: Extract<Parent, { type: 'nose' }>): number {
  // x_cp = L − V/A_base (Barrowman, generalised to any profile)
  const dx = p.length / STEPS;
  let vol = 0;
  for (let i = 0; i < STEPS; i++) { const r = noseRadius(p, (i + 0.5) * dx); vol += Math.PI * r * r * dx; }
  const aBase = Math.PI * (p.baseDiameter / 2) ** 2;
  return p.length - vol / aBase;
}

function childLength(c: Component): number {
  switch (c.type) {
    case 'fins': return c.rootChord;
    case 'lug': return c.length;
    case 'railbutton': return c.outerDiameter;
    case 'tubefins': return c.length;
    case 'ring': return c.length;
    case 'innertube': return c.length;
    case 'mass': return c.length;
    case 'parachute': return c.packedLength;
    case 'motor': return c.motorLength;
    default: return 0;
  }
}

export function refDiameterOf(r: Rocket): number {
  let d = 0;
  for (const s of r.stages) for (const p of s.components) {
    if (p.type === 'nose') d = Math.max(d, p.baseDiameter);
    else if (p.type === 'tube') d = Math.max(d, p.outerDiameter);
    else d = Math.max(d, p.foreDiameter, p.aftDiameter);
  }
  // a glider's fuselage is a thin stick: its width says little, so it is measured by its engine pod
  if (r.stages.some((s) => s.components.some((p) => p.children.some(isGlide)))) {
    for (const s of r.stages) for (const p of s.components) for (const c of p.children) if (c.type === 'strapon') {
      for (const q of c.components) d = Math.max(d, q.type === 'nose' ? q.baseDiameter : q.type === 'tube' ? q.outerDiameter : Math.max(q.foreDiameter, q.aftDiameter));
    }
  }
  return d || 0.025;
}

/**
 * Mass, balance and lift of a rocket. `refOverride` is for the parts of a strap-on set: their lift is measured against the width of the main
 * rocket, as OpenRocket does, not against their own.
 */
export function analyze(r: Rocket, refOverride?: number): Analysis {
  const parts: PlacedPart[] = [];
  const layout: Analysis['layout'] = {};
  const dRef = refOverride ?? refDiameterOf(r);
  let cursor = 0;
  /** Flying surfaces of a glider, and the entry of each in `parts`. */
  const surfaces: Array<{ s: Surface; part: PlacedPart }> = [];

  for (const stage of r.stages) {
    for (const p of stage.components) {
      const x0 = cursor;
      layout[p.id] = { x: x0, length: p.length };
      const rho = densityOf(p);
      let mass: number, cgLocal: number, cn = 0, cpLocal = 0;

      if (p.type === 'tube') {
        const ro = p.outerDiameter / 2, ri = p.filled ? 0 : Math.max(ro - p.thickness, 0);
        mass = rho * Math.PI * (ro * ro - ri * ri) * p.length; cgLocal = p.length / 2;
      } else {
        ({ mass, cg: cgLocal } = shellProps(p, rho));
        if (p.type === 'nose') {
          cn = 2 * (p.baseDiameter / dRef) ** 2; cpLocal = noseCp(p);
        } else {
          const df = p.foreDiameter, dr = p.aftDiameter;
          cn = 2 * ((dr / dRef) ** 2 - (df / dRef) ** 2);
          // where the lift acts: (length x rear area - volume) / (rear area - front area), for any profile
          const a0 = Math.PI * (df / 2) ** 2, a1 = Math.PI * (dr / 2) ** 2;
          let vol = 0;
          for (let i = 0; i < STEPS; i++) { const rr = parentRadius(p, ((i + 0.5) * p.length) / STEPS); vol += (Math.PI * rr * rr * p.length) / STEPS; }
          cpLocal = Math.abs(a1 - a0) > 1e-12 ? (p.length * a1 - vol) / (a1 - a0) : p.length / 2;
          if (Math.abs(dr - df) < 1e-9) cn = 0;
        }
      }
      // shoulders: short tubes (with an optional cap) that slide into the neighbouring part; the front one reaches forward, the rear one backward
      if (p.type !== 'tube') {
        const add = (sh: Shoulder | undefined, front: boolean) => {
          if (!sh || sh.length <= 0 || sh.diameter <= 0) return;
          const ro = sh.diameter / 2, ri = Math.max(ro - sh.thickness, 0);
          let v = Math.PI * (ro * ro - ri * ri) * sh.length, at = front ? -sh.length / 2 : p.length + sh.length / 2;
          if (v + (sh.capped ? 1 : 0) <= 0 && sh.thickness <= 0) return; // a wall of no thickness has no weight
          if (sh.capped && Math.min(sh.thickness, sh.length) > 0) { const cv = Math.PI * ri * ri * Math.min(sh.thickness, sh.length); at = (v * at + cv * (front ? -sh.length + sh.thickness / 2 : p.length + sh.length - sh.thickness / 2)) / (v + cv); v += cv; }
          const m = v * rho;
          if (!(m > 0)) return;
          cgLocal = (mass * cgLocal + m * at) / (mass + m); mass += m;
        };
        add(p.type === 'transition' ? p.foreShoulder : undefined, true);
        add(p.aftShoulder, false);
        // an altimeter in the nose cone's holder: its weight sits in the base of the cone and the shoulder
        const alt = p.type === 'nose' ? altimeterOf(p) : null;
        if (alt && p.type === 'nose') {
          const sh = p.aftShoulder ? p.aftShoulder.length : autoShoulderMm(p.baseDiameter * 1000) / 1000;
          const at = p.length + sh - 0.0035 - alt.length / 2;
          cgLocal = (mass * cgLocal + alt.mass * at) / (mass + alt.mass); mass += alt.mass;
        }
      }
      if (p.massOverride !== undefined) mass = p.massOverride;
      if (p.cgOverride !== undefined) cgLocal = p.cgOverride;
      const pf = planform(p);
      parts.push({ id: p.id, name: p.name, type: p.type, x: x0, length: p.length, mass, cg: x0 + cgLocal, cnAlpha: cn, cp: x0 + cpLocal, parentId: null, plan: { area: pf.area, center: x0 + pf.center } });

      for (const c of p.children) {
        if (c.type === 'strapon') {
          // Each strap-on set is analysed as a small rocket of its own and then placed on the body, n copies of it: the masses add, and each
          // copy's lift acts at its own height (the sideways offset does not change the lift slope or where it acts along the body).
          const sub = analyze({ id: c.id, name: c.name, stages: [{ id: c.id, name: c.name, components: c.components }] }, dRef);
          const n = Math.max(1, Math.round(c.count));
          const top = c.anchor === 'top' ? x0 + c.offset : x0 + p.length - sub.length - c.offset;
          layout[c.id] = { x: top, length: sub.length };
          for (const [id, v] of Object.entries(sub.layout)) layout[id] = { x: top + v.x, length: v.length };
          for (const sp of sub.parts) {
            parts.push({
              id: sp.id, name: `${c.name}: ${sp.name}`, type: sp.type, x: top + sp.x, length: sp.length, mass: sp.mass * n, cg: top + sp.cg,
              cnAlpha: sp.cnAlpha * n, cp: top + sp.cp, parentId: sp.parentId ?? c.id, count: n * (sp.count ?? 1),
              ...(sp.plan ? { plan: { area: sp.plan.area * n, center: top + sp.plan.center } } : {}),
            });
          }
          continue;
        }
        const len = childLength(c);
        const placed = 'anchor' in c ? c : null;
        const cx = !placed ? x0 : placed.anchor === 'top' ? x0 + placed.offset : x0 + p.length - len - placed.offset;
        let cm = 0, cg = cx + len / 2, ccn = 0, ccp = cx;
        switch (c.type) {
          case 'fins': {
            const { area, cx: fcx } = polygonProps(finOutline(c));
            cm = c.count * area * c.thickness * densityOf(c) * FIN_VOLUME[c.crossSection ?? 'rounded']; // a rounded or airfoil edge removes a little material
            // a tab that goes into the body, and the glue fillet along the root (taken to be the same material as the fin): both are extra weight at the root
            if ((c.tabLength ?? 0) > 0 && (c.tabHeight ?? 0) > 0) cm += c.count * c.tabLength! * c.tabHeight! * c.thickness * densityOf(c);
            if ((c.filletRadius ?? 0) > 0) cm += c.count * 2 * c.filletRadius! ** 2 * (1 - Math.PI / 4) * c.rootChord * densityOf(c);
            cg = cx + fcx;
            // Barrowman's fin lift is written for a trapezoid: other shapes use the one with the same root, span, area and centre of area
            const t = finTrapezoid(c);
            const n = c.count, s = t.span, cr = t.rootChord, ct = t.tipChord;
            const R = parentRadius(p, Math.min(Math.max(cx + cr / 2 - x0, 0), p.length));
            if (isGlide(c)) {
              const w = surfaceOf(c, R);
              ccn = (w.slope * slopeFactor(BOOST_RE) * w.S) / (Math.PI * (dRef / 2) ** 2);
              ccp = cx + w.quarter;
              break;
            }
            const lm = Math.hypot(s, t.sweep + (ct - cr) / 2);
            const kfb = 1 + R / (s + R);
            ccn = (kfb * 4 * n * (s / dRef) ** 2) / (1 + Math.sqrt(1 + ((2 * lm) / (cr + ct)) ** 2));
            ccn *= finInterference(n); // fins crowd each other from five up
            ccp = cx + (t.sweep / 3) * ((cr + 2 * ct) / (cr + ct)) + (1 / 6) * (cr + ct - (cr * ct) / (cr + ct));
            break;
          }
          case 'lug': {
            const ro = c.outerDiameter / 2, ri = Math.max(ro - c.thickness, 0);
            cm = densityOf(c) * Math.PI * (ro * ro - ri * ri) * c.length;
            break;
          }
          case 'railbutton': { const ht = Math.max(c.height ?? c.baseHeight + c.flangeHeight, c.baseHeight + c.flangeHeight), ro = c.outerDiameter / 2, ri = c.innerDiameter / 2;
            cm = c.count * densityOf(c) * Math.PI * (ro * ro * (c.flangeHeight + c.baseHeight + (2 / 3) * (c.screwHeight ?? 0)) + ri * ri * (ht - c.baseHeight - c.flangeHeight)); } // base and flange are discs, the neck between them is narrower, and a screw is a cone (OpenRocket's volumes)
           cg = cx + len / 2 + (Math.max(c.count - 1, 0) * c.separation) / 2; break;
          case 'tubefins': {
            const ro = c.outerDiameter / 2, ri = Math.max(ro - c.thickness, 0);
            cm = c.count * densityOf(c) * Math.PI * (ro * ro - ri * ri) * c.length;
            // Each tube is a short ring-shaped wing (Ribner, 1947), as in OpenRocket: normal-force slope 2·(ar'/(1+ar'))·π²·r·L / A_ref,
            // acting a quarter of the way back along the tube (below Mach 0.5). Checked against OpenRocket 24.12 in tests/openrocket.test.ts.
            const ar = c.length > 0 ? (2 * ri) / c.length : 0, arp = (2 * ar) / Math.PI;
            const aRefArea = Math.PI * (dRef / 2) ** 2;
            ccn = (c.count * 2 * (arp / (1 + arp)) * Math.PI * Math.PI * ri * c.length) / aRefArea;
            ccp = cx + 0.25 * c.length;
            break;
          }
          case 'ring': cm = densityOf(c) * (Math.PI / 4) * Math.max(c.outerDiameter ** 2 - c.innerDiameter ** 2, 0) * c.length; break;
          case 'innertube': { const ro = c.outerDiameter / 2, ri = Math.max(ro - c.thickness, 0); cm = densityOf(c) * Math.PI * (ro * ro - ri * ri) * c.length; break; }
          case 'mass': cm = c.mass; break;
          case 'parachute': cm = recoveryMass(c); break; // canopy cloth plus shroud lines (or a streamer's strip), as OpenRocket works it out
          case 'motor': cm = c.loadedMass * Math.max(1, Math.round(c.cluster ?? 1)); break;
        }
        if (c.massOverride !== undefined) cm = c.massOverride;
        if (c.cgOverride !== undefined) cg = cx + c.cgOverride;
        parts.push({ id: c.id, name: c.name, type: c.type, x: cx, length: len, mass: cm, cg, cnAlpha: ccn, cp: ccp, parentId: p.id });
        if (c.type === 'fins' && isGlide(c)) surfaces.push({ s: surfaceOf(c, parentRadius(p, Math.min(Math.max(cx + c.rootChord / 2 - x0, 0), p.length))), part: parts[parts.length - 1]! });
      }
      cursor += p.length;
    }
  }

  const mass = parts.reduce((s, p) => s + p.mass, 0);
  const cg = mass > 0 ? parts.reduce((s, p) => s + p.mass * p.cg, 0) / mass : 0;
  const wing = surfaces.filter((x) => x.s.role === 'wing').sort((p, q) => q.s.S - p.s.S)[0];
  if (wing) {
    // the air behind the wing is turned down by it, so a tailplane there meets only part of a change of angle
    const lost = downwashSlope(wing.s.slope * slopeFactor(BOOST_RE), wing.s.AR);
    for (const { s, part } of surfaces) if (s.role === 'tail' && part.cp > wing.part.cp) part.cnAlpha *= 1 - lost;
    const plane = (skip: (x: Surface) => boolean) => {
      const off = new Set(surfaces.filter((x) => skip(x.s)).map((x) => x.part.id)), used = parts.filter((p) => !off.has(p.id));
      const cn = used.reduce((s, p) => s + p.cnAlpha, 0);
      return { cn, cp: cn !== 0 ? used.reduce((s, p) => s + p.cnAlpha * p.cp, 0) / cn : cursor / 2 };
    };
    const pitch = plane((s) => s.role === 'fin'), yaw = plane((s) => s.role !== 'fin'), least = yaw.cp < pitch.cp ? yaw : pitch;
    return { parts, length: cursor, refDiameter: dRef, mass, cg, cp: least.cp, cnAlpha: least.cn, margin: (least.cp - cg) / dRef, layout, glider: { pitchCp: pitch.cp, yawCp: yaw.cp } };
  }
  const cnAlpha = parts.reduce((s, p) => s + p.cnAlpha, 0);
  const cp = cnAlpha !== 0 ? parts.reduce((s, p) => s + p.cnAlpha * p.cp, 0) / cnAlpha : cursor / 2;
  return { parts, length: cursor, refDiameter: dRef, mass, cg, cp, cnAlpha, margin: (cp - cg) / dRef, layout };
}

export type StabilityLevel = 'unstable' | 'marginal' | 'good' | 'high' | 'extreme';
export interface StabilityVerdict { level: StabilityLevel; color: 'red' | 'yellow' | 'green'; title: string; detail: string }

/** `glider`: a rocket with a wing has its air pushing far back, which does it no harm, so it is never "too stable". */
export function stabilityVerdict(margin: number, th: Thresholds = DEFAULT_THRESHOLDS, glider = false): StabilityVerdict {
  const lo = th.minMargin, hi = th.maxMargin;
  if (margin < lo / 2) return { level: 'unstable', color: 'red', title: 'Unstable: will tumble', detail: 'The center of pressure is too close to (or ahead of) the center of gravity. The rocket will likely flip over. Add nose weight or enlarge the fins.' };
  if (margin < lo) return { level: 'marginal', color: 'yellow', title: 'Marginal: may veer off course', detail: `Stability is below the usual safe minimum of ${lo} caliber${lo === 1 ? '' : 's'}. Add a little nose weight or larger fins.` };
  if (glider) return { level: 'good', color: 'green', title: 'Stable: climbs nose first', detail: `Up to the point where the glide starts it holds its nose into the wind. How it balances for the glide is under "Glide" in the checks.` };
  if (margin <= hi) return { level: 'good', color: 'green', title: 'Stable: flies straight', detail: `The balance is right for a straight flight. ${lo} to ${hi} calibers is the typical target.` };
  if (margin <= hi * 1.6) return { level: 'high', color: 'yellow', title: 'Very stable: may weathercock', detail: 'The rocket will turn into the wind more than needed, which lowers altitude in breezy conditions. Consider smaller fins or less nose weight.' };
  return { level: 'extreme', color: 'red', title: 'Too stable: will weathercock into wind', detail: 'The rocket will pitch strongly into the wind and may land close to the pad or lose altitude. Reduce fin size or remove nose weight.' };
}

/** An unstable rocket flips over in the air, so a predicted height, path or landing spot for it means nothing and is not shown. */
export const willTumble = (margin: number, th: Thresholds = DEFAULT_THRESHOLDS): boolean => stabilityVerdict(margin, th).level === 'unstable';
