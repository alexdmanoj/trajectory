import { useFrame } from '@react-three/fiber';
import { useEffect, useLayoutEffect, useMemo, useRef } from 'react';
import * as THREE from 'three';
import { seeded } from '../../engine/land';
import type { SimResult } from '../../engine/sim';
import { makeTerrain, noise2, type Terrain } from '../../engine/terrain';
import { drawnGround, groundGrain, spectator, treeGeometry, tuftGeometry } from './Land';
import { inLake, shorePoints, WATER, waterOutline } from './Scenery';
import { drawnWater } from './water';
import { grassSkin, waveNormal } from './textures';
import type { Detail } from './real/detail';
import { RealField } from './real/field';

const ease = (x: number, a: number, b: number) => { const t = Math.min(Math.max((x - a) / (b - a), 0), 1); return t * t * (3 - 2 * t); };
const tone = (c: string) => new THREE.Color(c);

/** The land out to the mountains, coloured as meadow, wood, rock or snow. */
export function landGeometry(land: Terrain): THREE.BufferGeometry {
    const { rings, around, heights } = land, w = around + 1, n = rings.length * w, pos = new Float32Array(n * 3), col = new Float32Array(n * 3), uv = new Float32Array(n * 2), idx: number[] = [];
    for (let i = 0; i < rings.length; i++) for (let j = 0; j < w; j++) {
      const k = i * w + j, a = ((j % around) / around) * Math.PI * 2; pos[k * 3] = Math.cos(a) * rings[i]!; pos[k * 3 + 1] = heights[k]! - 0.02; pos[k * 3 + 2] = Math.sin(a) * rings[i]!;
      if (i && j) idx.push(k - w - 1, k - w, k, k - w - 1, k, k - 1);
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(pos, 3)); g.setIndex(idx); g.computeVertexNormals();
    const nor = g.getAttribute('normal') as THREE.BufferAttribute, c = new THREE.Color(), lawn = tone('#c6cba6'), dry = tone('#d9cf9f'), wood = tone('#6f8a5c'), rock = tone('#a9a39a'), dark = tone('#7f7b78'), snow = tone('#ffffff');
    for (let k = 0; k < n; k++) {
      if (k % w === around) { nor.setXYZ(k, nor.getX(k - around), nor.getY(k - around), nor.getZ(k - around)); } // where the ring closes
      const x = pos[k * 3]!, y = pos[k * 3 + 1]!, z = pos[k * 3 + 2]!, up = nor.getY(k), field = noise2(x / 260 + 9, z / 260 + 5), patch = noise2(x / 90, z / 90);
      c.copy(lawn).lerp(dry, ease(field, 0.45, 0.8) * 0.8).lerp(wood, ease(patch, 0.72, 0.9) * 0.35);
      const high = y + (patch - 0.5) * 260; // the lines between woods, rock and snow wander
      c.lerp(wood, ease(high, 40, 170)).lerp(rock, Math.max(ease(high, 480, 760), ease(1 - up, 0.24, 0.4) * ease(high, 60, 260))).lerp(dark, ease(1 - up, 0.32, 0.55) * ease(high, 200, 500) * 0.7).lerp(snow, ease(high, 930, 1180) * ease(up, 0.55, 0.8));
      col[k * 3] = c.r; col[k * 3 + 1] = c.g; col[k * 3 + 2] = c.b; uv[k * 2] = x; uv[k * 2 + 1] = z;
    }
    g.setAttribute('color', new THREE.BufferAttribute(col, 3)); g.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
    return g;
}

