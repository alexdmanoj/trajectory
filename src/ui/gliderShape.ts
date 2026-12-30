import * as THREE from 'three';
import type { FinSet } from '../engine/model';

/**
 * The 3D shape of a glider's wing, tailplane and upright fin: a sheet or a shaped section from the body to the tip, arched, tilted and raised as the design
 * says. Same frame as the rest of the model: the body's axis is Y with the nose up, and the glider's back faces -Z.
 */
const DEG = Math.PI / 180;

/** One section, front to back: how far up (toward the back) its upper and lower side are, for a chord of 1. */
function section(c: FinSet, thick: number): Array<[u: number, up: number, down: number]> {
  const n = 16, out: Array<[number, number, number]> = [], arch = (c.camber ?? 0) / 100;
  for (let i = 0; i <= n; i++) {
    const u = (1 - Math.cos((Math.PI * i) / n)) / 2, mid = arch * 4 * u * (1 - u);
    const half = c.crossSection === 'airfoil'
      ? Math.max(5 * thick * (0.2969 * Math.sqrt(u) - 0.126 * u - 0.3516 * u * u + 0.2843 * u ** 3 - 0.1036 * u ** 4), 0)
      : c.crossSection === 'square' ? thick / 2 : (thick / 2) * Math.sqrt(Math.max(1 - Math.max(Math.abs(u - 0.5) * 2 - (1 - Math.min(thick, 0.5)), 0) ** 2 / Math.min(thick, 0.5) ** 2, 0));
    out.push([u, mid + half, mid - half]);
  }
  return out;
}

/** One panel standing on +X at radius `R`, its root's front edge `x` behind the tip of the nose. `side` -1 makes its mirror image on -X. */
function panel(c: FinSet, R: number, x: number, side: 1 | -1, tilt: number): THREE.BufferGeometry {
  const pos: number[] = [], uv: number[] = [], index: number[] = [];
  const stations = [0, 0.02, 0.35, 0.7, 0.985, 1], ring = (17 + 1) * 2 - 2;
  stations.forEach((s) => {
    const chord = Math.max(c.rootChord + (c.tipChord - c.rootChord) * s, 0.0005), front = x + c.sweep * s, X = s === 0 ? R * 0.6 : R + c.span * s;
    const rim = s === 1 ? 0.45 : 1, sec = section(c, c.thickness / chord), loop = [...sec.map(([u, up]) => [u, up] as const), ...sec.slice(1, -1).reverse().map(([u, , down]) => [u, down] as const), ...sec.slice(0, 2).map(([u, , down]) => [u, down] as const)].slice(0, ring);
    for (const [u, h] of loop) { const mid = ((c.camber ?? 0) / 100) * 4 * u * (1 - u); pos.push(side * X, -(front + u * chord), -(mid + (h - mid) * rim) * chord); uv.push(X, -(front + u * chord)); }
  });
  for (let i = 0; i + 1 < stations.length; i++) for (let k = 0; k < ring; k++) {
    const a = i * ring + k, b = i * ring + ((k + 1) % ring), d = a + ring, e = b + ring;
    if (side < 0) index.push(a, b, d, b, e, d); else index.push(a, d, b, b, d, e);
  }
  const last = (stations.length - 1) * ring;
  for (let k = 1; k + 1 < ring; k++) if (side < 0) index.push(last, last + k, last + k + 1); else index.push(last, last + k + 1, last + k);
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2)); g.setIndex(index);
  if (tilt) { const at = x + c.rootChord / 4; g.translate(0, at, 0); g.rotateX(tilt * DEG); g.translate(0, -at, 0); }
  const flat = g.toNonIndexed(); g.dispose();
  smooth(flat);
  return flat;
}
/** Normals that run smoothly over the section but keep the edges at the tip and the back crisp. */
function smooth(g: THREE.BufferGeometry): void {
  const p = g.getAttribute('position') as THREE.BufferAttribute, n = p.count, face: THREE.Vector3[] = [], a = new THREE.Vector3(), b = new THREE.Vector3(), c = new THREE.Vector3();
  const at = new Map<string, number[]>(), key = (i: number) => `${p.getX(i).toFixed(6)},${p.getY(i).toFixed(6)},${p.getZ(i).toFixed(6)}`;
  for (let i = 0; i < n; i += 3) { a.fromBufferAttribute(p, i); b.fromBufferAttribute(p, i + 1).sub(a); c.fromBufferAttribute(p, i + 2).sub(a); face.push(b.clone().cross(c)); }
  for (let i = 0; i < n; i++) { const k = key(i); (at.get(k) ?? at.set(k, []).get(k)!).push(i); }
  const out = new Float32Array(n * 3), sum = new THREE.Vector3(), own = new THREE.Vector3(), other = new THREE.Vector3();
  for (let i = 0; i < n; i++) {
    own.copy(face[Math.floor(i / 3)]!).normalize(); sum.set(0, 0, 0);
    for (const j of at.get(key(i))!) { const f = face[Math.floor(j / 3)]!; if (other.copy(f).normalize().dot(own) > 0.55) sum.add(f); }
    if (sum.lengthSq() < 1e-30) sum.copy(own); sum.normalize();
    out[3 * i] = sum.x; out[3 * i + 1] = sum.y; out[3 * i + 2] = sum.z;
  }
  g.setAttribute('normal', new THREE.BufferAttribute(out, 3));
}

export interface GlidePiece { geo: THREE.BufferGeometry; /** turn round the body's axis, radians */ angle: number; key: string }
/** The pieces of one glider surface. `x` is where the front of its root is, behind the tip of the nose, and `R` the radius of the body there. */
export function glidePieces(c: FinSet, R: number, x: number): GlidePiece[] {
  if (c.glide === 'fin') {
    const geo = panel({ ...c, camber: 0 }, R, x, 1, 0), n = Math.max(1, Math.round(c.count));
    return Array.from({ length: n }, (_, k) => ({ geo, angle: (c.angle ?? 0) * DEG + (k * 2 * Math.PI) / n, key: `${c.id}-${k}` }));
  }
  // on the ground and on the way up a tailplane that pops up is held at its other angle
  const tilt = c.glide === 'tail' ? (c.popUp ? c.tiltUp ?? 0 : c.tilt ?? 0) : 0, rise = (c.dihedral ?? 0) * DEG;
  return [{ geo: panel(c, R, x, 1, tilt), angle: rise, key: `${c.id}-0` }, { geo: panel(c, R, x, -1, tilt), angle: -rise, key: `${c.id}-1` }];
}
