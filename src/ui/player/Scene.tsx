import { canChute, canSatsOf } from '../../engine/cansat';
import { Html, Line, OrbitControls } from '@react-three/drei';
import { Canvas, useFrame, useThree } from '@react-three/fiber';
import { useEffect, useMemo, useRef, useState } from 'react';
import * as THREE from 'three';
import { analyze } from '../../engine/analysis';
import { motorMounts, type Parachute, type Rocket } from '../../engine/model';
import { kitFeet, landerOf } from '../../engine/lander';
import { sampleTrack, indexAt, visualLean, visualPitch, TOPPLE, topples } from '../../engine/playback';
import type { SimResult, StagingInfo } from '../../engine/sim';
import { getMotor, thrustAt, type Motor } from '../../engine/motors';
import { without } from '../../engine/staging';
import { useDesign } from '../../store/design';
import { useFlightLog } from '../../store/flightlog';
import { useLaunch } from '../../store/launch';
import { useEffectiveWind } from '../../store/effectiveWind';
import { usePlayer, type CameraMode, type Flown } from '../../store/player';
import { useRealSite } from '../../store/realsite';
import { groundToPlane } from '../../engine/geo';
import { compassName } from '../../engine/weather';
import { Heading, SatelliteGround, mapFrame } from './SatelliteGround';
import { useTumbles } from '../useTumbles';
import { SceneInputContext, useSceneClock, useSceneInput, type SceneInput } from './sceneInput';
import { useSettings } from '../../store/settings';
import { finsBelow, RocketModel, useRocketGeometry } from '../RocketModel';
import { Scenery } from './Scenery';
import { SkyExtras } from './SkyExtras';
import { Birds } from './Birds';
import { useExtensions } from '../../store/extensions';
import { WhistleSound, whistleLevel } from './whistleSound';
import { whistleFor, whistlePitch } from '../../engine/geometry';

const SMOKE_LIFE = 14; // seconds of simulated time a puff lives
const MAX_PUFFS = 700;

/** Speed colour ramp: blue (slow) → green → yellow → orange (fast). */
const RAMP = ['#2b6fd6', '#19a974', '#f2b01e', '#e8590c'].map((c) => new THREE.Color(c));
function speedColor(k: number, out = new THREE.Color()): THREE.Color {
  const x = Math.min(Math.max(k, 0), 1) * (RAMP.length - 1);
  const i = Math.min(Math.floor(x), RAMP.length - 2);
  return out.copy(RAMP[i]!).lerp(RAMP[i + 1]!, x - i);
}

function Ground({ colour, grid }: { colour?: string; grid?: [string, string] }) {
  return (
    <group>
      <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, -0.02, 0]} renderOrder={-3}>
        <circleGeometry args={[9000, 64]} />
        <meshStandardMaterial color={colour ?? '#7da768'} roughness={1} />
      </mesh>
      <gridHelper args={[1000, 100, grid?.[0] ?? '#5f8c4d', grid?.[1] ?? '#6c9857']} position={[0, 0.01, 0]} renderOrder={-2} />
    </group>
  );
}

const clampN = (x: number, lo: number, hi: number) => Math.min(Math.max(x, lo), hi);
/** How high the deflector plate stands above the grass. It grows with the rod, as on the real pads: a rod of about a metre stands on a plate a hand's width up. */
const padLift = (rail: number) => 0.11 * clampN(rail, 0.9, 3);

/** One leg of the pad: two thin rails with cross-bars (the cut-out look of the real steel legs), from under the plate down and out to a flat foot. `angle` is the way round the pad. */
function PadLeg({ angle, from, to, w, mat }: { angle: number; from: [number, number]; to: [number, number]; w: number; mat: JSX.Element }) {
  const dx = to[0] - from[0], dy = to[1] - from[1], len = Math.hypot(dx, dy), t = 0.005;
  const rungs = Math.max(4, Math.round(len / (w * 1.5)));
  return (
    <group rotation={[0, angle, 0]}>
      <group position={[from[0], from[1], 0]} rotation={[0, 0, Math.atan2(dy, dx)]}>
        {[-1, 1].map((s) => <mesh key={s} position={[len / 2, 0, (s * w) / 2]}><boxGeometry args={[len, t, t * 1.4]} />{mat}</mesh>)}
        {Array.from({ length: rungs }, (_, i) => <mesh key={i} position={[((i + 0.5) * len) / rungs, 0, 0]}><boxGeometry args={[t * 0.9, t, w]} />{mat}</mesh>)}
      </group>
      <mesh position={[to[0], to[1] + 0.003, 0]}><boxGeometry args={[w * 1.5, 0.006, w * 1.6]} />{mat}</mesh>
    </group>
  );
}

/** A model-rocket launch pad: a round metal deflector plate on a three-legged stand, with a thin steel rod and an orange streamer on its tip, on a patch of scorched grass. */
function Pad({ railLength, tiltRad, aimRad, bodyR }: { railLength: number; tiltRad: number; aimRad: number; bodyR: number }) {
  // the rod leans the way the simulated rocket starts: turned about the same axes, so the two stand side by side
  const lean = -Math.asin(Math.sin(tiltRad) * Math.sin(aimRad)), pitch = Math.atan2(Math.sin(tiltRad) * Math.cos(aimRad), Math.cos(tiltRad));
  const u = clampN(railLength, 0.9, 3), H = padLift(railLength), rod = Math.max(railLength, 0.2);
  const plateR = Math.max(0.14 * u, bodyR * 1.5 + 0.03), hubR = plateR * 0.5, footR = Math.max(0.42 * u, plateR * 2.6);
  const top = H - 0.012; // the top of the plate: the rocket's tail starts just above it
  const steel = <meshStandardMaterial color="#1c1e24" metalness={0.35} roughness={0.55} />;
  const flag = useRef<THREE.Mesh>(null);
  useFrame((s) => { if (flag.current) flag.current.rotation.z = 0.1 + Math.sin(s.clock.elapsedTime * 2.3) * 0.07; });
  return (
    <group>
      <mesh position={[0, 0, 0]}><cylinderGeometry args={[footR * 1.3, footR * 1.3, 0.012, 48]} /><meshStandardMaterial color="#8fa070" roughness={1} /></mesh>
      <mesh position={[0, 0.001, 0]}><cylinderGeometry args={[plateR * 1.7, plateR * 1.7, 0.012, 40]} /><meshStandardMaterial color="#75765a" roughness={1} /></mesh>
      <mesh position={[0, top - 0.004, 0]}><cylinderGeometry args={[plateR, plateR, 0.008, 40]} /><meshStandardMaterial color="#c4c8cf" metalness={0.55} roughness={0.4} /></mesh>
      <mesh position={[0, top - 0.04, 0]}><cylinderGeometry args={[hubR * 0.85, hubR, 0.07, 28]} /><meshStandardMaterial color="#efeeea" roughness={0.7} /></mesh>
      {[0, 1, 2].map((i) => <PadLeg key={i} angle={(i * 2 * Math.PI) / 3 + 0.5} from={[hubR * 0.9, top - 0.05]} to={[footR, 0.004]} w={0.03 * u} mat={steel} />)}
      <group position={[0, top, 0]} rotation={[lean, 0, pitch, 'ZYX']}>
        <mesh position={[0, rod / 2, -0.04]}><cylinderGeometry args={[0.006, 0.006, rod, 10]} /><meshStandardMaterial color="#cfd4dc" metalness={0.85} roughness={0.3} /></mesh>
        <mesh position={[0, rod + 0.02, -0.04]}><coneGeometry args={[0.016, 0.045, 12]} /><meshStandardMaterial color="#ff6a13" roughness={0.6} /></mesh>
        <mesh ref={flag} position={[0.008, rod - 0.1, -0.04]}><boxGeometry args={[0.016, 0.2, 0.002]} /><meshStandardMaterial color="#ff6a13" roughness={0.7} /></mesh>
      </group>
    </group>
  );
}