/** Grass, woods, rock and snow on one piece of land, all the way out to the mountains. */
function Land({ land }: { land: Terrain }) {
  const geo = useMemo(() => landGeometry(land), [land]);
  useEffect(() => () => geo.dispose(), [geo]);
  const mat = useMemo(() => {
    const s = grassSkin(), m = new THREE.MeshStandardMaterial({ vertexColors: true, map: s.map, roughnessMap: s.rough, normalMap: s.normal, roughness: 1, normalScale: new THREE.Vector2(0.9, 0.9), envMapIntensity: 0.7 });
    m.onBeforeCompile = (q) => {
      q.uniforms.grain = { value: groundGrain() };
      // the picture of grass is laid at three sizes over each other, so nobody can see it repeat; from afar and on rock only the large ones are left
      q.vertexShader = q.vertexShader.replace('#include <common>', '#include <common>\nvarying vec2 vSpot; varying float vHigh; varying float vZoom;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvZoom = 1.0 / projectionMatrix[1][1]; vSpot = position.xz; vHigh = position.y;').replace('#include <uv_vertex>', '#include <uv_vertex>\nvMapUv = uv * 0.55; vNormalMapUv = uv * 0.55; vRoughnessMapUv = uv * 0.55;');
      q.fragmentShader = q.fragmentShader.replace('#include <common>', '#include <common>\nuniform sampler2D grain; varying vec2 vSpot; varying float vHigh; varying float vZoom;')
        .replace('#include <map_fragment>', `
          float away = length(vViewPosition) * 2.414 * vZoom, close = 1.0 - smoothstep(6.0, 130.0, away), stone = smoothstep(120.0, 620.0, vHigh);
          mat2 r1 = mat2(0.8, 0.6, -0.6, 0.8), r2 = mat2(0.28, -0.96, 0.96, 0.28);
          vec3 fineC = texture2D(map, vMapUv).rgb, midC = texture2D(map, r1 * vSpot * 0.071).rgb, wideC = texture2D(map, r2 * vSpot * 0.0083).rgb;
          vec3 mean = vec3(0.235, 0.29, 0.105);
          // seen almost edge on, a texture only smears into stripes: fade it to its own average
          float edge = smoothstep(0.012, 0.09, abs(dot(normalize(vNormal), normalize(vViewPosition)))); edge = max(edge, stone);
          midC = mix(mean, midC, edge); wideC = mix(mean, wideC, 0.35 + 0.65 * edge); close *= edge;
          vec3 lay = mix(mean, fineC, 0.35 + 0.65 * close) * mix(vec3(1.0), midC / mean, 0.5) * mix(vec3(1.0), wideC / mean, 0.42);
          float grey = dot(lay, vec3(0.3, 0.6, 0.1)) * 1.5;
          // rock is broken up by gullies that run downhill and by cracks at every size
          float crag = texture2D(grain, vec2(vSpot.x * 0.0011, vHigh * 0.0006 + vSpot.y * 0.0011)).r * 0.5 + texture2D(grain, vSpot.yx * 0.0037).r * 0.3 + texture2D(grain, vSpot * 0.013).r * 0.2;
          diffuseColor.rgb *= mix(lay, vec3(grey * 0.55 + 0.17) * (0.42 + 1.15 * smoothstep(0.24, 0.76, crag)), stone);`)
        .replace('#include <normal_fragment_maps>', `vec3 smoothN = normal;
          #include <normal_fragment_maps>
          normal = normalize(mix(smoothN, normal, 0.15 + 0.85 * close));`)
        // haze lies low: mountain tops stand clear of it
        .replace('#include <fog_fragment>', '#ifdef USE_FOG\n gl_FragColor.rgb = mix(gl_FragColor.rgb, fogColor, (1.0 - exp(-fogDensity * fogDensity * vFogDepth * vFogDepth)) * (1.0 - 0.3 * smoothstep(150.0, 1500.0, vHigh)));\n#endif');
    };
    return m;
  }, []);
  useEffect(() => () => mat.dispose(), [mat]);
  return <mesh geometry={geo} material={mat} renderOrder={-3} />;
}

