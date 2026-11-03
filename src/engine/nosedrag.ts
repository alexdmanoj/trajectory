/**
 * Pressure drag of a nose cone, or of a transition that widens, against Mach number. The same method as OpenRocket's (SymmetricComponentCalc):
 * experimental values for a fineness ratio of 3 (NASA TR R-100, p. 16) for each shape, blended for shapes with a parameter, stretched to the
 * real fineness ratio, with conical and ogive shapes worked out from the half-angle of the cone, and a smooth rise from the value at Mach 0
 * (0.8 sin²φ) up to the first tabulated point.
 */

const GAMMA = 1.4;
const pow2 = (x: number) => x * x;

/** A table of (x, y) points that is read by straight lines between points, and holds its first and last values outside them. */
class Table {
  xs: number[] = [];
  ys: number[] = [];
  constructor(xs?: number[], ys?: number[]) { if (xs && ys) xs.forEach((x, i) => this.add(x, ys[i]!)); }
  add(x: number, y: number): void {
    let i = this.xs.findIndex((v) => v >= x);
    if (i < 0) { this.xs.push(x); this.ys.push(y); return; }
    if (this.xs[i] === x) { this.ys[i] = y; return; }
    this.xs.splice(i, 0, x); this.ys.splice(i, 0, y);
    i = 0;
  }
  get(x: number): number {
    const n = this.xs.length;
    if (!n) return 0;
    if (x <= this.xs[0]!) return this.ys[0]!;
    if (x >= this.xs[n - 1]!) return this.ys[n - 1]!;
    let lo = 0, hi = n - 1;
    while (hi - lo > 1) { const mid = (lo + hi) >> 1; if (this.xs[mid]! <= x) lo = mid; else hi = mid; }
    return this.ys[lo]! + ((this.ys[hi]! - this.ys[lo]!) * (x - this.xs[lo]!)) / (this.xs[hi]! - this.xs[lo]!);
  }
}

/** Drag of a blunt face, by Mach number (the same function the rest of the drag model uses for a flat front). */
export const stagnationCd = (m: number): number => 0.85 * (m <= 1 ? 1 + pow2(m) / 4 + pow2(pow2(m)) / 40 : 1.84 - 0.76 / pow2(m) + 0.166 / pow2(pow2(m)) + 0.035 / pow2(m * m * m));

const blunt = new Table();
for (let m = 0; m < 3; m += 0.05) blunt.add(m, stagnationCd(m));

const ellipsoid = new Table([1.2, 1.25, 1.3, 1.4, 1.6, 2.0, 2.4], [0.110, 0.128, 0.140, 0.148, 0.152, 0.159, 0.162]);
const x14 = new Table([1.2, 1.3, 1.4, 1.6, 1.8, 2.2, 2.6, 3.0, 3.6], [0.140, 0.156, 0.169, 0.192, 0.206, 0.227, 0.241, 0.249, 0.252]);
const x12 = new Table([0.925, 0.95, 1.0, 1.05, 1.1, 1.2, 1.3, 1.7, 2.0], [0, 0.014, 0.050, 0.060, 0.059, 0.081, 0.084, 0.085, 0.078]);
const x34 = new Table([0.8, 0.9, 1.0, 1.06, 1.2, 1.4, 1.6, 2.0, 2.8, 3.4], [0, 0.015, 0.078, 0.121, 0.110, 0.098, 0.090, 0.084, 0.078, 0.074]);
const vonKarman = new Table([0.9, 0.95, 1.0, 1.05, 1.1, 1.2, 1.4, 1.6, 2.0, 3.0], [0, 0.010, 0.027, 0.055, 0.070, 0.081, 0.095, 0.097, 0.091, 0.083]);
const lvHaack = new Table([0.9, 0.95, 1.0, 1.05, 1.1, 1.2, 1.4, 1.6, 2.0], [0, 0.010, 0.024, 0.066, 0.084, 0.100, 0.114, 0.117, 0.113]);
const parabolic = new Table([0.95, 0.975, 1.0, 1.05, 1.1, 1.2, 1.4, 1.7], [0, 0.016, 0.041, 0.092, 0.109, 0.119, 0.113, 0.108]);
const parabolic12 = new Table([0.8, 0.9, 0.95, 1.0, 1.05, 1.1, 1.3, 1.5, 1.8], [0, 0.016, 0.042, 0.100, 0.126, 0.125, 0.100, 0.090, 0.088]);
const parabolic34 = new Table([0.9, 0.95, 1.0, 1.05, 1.1, 1.2, 1.4, 1.7], [0, 0.023, 0.073, 0.098, 0.107, 0.106, 0.089, 0.082]);

