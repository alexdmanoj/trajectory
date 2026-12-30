import * as THREE from 'three';

/** How wide and thick a shock cord is, and what it is woven from: flat white elastic in small rockets, a strap of Kevlar in big ones. */
export function cordFor(diameter: number): { width: number; thick: number; colour: string; kevlar: boolean } {
  const kevlar = diameter >= 0.05, width = kevlar ? THREE.MathUtils.clamp(diameter * 0.13, 0.0075, 0.016) : THREE.MathUtils.clamp(diameter * 0.13, 0.0032, 0.0062);
  return { width, thick: width * (kevlar ? 0.2 : 0.28), colour: kevlar ? '#d8b64e' : '#efece2', kevlar };
}

const p = new THREE.Vector3(), way = new THREE.Vector3(), e1 = new THREE.Vector3(), e2 = new THREE.Vector3();
/**
 * The middle line of a cord of the given length between two points, leaving and arriving in the directions of the two handles (a cubic curve).
 * What it is too long by goes into loose turns that are widest half way; pulled tight it only trembles. `out` is filled with n + 1 points.
 */
export function cordLine(out: Float32Array, n: number, a: THREE.Vector3, b: THREE.Vector3, c: THREE.Vector3, d: THREE.Vector3, length: number, t: number, turns: number, seed: number): Float32Array {
  way.subVectors(d, a);
  const far = Math.max(way.length(), 1e-6); way.divideScalar(far);
  e1.set(way.y, -way.x, 0); if (e1.lengthSq() < 0.02) e1.set(0, way.z, -way.y); e1.normalize(); e2.crossVectors(way, e1);
  const at = (u: number, wide: number, v: THREE.Vector3) => {
    const w = 1 - u; v.set(0, 0, 0).addScaledVector(a, w * w * w).addScaledVector(b, 3 * w * w * u).addScaledVector(c, 3 * w * u * u).addScaledVector(d, u * u * u);
    if (wide === 0) return v;
    const k = Math.sin(Math.PI * u) * wide, th = turns * Math.PI * 2 * u + seed;
    return v.addScaledVector(e1, k * (Math.sin(th + t * 1.7) + 0.35 * Math.sin(th * 2.3 - t * 2.9))).addScaledVector(e2, k * (Math.cos(th * 0.93 + t * 1.3) + 0.3 * Math.sin(th * 1.7 + t * 2.3)));
  };
  // the curve itself is a little longer than the straight way; how wide the turns must be for the rest is found by trying
  const long = (wide: number) => { let s = 0, x = 0, y = 0, z = 0; for (let i = 0; i <= n; i++) { at(i / n, wide, p); if (i) s += Math.hypot(p.x - x, p.y - y, p.z - z); x = p.x; y = p.y; z = p.z; } return s; };
  let lo = 0, hi = Math.max(length, far) * 0.4;
  if (long(0) < length) { for (let i = 0; i < 9; i++) { const m = (lo + hi) / 2; if (long(m) < length) lo = m; else hi = m; } } else hi = 0;
  const wide = Math.max((lo + hi) / 2, far * 0.0016);
  for (let i = 0; i <= n; i++) { at(i / n, wide, p); out[i * 3] = p.x; out[i * 3 + 1] = p.y; out[i * 3 + 2] = p.z; }
  return out;
}

const SIDES = 10;
/** A flat woven strap along a line that changes with every picture. */
export class Strap {
  readonly geo = new THREE.BufferGeometry(); readonly line: Float32Array;
  private pos: Float32Array; private nor: Float32Array;
  constructor(readonly n: number, readonly width: number, readonly thick: number, length: number, /** how sooty it is, by the share of its length */ soot: (u: number) => number) {
    const ring = SIDES + 1, count = (n + 1) * ring, uv = new Float32Array(count * 2), col = new Float32Array(count * 3), idx: number[] = [];
    this.pos = new Float32Array(count * 3); this.nor = new Float32Array(count * 3); this.line = new Float32Array((n + 1) * 3);
    for (let i = 0; i <= n; i++) for (let k = 0; k < ring; k++) {
      const j = i * ring + k, s = soot(i / n);
      uv[j * 2] = (k / SIDES) * 2; uv[j * 2 + 1] = ((i / n) * length) / width; // once across each face, and square
      col[j * 3] = 1 - 0.72 * s; col[j * 3 + 1] = 1 - 0.76 * s; col[j * 3 + 2] = 1 - 0.8 * s;
      if (i < n && k < SIDES) idx.push(j, j + 1, j + ring, j + 1, j + ring + 1, j + ring);
    }
    this.geo.setAttribute('position', new THREE.BufferAttribute(this.pos, 3).setUsage(THREE.DynamicDrawUsage)); this.geo.setAttribute('normal', new THREE.BufferAttribute(this.nor, 3).setUsage(THREE.DynamicDrawUsage));
    this.geo.setAttribute('uv', new THREE.BufferAttribute(uv, 2)); this.geo.setAttribute('color', new THREE.BufferAttribute(col, 3)); this.geo.setIndex(idx);
  }
  /** Lays the strap along `line`. It is at least `least` wide, so that it does not break up into dots from far away. `twist` is in turns. */
  lay(least: number, twist: number, sway: number) {
    const { n, line, pos, nor } = this, ring = SIDES + 1, hw = Math.max(this.width, least) / 2, ht = Math.max(this.thick, least * 0.85) / 2;
    const T = way, N = e1, B = e2; let has = false;
    for (let i = 0; i <= n; i++) {
      const a = Math.max(i - 1, 0) * 3, b = Math.min(i + 1, n) * 3;
      T.set(line[b]! - line[a]!, line[b + 1]! - line[a + 1]!, line[b + 2]! - line[a + 2]!).normalize();
      if (!has) { N.set(0.31, 0.17, 0.93); has = true; }
      N.addScaledVector(T, -N.dot(T)).normalize(); B.crossVectors(T, N); // carried along without turning
      const th = twist * Math.PI * 2 * (i / n) + sway * Math.sin((i / n) * 7 + sway * 5), ct = Math.cos(th), st = Math.sin(th);
      for (let k = 0; k < ring; k++) {
        const f = (k / SIDES) * Math.PI * 2, c = Math.cos(f), s = Math.sin(f), x = Math.sign(c) * Math.abs(c) ** 0.6 * hw, y = Math.sign(s) * Math.abs(s) ** 0.8 * ht, nx = c / hw, ny = s / ht, l = Math.hypot(nx, ny);
        const u = x * ct - y * st, v = x * st + y * ct, p1 = (nx * ct - ny * st) / l, p2 = (nx * st + ny * ct) / l, j = (i * ring + k) * 3;
        for (let q = 0; q < 3; q++) { const m = N.getComponent(q), o = B.getComponent(q); pos[j + q] = line[i * 3 + q]! + m * u + o * v; nor[j + q] = m * p1 + o * p2; }
      }
    }
    this.geo.getAttribute('position').needsUpdate = true; this.geo.getAttribute('normal').needsUpdate = true;
  }
  dispose() { this.geo.dispose(); }
}