function WindArrow({ wind, label, turn }: { wind: number; label: string; turn: number }) {
  if (wind < 0.05) return null;
  const len = Math.min(3 + wind * 0.9, 16);
  return (
    <group rotation={[0, -turn, 0]}><group position={[-14 - len / 2, 0.3, 8]}>
      <mesh rotation={[0, 0, -Math.PI / 2]}><cylinderGeometry args={[0.12, 0.12, len, 12]} /><meshBasicMaterial color="#e8590c" /></mesh>
      <mesh position={[len / 2 + 0.5, 0, 0]} rotation={[0, 0, -Math.PI / 2]}><coneGeometry args={[0.4, 1, 16]} /><meshBasicMaterial color="#e8590c" /></mesh>
      <Html position={[0, 1.2, 0]} center className="scene-label">{label}</Html>
    </group></group>
  );
}

function RangeMarkers({ unit }: { unit: 'metric' | 'imperial' }) {
  const marks = [-400, -200, -100, -50, 50, 100, 200, 400, 800, 1600];
  return (
    <group>
      {marks.map((m) => (
        <group key={m} position={[m, 0, 0]}>
          <mesh position={[0, 1.5, 0]}><cylinderGeometry args={[0.06, 0.06, 3, 8]} /><meshBasicMaterial color="#ffffff" /></mesh>
          <Html position={[0, 3.4, 0]} center className="scene-label">{unit === 'metric' ? `${Math.abs(m)} m` : `${Math.round(Math.abs(m) * 3.28084)} ft`}</Html>
        </group>
      ))}
    </group>
  );
}

/** Soft round smoke puffs, positions and ages computed from the recorded track so scrubbing works. */
function Smoke({ result, wind }: { result: SimResult; wind: { x: number; z: number } }) {
  const geo = useMemo(() => {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(MAX_PUFFS * 3), 3));
    g.setAttribute('size', new THREE.BufferAttribute(new Float32Array(MAX_PUFFS), 1));
    g.setAttribute('alpha', new THREE.BufferAttribute(new Float32Array(MAX_PUFFS), 1));
    return g;
  }, []);
  const mat = useMemo(() => new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, uniforms: { uScale: { value: 600 } },
    // the include lines keep the puffs consistent with the logarithmic depth buffer the scene uses (it is what lets the mountains 8 km away and the rocket 1 m away share one picture)
    vertexShader: '#include <common>\n#include <logdepthbuf_pars_vertex>\nattribute float size; attribute float alpha; varying float vA; uniform float uScale; void main(){ vA = alpha; vec4 mv = modelViewMatrix * vec4(position,1.0); gl_PointSize = clamp(size * uScale / -mv.z, 1.0, 220.0); gl_Position = projectionMatrix * mv;\n#include <logdepthbuf_vertex>\n}',
    fragmentShader: '#include <logdepthbuf_pars_fragment>\nvarying float vA; void main(){\n#include <logdepthbuf_fragment>\n float d = length(gl_PointCoord - 0.5); float a = smoothstep(0.5, 0.05, d) * vA; gl_FragColor = vec4(vec3(0.93,0.93,0.95), a); }',
  }), []);
  const { size, camera } = useThree();
  const clock = useSceneClock();
  useFrame(() => {
    const tr = result.track!;
    const now = clock.t;
    const i1 = indexAt(tr, now), i0 = indexAt(tr, Math.max(now - SMOKE_LIFE, 0));
    const pos = geo.getAttribute('position') as THREE.BufferAttribute, sz = geo.getAttribute('size') as THREE.BufferAttribute, al = geo.getAttribute('alpha') as THREE.BufferAttribute;
    const stride = Math.max(1, Math.ceil((i1 - i0 + 1) / MAX_PUFFS));
    let n = 0;
    for (let i = i0; i <= i1 && n < MAX_PUFFS; i += stride) {
      if (tr.thrust[i]! < 1) continue;
      const age = now - tr.t[i]!;
      const k = age / SMOKE_LIFE;
      pos.setXYZ(n, tr.x[i]! + wind.x * 0.5 * age, tr.z[i]! + 0.25 * age, tr.y[i]! + ((i * 7919) % 100) / 100 * 0.3 - 0.15 + 0.15 * age * Math.sin(i) + wind.z * 0.5 * age);
      sz.setX(n, 0.25 + 1.6 * Math.sqrt(age));
      al.setX(n, 0.5 * (1 - k) * (1 - k));
      n++;
    }
    for (let j = n; j < MAX_PUFFS; j++) al.setX(j, 0);
    pos.needsUpdate = sz.needsUpdate = al.needsUpdate = true;
    mat.uniforms.uScale!.value = (size.height * 0.5) / Math.tan(((camera as THREE.PerspectiveCamera).fov * Math.PI) / 360);
  });
  return <points geometry={geo} material={mat} frustumCulled={false} />;
}

/** Trajectory so far, coloured by speed and fading with age. */
function Trail({ result }: { result: SimResult }) {
  const [pts, setPts] = useState<{ p: [number, number, number][]; c: [number, number, number][] }>({ p: [[0, 0, 0], [0, 0.01, 0]], c: [[1, 1, 1], [1, 1, 1]] });
  const last = useRef(-1);
  const clock = useSceneClock();
  const vmax = useMemo(() => Math.max(...result.track!.vx.map((v, i) => Math.hypot(v, result.track!.vz[i]!))), [result]);
  useFrame(() => {
    const now = clock.t;
    if (Math.abs(now - last.current) < 0.08 && last.current >= 0) return;
    last.current = now;
    const tr = result.track!;
    const end = indexAt(tr, now);
    const p: [number, number, number][] = [], c: [number, number, number][] = [];
    const col = new THREE.Color();
    const sky = new THREE.Color('#dcecf8');
    const step = Math.max(1, Math.round(end / 900));
    for (let i = 0; i <= end; i += step) {
      speedColor(Math.hypot(tr.vx[i]!, tr.vz[i]!, tr.vy[i]!) / vmax, col);
      const age = now - tr.t[i]!;
      col.lerp(sky, Math.min(Math.max((age - 20) / 60, 0), 0.65)); // old parts fade toward the sky colour
      p.push([tr.x[i]!, tr.z[i]!, tr.y[i]!]); c.push([col.r, col.g, col.b]);
    }
    const s = sampleTrack(tr, now);
    p.push([s.x, s.z, s.y]); c.push(c[c.length - 1] ?? [1, 1, 1]);
    if (p.length < 2) { p.push([s.x, s.z + 0.01, 0]); c.push(c[0] ?? [1, 1, 1]); }
    setPts({ p, c });
  });
  return <Line points={pts.p} vertexColors={pts.c} lineWidth={2.5} />;
}

const smooth01 = (x: number) => { const k = Math.min(Math.max(x, 0), 1); return k * k * (3 - 2 * k); };

const GORES = 12;
const HEM_SEAM = 1.5; // polar angle (radians from the top) of the hem where a line is tied

/**
 * A parachute canopy: GORES panels, each billowing outward between its seams, with a hem that dips at every seam (where the line is tied) and
 * a small vent at the top. Each panel has its own vertices, so the seams stay crisp in the lighting. Its origin is the centre of the hem at the
 * seams; +Y is up. The panels alternate orange and white.
 */
