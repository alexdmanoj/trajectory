import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { FLEET } from '../../engine/roads';

/**
 * The vehicles on the roads: front along +x, right side along +z, standing on y = 0, with the middle between the axles at 0. Every corner carries its
 * colour and, as the fourth number, what it is made of: 0 dull, 1 painted, 2 glass, 3 headlamp, 4 tail lamp.
 */
type Rgb = [number, number, number];
const DULL = 0, PAINT = 1, GLASS = 2, HEAD = 3, TAIL = 4;
const BLACK: Rgb = [0.018, 0.019, 0.021], TYRE: Rgb = [0.022, 0.022, 0.023], METAL: Rgb = [0.38, 0.39, 0.41], GREY: Rgb = [0.12, 0.125, 0.13], WHITE: Rgb = [0.7, 0.71, 0.72], RED: Rgb = [0.35, 0.012, 0.01], NONE: Rgb = [1, 1, 1];

function made(g: THREE.BufferGeometry, colour: Rgb, of: number): THREE.BufferGeometry {
  const out = g.index ? g.toNonIndexed() : g; if (out !== g) g.dispose(); out.deleteAttribute('uv');
  const n = out.getAttribute('position').count, a = new Float32Array(n * 4); for (let i = 0; i < n; i++) a.set([...colour, of], i * 4);
  out.setAttribute('part', new THREE.BufferAttribute(a, 4)); return out;
}
const box = (x: number, y: number, z: number, long: number, high: number, wide: number, colour: Rgb, of = DULL) => { const g = new THREE.BoxGeometry(long, high, wide); g.translate(x, y, z); return made(g, colour, of); };
const both = (f: (side: 1 | -1) => THREE.BufferGeometry | THREE.BufferGeometry[]) => [f(1), f(-1)].flat();

