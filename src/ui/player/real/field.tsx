import { useEffect, useMemo, useRef } from 'react';
import * as THREE from 'three';
import { seeded } from '../../../engine/land';
import type { Terrain } from '../../../engine/terrain';
import { landGeometry, woodsOf } from '../Field';
import { groundGrain } from '../Land';
import { WATER as LAKES, waterOutline } from '../Scenery';
import { grassSkin } from '../textures';
import type { Detail } from './detail';
import { WATER, waveMap } from './ground';
import { litMaterial } from './light';
import { forEye, Meadow, Trees, type Stand, type Tuft } from './plants';
import { shadowsAt, useCaster } from './shadows';

/** The made-up field in the light of the realistic view: meadows, woods, rock and snow out to the mountains. */
function Land({ land }: { land: Terrain }) {
  const ref = useRef<THREE.Mesh>(null), geo = useMemo(() => landGeometry(land), [land]);
  useEffect(() => () => geo.dispose(), [geo]);
  const mat = useMemo(() => {
    const s = grassSkin();
    return litMaterial('field', { vertexColors: true, map: s.map }, {
      uniforms: { grain: { value: groundGrain() }, bladeN: { value: s.normal } },
      vertexTop: 'varying vec2 vSpot; varying float vZoom;', vertex: 'vSpot = position.xz; vZoom = 2.414 / projectionMatrix[1][1];',
      top: 'uniform sampler2D grain, bladeN; varying vec2 vSpot; varying float vZoom; float vAway, stone;',
      albedo: `vAway = length(vWorldAt - cameraPosition) * vZoom; stone = smoothstep(120.0, 620.0, vWorldAt.y); float close = 1.0 - smoothstep(6.0, 130.0, vAway);
        mat2 r1 = mat2(0.8, 0.6, -0.6, 0.8), r2 = mat2(0.28, -0.96, 0.96, 0.28); vec3 mean = vec3(0.235, 0.29, 0.105);
        vec3 fineC = texture2D(map, vSpot * 0.55).rgb, midC = texture2D(map, r1 * vSpot * 0.071).rgb, wideC = texture2D(map, r2 * vSpot * 0.0083).rgb;
        float edge = max(smoothstep(0.012, 0.09, abs(dot(normalize(vWorldN), normalize(cameraPosition - vWorldAt)))), stone); midC = mix(mean, midC, edge); wideC = mix(mean, wideC, 0.35 + 0.65 * edge); close *= edge;
        vec3 lay = mix(mean, fineC, 0.3 + 0.7 * close) * mix(vec3(1.0), midC / mean, 0.5) * mix(vec3(1.0), wideC / mean, 0.42); float grey = dot(lay, vec3(0.3, 0.6, 0.1)) * 1.5;
        float crag = texture2D(grain, vec2(vSpot.x * 0.0011, vWorldAt.y * 0.0006 + vSpot.y * 0.0011)).r * 0.5 + texture2D(grain, vSpot.yx * 0.0037).r * 0.3 + texture2D(grain, vSpot * 0.013).r * 0.2;
        diffuseColor.rgb = vColor * mix(lay, vec3(grey * 0.55 + 0.17) * (0.42 + 1.15 * smoothstep(0.24, 0.76, crag)), stone) * mix(1.0, 0.95, stone);`,
      normal: 'if (vAway < 60.0) { vec2 b = texture2D(bladeN, vSpot * 0.55).xy - 0.5; N = normalize(N + vec3(b.x, 0.0, -b.y) * (1.0 - smoothstep(4.0, 60.0, vAway)) * 1.1); }',
    });
  }, []);
  useEffect(() => () => mat.dispose(), [mat]);
  useCaster(ref, geo);
  return <mesh ref={ref} geometry={geo} material={mat} renderOrder={-3} />;
}