function canopyGeometry(R: number): THREE.BufferGeometry {
  const rows = 14, cols = 6;
  const pos: number[] = [], col: number[] = [], idx: number[] = [];
  const orange = new THREE.Color('#e8590c'), white = new THREE.Color('#f3eee4');
  const at = (g: number, u: number, t: number): [number, number, number] => {
    const phi = ((g + u) / GORES) * Math.PI * 2;
    const hem = HEM_SEAM - 0.14 * Math.sin(Math.PI * u);              // the hem rises between the seams: a scalloped edge
    const th = 0.16 + (hem - 0.16) * t;                               // 0.16 leaves a vent hole at the top
    const bulge = 1 + 0.1 * Math.sin(Math.PI * u) * Math.sqrt(Math.sin(Math.PI * Math.min(t * 1.04, 1)));
    const rho = R * Math.sin(th) * bulge;
    return [rho * Math.cos(phi), R * 0.82 * (Math.cos(th) - Math.cos(HEM_SEAM)), rho * Math.sin(phi)];
  };
  for (let g = 0; g < GORES; g++) {
    const base = pos.length / 3, c = g % 2 ? white : orange;
    for (let r = 0; r <= rows; r++) for (let k = 0; k <= cols; k++) { pos.push(...at(g, k / cols, r / rows)); col.push(c.r, c.g, c.b); }
    for (let r = 0; r < rows; r++) for (let k = 0; k < cols; k++) {
      const i0 = base + r * (cols + 1) + k, i1 = i0 + 1, i2 = i0 + cols + 1, i3 = i2 + 1;
      idx.push(i0, i2, i1, i1, i2, i3);
    }
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  geo.setIndex(idx);
  geo.computeVertexNormals();
  return geo;
}

/** How wide (w) and how tall (h) the canopy is while it opens (f runs 0 to 1): a narrow bag, filling, wider than it should be, then settled. */
function inflation(f: number): { w: number; h: number } {
  const sm = (x: number) => { const k = Math.min(Math.max(x, 0), 1); return k * k * (3 - 2 * k); };
  if (f >= 1) return { w: 1, h: 1 };
  if (f < 0.3) return { w: 0.2 + 0.1 * sm(f / 0.3), h: 1.9 - 0.1 * sm(f / 0.3) };                  // streams out as a long narrow bag
  if (f < 0.75) { const k = sm((f - 0.3) / 0.45); return { w: 0.3 + 0.86 * k, h: 1.8 - 0.97 * k }; }  // the air fills it; it overshoots wide and low
  const k = sm((f - 0.75) / 0.25); return { w: 1.16 - 0.16 * k, h: 0.83 + 0.17 * k };                // and springs back
}

/**
 * The parachute: canopy, a line from every seam to one point, and a shock cord from there to the rocket's nose. The group's origin is the point
 * where the lines meet, and +Y runs up the lines. The Scene puts it above the nose and tells it how open it is (userData.f, 0 to 1), the time
 * (userData.t) and the length of the cord (userData.cord).
 */
function Chute({ diameter, group, active }: { diameter: number; group: React.RefObject<THREE.Group>; active: boolean }) {
  const lines = useRef<THREE.BufferGeometry>(null);
  const canopy = useRef<THREE.Group>(null);
  const cordMesh = useRef<THREE.Mesh>(null);
  const R = diameter / 2;
  const lineLen = Math.max(diameter * 1.1, 0.4);
  const geo = useMemo(() => canopyGeometry(R), [R]);
  const seams = useMemo(() => Array.from({ length: GORES }, (_, i) => { const a = (i / GORES) * Math.PI * 2, r = R * Math.sin(HEM_SEAM); return new THREE.Vector3(r * Math.cos(a), 0, r * Math.sin(a)); }), [R]);
  const tmp = useMemo(() => new THREE.Vector3(), []);
  useEffect(() => { if (lines.current) lines.current.setAttribute('position', new THREE.BufferAttribute(new Float32Array(GORES * 2 * 3), 3)); }, []);
  useFrame(() => {
    const g = group.current, geom = lines.current, c = canopy.current;
    if (!g || !geom || !c) return;
    const attr = geom.getAttribute('position') as THREE.BufferAttribute | undefined;
    if (!attr) return;
    const f = Math.min(Math.max((g.userData.f as number | undefined) ?? 0.001, 0.001), 1);
    const t = (g.userData.t as number | undefined) ?? 0, cord = (g.userData.cord as number | undefined) ?? 0.3;
    const { w, h } = inflation(f);
    // once open it breathes a little, and the canopy swings about the lines
    const breath = f >= 1 ? Math.sin(t * 7) : 0, swing = f >= 1 ? 1 : 0;
    const ww = w * (1 + 0.025 * breath), hh = h * (1 - 0.035 * breath);
    // the lines have a fixed length: the wider the canopy, the lower its hem hangs
    const rim = R * Math.sin(HEM_SEAM) * ww;
    c.scale.set(ww, hh, ww);
    c.position.set(0, Math.sqrt(Math.max(lineLen * lineLen - rim * rim, lineLen * lineLen * 0.04)), 0);
    c.rotation.set(0.05 * swing * Math.sin(t * 1.1 + 1), 0, 0.09 * swing * Math.sin(t * 1.3));
    c.updateMatrix();
    for (let i = 0; i < GORES; i++) {
      tmp.copy(seams[i]!).applyMatrix4(c.matrix);
      attr.setXYZ(i * 2, tmp.x, tmp.y, tmp.z);
      attr.setXYZ(i * 2 + 1, 0, 0, 0);
    }
    attr.needsUpdate = true;
    const m = cordMesh.current;
    if (m) { m.scale.set(1, cord, 1); m.position.set(0, -cord / 2, 0); }
  });
  if (!active) return null;
  const cr = Math.max(0.004, diameter * 0.012);
  return (
    <group ref={group}>
      <group ref={canopy}>
        <mesh geometry={geo}><meshStandardMaterial vertexColors side={THREE.DoubleSide} roughness={0.85} /></mesh>
      </group>
      <lineSegments frustumCulled={false}><bufferGeometry ref={lines} /><lineBasicMaterial color="#3a3a3a" /></lineSegments>
      <mesh ref={cordMesh} frustumCulled={false}><cylinderGeometry args={[cr, cr, 1, 6]} /><meshStandardMaterial color="#c8ab6e" roughness={0.9} /></mesh>
    </group>
  );
}

/** A streamer: a strip tied to the shock cord that unrolls when it comes out and then flutters. Same group contract as the parachute. */
function StreamerStrip({ length, width, group }: { length: number; width: number; group: React.RefObject<THREE.Group> }) {
  const cordMesh = useRef<THREE.Mesh>(null);
  const geo = useMemo(() => new THREE.PlaneGeometry(width, length, 1, 28), [length, width]);
  const base = useMemo(() => Float32Array.from((geo.getAttribute('position') as THREE.BufferAttribute).array as Float32Array), [geo]);
  useFrame(() => {
    const g = group.current;
    if (!g) return;
    const f = Math.min(Math.max((g.userData.f as number | undefined) ?? 0.001, 0.001), 1);
    const t = (g.userData.t as number | undefined) ?? 0, cord = (g.userData.cord as number | undefined) ?? 0.3;
    const attr = geo.getAttribute('position') as THREE.BufferAttribute;
    for (let i = 0; i < attr.count; i++) {
      const x = base[i * 3]!, y = base[i * 3 + 1]!;
      const u = (y + length / 2) / length; // 0 at the knot, 1 at the free end
      const amp = width * 1.4 * u * f;
      attr.setXYZ(i, x + Math.sin(u * 9 - t * 14) * amp, u * length * f, Math.cos(u * 7 - t * 11) * amp * 0.7);
    }
    attr.needsUpdate = true;
    geo.computeVertexNormals();
    const m = cordMesh.current;
    if (m) { m.scale.set(1, cord, 1); m.position.set(0, -cord / 2, 0); }
  });
  const cr = Math.max(0.003, width * 0.06);
  return (
    <group ref={group}>
      <mesh geometry={geo} frustumCulled={false}><meshStandardMaterial color="#ff6a2b" side={THREE.DoubleSide} roughness={0.45} metalness={0.15} /></mesh>
      <mesh ref={cordMesh} frustumCulled={false}><cylinderGeometry args={[cr, cr, 1, 6]} /><meshStandardMaterial color="#c8ab6e" roughness={0.9} /></mesh>
    </group>
  );
}

/** The puff of smoke from the ejection charge: it swells and fades in about a second and a half, where the parachute came out. */
function Puff({ group, size }: { group: React.RefObject<THREE.Group>; size: number }) {
  const spots = useMemo(() => Array.from({ length: 6 }, (_, i) => { const a = i * 2.1, r = 0.25 + (i % 3) * 0.18; return { x: Math.cos(a) * r, y: (((i * 37) % 10) / 10) * 0.5, z: Math.sin(a) * r, k: 0.55 + (i % 4) * 0.18 }; }), []);
  return (
    <group ref={group} visible={false}>
      {spots.map((p, i) => (
        <mesh key={i} position={[p.x * size, p.y * size, p.z * size]} scale={p.k * size}>
          <sphereGeometry args={[1, 12, 10]} />
          <meshBasicMaterial color="#f4f4f2" transparent opacity={0.8} depthWrite={false} />
        </mesh>
      ))}
    </group>
  );
}

/** Where each copy of a strap-on set stands, round the body of the rocket (the same rule the model uses). */
function setCopies(c: { count: number; radialOffset: number; angle?: number }): Array<{ x: number; z: number; turn: number }> {
  const n = Math.max(1, Math.round(c.count));
  return Array.from({ length: n }, (_, k) => {
    const phi = ((c.angle ?? 0) * Math.PI) / 180 + (k * Math.PI * 2) / n;
    return { x: Math.cos(phi) * c.radialOffset, z: -Math.sin(phi) * c.radialOffset, turn: phi };
  });
}

interface FlameSpec { key: string; motor: Motor; tIgn: number; stageId: string; strapOnId: string | null; x: number; at: [number, number]; len: number; radius: number }

/** One motor's flame. It shows while the motor burns and is still on the rocket, at the back of the motor, whatever has been let go. */
function Flame({ spec, info, lengths, cfgRef }: { spec: FlameSpec; info: StagingInfo; lengths: number[]; cfgRef: React.MutableRefObject<number> }) {
  const g = useRef<THREE.Group>(null);
  const clock = useSceneClock();
  useFrame((state) => {
    const grp = g.current;
    if (!grp) return;
    const cfg = info.configs[cfgRef.current];
    const attached = !!cfg && !cfg.removedStageIds.includes(spec.stageId) && !(spec.strapOnId && cfg.removedStrapOnIds.includes(spec.strapOnId));
    const f = attached ? thrustAt(spec.motor, clock.t - spec.tIgn) : 0;
    const k = Math.min(f / Math.max(spec.motor.maxN, 1), 1);
    const flick = 0.85 + 0.15 * Math.sin(state.clock.elapsedTime * 55 + spec.tIgn) + 0.1 * Math.sin(state.clock.elapsedTime * 23);
    const len = f > 0.5 ? spec.len * (0.25 + 0.9 * Math.sqrt(k)) * flick : 0;
    grp.visible = len > 0;
    grp.scale.set(1, Math.max(len, 1e-4), 1);
    grp.position.y = (lengths[cfgRef.current] ?? lengths[0] ?? 0) - spec.x;
  });
  return (
    <group position={[spec.at[0], 0, spec.at[1]]}>
      <group ref={g}>
        <mesh position={[0, -0.5, 0]} rotation={[Math.PI, 0, 0]}><coneGeometry args={[spec.radius, 1, 20, 1, true]} /><meshBasicMaterial color="#ff8a1f" transparent opacity={0.8} blending={THREE.AdditiveBlending} depthWrite={false} side={THREE.DoubleSide} /></mesh>
        <mesh position={[0, -0.3, 0]} rotation={[Math.PI, 0, 0]} scale={[0.55, 0.6, 0.55]}><coneGeometry args={[spec.radius, 1, 20, 1, true]} /><meshBasicMaterial color="#fff3b0" transparent opacity={0.9} blending={THREE.AdditiveBlending} depthWrite={false} side={THREE.DoubleSide} /></mesh>
      </group>
    </group>
  );
}

/** A stage or a set of boosters that let go: flown on its own along the path the simulation worked out for it, and left lying where it lands. */
function Drop({ d, rocket }: { d: StagingInfo['drops'][number]; rocket: Rocket }) {
  const set = useMemo(() => (d.strapOnIds.length ? rocket.stages.flatMap((s) => s.components.flatMap((p) => p.children)).find((c) => c.type === 'strapon' && c.id === d.strapOnIds[0]) : undefined), [d, rocket]);
  const piece = useMemo<Rocket>(() => (set && set.type === 'strapon'
    ? { id: set.id, name: set.name, stages: [{ id: set.id, name: set.name, components: set.components }] }
    : { ...rocket, stages: rocket.stages.filter((s) => d.stageIds.includes(s.id)) }), [d, rocket, set]);
  const cgTail = useMemo(() => { const a = analyze(piece); return a.length - a.cg; }, [piece]);
  const copies = useMemo(() => (set && set.type === 'strapon' ? setCopies(set) : [{ x: 0, z: 0, turn: 0 }]), [set]);
  const group = useRef<THREE.Group>(null);
  const inner = useRef<Array<THREE.Group | null>>([]);
  const clock = useSceneClock();
  useFrame(() => {
    const grp = group.current;
    if (!grp) return;
    const t = clock.t;
    grp.visible = t >= d.t;
    if (t < d.t) return;
    const path = d.path;
    let lo = 0, hi = path.length - 1;
    const tt = Math.min(t, path[hi]!.t);
    while (hi - lo > 1) { const mid = (lo + hi) >> 1; if (path[mid]!.t <= tt) lo = mid; else hi = mid; }
    const p0 = path[lo]!, p1 = path[hi]!, f = p1.t > p0.t ? Math.min(Math.max((tt - p0.t) / (p1.t - p0.t), 0), 1) : 0;
    const x = p0.x + (p1.x - p0.x) * f, y = p0.y + (p1.y - p0.y) * f, z = p0.z + (p1.z - p0.z) * f, th = p0.th + (p1.th - p0.th) * f;
    const lean = (d.lean ?? 0) * Math.exp(d.t - t), nx = Math.sin(th) * Math.cos(lean), nz = Math.cos(th) * Math.cos(lean);
    grp.position.set(x - nx * cgTail, Math.max(z - nz * cgTail, 0), y - Math.sin(lean) * cgTail);
    grp.rotation.set(lean, 0, -th, 'ZYX');
    const spread = Math.min(1 + 0.6 * (t - d.t), 8); // boosters drift apart a little as they fall
    copies.forEach((cp, i) => { inner.current[i]?.position.set(cp.x * spread, 0, cp.z * spread); });
  });
  return (
    <group ref={group} visible={false}>
      {copies.map((cp, i) => <group key={i} ref={(el) => { inner.current[i] = el; }}><RocketModel rocket={piece} anchor="tail" /></group>)}
    </group>
  );
}

/** Where the first CanSat is right now, for the camera that follows it; null while it is still on board. */
const canAt: { pos: THREE.Vector3 | null } = { pos: null };

/** A CanSat that was let out: a can under its own small parachute, left standing where it lands. */
function CanDrop({ d, rocket, follow }: { d: StagingInfo['drops'][number]; rocket: Rocket; /** the camera that follows a CanSat follows this one */ follow: boolean }) {
  useEffect(() => () => { if (follow) canAt.pos = null; }, [follow]);
  const can = useMemo(() => canSatsOf(rocket).find((c) => c.id === d.canId), [d, rocket]);
  const group = useRef<THREE.Group>(null), chute = useRef<THREE.Group>(null);
  const clock = useSceneClock();
  const width = can ? canChute(can) : 0, H = can?.length ?? 0.1, R = (can?.diameter ?? 0.06) / 2;
  const opensAt = d.t; // its parachute opens as it is pushed out
  useFrame(() => {
    const g = group.current, c = chute.current;
    if (!g) return;
    const t = clock.t, path = d.path, end = path[path.length - 1]!;
    g.visible = t >= d.t;
    if (c) c.visible = t >= opensAt && t < end.t;
    if (t < d.t) { if (follow) canAt.pos = null; return; }
    let lo = 0, hi = path.length - 1;
    const tt = Math.min(t, end.t);
    while (hi - lo > 1) { const mid = (lo + hi) >> 1; if (path[mid]!.t <= tt) lo = mid; else hi = mid; }
    const p0 = path[lo]!, p1 = path[hi]!, f = p1.t > p0.t ? Math.min(Math.max((tt - p0.t) / (p1.t - p0.t), 0), 1) : 0;
    // it drifts a little to the far side, so it neither hides behind the rocket nor passes behind the camera
    const x = p0.x + (p1.x - p0.x) * f, y = p0.y + (p1.y - p0.y) * f - Math.min((t - d.t) * 0.6, 2), z = p0.z + (p1.z - p0.z) * f;
    g.position.set(x, Math.max(z, H / 2), y);
    if (follow) canAt.pos = g.position;
    const open = Math.min(Math.max((t - opensAt) / 0.5, 0), 1), down = t >= end.t;
    g.rotation.set(0, 0, down ? 0 : (width > 0 ? 1 - open : 1) * (t - d.t) * 3 + (width > 0 ? 0.12 * open * Math.sin(t * 2.1) : 0));
    if (c) { c.userData.f = Math.max(open, 0.001); c.userData.cord = H * 0.8; c.userData.t = t; c.position.set(0, H / 2 + H * 0.8, 0); }
  });
  if (!can) return null;
  return (
    <group ref={group} visible={false}>
      <mesh castShadow><cylinderGeometry args={[R, R, H * 0.9, 32]} /><meshStandardMaterial color="#c9ced6" metalness={0.55} roughness={0.35} /></mesh>
      <mesh><cylinderGeometry args={[R * 1.004, R * 1.004, H * 0.42, 32, 1, true]} /><meshStandardMaterial color="#1f3a6e" roughness={0.6} /></mesh>
      {[1, -1].map((s) => <mesh key={s} position={[0, s * H * 0.475, 0]}><cylinderGeometry args={[s > 0 ? R * 0.84 : R, s > 0 ? R : R * 0.84, H * 0.05, 32]} /><meshStandardMaterial color="#aeb5bf" metalness={0.6} roughness={0.35} /></mesh>)}
      {width > 0 && <Chute diameter={width} group={chute} active />}
    </group>
  );
}

function Flight({ result, camera: mode, turn, bearing, wide }: { result: SimResult; camera: CameraMode; /** how far the wind at the ground is turned to the right of the flight's direction, radians */ turn: number; /** compass bearing of the flight's direction */ bearing: number; wide: boolean }) {
  const own = useSceneInput();
  const clock = useSceneClock();
  const design = useDesign((s) => s.rocket);
  const flown = useFlightLog((s) => s.log);
  const pad = useLaunch();
  const today = useEffectiveWind();
  const rocket = own?.rocket ?? design;
  const log = own ? null : flown;
  const launch = own ?? pad;
  const flownWind = usePlayer((s) => s.flown?.windSpeed);
  const wind = own?.wind ?? flownWind ?? today;
  const drift = useMemo(() => ({ x: wind * Math.cos(turn), z: wind * Math.sin(turn) }), [wind, turn]);
  const frame = useMemo(() => mapFrame(result, bearing, wide), [result, bearing, wide]);
  const a = useMemo(() => analyze(rocket), [rocket]);
  const info = result.staging;
  // the rocket as it is after each let-go: what is drawn, and how long it is
  const configRockets = useMemo(() => (info ? info.configs.map((c) => (c.removedStageIds.length || c.removedStrapOnIds.length ? without(rocket, c.removedStageIds, c.removedStrapOnIds) : rocket)) : [rocket]), [info, rocket]);
  const lengths = useMemo(() => configRockets.map((r) => analyze(r).length), [configRockets]);
  const finalRocket = configRockets[configRockets.length - 1]!;
  const chuteSpec = useMemo(() => finalRocket.stages.flatMap((s) => s.components.flatMap((p) => p.children)).find((c): c is Parachute => c.type === 'parachute'), [finalRocket]);
  const [cfgIndex, setCfgIndex] = useState(0);
  // The nose cone comes off when the parachute is let out, and hangs from the cord. It is drawn on its own from then on.
  const noseComp = finalRocket.stages[0]?.components[0]?.type === 'nose' ? finalRocket.stages[0]!.components[0]! : null;
  const finalGeo = useRocketGeometry(finalRocket);
  // a rocket that lands on legs is placed by them: its feet are on the ground when the simulated height reaches zero
  const kit = useMemo(() => landerOf(finalRocket)?.kit ?? null, [finalRocket]);
  const below = useMemo(() => (kit ? finsBelow(finalGeo) : 0), [kit, finalGeo]);
  const spin = useRef(0);
  const noseBody = noseComp ? finalGeo.bodies.find((b) => b.id === noseComp.id) : undefined;
  const noseLen = noseComp ? noseComp.length : 0;
  const [noseOff, setNoseOff] = useState(false);
  const noseOffRef = useRef(false);
  const noseGroup = useRef<THREE.Group>(null);
  const cfgRef = useRef(0);
  const tr = result.track!;
  // one flame for every motor, in every copy of a strap-on set
  const flames = useMemo<FlameSpec[]>(() => {
    if (!info) return [];
    const mounts = motorMounts(rocket);
    const out: FlameSpec[] = [];
    for (const m of info.motors) {
      const found = mounts.find((q) => q.mount.id === m.mountId);
      const motor = found ? getMotor(found.mount.motorId) : undefined;
      if (!found || !motor) continue;
      const stageId = rocket.stages[m.stageIndex]!.id;
      const set = found.strapOn;
      const own = set ? (() => { const sub = analyze({ id: set.id, name: set.name, stages: [{ id: set.id, name: set.name, components: set.components }] }); return sub.length; })() : a.length;
      const copies = set ? setCopies(set) : [{ x: 0, z: 0, turn: 0 }];
      copies.forEach((cp, i) => out.push({ key: `${m.mountId}-${i}`, motor, tIgn: m.tIgn, stageId, strapOnId: set?.id ?? null, x: m.x, at: [cp.x, cp.z], len: own, radius: Math.min(Math.max(found.mount.motorDiameter * 0.6, a.refDiameter * 0.3) * Math.sqrt(Math.max(1, found.mount.cluster ?? 1)), Math.max(a.refDiameter * 0.55, found.mount.motorDiameter * 0.6)) }));
    }
    return out;
  }, [info, rocket, a]);
  // Canted fins make a rocket spin. Only for show: the flight has no roll, so the spin comes from the fin angle and the speed, and is added up
  // along the track so scrubbing the timeline shows the same angle every time.
  const roll = useMemo(() => {
    const fins = rocket.stages.flatMap((s) => s.components.flatMap((p) => p.children)).filter((c): c is Extract<typeof c, { type: 'fins' }> => c.type === 'fins' && !!c.cant);
    const out = new Float64Array(tr.t.length);
    if (!fins.length) return out;
    const cant = (fins.reduce((t, f) => t + (f.cant ?? 0), 0) / fins.length) * (Math.PI / 180);
    const arm = a.refDiameter / 2 + Math.max(...fins.map((f) => f.span || 0)) * 0.5; // about where the air pushes on a fin
    for (let i = 1; i < tr.t.length; i++) {
      const v = Math.hypot(tr.vx[i]!, tr.vz[i]!, tr.vy[i]!);
      out[i] = out[i - 1]! + Math.min((cant * v * 0.9) / Math.max(arm, 0.01), 60) * (tr.t[i]! - tr.t[i - 1]!); // at most 60 rad/s: about 10 turns a second
    }
    return out;
  }, [rocket, tr, a]);
  const peakThrust = useMemo(() => Math.max(1, ...tr.thrust), [tr]);
  const L = a.length;
  const { camera, controls } = useThree() as unknown as { camera: THREE.PerspectiveCamera; controls: { target: THREE.Vector3; update: () => void } | null };
  const rocketGroup = useRef<THREE.Group>(null);
  const flameLight = useRef<THREE.PointLight>(null);
  const chuteGroup = useRef<THREE.Group>(null);
  const puffGroup = useRef<THREE.Group>(null);
  // the whistling nose cone: a tone that follows the airspeed, until the nose comes off at deployment
  const whistleSpec = useMemo(() => (noseComp && noseComp.type === 'nose' && noseComp.whistle && !noseComp.filled ? whistleFor(noseComp, Math.max(noseComp.thickness, 0.0012)) : null), [noseComp]);
  const soundOn = usePlayer((st) => st.sound);
  const whistleRef = useRef<WhistleSound | null>(null);
  useEffect(() => {
    if (!whistleSpec) return;
    const w = new WhistleSound(); whistleRef.current = w;
    return () => { w.dispose(); whistleRef.current = null; };
  }, [whistleSpec]);
  const soundRef = useRef(soundOn); soundRef.current = soundOn;
  const tEnd = tr.t[tr.t.length - 1]!;
  // the way it was still sliding just before it touched the ground
  const endV = useMemo(() => { const b = sampleTrack(tr, Math.max(tEnd - 0.1, 0)); return { x: b.vx, y: b.vy }; }, [tr, tEnd]);
  const tDeploy = useMemo(() => { const i = tr.chute.findIndex((c) => c > 0); return i < 0 ? -1 : tr.t[i]!; }, [tr]);
  const deployAt = useMemo(() => { if (tDeploy < 0) return null; const d = sampleTrack(tr, tDeploy); return { x: d.x, y: d.z, z: d.y }; }, [tr, tDeploy]);
  const ghost = useRef<THREE.Mesh>(null);
  const tmp = useRef({ pos: new THREE.Vector3(), prev: new THREE.Vector3(), look: new THREE.Vector3(), desired: new THREE.Vector3(), off: new THREE.Vector3(), lag: new THREE.Vector3(), mode: '' as string, hud: 0, lastT: 0 });

  useFrame((state, delta) => {
    const dt = Math.min(delta, 0.1);
    if (clock.playing) {
      clock.t += dt * clock.speed;
      if (clock.t >= clock.duration) { clock.t = clock.duration; clock.playing = false; if (!own) usePlayer.setState({ playing: false, hudT: clock.t }); }
    }
    const s = sampleTrack(tr, clock.t);
    const ang = visualPitch(s, result.apogeeTime);
    // what is flying now (stages and boosters let go change it)
    if (s.cfg !== cfgRef.current) { cfgRef.current = s.cfg; setCfgIndex(s.cfg); }
    const Lc = lengths[cfgRef.current] ?? L;
    const lean = visualLean(s), flat = Math.cos(lean);
    const noseDir = new THREE.Vector3(Math.sin(ang) * flat, Math.cos(ang) * flat, Math.sin(lean));
    // the simulation follows the centre of gravity; the model is placed by its tail, a known distance behind it
    const rawTail = kit ? Math.max(s.z + s.cgTail * (1 - noseDir.y), 0) + (clock.t < result.apogeeTime ? 0 : below) : Math.max(s.z - noseDir.y * s.cgTail, 0);
    spin.current = s.props;
    // on the pad the tail sits on the raised plate; the lift fades to nothing over the length of the rod, so the landing is still on the grass
    const lift = clock.t < result.apogeeTime ? padLift(launch.railLength) * Math.max(0, 1 - rawTail / Math.max(launch.railLength, 0.2)) : 0;
    const tailX = s.x - noseDir.x * s.cgTail, tailZ = rawTail + lift, tailY = s.y - noseDir.z * s.cgTail;
    const g = rocketGroup.current;
    if (g) {
      g.position.set(tailX, tailZ, tailY); g.rotation.set(lean, 0, -ang, 'ZYX');
      const i = indexAt(tr, clock.t), j = Math.min(i + 1, roll.length - 1);
      const span = tr.t[j]! - tr.t[i]!, f = span > 0 ? Math.min(Math.max((clock.t - tr.t[i]!) / span, 0), 1) : 0;
      if (roll.length && roll[roll.length - 1]) g.rotateY(roll[i]! + (roll[j]! - roll[i]!) * f); // turn about the rocket's own length
      if (kit && topples(result) && clock.t > tEnd) {
        // it touched down and did not stay up: it goes over the feet on the side it was moving to, faster and faster, until its nose is on the ground
        const v = Math.hypot(endV.x, endV.y), dx = v > 0.05 ? endV.x / v : 1, dz = v > 0.05 ? endV.y / v : 0, foot = kitFeet(kit);
        const over = (Math.PI / 2 + Math.asin(Math.min(foot / Lc, 0.9))) * Math.min((clock.t - tEnd) / TOPPLE, 1) ** 2.4;
        const pivot = new THREE.Vector3(tailX + dx * foot, 0, tailY + dz * foot), q = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(dz, 0, -dx), over);
        g.position.sub(pivot).applyQuaternion(q).add(pivot); g.quaternion.premultiply(q);
      }
    }

    // glow
    const k = Math.min(s.thrust / peakThrust, 1);
    if (flameLight.current) flameLight.current.intensity = s.thrust > 0.5 ? 3 + 18 * k : 0;

    // parachute, and the nose cone that comes off with it
    const cg = chuteGroup.current;
    const age = clock.t - tDeploy;
    const gone = chuteSpec !== undefined && !!noseBody && tDeploy >= 0 && age >= 0 && cfgRef.current === configRockets.length - 1;
    if (gone !== noseOffRef.current) { noseOffRef.current = gone; setNoseOff(gone); }
    const wsnd = whistleRef.current;
    if (wsnd && whistleSpec) {
      const here = s.speed, flying = clock.playing && soundRef.current && !(tDeploy >= 0 && clock.t >= tDeploy) && s.z > 0.5;
      wsnd.set(whistlePitch(whistleSpec, here), flying ? whistleLevel(here) : 0);
    }
    // the body's open front end, where the shock cord is tied, once the nose is off
    const Lb = gone ? Lc - noseLen : Lc;
    const open = s.chute;
    // While the parachute opens it trails behind the rocket (against its direction of travel); once open it hangs straight up from the rocket
    const sp = Math.hypot(s.vx, s.vz, s.vy), kk = open < 1 ? 1 - open * open : 0;
    const dx = (sp > 2 ? -s.vx / sp : 0) * kk, dy = (sp > 2 ? -s.vz / sp : 1) * kk + (1 - kk), dz = (sp > 2 ? -s.vy / sp : 0) * kk;
    const dl = Math.hypot(dx, dy, dz) || 1, ux = dx / dl, uy = dy / dl, uz = dz / dl;
    const cord = Math.min(Math.max(Lc * 0.9, 0.15), 3);
    const fx = tailX + noseDir.x * Lb, fy = tailZ + noseDir.y * Lb, fz = tailY + noseDir.z * Lb;
    if (cg) {
      cg.visible = open > 0.001 && !!chuteSpec;
      cg.userData.f = Math.max(open, 0.001);
      cg.userData.cord = cord; cg.userData.t = clock.t;
      cg.position.set(fx + ux * cord, fy + uy * cord, fz + uz * cord);
      cg.rotation.set(Math.asin(uz), 0, -Math.atan2(ux, uy), 'ZYX');
    }
    const ng = noseGroup.current;
    if (ng) {
      ng.visible = gone;
      if (gone) {
        // It pops off along the rocket, runs out to the end of its cord with a bounce, and swings round to hang tip-down from where it is tied
        const hang = cord * 0.8, r = hang * (1 - Math.exp(-6 * age) * Math.cos(14 * age));
        const w = smooth01(age / 0.6);
        const qx = noseDir.x * (1 - w) + ux * w, qy = noseDir.y * (1 - w) + uy * w, qz = noseDir.z * (1 - w) + uz * w, ql = Math.hypot(qx, qy, qz) || 1;
        const px = fx + (qx / ql) * r, py = fy + (qy / ql) * r, pz = fz + (qz / ql) * r, side = lean * (1 - w);
        const a0 = -ang, a1 = -Math.atan2(ux, uy) + Math.PI, TAU = Math.PI * 2;
        const delta = (((a1 - a0) % TAU) + TAU) % TAU;
        const aN = a0 + (delta + TAU) * smooth01(age / 1.1) + (age > 1 ? 0.12 * Math.sin(clock.t * 2.3) : 0);
        ng.position.set(px - Math.sin(aN) * Math.cos(side) * noseLen * 0.5, py + Math.cos(aN) * Math.cos(side) * noseLen * 0.5, pz + Math.sin(side) * noseLen * 0.5);
        ng.rotation.set(side, 0, aN, 'ZYX');
      }
    }

    // the ejection charge's puff of smoke
    const pg = puffGroup.current;
    if (pg) {
      pg.visible = tDeploy >= 0 && age >= 0 && age < 1.6 && !!deployAt;
      if (pg.visible && deployAt) {
        const q = age / 1.6;
        pg.position.set(deployAt.x + drift.x * age * 0.5, deployAt.y + Lc * 0.8 + age * 0.4, deployAt.z + drift.z * age * 0.5);
        pg.scale.setScalar(0.4 + 1.6 * Math.sqrt(q));
        pg.children.forEach((c) => { (((c as THREE.Mesh).material) as THREE.MeshBasicMaterial).opacity = 0.6 * (1 - q) * (1 - q); });
      }
    }

    // real-flight ghost
    if (ghost.current) {
      if (log && log.t.length > 1) {
        const lt = clock.t;
        let j = log.t.findIndex((x) => x >= lt);
        if (j < 0) j = log.t.length - 1;
        const j0 = Math.max(j - 1, 0);
        const span = log.t[j]! - log.t[j0]!;
        const f = span > 0 ? (lt - log.t[j0]!) / span : 0;
        const realAlt = log.t[j0]! > lt ? 0 : log.alt[j0]! + (log.alt[j]! - log.alt[j0]!) * Math.min(Math.max(f, 0), 1);
        ghost.current.visible = true;
        ghost.current.position.set(s.x, realAlt, s.y + 0.4);
        const dist = camera.position.distanceTo(ghost.current.position);
        ghost.current.scale.setScalar(Math.max(0.15, dist * 0.012));
      } else ghost.current.visible = false;
    }

    // camera
    const t = tmp.current;
    t.pos.set(tailX, tailZ, tailY).addScaledVector(noseDir, Lc * 0.5);
    const jumped = Math.abs(clock.t - t.lastT) > 0.6; // scrubbing: snap the camera instead of gliding
    t.lastT = clock.t;
    const fresh = t.mode !== mode || jumped;
    t.mode = mode;
    camera.up.set(0, 1, 0);
    const ease = 1 - Math.exp(-dt * 6);
    if (mode === 'can' && canAt.pos) {
      // the CanSat with its parachute in the picture, over the ground it is falling to
      t.look.copy(canAt.pos); t.look.y += 0.18;
      camera.position.set(t.look.x + 1.0, Math.max(t.look.y + 0.45, 0.5), t.look.z + 1.5);
      camera.fov += (45 - camera.fov) * ease;
      camera.lookAt(t.look);
    } else if (mode === 'chase' || mode === 'can') {
      const dist = Math.max(L * 3.5, 1.2); // close enough that the rocket is a clear shape, not a dot
      // The camera is smoothed in the rocket's own frame (its offset from the rocket), not in the world: the rocket flies at hundreds
      // of metres a second, and a camera that eased toward a point in the world would fall far behind and lose it.
      t.lag.set(s.vx, s.vz, s.vy).multiplyScalar(-0.012); // trail a little behind the direction of travel, which gives a feel of speed
      if (t.lag.length() > dist * 0.5) t.lag.setLength(dist * 0.5);
      t.desired.set(dist * 0.7 + t.lag.x, dist * 0.22 + t.lag.y, dist);
      if (fresh) t.off.copy(t.desired);
      t.off.lerp(t.desired, 1 - Math.exp(-dt * 5));
      camera.position.set(t.pos.x + t.off.x, Math.max(t.pos.y + t.off.y, 1.2), t.pos.z + t.off.z);
      t.look.copy(t.pos); // always exactly on the rocket
      camera.fov += (45 - camera.fov) * ease;
      camera.lookAt(t.look);
    } else if (mode === 'fixed') {
      t.desired.set(70, 1.7, 100);
      if (fresh) { camera.position.copy(t.desired); t.look.copy(t.pos); }
      camera.position.copy(t.desired);
      t.look.lerp(t.pos, 1 - Math.exp(-dt * 8));
      camera.lookAt(t.look);
      const distance = camera.position.distanceTo(t.look);
      const half = Math.max(12, t.look.y * 0.7 + 10);
      const fov = Math.min(Math.max((2 * Math.atan(half / distance) * 180) / Math.PI, 4), 55);
      camera.fov += (fov - camera.fov) * ease;
    } else if (mode === 'onboard') {
      // A camera strapped to the side of the body near the nose, looking back down it: the body, the fins, the flame and the ground
      // beyond all stay in the picture, as in the cameras people really fly. "Up" in the picture is the direction of the nose.
      const R = a.refDiameter / 2;
      const base = new THREE.Vector3(tailX, tailZ, tailY), out = new THREE.Vector3(0, 0, 1).applyEuler(new THREE.Euler(lean, 0, -ang, 'ZYX'));
      camera.up.copy(noseDir);
      const side = Math.max(R * 8, Lc * 0.32);
      camera.position.copy(base).addScaledVector(noseDir, Lc * 0.65).addScaledVector(out, side);
      camera.fov += (75 - camera.fov) * ease;
      camera.lookAt(base.clone().addScaledVector(out, side * 0.12)); // at the tail, so the body runs down the picture and the fins and flame are at its end
    } else if (mode === 'orbit') {
      // the home page demo is always free to look around: it starts beside the rocket, and steps back to take in the open parachute
      const away = Math.max(L * 3.5, 1.2) * (1 + 0.75 * (own ? s.chute : 0));
      // nearly level with the rocket, so the horizon and the sky are in the picture
      if (own) { t.pos.y += s.chute * L * 1.5; if (fresh) camera.position.set(t.pos.x + away * 0.7, Math.max(t.pos.y + away * 0.1, 0.32), t.pos.z + away); }
      if (fresh) t.prev.copy(t.pos);
      const delta3 = t.pos.clone().sub(t.prev);
      camera.position.add(delta3);
      t.prev.copy(t.pos);
      if (own) camera.position.sub(t.pos).setLength(Math.hypot(0.7, 0.1, 1) * away).add(t.pos);
      if (controls) { controls.target.copy(t.pos); controls.update(); }
      camera.fov += (45 - camera.fov) * ease;
    }
    else if (mode === 'map') {
      // straight down with north at the top, from so high that the picture is nearly a flat map; the panels at the sides are left clear
      const w = state.size.width, h = state.size.height, phone = w <= 800, side = phone ? 170 : 720, ends = phone ? Math.min(440, h * 0.55) : 300;
      const half = Math.max(frame.halfN * 1.12 * (h / Math.max(h - ends, 160)), (frame.halfE * 1.12 * (w / Math.max(w - side, 160))) / (w / h));
      const fov = Math.max((2 * Math.atan(half / 24000) * 180) / Math.PI, 9);
      // on a phone the summary fills the lower part, so the ground is shown a little higher up
      const lower = phone ? (Math.min(130, h * 0.15) * 2 * half) / h : 0;
      const c = groundToPlane(frame.east, frame.north - lower, bearing), north = groundToPlane(0, 1, bearing);
      camera.up.set(north.along, 0, north.right);
      camera.position.set(c.along, Math.max(half / Math.tan((fov * Math.PI) / 360), 50), c.right);
      camera.fov = fov;
      camera.lookAt(c.along, 0, c.right);
    }
    camera.updateProjectionMatrix();

    // throttled HUD update
    t.hud += delta;
    if (t.hud > 0.05) { t.hud = 0; if (!own) usePlayer.setState({ hudT: clock.t }); }
  });

  return (
    <>
      <group ref={rocketGroup}>
        <RocketModel rocket={configRockets[Math.min(cfgIndex, configRockets.length - 1)]!} anchor="tail" hideId={noseOff ? noseComp?.id : undefined} spin={kit ? spin : undefined} />
        {info && flames.map((f) => <Flame key={f.key} spec={f} info={info} lengths={lengths} cfgRef={cfgRef} />)}
        <pointLight ref={flameLight} position={[0, -L * 0.3, 0]} color="#ffa040" distance={L * 25 + 20} decay={1.6} intensity={0} />
      </group>
      {noseBody && (
        <group ref={noseGroup} visible={false}>
          <mesh geometry={noseBody.geo} position={[0, noseLen / 2, 0]}><meshStandardMaterial color={noseBody.color} roughness={0.45} side={THREE.DoubleSide} /></mesh>
        </group>
      )}
      {info && info.drops.map((d, i) => (d.canId ? <CanDrop key={i} d={d} rocket={rocket} follow={info.drops.findIndex((q) => q.canId) === i} /> : <Drop key={i} d={d} rocket={rocket} />))}
      {chuteSpec && (chuteSpec.shape === 'streamer' ? <StreamerStrip length={chuteSpec.stripLength ?? 0.5} width={chuteSpec.stripWidth ?? 0.05} group={chuteGroup} /> : <Chute diameter={chuteSpec.diameter} group={chuteGroup} active />)}
      {chuteSpec && <Puff group={puffGroup} size={Math.max((chuteSpec.shape === 'streamer' ? chuteSpec.stripWidth ?? 0.05 : chuteSpec.diameter) * 0.3, a.refDiameter * 1.5, 0.1)} />}
      <mesh ref={ghost} visible={false}><sphereGeometry args={[1, 16, 16]} /><meshBasicMaterial color="#0f766e" transparent opacity={0.85} depthTest={false} /></mesh>
      <Trail result={result} />
      <Smoke result={result} wind={drift} />
      <Pad railLength={launch.railLength} tiltRad={(launch.launchAngle * Math.PI) / 180} aimRad={((launch.launchDirection ?? 0) * Math.PI) / 180} bodyR={a.refDiameter / 2} />
      <OrbitControls makeDefault enabled={mode === 'orbit'} enablePan={false} enableZoom={!own} maxPolarAngle={Math.PI * 0.51} />
    </>
  );
}