/** One slice across a body: where along it, the heights of its underside, its waist and its top, and how wide it is at the waist and at the top (half of it). */
type Slice = [x: number, under: number, waist: number, top: number, wide: number, roof: number];
/** What lies between a slice and the next: `s` closed all round, `w` a windscreen, `c` a cabin with side windows. */
function body(slices: Slice[], between: string, fine: boolean): THREE.BufferGeometry {
  // half a slice, from the middle of the underside over the side to the middle of the roof
  const half = ([, u, b, t, w, r]: Slice): Array<[number, number]> => [[u, 0], [u, w * 0.8], [u + (b - u) * 0.16, w * 0.955], [u + (b - u) * 0.58, w], [b, w * 0.965], [b + (t - b) * 0.84, r], [t - (t - b) * 0.02, r * 0.86], [t + 0.012, 0]];
  const keep = fine ? [0, 1, 2, 3, 4, 5, 6, 7] : [0, 1, 3, 4, 6, 7], m = keep.length, ring = slices.map((s) => { const h = half(s); const one = keep.map((k) => new THREE.Vector3(s[0], h[k]![0], h[k]![1])); return [...one, ...one.slice(1, -1).reverse().map((p) => new THREE.Vector3(p.x, p.y, -p.z))]; }), n = ring[0]!.length;
  const soft = ring.map((r) => r.map(() => new THREE.Vector3())), quads: Array<[number, number, THREE.Vector3, number]> = [], mid = new THREE.Vector3(), e1 = new THREE.Vector3(), e2 = new THREE.Vector3();
  for (let j = 0; j < ring.length - 1; j++) for (let i = 0; i < n; i++) {
    const a = ring[j]![i]!, b = ring[j]![(i + 1) % n]!, c = ring[j + 1]![(i + 1) % n]!, d = ring[j + 1]![i]!, face = new THREE.Vector3().crossVectors(e1.subVectors(c, a), e2.subVectors(d, b)); if (face.lengthSq() < 1e-12) continue; face.normalize();
    mid.copy(a).add(b).add(c).add(d).multiplyScalar(0.25); if (face.y * (mid.y - (slices[j]![1] + slices[j]![2]) / 2) + face.z * mid.z < 0) face.negate();
    const k = keep[i < m - 1 ? i : n - 1 - i]!, kind = between[j]!, glass = kind === 'w' ? k >= 4 : kind === 'c' ? k === 4 || (!fine && k === 4) : false;
    quads.push([j, i, face, k === 0 ? -1 : glass ? GLASS : PAINT]);
    for (const [q, p] of [[j, i], [j, (i + 1) % n], [j + 1, (i + 1) % n], [j + 1, i]] as const) soft[q]![p]!.add(face);
  }
  const pos: number[] = [], nor: number[] = [], part: number[] = [];
  const put = (p: THREE.Vector3, v: THREE.Vector3, of: number) => { pos.push(p.x, p.y, p.z); nor.push(v.x, v.y, v.z); part.push(...(of < 0 ? BLACK : of === GLASS ? BLACK : NONE), Math.max(of, 0)); };
  const tri = (p: THREE.Vector3[], v: THREE.Vector3[], of: number) => { e1.subVectors(p[1]!, p[0]!).cross(e2.subVectors(p[2]!, p[0]!)); const o = e1.dot(v[0]!) + e1.dot(v[1]!) + e1.dot(v[2]!) >= 0 ? [0, 1, 2] : [0, 2, 1]; for (const k of o) put(p[k]!, v[k]!, of); };
  for (const [j, i, face, of] of quads) {
    const at = [[j, i], [j, (i + 1) % n], [j + 1, (i + 1) % n], [j + 1, i]] as const, p = at.map(([a, b]) => ring[a]![b]!), v = at.map(([a, b]) => { const s = soft[a]![b]!.clone().normalize(); return s.lerp(face, of === GLASS ? 0.75 : s.dot(face) < 0.75 ? 0.8 : 0.15).normalize(); });
    tri([p[0]!, p[1]!, p[2]!], [v[0]!, v[1]!, v[2]!], of); tri([p[0]!, p[2]!, p[3]!], [v[0]!, v[2]!, v[3]!], of);
  }
  for (const [r, x] of [[ring[0]!, 1], [ring[ring.length - 1]!, -1]] as const) { const v = new THREE.Vector3(x, 0, 0), c = r.reduce((s, p) => s.add(p), new THREE.Vector3()).multiplyScalar(1 / n); for (let i = 0; i < n; i++) tri([c, r[i]!, r[(i + 1) % n]!], [v, v, v], PAINT); }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3)); g.setAttribute('part', new THREE.Float32BufferAttribute(part, 4));
  return g;
}

/** A wheel on each side, with its rim and the dark arch above it. */
function wheels(x: number, r: number, wide: number, fine: boolean, arch = true): THREE.BufferGeometry[] {
  return both((s) => {
    const sides = fine ? 20 : 8, t = new THREE.CylinderGeometry(r, r, 0.23, sides); t.rotateX(Math.PI / 2); t.translate(x, r, s * (wide - 0.1)); const out = [made(t, TYRE, DULL)];
    if (fine) { const h = new THREE.CylinderGeometry(r * 0.66, r * 0.7, 0.02, 14); h.rotateX(s * Math.PI / 2); h.translate(x, r, s * (wide + 0.022)); out.push(made(h, METAL, DULL)); for (let k = 0; k < 5; k++) { const a = (k / 5) * Math.PI * 2, d = new THREE.CircleGeometry(r * 0.16, 6); if (s < 0) d.rotateY(Math.PI); d.translate(x + Math.cos(a) * r * 0.42, r + Math.sin(a) * r * 0.42, s * (wide + 0.036)); out.push(made(d, BLACK, DULL)); } }
    if (arch) { const c = new THREE.CircleGeometry(r * 1.22, fine ? 18 : 7, -0.12, Math.PI + 0.24); if (s < 0) c.rotateY(Math.PI); c.translate(x, r, s * (wide + 0.008)); out.push(made(c, BLACK, DULL)); }
    return out;
  });
}
const plates = (front: number, back: number, y: number) => [box(front, y - 0.12, 0, 0.02, 0.11, 0.32, WHITE), box(back, y + 0.1, 0, 0.02, 0.11, 0.32, WHITE)];
const mirrors = (x: number, y: number, z: number) => both((s) => box(x, y, s * z, 0.1, 0.13, 0.2, NONE, PAINT));