/** Leaves lit by the sun, with ragged edges close by. */
function leaves(): THREE.MeshStandardMaterial {
  const m = new THREE.MeshStandardMaterial({ roughness: 0.92, envMapIntensity: 1.1 });
  m.onBeforeCompile = (s) => {
    s.uniforms.grain = { value: groundGrain() };
    s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nattribute float leaf; varying float vLeaf; varying vec3 vOut; varying vec3 vAt; varying float vFace; varying float vAway;')
      .replace('#include <fog_vertex>', `#include <fog_vertex>
        vLeaf = leaf; vOut = normalize(mat3(instanceMatrix) * normal); vAt = (instanceMatrix * vec4(position, 1.0)).xyz; vAway = length(mvPosition.xyz) * 2.414 / projectionMatrix[1][1];
        vFace = abs(dot(normalize(normalMatrix * mat3(instanceMatrix) * normal), normalize(mvPosition.xyz)));`);
    s.fragmentShader = s.fragmentShader.replace('#include <common>', '#include <common>\nuniform sampler2D grain; varying float vLeaf; varying vec3 vOut; varying vec3 vAt; varying float vFace; varying float vAway;')
      .replace('#include <color_fragment>', `#include <color_fragment>
        vec3 w = abs(vOut); w /= w.x + w.y + w.z; vec3 q = vAt * 0.32;
        float n = texture2D(grain, q.zy).r * w.x + texture2D(grain, q.xz).r * w.y + texture2D(grain, q.xy).r * w.z, near = 1.0 - smoothstep(120.0, 500.0, vAway);
        if (vLeaf > 0.5 && vFace < (n - 0.28) * 1.15 * near) discard;
        diffuseColor.rgb = mix(vec3(0.09, 0.062, 0.04), diffuseColor.rgb * (0.72 + 0.4 * vOut.y) * (1.0 + (n - 0.5) * 2.1 * mix(0.35, 1.0, near)), step(0.5, vLeaf));`);
  };
  m.customProgramCacheKey = () => 'field-leaves';
  return m;
}

interface Stand { x: number; y: number; z: number; wide: number; tall: number; turn: number; colour: THREE.Color }
function Crowd({ items, geometry, material, shadow }: { items: Stand[]; geometry: THREE.BufferGeometry; material: THREE.Material; shadow?: boolean }) {
  const mesh = useRef<THREE.InstancedMesh>(null);
  useLayoutEffect(() => {
    const m = mesh.current; if (!m) return;
    const o = new THREE.Object3D();
    items.forEach((t, i) => { o.position.set(t.x, t.y, t.z); o.rotation.y = t.turn; o.scale.set(t.wide, t.tall, t.wide); o.updateMatrix(); m.setMatrixAt(i, o.matrix); m.setColorAt(i, t.colour); });
    m.instanceMatrix.needsUpdate = true; if (m.instanceColor) m.instanceColor.needsUpdate = true; m.computeBoundingSphere();
  }, [items]);
  return items.length ? <instancedMesh key={items.length} ref={mesh} args={[geometry, material, items.length]} receiveShadow={shadow} /> : null;
}

/** Groves and single trees, and bushes along the water. `down` is where the flight ends. */
export function woodsOf(land: Terrain, eye: [number, number], down: [number, number], most: number): Stand[] {
    const r = seeded(11), all: Stand[] = [], kinds = ['#5a7040', '#68793f', '#76834a', '#506743', '#858750'].map(tone), view = Math.atan2(-eye[1], -eye[0]);
    // clear of the pad, of the landing spot, and of the lines along which people look
    const seen = ([ax, az]: [number, number], [bx, bz]: [number, number], x: number, z: number, room: number) => { const dx = bx - ax, dz = bz - az, l = dx * dx + dz * dz || 1, k = Math.min(Math.max(((x - ax) * dx + (z - az) * dz) / l, 0), 1); return Math.hypot(x - ax - dx * k, z - az - dz * k) < room; };
    const add = (x: number, z: number, s: number) => {
      if (Math.hypot(x, z) < 70 || seen([0, 0], down, x, z, 34) || seen(eye, [0, 0], x, z, 26) || seen(eye, down, x, z, 20)) return;
      if (WATER.some((w) => Math.hypot(x - w.x, z - w.z) < w.radius * 1.75 + 8)) return;
      const c = kinds[Math.floor(r() * kinds.length)]!.clone(); c.offsetHSL((r() - 0.5) * 0.03, (r() - 0.5) * 0.08, (r() - 0.5) * 0.05);
      all.push({ x, z, y: land.at(x, z) - 0.15, wide: s * (4.6 + r() * 3.4), tall: s * (8 + r() * 6), turn: r() * 6.28, colour: c });
    };
    for (let g = 0; g < 74; g++) {
      const front = g < 34, a = front ? view + (r() - 0.5) * 1.9 : r() * 6.28, d = front ? 130 + r() ** 1.4 * 1700 : 110 + Math.sqrt(r()) * 2900, wide = 26 + r() * (d > 900 ? 210 : 90), long = 0.35 + r() * 0.65, t = r() * 3.14, n = Math.round((most / 74) * (0.4 + r() * 1.2));
      for (let i = 0; i < n; i++) { const q = r() * 6.28, m = Math.sqrt(r()) * wide, u = Math.cos(q) * m, v = Math.sin(q) * m * long; add(Math.cos(a) * d + u * Math.cos(t) - v * Math.sin(t), Math.sin(a) * d + u * Math.sin(t) + v * Math.cos(t), 0.7 + r() * 0.55); }
    }
    for (const p of shorePoints((rad) => Math.round(rad / 2.2) + 18, 1.2, 1.9, 77)) add(p.x, p.z, 0.6 + p.k * 0.6);
    for (const p of shorePoints((rad) => Math.round(rad / 1.4) + 18, 1.08, 1.45, 91)) all.push({ x: p.x, z: p.z, y: land.at(p.x, p.z) - 0.1, wide: 1.3 + p.k * 1.6, tall: 1.4 + p.k * 1.5, turn: p.k * 20, colour: kinds[Math.floor(p.k * 4.99)]!.clone() });
    return all;
}

