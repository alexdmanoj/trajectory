import type { FinSet, NoseCone, Parent } from './model';

/** Outer radius of a nose cone at distance x from its tip (0 ≤ x ≤ length). */
export function noseRadius(n: Pick<NoseCone, 'shape' | 'length' | 'baseDiameter' | 'param'>, x: number): number {
  const L = n.length;
  const R = n.baseDiameter / 2;
  const t = Math.min(Math.max(x / L, 0), 1);
  switch (n.shape) {
    case 'conical': return R * t;
    case 'ogive': {
      // OpenRocket's ogive: an arc of a circle through the tip and the base. A parameter of 1 is the tangent ogive; less is a secant ogive.
      const k = Math.min(Math.max(n.param, 0), 1);
      if (k < 0.001) return R * t;
      const arc = Math.sqrt(Math.max(((L * L + R * R) * (((2 - k) * L) ** 2 + (k * R) ** 2)) / (4 * (k * R) ** 2), 0));
      const centre = L / k;
      const y0 = Math.sqrt(Math.max(arc * arc - centre * centre, 0));
      return Math.sqrt(Math.max(arc * arc - (centre - x) ** 2, 0)) - y0;
    }
    case 'ellipsoid': return R * Math.sqrt(Math.max(1 - (1 - t) ** 2, 0));
    case 'parabolic': { const k = n.param; return (R * (2 * t - k * t * t)) / (2 - k); }
    case 'power': return R * Math.pow(t, n.param);
    case 'haack': {
      const theta = Math.acos(1 - 2 * t);
      const inner = theta - Math.sin(2 * theta) / 2 + n.param * Math.sin(theta) ** 3;
      return (R / Math.sqrt(Math.PI)) * Math.sqrt(Math.max(inner, 0));
    }
  }
}

/** The shape parameter OpenRocket starts a shape with. */
/** The power-series exponent whose curve lies closest to this nose, and how far apart the two are at most (m): for programs that lack the exact shape. */
export function closestPower(n: Pick<NoseCone, 'shape' | 'length' | 'baseDiameter' | 'param'>): { param: number; off: number } {
  let param = 1, sum = Infinity, off = 0;
  for (let e = 0.3; e <= 1.0001; e += 0.01) {
    let d = 0, w = 0;
    for (let i = 1; i < 40; i++) { const q = noseRadius(n, (n.length * i) / 40) - (n.baseDiameter / 2) * (i / 40) ** e; d += q * q; w = Math.max(w, Math.abs(q)); }
    if (d < sum) { sum = d; param = +e.toFixed(2); off = w; }
  }
  return { param, off };
}

export const defaultShapeParam = (shape: string): number => (shape === 'ogive' || shape === 'parabolic' ? 1 : shape === 'power' ? 0.5 : 0);

/** Outer radius of any body-of-revolution component at distance x from its top. */
export function parentRadius(p: Parent, x: number): number {
  switch (p.type) {
    case 'nose': return noseRadius(p, x);
    case 'tube': return p.outerDiameter / 2;
    case 'transition': {
      // the profile runs from the narrow end to the wide end, whichever way round the transition sits (as in OpenRocket)
      let r1 = p.foreDiameter / 2, r2 = p.aftDiameter / 2, xx = Math.min(Math.max(x, 0), p.length);
      if (Math.abs(r1 - r2) < 1e-12) return r1;
      if (r1 > r2) { [r1, r2] = [r2, r1]; xx = p.length - xx; }
      return r1 + noseRadius({ shape: p.shape ?? 'conical', length: p.length, baseDiameter: 2 * (r2 - r1), param: p.param ?? defaultShapeParam(p.shape ?? 'conical') }, xx);
    }
  }
}

/** Sampled outer profile [x, r] from top to bottom of a parent. */
export function profile(p: Parent, steps = 48): Array<[number, number]> {
  const pts: Array<[number, number]> = [];
  const n = p.type === 'tube' ? 1 : steps;
  for (let i = 0; i <= n; i++) {
    const x = (p.length * i) / n;
    pts.push([x, parentRadius(p, x)]);
  }
  return pts;
}

/** Trapezoid fin outline in (chordwise from root leading edge, radial from root) coordinates. */
export function finPolygon(f: { rootChord: number; tipChord: number; span: number; sweep: number }): Array<[number, number]> {
  return [[0, 0], [f.rootChord, 0], [f.sweep + f.tipChord, f.span], [f.sweep, f.span]];
}