export default function PlayerScene({ result, demo }: { result: SimResult; demo?: SceneInput & { frameloop: 'always' | 'never' } }) {
  const extras = useSettings((s) => s.sceneryExtras);
  const chosen = usePlayer((s) => s.camera);
  const today = useEffectiveWind();
  const world = useExtensions((s) => s.scene);
  const camera: CameraMode = demo ? 'orbit' : chosen === 'map' && !usePlayer.getState().flown?.site ? 'chase' : chosen === 'can' && !result.staging?.drops.some((d) => d.canId) ? 'chase' : chosen;
  const flown: Flown | null = usePlayer((s) => s.flown);
  const day = demo ? null : flown;
  const wind = demo?.wind ?? day?.windSpeed ?? today;
  const theme = demo ? null : world;
  const site = theme ? null : day?.site ?? null;
  const map = camera === 'map' && !!site;
  const bearing = day?.planeBearing ?? 0;
  const turn = day ? ((day.windToDeg - bearing) * Math.PI) / 180 : 0;
  const steady = !useTumbles();
  const placing = useRealSite((s) => s.placing);
  const place = useMemo(() => (placing ? (p: { lat: number; lon: number }) => {
    const r = useRealSite.getState();
    r.choose({ lat: +p.lat.toFixed(5), lon: +p.lon.toFixed(5) }, r.name);
    void usePlayer.getState().refly(true);
  } : null), [placing]);
  const units = useSettings((s) => s.units);
  const windLabel = `Wind ${units === 'metric' ? `${wind.toFixed(1)} m/s` : `${(wind * 2.23694).toFixed(0)} mph`}${day && (day.forecast || site) ? ` from ${compassName(day.windToDeg + 180)}` : ''}`;
  const far = (m: number) => (units === 'metric' ? `${m.toFixed(0)} m` : `${(m * 3.28084).toFixed(0)} ft`);
  return (
    <div className="sky player-sky" style={theme ? { background: theme.sky } : undefined}>
      <Canvas camera={{ fov: 45, near: 0.03, far: 30000, position: [8, 3, 12] }} dpr={demo ? [1, 1.5] : [1, 2]} gl={{ alpha: true, antialias: true, logarithmicDepthBuffer: true }}
        frameloop={demo?.frameloop ?? 'always'}
        // in the demo a sideways drag looks around and an up and down swipe still scrolls the page
        onCreated={demo ? ({ gl }) => requestAnimationFrame(() => { gl.domElement.style.touchAction = 'pan-y'; }) : undefined}>
        <SceneInputContext.Provider value={demo ?? null}>
        <fog attach="fog" args={[theme?.fog ?? '#e2f1fb', map ? 9e5 : site ? 1500 : 600, map ? 1e6 : site ? 14000 : 9000]} />
        <ambientLight intensity={theme?.ambient ?? 1.0} />
        <directionalLight position={[60, 120, 80]} intensity={theme?.sun ?? 1.7} />
        <directionalLight position={[-40, 20, -30]} intensity={0.4} color="#bcd8ff" />
        {site && day ? <SatelliteGround result={result} flown={{ ...day, site }} map={map} steady={steady} far={far} onPlace={map ? place : null} /> : <Ground colour={theme?.ground} grid={theme?.grid} />}
        {!site && !theme?.bare && <Scenery />}
        {theme?.Extra && <theme.Extra />}
        {!map && <WindArrow wind={wind} label={windLabel} turn={turn} />}
        {!site && <RangeMarkers unit={units} />}
        <SkyExtras result={result} cover={map ? 0 : site && day?.forecast ? day.forecast.hour.cloud / 100 : undefined} />
        {extras && !theme?.bare && !map && <Birds />}
        <Flight result={result} camera={camera} turn={turn} bearing={bearing} wide={placing} />
        {!demo && <Heading planeBearing={bearing} />}
        </SceneInputContext.Provider>
      </Canvas>
    </div>
  );
}