function Woods({ land, eye, down, most }: { land: Terrain; eye: [number, number]; down: [number, number]; most: number }) {
  const [near, far] = useMemo(() => {
    const all = woodsOf(land, eye, down, most);
    const close = (t: Stand) => Math.min(Math.hypot(t.x, t.z), Math.hypot(t.x - down[0], t.z - down[1])) < 420;
    return [all.filter(close), all.filter((t) => !close(t))];
  }, [land, eye, down, most]);
  const kit = useMemo(() => ({ near: treeGeometry([[0, 0.68, 0, 0.62], [0.42, 0.5, 0.22, 0.42], [-0.36, 0.52, 0.3, 0.44], [0.02, 0.5, -0.44, 0.42]], true, 2), far: treeGeometry([[0.05, 0.6, 0, 0.68], [-0.3, 0.48, 0.3, 0.46]], false, 1), mat: leaves() }), []);
  useEffect(() => () => { kit.near.dispose(); kit.far.dispose(); kit.mat.dispose(); }, [kit]);
  return <><Crowd items={near} geometry={kit.near} material={kit.mat} /><Crowd items={far} geometry={kit.far} material={kit.mat} /></>;
}

/** Tufts round the pad and round the place where the rocket comes down. */
function Tufts({ spots, eye }: { spots: Array<[number, number]>; eye: [number, number] }) {
  const mesh = useRef<THREE.InstancedMesh>(null), geo = useMemo(tuftGeometry, []), EACH = 5200;
  useEffect(() => () => geo.dispose(), [geo]);
  const mat = useMemo(() => {
    const m = new THREE.MeshStandardMaterial({ vertexColors: true, side: THREE.DoubleSide, roughness: 1, envMapIntensity: 0.6 });
    // blades are lit like the ground they stand on, or half of them would be black
    m.onBeforeCompile = (s) => { s.vertexShader = s.vertexShader.replace('#include <beginnormal_vertex>', 'vec3 objectNormal = vec3(0.0, 1.0, 0.0);'); s.fragmentShader = s.fragmentShader.replace('#include <normal_fragment_begin>', 'vec3 normal = normalize(vNormal); vec3 nonPerturbedNormal = normal; float faceDirection = 1.0;'); };
    m.customProgramCacheKey = () => 'tufts';
    return m;
  }, []);
  useEffect(() => () => mat.dispose(), [mat]);
  useLayoutEffect(() => {
    const m = mesh.current; if (!m) return;
    const o = new THREE.Object3D(), r = seeded(9), a = tone('#5f7a30'), b = tone('#8f9550'), c = new THREE.Color();
    spots.forEach(([x, z], s) => { for (let i = 0; i < EACH; i++) { 
      const long = i > EACH * 0.6, q = r() * 6.28, d = 0.35 + 24 * r() ** 1.35, l = Math.hypot(x - eye[0], z - eye[1]) || 1, fx = (x - eye[0]) / l, fz = (z - eye[1]) / l, on = -14 + 130 * r() ** 1.3, off = (r() - 0.5) * 2 * (3.5 + Math.max(on, 0) * 0.1);
      if (long && Math.hypot(on, off) < 0.4) continue;
      const k = (0.6 + r() * 0.95) * (long ? 1 + Math.max(on, 0) * 0.018 : 1); // some stand along the line the spectator looks down, whose long lens would show bare ground
      o.position.set(x + (long ? fx * on - fz * off : Math.cos(q) * d), -0.015, z + (long ? fz * on + fx * off : Math.sin(q) * d)); o.rotation.y = r() * 6.28; o.scale.set(k, k * (0.7 + r() * 0.7), k); o.updateMatrix(); m.setMatrixAt(s * EACH + i, o.matrix); m.setColorAt(s * EACH + i, c.copy(a).lerp(b, r() ** 2).multiplyScalar(0.8 + r() * 0.5)); } });
    m.instanceMatrix.needsUpdate = true; if (m.instanceColor) m.instanceColor.needsUpdate = true;
  }, [spots, eye]);
  return <instancedMesh key={spots.length} ref={mesh} args={[geo, mat, EACH * spots.length]} receiveShadow frustumCulled={false} />;
}