type FinGeometry = Pick<FinSet, 'rootChord' | 'tipChord' | 'span' | 'sweep'> & Partial<Pick<FinSet, 'shape' | 'points'>>;

/** Half an ellipse standing on the root chord: [along the body, out from it]. */
export function ellipsePolygon(rootChord: number, span: number, steps = 24): Array<[number, number]> {
  const pts: Array<[number, number]> = [];
  for (let i = 0; i <= steps; i++) { const th = (Math.PI * i) / steps; pts.push([(rootChord / 2) * (1 - Math.cos(th)), span * Math.sin(th)]); }
  return pts;
}

/** The true outline of any fin, root corners first, going round the fin: (0,0), (root,0), then up the trailing edge and back down the leading edge. */
export function finOutline(f: FinGeometry): Array<[number, number]> {
  if (f.shape === 'elliptical') {
    // start at the root trailing corner and run over the top: reverse the half-ellipse so the order matches the trapezoid's
    return ellipsePolygon(f.rootChord, f.span).reverse();
  }
  if (f.shape === 'freeform' && f.points && f.points.length >= 1) return [[0, 0], [f.rootChord, 0], ...f.points];
  return finPolygon(f);
}

/**
 * Average over the span of the cosine of the angle the leading edge makes with the direction out from the body (1 for a straight-out edge,
 * smaller as it sweeps back). OpenRocket slices the fin outline into 100 strips, finds the front edge in each, and averages dy / length of each step.
 */
export function finCosLead(f: FinGeometry): number {
  const poly = finOutline(f);
  const span = finSpan(f);
  if (span <= 0 || poly.length < 3) return 1;
  const N = 100, dy = span / (N - 1);
  const lead: number[] = [];
  for (let i = 0; i < N; i++) {
    const y = Math.min(i * dy, span * (1 - 1e-9));
    let best = Infinity;
    for (let k = 0; k < poly.length; k++) {
      const [x1, y1] = poly[k]!, [x2, y2] = poly[(k + 1) % poly.length]!;
      if ((y1 <= y && y < y2) || (y2 <= y && y < y1)) best = Math.min(best, x1 + ((x2 - x1) * (y - y1)) / (y2 - y1));
    }
    lead.push(Number.isFinite(best) ? best : 0);
  }
  let sum = 0;
  for (let i = 1; i < N; i++) { const h = Math.hypot(lead[i]! - lead[i - 1]!, dy); if (h !== 0) sum += dy / h; }
  return sum / (N - 1);
}

/** Distance the fin sticks out: the tallest point of the outline. */
export const finSpan = (f: FinGeometry): number => (f.shape === 'freeform' && f.points?.length ? Math.max(...f.points.map((p) => p[1]), 0) : f.span);

/**
 * A trapezoid with the same root chord, span, area and centre of area as the fin. The Barrowman lift and the flutter formulas are
 * written for trapezoids, so other shapes use this stand-in. It is exact for a trapezoid fin.
 */
export function finTrapezoid(f: FinGeometry): { rootChord: number; tipChord: number; span: number; sweep: number; area: number } {
  if (!f.shape || f.shape === 'trapezoid') return { rootChord: f.rootChord, tipChord: f.tipChord, span: f.span, sweep: f.sweep, area: ((f.rootChord + f.tipChord) / 2) * f.span };
  const out = finOutline(f);
  const { area, cx } = polygonProps(out);
  const span = finSpan(f);
  if (span <= 0 || area <= 0) return { rootChord: f.rootChord, tipChord: 0, span: Math.max(span, 1e-6), sweep: 0, area: 0 };
  const tipChord = Math.max((2 * area) / span - f.rootChord, 0);
  const at = (sweep: number) => polygonProps(finPolygon({ rootChord: f.rootChord, tipChord, span, sweep })).cx;
  const c0 = at(0), c1 = at(f.rootChord);
  const sweep = Math.abs(c1 - c0) < 1e-12 ? 0 : ((cx - c0) / (c1 - c0)) * f.rootChord;
  return { rootChord: f.rootChord, tipChord, span, sweep, area };
}

/** Make every length of a fin k times bigger (the "enlarge fins" operation), whatever its shape. */
export function scaleFin(f: FinSet, k: number): void {
  f.rootChord *= k; f.tipChord *= k; f.span *= k; f.sweep *= k;
  if (f.points) f.points = f.points.map(([x, y]) => [x * k, y * k] as [number, number]);
}

