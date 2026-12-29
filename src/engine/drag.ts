import { analyze } from './analysis';
import { defaultShapeParam, finCosLead, finTrapezoid, parentRadius } from './geometry';
import { isLander, kitDrag } from './lander';
import { noseDrag, stagnationCd } from './nosedrag';
import type { Finish, Parent, Rocket, StrapOn } from './model';

/**
 * Zero-lift drag build-up (see docs/PHYSICS.md).
 *
 * Skin friction: turbulent flat-plate coefficient from the Reynolds number, limited below by a
 * roughness value that depends on the surface finish (Hoerner), summed over wetted areas and corrected
 * for body fineness. Fins carry a thickness correction. Pressure drag: a stagnation term where the body
 * widens, a base-drag term where it narrows or ends, nose-cone wave drag (NASA TR R-100 data), and
 * fin leading/trailing-edge drag. Compressibility corrections follow the same sources.
 */

/** Equivalent sand roughness (m) for each finish (values from Hoerner, Fluid-Dynamic Drag). */
export const ROUGHNESS: Record<Finish, number> = { rough: 500e-6, roughunfinished: 250e-6, unfinished: 150e-6, normal: 60e-6, smooth: 20e-6, optimum: 5e-6, polished: 2e-6 };

const pow2 = (x: number) => x * x;

/** Friction of air flowing through a small tube (Swamee-Jain). The formula has a hole at a Reynolds number of about 7 (a rocket creeping off its pad), so below 100 it stays at its value there. */
const pipeFriction = (k: number, d: number, Re: number) => 0.25 / pow2(Math.log10(k / (3.7 * d) + 5.74 / Math.pow(Math.max(Re, 100), 0.9)));

/** Cf for a fully turbulent boundary layer (Schlichting), with a compressibility correction. */
function turbulentCf(Re: number, mach: number): number {
  const cf = Re < 1e4 ? 1.48e-2 : 1 / pow2(1.5 * Math.log(Re) - 5.6);
  const c1 = mach < 1.1 ? 1 - 0.1 * pow2(mach) : 1;
  const c2 = mach > 0.9 ? 1 / Math.pow(1 + 0.15 * pow2(mach), 0.58) : 1;
  if (mach < 0.9) return cf * c1;
  if (mach < 1.1) return cf * (c2 * (mach - 0.9) / 0.2 + c1 * (1.1 - mach) / 0.2);
  return cf * c2;
}

function roughnessCorrection(mach: number): number {
  if (mach < 0.9) return 1 - 0.1 * pow2(mach);
  if (mach > 1.1) return 1 / (1 + 0.18 * pow2(mach));
  const c1 = 1 - 0.1 * pow2(0.9), c2 = 1 / (1 + 0.18 * pow2(1.1));
  return (c2 * (mach - 0.9)) / 0.2 + (c1 * (1.1 - mach)) / 0.2;
}

/** Drag coefficient of a small cylinder across the flow, by Mach number (Gowen and Perkins, NACA TN 2960, as in OpenRocket). */
const RB_X = [0, 0.2, 0.3, 0.4, 0.5, 0.6, 0.7, 1.0, 1.6, 2.0, 2.8, 100];
const RB_Y = [1.2, 1.22, 1.25, 1.3, 1.4, 1.5, 1.6, 2.1, 1.5, 1.45, 1.33, 1.33];
function railButtonCd(m: number): number {
  if (m <= RB_X[0]!) return RB_Y[0]!;
  for (let i = 1; i < RB_X.length; i++) if (m <= RB_X[i]!) return RB_Y[i - 1]! + ((RB_Y[i]! - RB_Y[i - 1]!) * (m - RB_X[i - 1]!)) / (RB_X[i]! - RB_X[i - 1]!);
  return RB_Y[RB_Y.length - 1]!;
}
const baseCd = (m: number) => (m <= 1 ? 0.12 + 0.13 * m * m : 0.25 / m);

export interface DragInput { speed: number; altitude: number; mach: number; density: number; temperature: number }