function Lakes() {
  const items = useMemo(() => LAKES.map((w) => ({ ...w, pool: new THREE.ShapeGeometry(waterOutline(w.radius, w.seed, true)), shore: new THREE.ShapeGeometry(waterOutline(w.radius * 1.07, w.seed, true)) })), []);
  const mats = useMemo(() => ({
    shore: litMaterial('shore', { color: '#8a7f60' }),
    pool: litMaterial('lake', { color: '#ffffff' }, { uniforms: { waves: { value: waveMap() } }, top: `uniform float time; uniform vec3 wind;\n#define windy wind\n${WATER}`, after: 'lit = waterLight(vWorldAt, toEye, vec3(0.012, 0.03, 0.034), sunny, length(vWorldAt - cameraPosition));' }),
  }), []);
  useEffect(() => () => { items.forEach((w) => { w.pool.dispose(); w.shore.dispose(); }); mats.shore.dispose(); mats.pool.dispose(); }, [items, mats]);
  return <>{items.map((w, i) => <group key={i} position={[w.x, 0, w.z]} rotation={[-Math.PI / 2, 0, w.turn]}><mesh geometry={w.shore} position={[0, 0, 0.1]} material={mats.shore} /><mesh geometry={w.pool} position={[0, 0, 0.3]} material={mats.pool} /></group>)}</>;
}

function Woods({ land, eye, down, detail }: { land: Terrain; eye: [number, number]; down: [number, number]; detail: Detail }) {
  const items = useMemo(() => {
    const r = seeded(37), from = (t: { x: number; z: number }) => Math.min(Math.hypot(t.x, t.z), Math.hypot(t.x - down[0], t.z - down[1]));
    return woodsOf(land, eye, down, Math.min(detail.trees, 9000)).map((t): Stand & { d: number } => { const bush = t.tall < 4, high = t.y > 60; return { ...t, wide: t.wide * (bush ? 1 : 0.95), y: t.y - (bush ? 0.35 * t.tall : 0), colour: t.colour.clone().multiplyScalar(0.62), kind: high && r() < 0.75 ? 2 : r() < 0.5 ? 0 : 1, d: from(t) }; }).sort((a, b) => a.d - b.d);
  }, [land, eye, down, detail]);
  return <Trees items={items} close={close} most={detail.whole} />;
}
const close = (t: Stand) => (t as Stand & { d: number }).d < 230;

function Tufts({ land, spots, eye, detail }: { land: Terrain; spots: Array<[number, number]>; eye: [number, number]; detail: Detail }) {
  const tufts = useMemo(() => {
    const out: Tuft[] = [], r = seeded(9), a = new THREE.Color('#7d8f4c'), b = new THREE.Color('#a8a566'), each = Math.floor(detail.grass / spots.length);
    for (const [x, z] of spots) for (let i = 0; i < each; i++) {
      // some stand along the line the spectator looks down, whose long lens would show bare ground
      const long = i > each * 0.62, q = r() * 6.28, d = 0.7 + 50 * r() ** 1.12, l = Math.hypot(x - eye[0], z - eye[1]) || 1, fx = (x - eye[0]) / l, fz = (z - eye[1]) / l, on = -14 + 130 * r() ** 1.3, off = (r() - 0.5) * 2 * (4 + Math.max(on, 0) * 0.12);
      const px = x + (long ? fx * on - fz * off : Math.cos(q) * d), pz = z + (long ? fz * on + fx * off : Math.sin(q) * d), away = Math.hypot(px - x, pz - z);
      if (away < 0.6) continue;
      out.push({ x: px, y: land.at(px, pz), z: pz, k: (0.7 + r() * 0.7) * (0.26 + 0.44 * Math.min(Math.max((away - 1) / 9, 0), 1) + Math.min(away / 70, 0.6)), colour: a.clone().lerp(b, r() ** 2).multiplyScalar(0.42 + r() * 0.24) });
    }
    return forEye(out, eye);
  }, [land, spots, eye, detail]);
  return <Meadow tufts={tufts} />;
}

export function RealField({ land, eye, down, spots, extras, detail }: { land: Terrain; eye: [number, number]; down: [number, number]; spots: Array<[number, number]>; extras: boolean; detail: Detail }) {
  useEffect(() => { shadowsAt(new THREE.Vector3(0, 0, 0), new THREE.Vector3(down[0], land.at(...down), down[1])); }, [land, down]);
  return <><Land land={land} />{extras && <Lakes />}{extras && <Woods land={land} eye={eye} down={down} detail={detail} />}<Tufts land={land} spots={spots} eye={eye} detail={detail} /></>;
}
