import { useEffect, useMemo } from 'react';
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import type { NoseCone } from '../../engine/model';
import { cordFor, cordLine, Strap } from './cordShape';
import { canvasOf, normalsOf, once, tileNoise, type Skin } from './textures';

/** What comes out of a rocket when the parachute does: the shock cord with its knots and fittings, the open end of the tube it is glued into, and the base of the nose cone. */

/** A flat braid: yarns that cross at a slant, over one and under the next. White, for the material to colour. */
const braidSkin = (): Skin => once('braid', () => {
  const N = 256, M = 6, h = new Float32Array(N * N), fuzz = tileNoise(N, 81, [[32, 0.5], [96, 0.7]]);
  for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
    const a = ((x + y) / N) * M, b = ((x - y) / N) * M + M, over = (Math.floor(a) + Math.floor(b)) % 2 === 0, across = over ? b % 1 : a % 1, along = over ? a % 1 : b % 1;
    h[y * N + x] = (0.35 + 0.65 * Math.sin(Math.PI * along)) * Math.sqrt(Math.sin(Math.PI * across)) * (0.9 + 0.1 * Math.sin(across * Math.PI * 10)) + 0.1 * fuzz[y * N + x]!;
  }
  return { map: canvasOf(N, (i) => { const v = 255 * Math.min(0.76 + 0.3 * h[i]!, 1) * (0.93 + 0.07 * fuzz[i]!); return [v, v, v]; }), rough: canvasOf(N, (i) => { const v = 215 + 40 * fuzz[i]!; return [v, v, v]; }, false), normal: normalsOf(h, N, 2.6) };
});

/** The inside of a paper tube: wound in a spiral, brown, and black from the ejection charge the deeper one looks. Up the picture is towards the open end. */
const boreMap = (): THREE.CanvasTexture => once('bore', () => {
  const N = 256, n = tileNoise(N, 83, [[4, 0.6], [16, 0.5], [64, 0.4]]), f = tileNoise(N, 84, [[64, 0.5], [128, 0.5]]);
  return canvasOf(N, (i, x, y) => {
    const deep = y / N, seam = ((x / N + deep * 2.2) * 2) % 1, line = seam < 0.03 ? 0.72 : 1, soot = THREE.MathUtils.clamp(deep * 1.5 - 0.28 + (n[i]! - 0.5) * 0.75, 0, 0.94), l = (0.86 + 0.2 * f[i]!) * line * (1 - 0.55 * deep);
    const mix = (c: number, d: number) => (c + (d - c) * soot) * l;
    return [mix(186, 30), mix(152, 27), mix(108, 25)];
  });
});

const steel = () => new THREE.MeshStandardMaterial({ color: '#c6cad1', metalness: 0.95, roughness: 0.28 });
const lathe = (pts: Array<[number, number]>, seg = 20) => new THREE.LatheGeometry(pts.map(([r, y]) => new THREE.Vector2(Math.max(r, 1e-6), y)), seg);
/** Bent wire through points. */
const wire = (pts: Array<[number, number, number]>, r: number, closed = false) => new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts.map((q) => new THREE.Vector3(...q)), closed), pts.length * 6, r, 8, closed);

function braid(colour: string, across = 1): THREE.MeshStandardMaterial {
  const s = braidSkin(), m = new THREE.MeshStandardMaterial({ color: colour, map: s.map, roughnessMap: s.rough, normalMap: s.normal, roughness: 1, vertexColors: across === 1 });
  m.normalScale.set(0.6, 0.6);
  return m;
}

export interface Hung {
  /** The rocket's open front end: its middle, and the way the body points. */
  mouth: THREE.Vector3; nose: THREE.Vector3; turn: THREE.Quaternion;
  /** Where the parachute is tied on, and the way up from there. */
  knot: THREE.Vector3; up: THREE.Vector3;
  /** The eyelet under the nose cone, and the way its tip points. */
  eye: THREE.Vector3; tip: THREE.Vector3;
  t: number; camera: THREE.PerspectiveCamera; high: number;
}

