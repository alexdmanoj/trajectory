import { useLayoutEffect, useMemo, useRef } from 'react';
import * as THREE from 'three';
import { inside } from '../../engine/land';
import { useSettings } from '../../store/settings';

const rng = (seed: number) => () => { seed = (seed + 0x6d2b79f5) | 0; let t = Math.imul(seed ^ (seed >>> 15), 1 | seed); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };


/** One small lake and two ponds, all well away from the launch pad. The lake and one pond sit in the usual ground-camera view (toward -x, -z). */
export const WATER = (() => {
  const r = rng(31);
  const view = Math.atan2(-100, -70);
  const specs: Array<[number, number, number]> = [ // angle, distance, radius
    [view - 0.35, 1500, 150], [view + 0.5, 950, 35], [2.6, 1900, 110],
  ];
  return specs.map(([a, d, radius], i) => ({ x: Math.cos(a) * d, z: Math.sin(a) * d, radius, seed: Math.floor(r() * 1e6), turn: (i * 1.7) % 6.28 }));
})();

/** An irregular low-poly outline, drawn flat on the ground. The water is drawn straight after the ground without a depth test: at this distance the depth buffer cannot tell the two apart and they would flicker into each other. */
export function waterOutline(radius: number, seed: number, round = false): THREE.Shape {
  const r = rng(seed);
  const n = 11, pts = Array.from({ length: n }, (_, i) => { const a = (i / n) * Math.PI * 2, k = radius * (0.72 + r() * 0.4); return new THREE.Vector3(Math.cos(a) * k * 1.25, Math.sin(a) * k, 0); });
  if (!round) return new THREE.Shape(pts.map((p) => new THREE.Vector2(p.x, p.y)));
  return new THREE.Shape(new THREE.CatmullRomCurve3(pts, true, 'centripetal').getPoints(120).map((p) => new THREE.Vector2(p.x, p.y)));
}

const shores = new Map<number, Array<[number, number]>>();
/** Whether a spot of the field is in one of the lakes, by the round outline they are drawn with. */
export function inLake(x: number, z: number): boolean {
  return WATER.some((w, i) => {
    const dx = x - w.x, dy = w.z - z;
    if (Math.hypot(dx, dy) > w.radius * 1.5) return false;
    const c = Math.cos(w.turn), s = Math.sin(w.turn), u = dx * c + dy * s, v = -dx * s + dy * c;
    if (!shores.has(i)) shores.set(i, waterOutline(w.radius, w.seed, true).getPoints().map((p) => [p.x, p.y]));
    return inside([u, v], [shores.get(i)!]);
  });
}

/** Where plants may stand round the water: outside the shore, out to a few lake-widths, in the lake's own (turned, stretched) frame. */
export function shorePoints(count: (radius: number) => number, near: number, far: number, seed: number): Array<{ x: number; z: number; k: number }> {
  const r = rng(seed);
  const out: Array<{ x: number; z: number; k: number }> = [];
  for (const w of WATER) {
    const n = count(w.radius), c = Math.cos(w.turn), s = Math.sin(w.turn);
    for (let tries = 0, got = 0; got < n && tries < n * 30; tries++) {
      const a = r() * Math.PI * 2, d = (near + r() * (far - near));
      // a point d times the shore ellipse (1.62 x 1.3 of the radius) out, then rotated like the lake
      const lx = Math.cos(a) * 1.62 * w.radius * d, ly = Math.sin(a) * 1.3 * w.radius * d;
      const px = lx * c - ly * s, py = lx * s + ly * c;
      const x = w.x + px, z = w.z - py;
      if (WATER.some((o) => { const dx = x - o.x, dz = -(z - o.z), oc = Math.cos(o.turn), os = Math.sin(o.turn); const u = dx * oc + dz * os, v = -dx * os + dz * oc; return (u / (1.62 * o.radius)) ** 2 + (v / (1.3 * o.radius)) ** 2 < 1.3; })) continue; // not in a lake
      out.push({ x, z, k: r() }); got++;
    }
  }
  return out;
}