/** Set how far a fin sticks out, whatever its shape. A freeform fin is stretched outwards: every corner keeps its place along the body. */
export function setFinSpan(f: FinSet, span: number): void {
  if (f.shape === 'freeform' && f.points?.length) {
    const k = span / Math.max(finSpan(f), 1e-9);
    f.points = f.points.map(([x, y]) => [x, y * k] as [number, number]);
  } else f.span = span;
}

/**
 * Make the fin longer (or shorter) at the end of its root nearest the nose, the way you would by sanding or extending the front edge where
 * the fin meets the body. The back corner of the root and the tip of the fin stay where they are. `delta` is in metres, positive toward the nose.
 */
export function extendFinRoot(f: FinSet, delta: number): void {
  const d = Math.max(delta, 0.004 - f.rootChord); // never shorter than 4 mm
  f.rootChord += d;
  if (f.shape === 'freeform' && f.points) f.points = f.points.map(([x, y]) => [x + d, y] as [number, number]);
  else if (!f.shape || f.shape === 'trapezoid') f.sweep += d;
  if (f.anchor === 'top') f.offset -= d; // measured from the top of the part, so the front moves and the back stays
}

/** A freeform outline that matches a trapezoid, ready to be edited point by point. */
export function freeformFrom(f: FinGeometry): Array<[number, number]> {
  const o = finOutline(f);
  return (f.shape === 'elliptical' ? o.slice(1, -1) : o.slice(2)).map(([x, y]) => [x, y] as [number, number]);
}

/** Area and centroid (x chordwise) of a simple polygon. */
export function polygonProps(pts: Array<[number, number]>): { area: number; cx: number; cy: number } {
  let a = 0, cx = 0, cy = 0;
  for (let i = 0; i < pts.length; i++) {
    const [x0, y0] = pts[i]!;
    const [x1, y1] = pts[(i + 1) % pts.length]!;
    const cross = x0 * y1 - x1 * y0;
    a += cross;
    cx += (x0 + x1) * cross;
    cy += (y0 + y1) * cross;
  }
  a /= 2;
  if (Math.abs(a) < 1e-15) return { area: 0, cx: 0, cy: 0 };
  return { area: Math.abs(a), cx: cx / (6 * a), cy: cy / (6 * a) };
}

/**
 * The whistle in a whistling nose cone (all in metres, distances along the cone from its tip). Air goes in through a small hole in the tip, hits a
 * cone-shaped deflector inside and is thrown out across the sharp lower edge of a window in the side, which is what makes the tone.
 * `wall` is the thickness of the shell. Returns null when the cone is too slim (or too short) to hold one.
 */
export interface WhistleSpec {
  /** Radius of the hole in the tip. */
  holeR: number;
  /** Where the tip is cut off, to make the hole. */
  xTip: number;
  /** The top and bottom edges of the window; the bottom one is the sharp edge. */
  xWinTop: number; xWinBot: number;
  /** Half the angle the window spans round the cone. The window faces the +X side. */
  halfAngle: number;
  /** Width of the window, which sets the pitch. */
  winWidth: number;
  /** Radius of the inside of the shell where the deflector meets the wall. */
  rimR: number;
}
export function whistleFor(n: Pick<NoseCone, 'shape' | 'length' | 'baseDiameter' | 'param'>, wall: number): WhistleSpec | null {
  const L = n.length, R = n.baseDiameter / 2;
  if (!(L > 0.03) || R < 0.006) return null;
  const holeR = Math.min(0.0016, R * 0.25), winH = 0.005, half = 0.0035;
  const r = (x: number) => noseRadius(n, x);
  const N = 600;
  let xTip = -1;
  for (let i = 0; i <= N; i++) { const x = (L * i) / N; if (r(x) >= holeR + wall) { xTip = x; break; } }
  if (xTip < 0) return null;
  for (let i = 0; i <= N; i++) {
    const xB = (L * i) / N;
    if (xB > L * 0.85) break;
    const rim = r(xB) - wall;
    if (rim < 0.005 || xB - winH < xTip + 0.001 || xB - (rim + 0.0004) < xTip + 0.003) continue;
    return { holeR, xTip, xWinTop: xB - winH, xWinBot: xB, halfAngle: Math.asin(Math.min(half / r(xB), 0.9)), winWidth: 2 * half, rimR: rim };
  }
  return null;
}

/** The pitch of the tone, in Hz, at an airspeed in m/s. An edge tone rises with the speed of the air across the edge and falls with the width of the window. */
export function whistlePitch(spec: Pick<WhistleSpec, 'winWidth'>, speed: number): number {
  return Math.min(Math.max((0.28 * speed) / spec.winWidth, 700), 6500);
}