/** The whole cord: from its paper mount in the tube to the knot at the parachute, and on to the nose cone. `lay` puts it where the rocket is now. */
export class ShockCord {
  readonly group = new THREE.Group();
  private main: Strap; private short: Strap; private knots = new THREE.Group(); private mats: THREE.Material[] = []; private geos: THREE.BufferGeometry[] = [];
  private v = Array.from({ length: 8 }, () => new THREE.Vector3()); private q = new THREE.Quaternion();
  constructor(diameter: number, readonly inside: number, readonly long: number, readonly branch: number) {
    const c = cordFor(diameter), cord = braid(c.colour), own = braid(c.colour, 2), metal = steel(), s = c.width;
    this.main = new Strap(72, c.width, c.thick, long, (u) => Math.max(0, 1 - u / 0.16) ** 1.4 * 0.85); this.short = new Strap(36, c.width, c.thick, branch, () => 0);
    for (const g of [this.main.geo, this.short.geo]) { const m = new THREE.Mesh(g, cord); m.frustumCulled = false; m.castShadow = true; this.group.add(m); }
    // the knot, and the snap swivel between it and the parachute's lines: an eye, a barrel that turns, and a loop of wire
    const knot = new THREE.TorusKnotGeometry(s * 0.62, s * 0.36, 56, 9, 2, 3); knot.scale(1, 1.15, 1); { const uv = knot.getAttribute('uv') as THREE.BufferAttribute; for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) * 9, uv.getY(i) * 1.5); }
    const w = s * 0.13, eye = new THREE.TorusGeometry(s * 0.42, w, 8, 22); eye.translate(0, s * 1.35, 0);
    const barrel = lathe([[0, s * 1.7], [s * 0.2, s * 1.72], [s * 0.36, s * 1.9], [s * 0.36, s * 2.35], [s * 0.2, s * 2.52], [0, s * 2.55]]), pin = new THREE.TorusGeometry(s * 0.3, w, 8, 18); pin.rotateY(Math.PI / 2); pin.translate(0, s * 2.78, 0);
    const snap = wire([[0, s * 2.95, 0], [s * 0.42, s * 3.4, 0], [s * 0.4, s * 4.3, 0], [0, s * 4.75, 0], [-s * 0.4, s * 4.3, 0], [-s * 0.42, s * 3.4, 0]], w, true);
    const tail = wire([[s * 0.5, -s * 0.2, 0], [s * 1.5, -s * 0.9, s * 0.3], [s * 1.9, -s * 2.6, s * 0.5]], s * 0.3);
    const hard = mergeGeometries([eye, barrel, pin, snap].map((g) => { const q = g.index ? g.toNonIndexed() : g; return q; }))!, soft = mergeGeometries([knot, tail].map((g) => g.toNonIndexed()))!;
    for (const [g, m] of [[hard, metal], [soft, own]] as const) { const o = new THREE.Mesh(g, m); o.castShadow = true; this.knots.add(o); this.geos.push(g); }
    for (const g of [knot, eye, barrel, pin, snap, tail]) g.dispose();
    this.group.add(this.knots); this.mats.push(cord, own, metal);
  }
  /** How far above the knot the parachute's lines are tied. */
  get fitting() { return this.main.width * 4.7; }
  lay(h: Hung) {
    const [a, b, c, d, e, f, g, side] = this.v as [THREE.Vector3, THREE.Vector3, THREE.Vector3, THREE.Vector3, THREE.Vector3, THREE.Vector3, THREE.Vector3, THREE.Vector3], o = h.knot;
    this.group.position.copy(o); // near the cord, so that a rocket a kilometre away does not make it shake
    const least = (2 * Math.tan((h.camera.fov * Math.PI) / 360) * h.camera.position.distanceTo(o)) / Math.max(h.high, 200) * 2.1; // two dots of the picture
    // up the wall of the tube, over its edge, and away to the knot
    side.set(this.inside * 0.94, 0, 0).applyQuaternion(h.turn);
    a.copy(h.mouth).sub(o).add(side).addScaledVector(h.nose, -this.inside * 1.5);
    const far = d.copy(h.mouth).sub(o).length();
    b.copy(a).addScaledVector(h.nose, this.inside * 1.5 + far * 0.12); c.copy(h.up).multiplyScalar(-far * 0.3); d.set(0, 0, 0);
    cordLine(this.main.line, this.main.n, a, b, c, d, this.long, h.t, 2.6, 0.4); this.main.lay(least, 1.6, 0.35 * Math.sin(h.t * 1.1));
    // from the knot down to the eyelet under the nose cone, which it reaches from behind
    g.copy(h.eye).sub(o); const near = g.length();
    e.copy(h.up).multiplyScalar(-near * 0.25); f.copy(g).addScaledVector(h.tip, -near * 0.3); d.set(0, 0, 0);
    cordLine(this.short.line, this.short.n, d, e, f, g, this.branch, h.t, 1.4, 2.1); this.short.lay(least, 0.9, 0.5 * Math.sin(h.t * 1.7));
    this.knots.quaternion.copy(this.q.setFromUnitVectors(side.set(0, 1, 0), h.up)); this.knots.scale.setScalar(Math.max(1, least / this.main.width));
  }
  dispose() { this.main.dispose(); this.short.dispose(); for (const x of [...this.mats, ...this.geos]) x.dispose(); }
}