/** How high the water of the lakes is drawn, m: far away it would flicker into the ground if it lay right on it. */
const LAKE_TOP = 0.3;
function Lakes() {
  const items = useMemo(() => WATER.map((w) => ({ ...w, pool: new THREE.ShapeGeometry(waterOutline(w.radius, w.seed, true)), shore: new THREE.ShapeGeometry(waterOutline(w.radius * 1.07, w.seed, true)) })), []);
  useEffect(() => () => items.forEach((w) => { w.pool.dispose(); w.shore.dispose(); }), [items]);
  const waves = useMemo(() => { const t = waveNormal().clone(); t.repeat.set(1 / 14, 1 / 14); return t; }, []);
  useFrame((s) => { waves.offset.set(s.clock.elapsedTime * 0.012, s.clock.elapsedTime * 0.007); });
  return <>{items.map((w, i) => (
    <group key={i} position={[w.x, 0, w.z]} rotation={[-Math.PI / 2, 0, w.turn]}>
      <mesh geometry={w.shore} position={[0, 0, 0.1]}><meshStandardMaterial color="#8f8462" roughness={0.95} /></mesh>
      <mesh geometry={w.pool} position={[0, 0, LAKE_TOP]}><meshPhysicalMaterial color="#23424d" roughness={0.12} normalMap={waves} normalScale={new THREE.Vector2(0.35, 0.35)} envMapIntensity={1.7} /></mesh>
    </group>
  ))}</>;
}

/** The field a flight happens in when no real place is chosen. */
export function Field({ result, roam, extras, fine, grass, detail }: { detail: Detail; result: SimResult; /** a rocket steered by hand can come down this much further out than predicted, m */ roam: number; extras: boolean; fine: boolean; grass: boolean }) {
  const { land, down, eye } = useMemo(() => {
    const tr = result.track!, last = tr.t.length - 1;
    let far = 0;
    for (let i = 0; i <= last; i += 4) far = Math.max(far, Math.hypot(tr.x[i]!, tr.y[i]!));
    for (const d of result.staging?.drops ?? []) for (const p of d.path) far = Math.max(far, Math.hypot(p.x, p.y));
    const down: [number, number] = [tr.x[last]!, tr.y[last]!], eye = spectator(1, result.apogee);
    return { land: makeTerrain(Math.min(Math.max(420, Math.hypot(...down) + 120, far + 60, roam ? far + roam : 0), 12000), WATER, fine), down, eye };
  }, [result, roam, fine]);
  useEffect(() => { drawnGround.at = land.at; return () => { drawnGround.at = () => 0; }; }, [land]);
  useEffect(() => { if (extras) drawnWater.set((x, z) => (inLake(x, z) ? LAKE_TOP : null)); return () => drawnWater.set(null); }, [extras]);
  const spots = useMemo<Array<[number, number]>>(() => (Math.hypot(...down) > 18 ? [[0, 0], down] : [[0, 0]]), [down]);
  if (detail.real) return <RealField land={land} eye={eye} down={down} spots={spots} extras={extras} detail={detail} />;
  return (
    <>
      <Land land={land} />
      {extras && <Lakes />}
      {extras && <Woods land={land} eye={eye} down={down} most={fine ? 2100 : 800} />}
      {grass && <Tufts spots={spots} eye={eye} />}
    </>
  );
}