function Water() {
  const items = useMemo(() => WATER.map((w) => ({ ...w, shore: new THREE.ShapeGeometry(waterOutline(w.radius * 1.12, w.seed)), pool: new THREE.ShapeGeometry(waterOutline(w.radius, w.seed)) })), []);
  useLayoutEffect(() => () => items.forEach((w) => { w.shore.dispose(); w.pool.dispose(); }), [items]);
  return (
    <group>
      {items.map((w, i) => (
        <group key={i} position={[w.x, 0, w.z]} rotation={[-Math.PI / 2, 0, w.turn]}>
          <mesh geometry={w.shore} renderOrder={-1}><meshStandardMaterial color="#b9d9a2" roughness={1} flatShading depthTest={false} depthWrite={false} /></mesh>
          <mesh geometry={w.pool} renderOrder={-0.9}><meshStandardMaterial color="#4a9fd8" roughness={0.35} flatShading depthTest={false} depthWrite={false} /></mesh>
        </group>
      ))}
    </group>
  );
}

/** Simple trees: a trunk and two stacked cones, drawn as three instanced meshes so hundreds of them cost almost nothing. */
function Trees({ count = 800, extras }: { count?: number; extras: boolean }) {
  const trunk = useRef<THREE.InstancedMesh>(null);
  const low = useRef<THREE.InstancedMesh>(null);
  const high = useRef<THREE.InstancedMesh>(null);

  const trees = useMemo(() => {
    const r = rng(11);
    const out: Array<{ x: number; z: number; s: number; tint: number }> = [];
    // groves: trees gather round a few centres, with a clear space round the launch pad and the rail
    const centres = Array.from({ length: 20 }, (_, i) => {
      // half of the groves stand behind the launch pad as the ground camera sees it (it looks toward -x, -z), so they show in the usual picture
      const view = Math.atan2(-100, -70);
      const near = i < 10;
      const a = near ? view + (r() - 0.5) * 1.8 : r() * Math.PI * 2;
      const d = near ? 170 + r() * 700 : 120 + Math.sqrt(r()) * 2200;
      return { x: Math.cos(a) * d, z: Math.sin(a) * d, spread: 70 + r() * (near ? 160 : 260) };
    });
    let guard = 0;
    while (out.length < count && guard++ < count * 20) {
      const c = centres[Math.floor(r() * centres.length)]!;
      const a = r() * Math.PI * 2, d = Math.sqrt(r()) * c.spread;
      const x = c.x + Math.cos(a) * d, z = c.z + Math.sin(a) * d;
      if (Math.hypot(x, z) < 70) continue;
      if (extras && WATER.some((w) => Math.hypot(x - w.x, z - w.z) < w.radius * 1.6 + 12)) continue; // none in the water
      // keep the line between the ground camera (70, 100) and the pad clear
      const k = Math.min(Math.max((x * 70 + z * 100) / (70 * 70 + 100 * 100), 0), 1.3);
      if (Math.hypot(x - 70 * k, z - 100 * k) < 35) continue;
      out.push({ x, z, s: 1.1 + r() * 1.3, tint: r() });
    }
    // trees gather round the water too: more round a lake, a few round a pond
    if (extras) for (const p of shorePoints((rad) => Math.round(rad / 2.2) + 18, 1.15, 1.9, 77)) out.push({ x: p.x, z: p.z, s: 1 + p.k * 1.4, tint: p.k });
    return out;
  }, [count, extras]);

  const geo = useMemo(() => {
    const t = new THREE.CylinderGeometry(0.28, 0.4, 2.2, 6); t.translate(0, 1.1, 0);
    const a = new THREE.ConeGeometry(2.5, 6, 7); a.translate(0, 4.8, 0);
    const b = new THREE.ConeGeometry(1.8, 5, 7); b.translate(0, 7.1, 0);
    return { t, a, b };
  }, []);

  useLayoutEffect(() => {
    const m = new THREE.Matrix4(), q = new THREE.Quaternion(), p = new THREE.Vector3(), sc = new THREE.Vector3(), col = new THREE.Color();
    trees.forEach((tr, i) => {
      p.set(tr.x, 0, tr.z); sc.set(tr.s, tr.s, tr.s); m.compose(p, q, sc);
      trunk.current?.setMatrixAt(i, m); low.current?.setMatrixAt(i, m); high.current?.setMatrixAt(i, m);
      col.set('#2f6b3a').lerp(new THREE.Color('#4f8a3c'), tr.tint * 0.8);
      low.current?.setColorAt(i, col); high.current?.setColorAt(i, col);
    });
    for (const mesh of [trunk.current, low.current, high.current]) if (mesh) { mesh.instanceMatrix.needsUpdate = true; if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true; }
  }, [trees]);

  useLayoutEffect(() => () => { geo.t.dispose(); geo.a.dispose(); geo.b.dispose(); }, [geo]);

  return (
    <group>
      <instancedMesh ref={trunk} args={[geo.t, undefined, trees.length]} frustumCulled={false}><meshStandardMaterial color="#6b4a2f" roughness={1} /></instancedMesh>
      <instancedMesh ref={low} args={[geo.a, undefined, trees.length]} frustumCulled={false}><meshStandardMaterial roughness={0.95} flatShading /></instancedMesh>
      <instancedMesh ref={high} args={[geo.b, undefined, trees.length]} frustumCulled={false}><meshStandardMaterial roughness={0.95} flatShading /></instancedMesh>
    </group>
  );
}