const CARS: Record<string, (fine: boolean) => THREE.BufferGeometry[]> = {
  saloon: (f) => [
    body([[2.33, 0.34, 0.6, 0.63, 0.7, 0.6], [2.2, 0.2, 0.72, 0.755, 0.85, 0.72], [1.5, 0.19, 0.84, 0.89, 0.91, 0.76], [0.98, 0.19, 0.92, 0.965, 0.92, 0.76], [0.12, 0.19, 0.95, 1.395, 0.92, 0.6], [-0.65, 0.19, 0.965, 1.445, 0.92, 0.6], [-1.22, 0.19, 0.98, 1.36, 0.915, 0.58], [-1.86, 0.21, 0.99, 1.04, 0.9, 0.7], [-2.22, 0.24, 0.95, 1.0, 0.86, 0.68], [-2.36, 0.36, 0.78, 0.82, 0.78, 0.62]], 'ssswccwss', f),
    ...wheels(1.4, 0.33, 0.92, f), ...wheels(-1.4, 0.33, 0.92, f), ...both((s) => [box(2.21, 0.655, s * 0.62, 0.16, 0.11, 0.36, WHITE, HEAD), box(-2.29, 0.84, s * 0.62, 0.1, 0.13, 0.38, RED, TAIL)]),
    ...(f ? [...plates(2.345, -2.36, 0.52), box(2.315, 0.44, 0, 0.05, 0.16, 1.05, BLACK), ...mirrors(0.78, 1.0, 1.0), ...both((s) => box(-0.27, 1.17, s * 0.785, 0.07, 0.42, 0.05, BLACK))] : []),
  ],
  suv: (f) => [
    body([[2.35, 0.42, 0.78, 0.82, 0.76, 0.66], [2.2, 0.26, 0.94, 0.985, 0.9, 0.78], [1.45, 0.24, 1.03, 1.09, 0.95, 0.82], [1.05, 0.24, 1.08, 1.13, 0.96, 0.82], [0.4, 0.24, 1.1, 1.62, 0.96, 0.68], [-0.7, 0.24, 1.11, 1.7, 0.96, 0.69], [-1.8, 0.25, 1.12, 1.63, 0.95, 0.68], [-2.2, 0.28, 1.12, 1.2, 0.92, 0.76], [-2.37, 0.4, 0.95, 1.0, 0.86, 0.74]], 'ssswccws', f),
    ...wheels(1.375, 0.37, 0.96, f), ...wheels(-1.375, 0.37, 0.96, f), ...both((s) => [box(2.21, 0.84, s * 0.68, 0.18, 0.13, 0.36, WHITE, HEAD), box(-2.24, 1.02, s * 0.74, 0.14, 0.3, 0.24, RED, TAIL)]),
    ...(f ? [...plates(2.36, -2.375, 0.66), box(2.32, 0.6, 0, 0.07, 0.26, 1.1, BLACK), ...mirrors(0.92, 1.2, 1.05), ...both((s) => [box(-0.15, 1.36, s * 0.84, 0.08, 0.46, 0.05, BLACK), box(-0.7, 1.735, s * 0.6, 2.0, 0.04, 0.05, BLACK)])] : []),
  ],
  pickup: (f) => [
    body([[2.95, 0.5, 0.95, 1.0, 0.86, 0.76], [2.8, 0.38, 1.1, 1.15, 0.97, 0.86], [1.75, 0.36, 1.17, 1.22, 1, 0.88], [1.35, 0.36, 1.2, 1.25, 1, 0.88], [0.75, 0.36, 1.21, 1.8, 1, 0.74], [-0.1, 0.36, 1.21, 1.87, 1, 0.75], [-0.68, 0.36, 1.21, 1.83, 1, 0.74], [-0.8, 0.36, 1.2, 1.26, 1, 0.88]], 'ssswccw', f),
    // the bed: two sides, a floor and the tailgate
    ...both((s) => box(-1.83, 0.86, s * 0.93, 2.06, 0.72, 0.14, NONE, PAINT)), box(-1.83, 0.7, 0, 2.0, 0.2, 1.75, BLACK), box(-2.82, 0.86, 0, 0.1, 0.72, 1.98, NONE, PAINT), box(-0.85, 0.86, 0, 0.12, 0.7, 1.8, NONE, PAINT),
    ...wheels(1.825, 0.42, 1, f), ...wheels(-1.825, 0.42, 1, f), ...both((s) => [box(2.83, 0.98, s * 0.76, 0.16, 0.18, 0.36, WHITE, HEAD), box(-2.86, 0.98, s * 0.9, 0.08, 0.34, 0.16, RED, TAIL)]),
    ...(f ? [...plates(2.98, -2.95, 0.7), box(2.93, 0.76, 0, 0.08, 0.36, 1.2, BLACK), box(2.98, 0.52, 0, 0.12, 0.16, 1.85, METAL), box(-2.93, 0.5, 0, 0.14, 0.16, 1.85, METAL), ...mirrors(1.2, 1.34, 1.13), ...both((s) => box(0.05, 1.53, s * 0.885, 0.1, 0.52, 0.05, BLACK))] : []),
  ],
  van: (f) => [
    body([[2.95, 0.45, 0.85, 0.9, 0.82, 0.72], [2.82, 0.32, 1.05, 1.12, 0.95, 0.84], [2.35, 0.3, 1.2, 1.26, 0.99, 0.86], [1.55, 0.3, 1.32, 2.42, 1, 0.8], [0.75, 0.3, 1.32, 2.54, 1, 0.84], [0.7, 0.3, 1.32, 2.55, 1, 0.92], [-2.86, 0.3, 1.32, 2.55, 1, 0.92], [-2.95, 0.34, 1.3, 2.46, 0.97, 0.88]], 'sswcsss', f),
    ...wheels(1.8, 0.36, 1, f), ...wheels(-1.8, 0.36, 1, f), ...both((s) => [box(2.8, 0.98, s * 0.76, 0.2, 0.24, 0.3, WHITE, HEAD), box(-2.95, 1.1, s * 0.9, 0.06, 0.5, 0.13, RED, TAIL)]),
    ...(f ? [...plates(2.96, -2.975, 0.72), box(2.92, 0.66, 0, 0.09, 0.26, 1.3, BLACK), box(-2.97, 1.9, 0, 0.02, 0.55, 1.35, BLACK, GLASS), box(-2.975, 1.4, 0, 0.02, 2, 0.03, BLACK), ...mirrors(2.0, 1.5, 1.15), ...both((s) => box(-0.9, 0.95, s * 1.004, 2.9, 0.05, 0.02, BLACK))] : []),
  ],
  truck: (f) => [
    body([[4.0, 0.55, 1.25, 1.32, 1.02, 0.98], [3.9, 0.45, 1.35, 1.45, 1.08, 1.02], [3.62, 0.45, 1.4, 2.5, 1.1, 0.98], [2.75, 0.45, 1.4, 2.62, 1.1, 1.0], [2.4, 0.45, 1.4, 2.6, 1.1, 1.0]], 'swcs', f),
    box(-0.95, 2.1, 0, 6.55, 2.7, 2.4, WHITE), box(-0.6, 0.62, 0, 7.2, 0.22, 0.95, BLACK), ...wheels(2.4, 0.48, 1.12, f), ...wheels(-2.4, 0.48, 1.16, f, false),
    ...both((s) => [box(3.98, 0.78, s * 0.82, 0.08, 0.2, 0.34, WHITE, HEAD), box(-4.23, 0.86, s * 1.0, 0.06, 0.16, 0.34, RED, TAIL)]),
    ...(f ? [box(4.02, 0.98, 0, 0.06, 0.4, 1.2, BLACK), box(-4.235, 2.1, 0, 0.02, 2.5, 0.04, GREY), box(-4.25, 0.62, 0, 0.1, 0.14, 2.3, BLACK), ...both((s) => [box(3.45, 1.85, s * 1.28, 0.08, 0.5, 0.2, BLACK), box(-0.2, 0.62, s * 1.0, 2.6, 0.45, 0.12, GREY)])] : []),
  ],
  tractor: (f) => [
    // bonnet, cab with its sleeper, and the bare frame behind
    body([[3.35, 0.75, 1.55, 1.62, 0.78, 0.7], [3.15, 0.55, 1.72, 1.8, 0.92, 0.78], [2.0, 0.55, 1.9, 1.96, 1.02, 0.86], [1.72, 0.55, 1.92, 1.98, 1.12, 0.96], [1.3, 0.55, 1.92, 2.95, 1.18, 1.02], [0.45, 0.55, 1.92, 3.35, 1.18, 1.02], [0.4, 0.55, 1.92, 3.55, 1.2, 1.08], [-0.75, 0.55, 1.92, 3.7, 1.2, 1.08]], 'sssw' + 'css', f),
    box(-1.6, 0.85, 0, 3.0, 0.26, 0.95, BLACK), ...wheels(2.2, 0.52, 1.16, f), ...wheels(-1.55, 0.52, 1.2, f, false), ...wheels(-2.75, 0.52, 1.2, f, false),
    ...both((s) => [box(3.12, 1.1, s * 0.93, 0.2, 0.22, 0.24, WHITE, HEAD), box(-3.2, 0.92, s * 0.7, 0.06, 0.14, 0.3, RED, TAIL)]),
    ...(f ? [box(3.34, 1.2, 0, 0.06, 0.7, 0.95, METAL), box(3.35, 0.62, 0, 0.16, 0.34, 2.2, METAL), ...both((s) => { const e = new THREE.CylinderGeometry(0.08, 0.08, 2.9, 8); e.translate(-0.85, 2.4, s * 1.02); return [made(e, METAL, DULL), box(1.5, 2.3, s * 1.42, 0.1, 0.7, 0.2, BLACK), box(0.35, 0.78, s * 1.02, 1.5, 0.55, 0.35, METAL)]; })] : []),
  ],
  trailer: (f) => [
    // the middle lies between the coupling and the axles; it reaches further back than forward
    box(-0.5, 2.55, 0, 13.7, 2.75, 2.55, WHITE), box(-1.0, 1.08, 0, 12.4, 0.22, 1.0, BLACK), ...wheels(-4.6, 0.51, 1.22, f, false), ...wheels(-5.85, 0.51, 1.22, f, false),
    ...both((s) => box(-7.36, 1.25, s * 1.0, 0.05, 0.16, 0.4, RED, TAIL)),
    ...(f ? [box(-7.355, 2.55, 0, 0.02, 2.6, 0.05, GREY), box(-7.3, 0.6, 0, 0.1, 0.14, 2.2, BLACK), ...both((s) => [box(3.4, 0.7, s * 0.7, 0.14, 1.0, 0.14, GREY), box(-1.2, 0.85, s * 1.2, 5.2, 0.6, 0.05, GREY), box(-0.5, 1.22, s * 1.277, 13.7, 0.1, 0.01, RED)])] : []),
  ],
};
export function vehicle(kind: number, fine: boolean): THREE.BufferGeometry { const parts = CARS[FLEET[kind]!.name]!(fine), g = mergeGeometries(parts)!; parts.forEach((p) => p.dispose()); return g; }
/** Where the lamps are: how far forward and back, how high and how far apart (half). A tractor's own tail lamps are hidden by its trailer. */
export const LAMPS: Array<{ front: number; back: number; high: number; low: number; wide: number }> = [
  { front: 2.36, back: -2.42, high: 0.66, low: 0.84, wide: 0.64 }, { front: 2.36, back: -2.4, high: 0.84, low: 1.02, wide: 0.72 }, { front: 2.96, back: -2.98, high: 0.98, low: 0.98, wide: 0.82 }, { front: 2.96, back: -3.04, high: 0.98, low: 1.1, wide: 0.84 },
  { front: 4.08, back: -4.32, high: 0.78, low: 0.86, wide: 0.9 }, { front: 3.3, back: 0, high: 1.1, low: 0, wide: 0.93 }, { front: 0, back: -7.45, high: 0, low: 1.25, wide: 1.0 },
];