/** Cubic through (1, v1) and (1.3, v2) with slopes d1 and d2 there. */
function cubic(v1: number, v2: number, d1: number, d2: number): (x: number) => number {
  // p(x) = a + b x + c x^2 + e x^3, solved from the four conditions
  const rows = [[1, 1, 1, 1, v1], [1, 1.3, 1.69, 2.197, v2], [0, 1, 2, 3, d1], [0, 1, 2.6, 5.07, d2]];
  for (let c = 0; c < 4; c++) {
    let p = c;
    for (let r = c + 1; r < 4; r++) if (Math.abs(rows[r]![c]!) > Math.abs(rows[p]![c]!)) p = r;
    [rows[c], rows[p]] = [rows[p]!, rows[c]!];
    for (let r = 0; r < 4; r++) {
      if (r === c) continue;
      const k = rows[r]![c]! / rows[c]![c]!;
      for (let j = c; j < 5; j++) rows[r]![j]! -= k * rows[c]![j]!;
    }
  }
  const [a, b, cc, e] = rows.map((row, i) => row[4]! / row[i]!) as [number, number, number, number];
  return (x) => a + b * x + cc * x * x + e * x * x * x;
}

/** Conical and ogive noses are worked out from the half-angle of the cone at the tip's far end (`sinphi`). */
function ogiveTable(param: number, sinphi: number): Table {
  const t = new Table();
  const cdMach1 = sinphi, cdMach13 = 2.1 * pow2(sinphi) + 0.6019 * sinphi;
  const poly = cubic(cdMach1, cdMach13, (4 / (GAMMA + 1)) * (1 - 0.5 * cdMach1), -1.1341 * sinphi);
  const mul = 0.72 * pow2(param - 0.5) + 0.82;
  for (let m = 1; m < 1.3001; m += 0.02) t.add(m, mul * poly(m));
  for (let m = 1.32; m < 4; m += 0.02) t.add(m, mul * (2.1 * pow2(sinphi) + (0.5 * sinphi) / Math.sqrt(Math.max(m * m - 1, 0))));
  return t;
}

export type NoseDragShape = 'conical' | 'ogive' | 'ellipsoid' | 'power' | 'parabolic' | 'haack';

/**
 * The pressure drag coefficient, per unit of the frontal area of the part, against Mach number.
 * `fineness` is the length over the width across the part (length / (2 × change of radius)); `sinphi` is the sine of the half-angle at the far end.
 */
export function noseDrag(shape: NoseDragShape, param: number, fineness: number, sinphi: number): (mach: number) => number {
  let table = new Table();
  let a: Table | null = null, b: Table | null = null, p = 0;
  switch (shape) {
    case 'conical': table = ogiveTable(0, sinphi); break;
    case 'ogive': table = ogiveTable(param, sinphi); break;
    case 'ellipsoid': a = ellipsoid; break;
    case 'power':
      if (param <= 0.25) { a = blunt; b = x14; p = param * 4; }
      else if (param <= 0.5) { a = x14; b = x12; p = (param - 0.25) * 4; }
      else if (param <= 0.75) { a = x12; b = x34; p = (param - 0.5) * 4; }
      else { a = x34; b = ogiveTable(0, 1 / Math.sqrt(1 + 4 * fineness * fineness)); p = (param - 0.75) * 4; }
      break;
    case 'parabolic':
      if (param <= 0.5) { a = ogiveTable(0, 1 / Math.sqrt(1 + 4 * fineness * fineness)); b = parabolic12; p = param * 2; }
      else if (param <= 0.75) { a = parabolic12; b = parabolic34; p = (param - 0.5) * 4; }
      else { a = parabolic34; b = parabolic; p = (param - 0.75) * 4; }
      break;
    case 'haack': a = vonKarman; b = lvHaack; p = param * 3; break;
  }
  p = Math.min(Math.max(p, 0), 1);
  if (b && a) {
    const blend = new Table();
    for (const m of a.xs) blend.add(m, p * b.get(m) + (1 - p) * a.get(m));
    for (const m of b.xs) blend.add(m, p * b.get(m) + (1 - p) * a.get(m));
    a = blend;
  }
  // stretch from a fineness ratio of 3 to the real one
  if (a) {
    const log4 = Math.log(fineness + 1) / Math.log(4);
    for (const m of a.xs) { const stag = blunt.get(m); table.add(m, stag * Math.pow(a.get(m) / stag, log4)); }
  }
  // the subsonic part: rise from 0.8 sin²φ at Mach 0 to the first tabulated value, if that is not zero
  const min = table.xs[0]!, minValue = table.get(min);
  if (minValue >= 0.001) {
    const cdMach0 = 0.8 * pow2(sinphi);
    const minDeriv = (table.get(min + 0.01) - minValue) / 0.01;
    if (!(cdMach0 >= minValue - 0.01 || minDeriv <= 0.01)) {
      const exp = (min * minDeriv) / (minValue - cdMach0);
      const k = (minValue - cdMach0) / Math.pow(min, exp);
      for (let m = 0; m < min; m += 0.05) table.add(m, k * Math.pow(m, exp) + cdMach0);
    }
  }
  return (mach) => table.get(mach);
}