/** The open front end of the body once the nose cone is off: the edge of the tube, its sooty inside, and the folded paper that holds the cord. The group's origin is the middle of the edge. */
export function TubeMouth({ outer, inner, depth, diameter }: { outer: number; inner: number; depth: number; diameter: number }) {
  const g = useMemo(() => {
    const c = cordFor(diameter), bore = new THREE.CylinderGeometry(inner, inner, depth, 40, 1, true); bore.translate(0, -depth / 2, 0);
    const edge = lathe([[inner, 0], [inner + (outer - inner) * 0.25, 0.0002], [outer - (outer - inner) * 0.25, 0.0002], [outer * 1.0008, -0.0002]].reverse() as Array<[number, number]>, 48);
    // the mount: a strip of paper folded twice, glued to the wall, with the cord coming out of its top
    const wide = THREE.MathUtils.clamp((c.width * 4.2) / inner, 0.5, 1.5), tall = Math.min(inner * 1.5, depth * 0.5), folds = [0, 1, 2].map((i) => { const r = inner - 0.0004 - i * 0.00035, q = new THREE.CylinderGeometry(r, r, tall * (1 - i * 0.05), 14, 1, true, Math.PI / 2 - wide * (0.5 - i * 0.03), wide * (1 - i * 0.06)); q.translate(0, -inner * 1.5 - tall / 2 + 0.002, 0); return q; });
    const floor = new THREE.CircleGeometry(inner, 32); floor.rotateX(-Math.PI / 2); floor.translate(0, -depth, 0);
    return { bore, edge, mount: mergeGeometries(folds)!, floor };
  }, [outer, inner, depth, diameter]);
  useEffect(() => () => { for (const x of Object.values(g)) x.dispose(); }, [g]);
  return (
    <group>
      <mesh geometry={g.bore} receiveShadow><meshStandardMaterial map={boreMap()} roughness={0.92} side={THREE.BackSide} /></mesh>
      <mesh geometry={g.edge} receiveShadow><meshStandardMaterial color="#c9b189" roughness={0.9} side={THREE.DoubleSide} /></mesh>
      <mesh geometry={g.mount} receiveShadow><meshStandardMaterial color="#d9d2c2" roughness={0.95} side={THREE.DoubleSide} /></mesh>
      <mesh geometry={g.floor}><meshStandardMaterial color="#14110e" roughness={1} /></mesh>
    </group>
  );
}

/** How far the shoulder of a nose cone reaches back from its widest place. */
export const shoulderOf = (n: NoseCone): { r: number; length: number } => {
  const s = n.aftShoulder, r = n.baseDiameter / 2;
  return s && s.length > 0.001 ? { r: Math.min(s.diameter / 2, r * 0.985), length: s.length } : { r: r * 0.94, length: r * 0.35 };
};
/** The eyelet's distance behind the widest place of the nose cone. */
export const eyeBehind = (n: NoseCone) => shoulderOf(n).length + cordFor(n.baseDiameter).width * 1.35;

/** The part of the nose cone that sat in the tube: its shoulder, the closed base with an eyelet screwed into it, and the cord's knot. The group's origin is the nose cone's widest place, its tip up. */
export function NoseBase({ nose, colour }: { nose: NoseCone; colour: string }) {
  const g = useMemo(() => {
    const { r, length } = shoulderOf(nose), R = nose.baseDiameter / 2, s = cordFor(nose.baseDiameter).width, edge = Math.min(r * 0.06, 0.001);
    const body = lathe([[0, -length + edge * 1.5], [r * 0.82, -length + edge * 1.5], [r * 0.86, -length], [r - edge, -length], [r, -length + edge], [r, 0], [R * 0.999, 0]], 48);
    const ring = new THREE.TorusGeometry(s * 0.55, s * 0.15, 9, 24); ring.translate(0, -length - s * 0.85, 0);
    const shank = new THREE.CylinderGeometry(s * 0.17, s * 0.17, s * 0.55, 10); shank.translate(0, -length - s * 0.1, 0);
    const washer = new THREE.CylinderGeometry(s * 0.5, s * 0.5, s * 0.1, 20); washer.translate(0, -length + edge * 1.5 - s * 0.04, 0);
    const knot = new THREE.TorusKnotGeometry(s * 0.5, s * 0.32, 48, 8, 2, 3); knot.translate(0, -length - s * 1.75, 0); { const uv = knot.getAttribute('uv') as THREE.BufferAttribute; for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) * 8, uv.getY(i) * 1.4); }
    const tail = wire([[s * 0.4, -length - s * 1.8, 0], [s * 1.3, -length - s * 1.5, s * 0.2], [s * 2.3, -length - s * 0.7, s * 0.7]], s * 0.27);
    return { body, metal: mergeGeometries([ring, shank, washer])!, soft: mergeGeometries([knot, tail])! };
  }, [nose]);
  const mats = useMemo(() => ({ metal: steel(), cord: braid(cordFor(nose.baseDiameter).colour, 2) }), [nose]);
  useEffect(() => () => { for (const x of [...Object.values(g), ...Object.values(mats)]) x.dispose(); }, [g, mats]);
  return (
    <group>
      <mesh geometry={g.body} castShadow receiveShadow><meshStandardMaterial color={colour} roughness={0.6} side={THREE.DoubleSide} /></mesh>
      <mesh geometry={g.metal} material={mats.metal} castShadow receiveShadow />
      <mesh geometry={g.soft} material={mats.cord} castShadow receiveShadow />
    </group>
  );
}