/** Build a drag function for a design. Reference area is the maximum body cross-section. */
/** `debug` receives the pieces of the sum on every call (used to compare with OpenRocket component by component). */
export function makeDragModel(r: Rocket, finishDefault: Finish = 'normal', debug?: (parts: Record<string, number>, byComponent: Record<string, number>) => void): (v: DragInput) => number {
  const a = analyze(r);
  const aRef = Math.PI * (a.refDiameter / 2) ** 2;
  const rocketLength = a.length;

  /** `mult` is how many identical copies there are (strap-on boosters); `seq` numbers each separate stack of bodies, so a booster's nose is never taken to follow the main body's tail. */
  interface Body { id: string; wet: number; k: number; fore: number; aft: number; length: number; shape: string; fineness: number; mult: number; seq: number; /** its drag is given by the person instead */ ov?: boolean; /** pressure drag of a part that widens, by Mach number */ widen?: (mach: number) => number }
  const bodies: Body[] = [];
  const fins: Array<{ id: string; n: number; area: number; mac: number; t: number; span: number; cosLead: number; k: number; edge: number; square: boolean }> = [];
  const tubeFins: Array<{ id: string; n: number; wet: number; gap: number; k: number; length: number; ri: number; ring: number }> = [];
  /** Launch lugs are short tubes with air flowing through them; rail buttons stick out into the boundary layer (OpenRocket's TubeCalc and RailButtonCalc). */
  const lugs: Array<{ id: string; mult: number; length: number; ro: number; ri: number; k: number }> = [];
  const buttons: Array<{ id: string; mult: number; x: number; count: number; sep: number; ht: number; ref: number }> = [];
  /** Parts whose drag the person has set by hand: they count as that number and nothing else. */
  const fixed: Array<{ id: string; cd: number }> = [];
  let maxR = 0;

  const strapOns: StrapOn[] = [];
  // Each strap-on set is a stack of bodies of its own, counted n times: its skin, nose, tail and fins all add to the drag, measured on the main rocket's cross-section.
  const addStack = (parents: Parent[], mult: number, seq: number) => { for (const p of parents) {
    const finish = (p as { finish?: Finish }).finish ?? finishDefault;
    let wet = 0;
    const steps = p.type === 'tube' ? 1 : 60;
    for (let i = 0; i < steps; i++) {
      const x0 = (p.length * i) / steps, x1 = (p.length * (i + 1)) / steps;
      const r0 = parentRadius(p, x0), r1 = parentRadius(p, x1);
      wet += Math.PI * (r0 + r1) * Math.hypot(r1 - r0, x1 - x0);
    }
    const fore = p.type === 'nose' ? 0 : p.type === 'tube' ? p.outerDiameter / 2 : p.foreDiameter / 2;
    const aft = p.type === 'nose' ? p.baseDiameter / 2 : p.type === 'tube' ? p.outerDiameter / 2 : p.aftDiameter / 2;
    if (seq === 0) maxR = Math.max(maxR, fore, aft);
    const fineness = p.length / (2 * Math.max(Math.abs(aft - fore), 1e-9));
    // a nose cone, or a transition that widens, has pressure drag that depends on its shape and on the angle of its surface
    let widen: Body['widen'];
    if (p.type === 'nose' || (p.type === 'transition' && aft > fore && p.length >= 0.001)) {
      const rEnd = parentRadius(p, 0.99 * p.length);
      const sinphi = (aft - rEnd) / Math.hypot(aft - rEnd, 0.01 * p.length);
      widen = noseDrag(p.type === 'nose' ? p.shape : p.shape ?? 'conical', p.type === 'nose' ? p.param : p.param ?? defaultShapeParam(p.shape ?? 'conical'), fineness, sinphi);
    }
    bodies.push({ id: p.id, wet, k: ROUGHNESS[finish], fore, aft, length: p.length, shape: p.type === 'nose' ? p.shape : p.type, fineness, mult, seq, ...(p.cdOverride !== undefined ? { ov: true } : {}), ...(widen ? { widen } : {}) });
    if (p.cdOverride !== undefined) fixed.push({ id: p.id, cd: p.cdOverride * mult });
    for (const c of p.children) {
      if (c.type !== 'strapon' && c.cdOverride !== undefined) { fixed.push({ id: c.id, cd: c.cdOverride * mult }); continue; }
      if (c.type === 'fins') {
        const t = finTrapezoid(c); // other outlines use the trapezoid with the same root, span and area
        const mac = (2 / 3) * (t.rootChord + t.tipChord - (t.rootChord * t.tipChord) / (t.rootChord + t.tipChord));
        // Measured against OpenRocket 24.12 (see docs/VALIDATION.md): a square edge has a blunt leading edge (full stagnation drag) and sheds a
        // full base drag at the trailing edge; a rounded edge uses the leading-edge formula and half a base drag; an airfoil has no trailing-edge drag.
        const edge = c.crossSection === 'square' ? 1 : c.crossSection === 'airfoil' ? 0 : 0.5;
        fins.push({ id: c.id, n: c.count * mult, area: t.area, mac, t: c.thickness, span: t.span, cosLead: finCosLead(c), k: ROUGHNESS[(c as { finish?: Finish }).finish ?? finishDefault], edge, square: c.crossSection === 'square' });
      } else if (c.type === 'tubefins') {
        // The model OpenRocket uses for tube fins (TubeFinSetCalc and TubeCalc, release 24.12): the tubes touch the body, so part of each outer
        // surface is hidden; the air inside each tube is pipe flow (Swamee-Jain friction factor); the wall's front ring takes 0.7 of a stagnation
        // plus base drag; and the small gap between tube and body takes a full one.
        const bodyR = p.type === 'tube' ? p.outerDiameter / 2 : p.type === 'nose' ? p.baseDiameter / 2 : (p.foreDiameter + p.aftDiameter) / 4;
        const ro = c.outerDiameter / 2, ri = Math.max(ro - c.thickness, 0);
        const th1 = Math.acos(ro / (ro + bodyR)), th2 = Math.PI / 2 - th1;
        const wet = c.length * (2 * (Math.PI - th1) * ro - 2 * th2 * bodyR);
        const dd = Math.sqrt((ro + bodyR) ** 2 - ro ** 2);
        const gap = Math.max(dd * ro - ro * ro * th1 - bodyR * bodyR * th2, 0);
        tubeFins.push({ id: c.id, n: c.count * mult, wet, gap, k: ROUGHNESS[(c as { finish?: Finish }).finish ?? finishDefault], length: c.length, ri, ring: Math.PI * (ro * ro - ri * ri) });
      } else if (c.type === 'railbutton') {
        const ht = Math.max(c.height ?? c.baseHeight + c.flangeHeight, c.baseHeight + c.flangeHeight);
        const inner = ht - c.baseHeight - c.flangeHeight;
        const ref = ht * c.outerDiameter - (c.outerDiameter - c.innerDiameter) * inner;
        buttons.push({ id: c.id, mult, x: a.parts.find((q) => q.id === c.id)?.x ?? 0, count: Math.max(1, Math.round(c.count)), sep: c.separation, ht, ref });
      } else if (c.type === 'lug') {
        const ro = c.outerDiameter / 2;
        lugs.push({ id: c.id, mult, length: c.length, ro, ri: Math.max(ro - c.thickness, 0), k: ROUGHNESS[(c as { finish?: Finish }).finish ?? finishDefault] });
      }
      else if (isLander(c)) {
        // arms, still propellers and legs of a landing kit, out in the airstream
        const at = a.parts.find((q) => q.id === c.id), x0 = a.layout[p.id]?.x ?? 0;
        fixed.push({ id: c.id, cd: (kitDrag(c, parentRadius(p, Math.min(Math.max((at?.cg ?? x0) - x0, 0), p.length)), Math.max(a.length - (at?.cg ?? a.length), 0)) * mult) / aRef });
      }
            else if (c.type === 'strapon') strapOns.push(c);
    }
  } };
  addStack(r.stages.flatMap((s) => s.components), 1, 0);
  strapOns.forEach((set, i) => addStack(set.components, Math.max(1, Math.round(set.count)), i + 1));
  const fB = (rocketLength + 1e-4) / Math.max(maxR, 1e-6);
  const bodyCorrection = 1 + 1 / (2 * fB);

  return ({ speed, mach, density, temperature }) => {
    const mu = (1.458e-6 * Math.pow(temperature, 1.5)) / (temperature + 110.4);
    const Re = Math.max((density * Math.max(speed, 0.1) * rocketLength) / mu, 1);
    const cfSmooth = turbulentCf(Re, mach);
    const rc = roughnessCorrection(mach);
    const cfFor = (k: number) => Math.max(cfSmooth, 0.032 * Math.pow(k / rocketLength, 0.2) * rc);

    const by: Record<string, number> | undefined = debug ? {} : undefined; // each component's share, only worked out when someone asks
    const add = (id: string, v: number) => { if (by) by[id] = (by[id] ?? 0) + v; };
    let friction = 0;
    for (const b of bodies) if (!b.ov) friction += (cfFor(b.k) * b.wet * b.mult) / aRef;
    friction *= bodyCorrection;
    if (by) for (const b of bodies) if (!b.ov) add(b.id, ((cfFor(b.k) * b.wet * b.mult) / aRef) * bodyCorrection);
    for (const f of fins) { const v = (f.n * cfFor(f.k) * (1 + (2 * f.t) / f.mac) * 2 * f.area) / aRef; friction += v; add(f.id, v); }
    for (const t of tubeFins) { const v = (t.n * cfFor(t.k) * t.wet) / aRef; friction += v; add(t.id, v); } // outside of each tube

    const stag = stagnationCd(mach), base = baseCd(mach);
    let pressure = 0;
    for (const l of lugs) {
      // the outside ring takes 0.7 of a stagnation plus base drag; the air inside is pipe flow (Swamee-Jain friction)
      let v = (0.7 * (stag + base) * Math.PI * (l.ro * l.ro - l.ri * l.ri)) / aRef;
      if (l.ri > 1e-6 && speed > 1e-3) {
        const d = 2 * l.ri, reIn = (density * speed * d) / mu;
        const fr = pipeFriction(l.k, d, reIn);
        v += (((fr * l.length) / d) * Math.PI * l.ri * l.ri) / aRef;
      }
      v *= l.mult; pressure += v; add(l.id, v);
    }
    for (const bt of buttons) {
      // the button reaches into the boundary layer on the body, so it sees a slower airflow near its foot: its drag follows the speed it really meets
      let sum = 0;
      if (mach > 1e-6) {
        for (let k = 0; k < bt.count; k++) {
          const x = Math.max(bt.x + k * bt.sep, 1e-3);
          const rex = Math.max((density * Math.max(speed, 0.1) * x) / mu, 1);
          const del = (0.37 * x) / Math.pow(rex, 0.2);
          const mEff = bt.ht > del ? ((bt.ht - 0.5 * del) * mach) / bt.ht : ((bt.ht / 2) / del) * mach;
          sum += railButtonCd(mEff) * pow2(mEff / mach);
        }
      } else sum = bt.count * 8.786395072609939e-4;
      const v = (bt.mult * sum * stag * bt.ref) / aRef; pressure += v; add(bt.id, v);
    }
    for (let i = 0; i < bodies.length; i++) {
      const b = bodies[i]!;
      if (b.ov) continue;
      const frontal = Math.PI * Math.abs(b.fore ** 2 - b.aft ** 2);
      if (b.shape === 'tube') { /* no pressure drag */ }
      else if (b.shape === 'transition' && !b.widen) {
        if (b.aft < b.fore) { const v = b.mult * (b.fineness >= 3 ? 0 : (base * frontal / aRef) * (b.fineness <= 1 ? 1 : (3 - b.fineness) / 2)); pressure += v; add(b.id, v); }
      } else if (b.widen) {
        const v = (b.mult * b.widen(mach) * frontal) / aRef; pressure += v; add(b.id, v);
      }
      const prev = bodies[i - 1]?.seq === b.seq ? bodies[i - 1] : undefined;
      if (prev && prev.aft < b.fore) { const v = (b.mult * stag * Math.PI * (b.fore ** 2 - prev.aft ** 2)) / aRef; pressure += v; add(b.id, v); }
      const next = bodies[i + 1]?.seq === b.seq ? bodies[i + 1] : undefined;
      const nextFore = next ? next.fore : 0;
      if (nextFore < b.aft) { const v = (b.mult * base * Math.PI * (b.aft ** 2 - nextFore ** 2)) / aRef; pressure += v; add(b.id, v); }
    }
    for (const f of fins) {
      let cd = mach < 0.9 ? Math.pow(1 - pow2(mach), -0.417) - 1 : mach < 1 ? 1 - 1.785 * (mach - 0.9) : 1.214 - 0.502 / pow2(mach) + 0.1095 / pow2(pow2(mach));
      cd = (f.square ? stag : cd) * pow2(f.cosLead) + base * f.edge; // leading edge, plus the trailing edge's share of base drag
      const v = (f.n * cd * f.span * f.t) / aRef; pressure += v; add(f.id, v);
    }
    for (const t of tubeFins) {
      { const v = (t.n * t.gap * (stag + base)) / aRef + (t.n * 0.7 * (stag + base) * t.ring) / aRef; pressure += v; add(t.id, v); }
      if (t.ri > 1e-6 && speed > 1e-3) {
        const d = 2 * t.ri, reIn = (density * speed * d) / mu;
        const fr = pipeFriction(t.k, d, reIn);
        const v = (t.n * ((fr * t.length) / d) * Math.PI * t.ri * t.ri) / aRef; pressure += v; add(t.id, v); // the air inside each tube
      }
    }
    for (const f of fixed) { pressure += f.cd; add(f.id, f.cd); }
    if (debug) debug({ friction, pressure, bodyFriction: bodies.reduce((t, b) => t + (cfFor(b.k) * b.wet * b.mult) / aRef, 0) * bodyCorrection, cf: cfSmooth, Re, rc, bodyCorrection, wet: bodies.reduce((t, b) => t + b.wet * b.mult, 0) / aRef, stag, base }, by!);
    return friction + pressure;
  };
}