/** A ring of low mountains round the horizon, some with snow on top. They sit just inside the edge of the ground. */
function Mountains() {
  const peaks = useMemo(() => {
    const r = rng(5);
    const out: Array<{ x: number; z: number; radius: number; height: number; snow: boolean; shade: number }> = [];
    const n = 26;
    for (let i = 0; i < n; i++) {
      const a = (i / n) * Math.PI * 2 + (r() - 0.5) * 0.12;
      const d = 7300 + r() * 1100;
      const height = 450 + r() * r() * 1700 + (Math.abs(Math.sin(a * 1.7)) * 400); // a few tall ones among lower hills
      out.push({ x: Math.cos(a) * d, z: Math.sin(a) * d, radius: height * (1.1 + r() * 0.7) + 500, height, snow: height > 1100, shade: r() });
    }
    return out;
  }, []);
  return (
    <group>
      {peaks.map((p, i) => (
        <group key={i} position={[p.x, 0, p.z]} rotation={[0, i * 1.3, 0]}>
          <mesh position={[0, p.height / 2 - 4, 0]}>
            <coneGeometry args={[p.radius, p.height, 7, 1]} />
            <meshStandardMaterial color={new THREE.Color('#6d869e').lerp(new THREE.Color('#4f6f6a'), p.shade * 0.7)} roughness={1} flatShading fog={false} />
          </mesh>
          {p.snow && (
            // a smaller cone with the same slope, 2% larger than the mountain's own, so it sits just outside the rock instead of inside it
            <mesh position={[0, p.height - 4 + p.height * 0.005 - p.height * 0.153, 0]}>
              <coneGeometry args={[p.radius * 0.3 * 1.02, p.height * 0.3 * 1.02, 7, 1]} />
              <meshStandardMaterial color="#f4f8fb" roughness={0.9} flatShading fog={false} />
            </mesh>
          )}
        </group>
      ))}
    </group>
  );
}

/** Trees round the launch site and mountains in the distance, so there is something to judge size and speed against. */
/** Low, rounded bushes along the shore: one lumpy low-poly ball each, in a few greens. */
function Bushes() {
  const mesh = useRef<THREE.InstancedMesh>(null);
  const bushes = useMemo(() => shorePoints((rad) => Math.round(rad / 1.6) + 18, 1.08, 1.5, 91), []);
  const geo = useMemo(() => { const g = new THREE.IcosahedronGeometry(1, 0); g.scale(1, 0.62, 1); g.translate(0, 0.45, 0); return g; }, []);
  useLayoutEffect(() => {
    const m = new THREE.Matrix4(), q = new THREE.Quaternion(), p = new THREE.Vector3(), sc = new THREE.Vector3(), col = new THREE.Color();
    bushes.forEach((b, i) => {
      const s = 1.1 + b.k * 1.7;
      p.set(b.x, 0, b.z); sc.set(s, s, s); q.setFromAxisAngle(new THREE.Vector3(0, 1, 0), b.k * 20); m.compose(p, q, sc);
      mesh.current?.setMatrixAt(i, m);
      col.set('#3f7d3a').lerp(new THREE.Color(b.k > 0.7 ? '#9bb23c' : '#6aa04a'), 0.35 + b.k * 0.5);
      mesh.current?.setColorAt(i, col);
    });
    if (mesh.current) { mesh.current.instanceMatrix.needsUpdate = true; if (mesh.current.instanceColor) mesh.current.instanceColor.needsUpdate = true; }
  }, [bushes]);
  useLayoutEffect(() => () => geo.dispose(), [geo]);
  return <instancedMesh ref={mesh} args={[geo, undefined, bushes.length]} frustumCulled={false}><meshStandardMaterial roughness={1} flatShading /></instancedMesh>;
}

export function Scenery() {
  const extras = useSettings((s) => s.sceneryExtras);
  return (
    <>
      {extras && <Mountains />}
      {extras && <Water />}
      {extras && <Bushes />}
      {extras && <Trees extras={extras} />}
    </>
  );
}
