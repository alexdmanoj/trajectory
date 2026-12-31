import { canChute, canSatsOf } from '../../engine/cansat';
import { Html, Line, OrbitControls } from '@react-three/drei';
import { Canvas, useFrame, useThree } from '@react-three/fiber';
import { useEffect, useMemo, useRef, useState } from 'react';
import * as THREE from 'three';
import { analyze } from '../../engine/analysis';
import { motorMounts, type Parachute, type Rocket } from '../../engine/model';
import { kitFeet, landerOf } from '../../engine/lander';
import { bayOf, bayParts } from '../../engine/electronics';
import { alongDrop, dropOpens, fromPad, fromPadLive, leavesRail, startsToward, crashOf, sampleAttitude, sampleBay, sampleTrack, indexAt, duration, visualLean, visualPitch, TOPPLE, topples, type Crash } from '../../engine/playback';
import type { SimResult, StagingInfo } from '../../engine/sim';
import { getMotor } from '../../engine/motors';
import { clusterSpots, flameLength, motorEnd, plumeLook } from '../../engine/plume';
import { Paint, Reflections, SUN } from '../lifelike';
import { Flame, Smoke, type FlameSpec } from './Exhaust';
import { without } from '../../engine/staging';
import { useDesign } from '../../store/design';
import { useFlightLog } from '../../store/flightlog';
import { useLaunch } from '../../store/launch';
import { useEffectiveWind } from '../../store/effectiveWind';
import { pilot, readPilot, stickToRocket } from '../../store/pilot';
import { flyOn, freeView, liveTop, unflown, usePlayer, type CameraMode, type Flown } from '../../store/player';
import { useRealSite } from '../../store/realsite';
import { groundToPlane } from '../../engine/geo';
import { compassName } from '../../engine/weather';
import { drawnGround, spectator } from './Land';
import { drawnWater, useWaterTurn } from './water';
import { canopyFall, canopyWidth, comesDown, downwind, linesLie, type Afloat } from './afloat';
import { Splash } from './Splash';
import { Heading, SatelliteGround, mapFrame } from './SatelliteGround';
import { useTumbles } from '../useTumbles';
import { SceneInputContext, useSceneClock, useSceneInput, type SceneInput } from './sceneInput';
import { useSettings } from '../../store/settings';
import type { BayLive } from '../BayModel';
import { finsBelow, RocketModel, useRocketGeometry } from '../RocketModel';
import { Scenery } from './Scenery';
import { SkyExtras } from './SkyExtras';
import { Airliners } from './Airliners';
import { Birds } from './Birds';
import { useExtensions } from '../../store/extensions';
import { WhistleSound, whistleLevel } from './whistleSound';
import { blastSize, CrashScene } from './Crash';
import { FlightSound } from './flightSound';
import { Bloom, fire } from './Bloom';
import { Readiness } from './loading';
import { mapView } from './mapView';
import { standFree } from './freeCamera';
import { eyeBehind, NoseBase, ShockCord, TubeMouth } from './Recovery';
import { groundOf, overTheHills } from '../../engine/ground';
import { padPlan, type PadMount } from '../../engine/pad';
import { LaunchPad } from './LaunchPad';
import { once } from './textures';
import { glideParts, podOf } from '../../engine/glider';
import { gliderBody, GliderPose, podNozzle, turnOf } from './gliderPose';
import { PodDrop } from './PodDrop';
import { wideAnchor, wideDistance, wideFrame, wideHeight, wideNear, wideWay } from './wideView';
import { Field } from './Field';
import { useDetail } from './real/detail';
import { lamp, resetSun, sunlit } from './real/light';
import { useSkyNow } from './real/now';
import { RealView } from './real/RealView';
import { WorkLight } from './real/WorkLight';
import { whistleFor, whistlePitch } from '../../engine/geometry';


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
/** A plain colour: as it is in the simple view, in the light of the day in the realistic one. */
const Plain = ({ color, real }: { color: string; real: boolean }) => (real ? <meshStandardMaterial color={color} roughness={0.8} /> : <meshBasicMaterial color={color} />);

function WindArrow({ wind, label, turn, real }: { wind: number; label: string; turn: number; real: boolean }) {
  if (wind < 0.05) return null;
  const len = Math.min(3 + wind * 0.9, 16);
  return (
    <group rotation={[0, -turn, 0]}><group position={[-14 - len / 2, 0.3, 8]}>
      <mesh rotation={[0, 0, -Math.PI / 2]}><cylinderGeometry args={[0.12, 0.12, len, 12]} /><Plain color="#e8590c" real={real} /></mesh>
      <mesh position={[len / 2 + 0.5, 0, 0]} rotation={[0, 0, -Math.PI / 2]}><coneGeometry args={[0.4, 1, 16]} /><Plain color="#e8590c" real={real} /></mesh>
      <Html position={[0, 1.2, 0]} center className="scene-label">{label}</Html>
    </group></group>
  );
}

function RangeMarkers({ unit, real }: { unit: 'metric' | 'imperial'; real: boolean }) {
  const marks = [-400, -200, -100, -50, 50, 100, 200, 400, 800, 1600];
  return (
    <group>
      {marks.map((m) => (
        <group key={m} position={[m, 0, 0]}>
          <mesh position={[0, 1.5, 0]}><cylinderGeometry args={[0.06, 0.06, 3, 8]} /><Plain color="#ffffff" real={real} /></mesh>
          <Html position={[0, 3.4, 0]} center className="scene-label">{unit === 'metric' ? `${Math.abs(m)} m` : `${Math.round(Math.abs(m) * 3.28084)} ft`}</Html>
        </group>
      ))}
    </group>
  );
}

/** Trajectory so far, coloured by speed and fading with age. */
function Trail({ result, plan, gap, flat = false }: { result: SimResult; /** the predicted flight, for the speed that gets the hottest colour */ plan: SimResult; /** clear space left behind the rocket, m */ gap: number; /** drawn on the map */ flat?: boolean }) {
  const [pts, setPts] = useState<{ p: [number, number, number][]; c: [number, number, number][] }>({ p: [[0, 0, 0], [0, 0.01, 0]], c: [[1, 1, 1], [1, 1, 1]] });
  const last = useRef(-1);
  const clock = useSceneClock();
  const vmax = useMemo(() => Math.max(...plan.track!.vx.map((v, i) => Math.hypot(v, plan.track!.vz[i]!))), [plan]);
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
    const s = sampleTrack(tr, now);
    for (let i = 0; i <= end; i += step) {
      if (Math.hypot(tr.x[i]! - s.x, tr.z[i]! - s.z, tr.y[i]! - s.y) < gap) continue;
      speedColor(Math.hypot(tr.vx[i]!, tr.vz[i]!, tr.vy[i]!) / vmax, col);
      const age = now - tr.t[i]!;
      col.lerp(sky, Math.min(Math.max((age - 20) / 60, 0), 0.65)); // old parts fade toward the sky colour
      p.push([tr.x[i]!, flat ? 0.5 : tr.z[i]!, tr.y[i]!]); c.push([col.r, col.g, col.b]);
    }
    while (p.length < 2) { p.push([0, 0.001 * p.length, 0]); c.push(c[0] ?? [1, 1, 1]); }
    setPts({ p, c });
  });
  return <Line points={pts.p} vertexColors={pts.c} lineWidth={2} transparent opacity={0.75} />;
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
 * The parachute: canopy, and a line from every seam to one point. The group's origin is the point where the lines meet, and +Y runs up the lines.
 * The Scene puts it above the rocket and tells it how open it is (userData.f, 0 to 1) and the time (userData.t). With `tether` it also has a short
 * plain cord of its own, that long, down to what hangs from it.
 */
function Chute({ diameter, group, active, tether }: { diameter: number; group: React.RefObject<THREE.Group>; active: boolean; tether?: number }) {
  const lines = useRef<THREE.InstancedMesh>(null);
  const canopy = useRef<THREE.Group>(null);
  const R = diameter / 2;
  const lineLen = Math.max(diameter * 1.1, 0.4);
  const geo = useMemo(() => canopyGeometry(R), [R]);
  const seams = useMemo(() => Array.from({ length: GORES }, (_, i) => { const a = (i / GORES) * Math.PI * 2, r = R * Math.sin(HEM_SEAM); return new THREE.Vector3(r * Math.cos(a), 0, r * Math.sin(a)); }), [R]);
  const tmp = useMemo(() => ({ v: new THREE.Vector3(), up: new THREE.Vector3(0, 1, 0), way: new THREE.Vector3(), q: new THREE.Quaternion(), s: new THREE.Vector3(), m: new THREE.Matrix4() }), []);
  const thread = Math.min(Math.max(diameter * 0.0022, 0.0005), 0.002);
  useFrame(({ camera, size }) => {
    const g = group.current, threads = lines.current, c = canopy.current;
    if (!g || !threads || !c) return;
    const f = Math.min(Math.max((g.userData.f as number | undefined) ?? 0.001, 0.001), 1);
    const t = (g.userData.t as number | undefined) ?? 0;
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
    // a thread is never thinner than about a dot of the picture
    const thick = Math.max(thread, (Math.tan(((camera as THREE.PerspectiveCamera).fov * Math.PI) / 360) * camera.position.distanceTo(g.getWorldPosition(tmp.v))) / Math.max(size.height, 200) * 1.35);
    for (let i = 0; i < GORES; i++) {
      tmp.v.copy(seams[i]!).applyMatrix4(c.matrix);
      const len = tmp.v.length();
      threads.setMatrixAt(i, tmp.m.compose(tmp.way.copy(tmp.v).multiplyScalar(0.5), tmp.q.setFromUnitVectors(tmp.up, tmp.v.divideScalar(len || 1)), tmp.s.set(thick, len, thick)));
    }
    threads.instanceMatrix.needsUpdate = true;
  });
  if (!active) return null;
  return (
    <group ref={group}>
      <group ref={canopy}>
        <mesh geometry={geo}><meshStandardMaterial vertexColors side={THREE.DoubleSide} roughness={0.85} /></mesh>
      </group>
      <instancedMesh ref={lines} args={[undefined, undefined, GORES]} frustumCulled={false} castShadow><cylinderGeometry args={[1, 1, 1, 6, 1, true]} /><meshStandardMaterial color="#e4e0d4" roughness={0.8} /></instancedMesh>
      {tether !== undefined && <mesh position={[0, -tether / 2, 0]}><cylinderGeometry args={[0.0016, 0.0016, tether, 8]} /><meshStandardMaterial color="#efece2" roughness={0.9} /></mesh>}
    </group>
  );
}

/** A streamer: a strip tied to the shock cord that unrolls when it comes out and then flutters. Same group contract as the parachute. */
function StreamerStrip({ length, width, group }: { length: number; width: number; group: React.RefObject<THREE.Group> }) {
  const geo = useMemo(() => new THREE.PlaneGeometry(width, length, 1, 28), [length, width]);
  const base = useMemo(() => Float32Array.from((geo.getAttribute('position') as THREE.BufferAttribute).array as Float32Array), [geo]);
  useFrame(() => {
    const g = group.current;
    if (!g) return;
    const f = Math.min(Math.max((g.userData.f as number | undefined) ?? 0.001, 0.001), 1);
    const t = (g.userData.t as number | undefined) ?? 0;
    const attr = geo.getAttribute('position') as THREE.BufferAttribute;
    for (let i = 0; i < attr.count; i++) {
      const x = base[i * 3]!, y = base[i * 3 + 1]!;
      const u = (y + length / 2) / length; // 0 at the knot, 1 at the free end
      const amp = width * 1.4 * u * f;
      attr.setXYZ(i, x + Math.sin(u * 9 - t * 14) * amp, u * length * f, Math.cos(u * 7 - t * 11) * amp * 0.7);
    }
    attr.needsUpdate = true;
    geo.computeVertexNormals();
  });
  return (
    <group ref={group}>
      <mesh geometry={geo} frustumCulled={false}><meshStandardMaterial color="#ff6a2b" side={THREE.DoubleSide} roughness={0.45} metalness={0.15} /></mesh>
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

/** What has let go, for the cameras: since when, where it is, its size, and how much parachute is over it. */
export type Faller = { t: number; pos: THREE.Vector3; size: number; over: number; move: (t: number) => void };

/** A stage or a set of boosters that let go: flown on its own along the path the simulation worked out for it, under its own parachute if it has one, and left lying where it lands. */
function Drop({ d, rocket, fallers, turned, wind, fine }: { d: StagingInfo['drops'][number]; rocket: Rocket; fallers: Set<Faller>; /** how far the rocket had turned about its own length by then */ turned: (t: number) => number; wind: { x: number; z: number }; fine: boolean }) {
  const set = useMemo(() => (d.strapOnIds.length ? rocket.stages.flatMap((s) => s.components.flatMap((p) => p.children)).find((c) => c.type === 'strapon' && c.id === d.strapOnIds[0]) : undefined), [d, rocket]);
  const piece = useMemo<Rocket>(() => (set && set.type === 'strapon'
    ? { id: set.id, name: set.name, stages: [{ id: set.id, name: set.name, components: set.components }] }
    : { ...rocket, stages: rocket.stages.filter((s) => d.stageIds.includes(s.id)) }), [d, rocket, set]);
  const size = useMemo(() => { const a = analyze(piece); return { long: a.length, cgTail: a.length - a.cg, r: a.refDiameter / 2, mass: a.mass }; }, [piece]);
  const copies = useMemo(() => (set && set.type === 'strapon' ? setCopies(set) : [{ x: 0, z: 0, turn: 0 }]).map((cp) => ({ ...cp, body: { current: null as THREE.Group | null }, chute: { current: null as THREE.Group | null } })), [set]);
  const chute = useMemo(() => (d.hasChute ? piece.stages.flatMap((s) => s.components.flatMap((p) => p.children)).find((c): c is Parachute => c.type === 'parachute') : undefined), [d, piece]);
  const cord = Math.max(size.long * 0.8, 0.15), over = !chute ? 0 : cord + (chute.shape === 'streamer' ? chute.stripLength ?? 0.5 : Math.max(chute.diameter * 1.1, 0.4) + chute.diameter * 0.4);
  const waterTurn = useWaterTurn();
  const way = useMemo(() => {
    const opens = dropOpens(d), end = d.path[d.path.length - 1]!, first = d.path[0]!, was = new THREE.Euler(d.lean ?? 0, 0, -first.th, 'ZYX'), spin = turned(d.t);
    // boosters come off to their own sides, and end up far enough apart for their parachutes
    const sides = copies.map((cp) => new THREE.Vector3(cp.x, 0, cp.z).applyAxisAngle(new THREE.Vector3(0, 1, 0), spin).applyEuler(was)), room = Math.max(chute && chute.shape !== 'streamer' ? chute.diameter * 0.8 : 0, size.long);
    /** the tail of copy `k`, and how it is turned */
    const at = (k: number, t: number) => {
      const p = alongDrop(d.path, t), cp = copies[k]!, side = sides[k]!, since = t - d.t, hung = Math.max(t - opens, 0), down = t >= end.t, lean = (d.lean ?? 0) * Math.exp(-since);
      const off = Math.hypot(cp.x, cp.z), apart = off > 0 ? 1 + Math.min(since * 2, room) / off : 0, th = side.x < -1e-6 ? 2 * first.th * (down ? 0 : Math.exp(-1.5 * hung)) - p.th : p.th; // each turns its nose outward, away from the rocket
      const nose = new THREE.Vector3(Math.sin(th) * Math.cos(lean), Math.cos(th) * Math.cos(lean), Math.sin(lean));
      return { nose, tail: new THREE.Vector3(p.x + side.x * apart, p.z + side.y * apart, p.y + side.z * apart).addScaledVector(nose, -size.cgTail), turn: new THREE.Euler(lean, 0, -th, 'ZYX') };
    };
    // the ones that come down on water
    const afloat = copies.map((_, k): Afloat | null => {
      const q = at(k, end.t).tail, top = drawnWater.at(q.x, q.z);
      if (top === null) return null;
      let t = end.t - 0.11, p = at(k, t); // (in its last tenth of a second it lies down on the ground)
      const low = () => p.tail.y + Math.min(p.nose.y * size.long, 0);
      for (let i = 0; i < 400 && low() < top; i++) { t -= 0.01; p = at(k, t); }
      const v = at(k, t - 0.05).tail.sub(p.tail).multiplyScalar(-20), mid = p.tail.clone().addScaledVector(p.nose, size.long / 2);
      return comesDown({ t, at: mid.setY(top), nose: p.nose, v, mass: d.mass / Math.max(d.count, 1), long: size.long, r: size.r, wind });
    });
    return { opens, end, at, afloat, blown: downwind(wind) };
  }, [d, copies, size, chute, turned, wind, waterTurn]);
  useEffect(() => {
    const { opens, end, at, afloat, blown } = way, turn = new THREE.Quaternion(), up = new THREE.Vector3(), y = new THREE.Vector3(0, 1, 0);
    const f: Faller = { t: d.t, pos: new THREE.Vector3(), size: size.long, over: 0, move: (t) => {
      const seen = t >= d.t, p = alongDrop(d.path, t), hung = Math.max(t - opens, 0), lies = end.z + size.r;
      f.pos.set(p.x, p.z, p.y); f.over = over * Math.min(hung / 0.5, 1) * (1 - 0.8 * canopyFall(t - end.t));
      copies.forEach((cp, k) => {
        const g = cp.body.current, c = cp.chute.current; if (!g) return;
        g.visible = seen; if (c) c.visible = seen && hung > 0; if (!seen) return;
        const w = afloat[k], swims = w && t > w.t ? t - w.t : 0, q = at(k, swims ? w!.t : t), since = swims || Math.max(t - end.t, 0), low = swims ? w!.at.y : end.z;
        g.rotation.copy(q.turn);
        if (swims) { const r = w!.pose(swims); q.nose.copy(r.nose); q.tail.copy(r.middle).addScaledVector(r.nose, -size.long / 2); g.quaternion.premultiply(r.turn); } else q.tail.y = Math.max(q.tail.y, lies);
        g.position.copy(q.tail);
        if (swims && k === 0) f.pos.y = Math.max(low, q.tail.y + q.nose.y * size.long * 0.5);
        if (!c) return;
        // the canopy stands over it, and sinks down beside it once it is down
        if (since > 0) linesLie(since, w ? w.way : blown, up); else up.copy(q.nose);
        c.position.copy(q.tail).addScaledVector(q.nose, size.long).addScaledVector(up, cord); c.position.y += (low + 0.01 - c.position.y) * canopyFall(since);
        c.quaternion.copy(turn.setFromUnitVectors(y, up)); const slack = canopyWidth(since); c.scale.set(slack, 1, slack);
        c.userData.f = Math.max(Math.min(hung / 0.5, 1), 0.001); c.userData.t = t + k;
      });
    } };
    fallers.add(f);
    return () => { fallers.delete(f); };
  }, [d, copies, size, over, cord, way, fallers]);
  return (
    <>
      {copies.map((cp, i) => (
        <group key={i}>
          <group ref={cp.body} visible={false}><group rotation={[0, cp.turn + turned(d.t), 0]}><RocketModel rocket={piece} anchor="tail" /></group></group>
          {chute && (chute.shape === 'streamer' ? <StreamerStrip length={chute.stripLength ?? 0.5} width={chute.stripWidth ?? 0.05} group={cp.chute} /> : <Chute diameter={chute.diameter} group={cp.chute} active tether={cord} />)}
          {way.afloat[i] && <Splash of={way.afloat[i]!} wind={wind} fine={fine} />}
        </group>
      ))}
    </>
  );
}

/** Where the first CanSat is right now, for the camera that follows it; null while it is still on board. */
const canAt: { pos: THREE.Vector3 | null; /** from there to the middle between it and its parachute, once that lies beside it */ beside: THREE.Vector3 } = { pos: null, beside: new THREE.Vector3() };

/** A CanSat that was let out: a can under its own small parachute, left standing where it lands with the parachute beside it. */
function CanDrop({ d, rocket, follow, wind, fine }: { d: StagingInfo['drops'][number]; rocket: Rocket; /** the camera that follows a CanSat follows this one */ follow: boolean; wind: { x: number; z: number }; fine: boolean }) {
  useEffect(() => () => { if (follow) canAt.pos = null; }, [follow]);
  const can = useMemo(() => canSatsOf(rocket).find((c) => c.id === d.canId), [d, rocket]);
  const group = useRef<THREE.Group>(null), chute = useRef<THREE.Group>(null);
  const clock = useSceneClock();
  const width = can ? canChute(can) : 0, H = can?.length ?? 0.1, R = (can?.diameter ?? 0.06) / 2;
  const opensAt = d.t; // its parachute opens as it is pushed out
  const waterTurn = useWaterTurn(), afloat = useMemo<Afloat | null>(() => {
    const n = d.path.length - 1, e = d.path[n]!, b = d.path[Math.max(n - 1, 0)]!, y = e.y - Math.min((e.t - d.t) * 0.6, 2), top = drawnWater.at(e.x, y), dt = Math.max(e.t - b.t, 1e-3);
    if (top === null) return null;
    const v = new THREE.Vector3((e.x - b.x) / dt, (e.z - b.z) / dt, (e.y - b.y) / dt), early = Math.max(top + H / 2 - e.z, 0) / Math.max(-v.y, 0.5);
    return comesDown({ t: e.t - early, at: new THREE.Vector3(e.x - v.x * early, top, y - v.z * early), nose: new THREE.Vector3(0.05, 1, 0), v, mass: d.mass, long: H, r: R, wind });
  }, [d, H, R, wind, waterTurn]);
  const lay = useMemo(() => ({ way: afloat?.way ?? downwind(wind), nose: new THREE.Vector3(), up: new THREE.Vector3() }), [afloat, wind]);
  useFrame(() => {
    const g = group.current, c = chute.current;
    if (!g) return;
    const t = clock.t, path = d.path, end = path[path.length - 1]!;
    g.visible = t >= d.t;
    const swims = afloat && t > afloat.t ? t - afloat.t : 0;
    if (c) c.visible = t >= opensAt;
    if (t < d.t) { if (follow) canAt.pos = null; return; }
    let lo = 0, hi = path.length - 1;
    const tt = Math.min(t, end.t);
    while (hi - lo > 1) { const mid = (lo + hi) >> 1; if (path[mid]!.t <= tt) lo = mid; else hi = mid; }
    const p0 = path[lo]!, p1 = path[hi]!, f = p1.t > p0.t ? Math.min(Math.max((tt - p0.t) / (p1.t - p0.t), 0), 1) : 0;
    // it drifts a little to the far side, so it neither hides behind the rocket nor passes behind the camera
    const x = p0.x + (p1.x - p0.x) * f, y = p0.y + (p1.y - p0.y) * f - Math.min((t - d.t) * 0.6, 2), z = p0.z + (p1.z - p0.z) * f;
    g.position.set(x, Math.max(z, end.z + H / 2), y);
    if (follow) { canAt.pos = g.position; canAt.beside.set(0, 0, 0); }
    const open = Math.min(Math.max((t - opensAt) / 0.5, 0), 1), down = t >= end.t;
    if (swims) { const q = afloat!.pose(swims); g.position.copy(q.middle); g.quaternion.setFromUnitVectors(CAN_UP, q.nose); }
    else g.rotation.set(0, 0, down ? 0 : (width > 0 ? 1 - open : 1) * (t - d.t) * 3 + (width > 0 ? 0.12 * open * Math.sin(t * 2.1) : 0));
    if (!c) return;
    // the canopy stands over the can, and falls over beside it once it is down
    const since = swims || Math.max(t - end.t, 0), { nose, up, way } = lay, slack = canopyWidth(since);
    nose.copy(CAN_UP).applyQuaternion(g.quaternion);
    if (since > 0) linesLie(since, way, up); else up.copy(nose);
    c.position.copy(g.position).addScaledVector(nose, H / 2).addScaledVector(up, H * 0.8);
    if (swims) c.position.y += (afloat!.at.y + 0.01 - c.position.y) * canopyFall(since);
    c.quaternion.setFromUnitVectors(CAN_UP, up); c.scale.set(slack, 1, slack);
    if (follow) canAt.beside.copy(way).multiplyScalar((H * 0.8 + Math.max(width * 1.1, 0.4) + width * 0.3) * 0.5 * canopyFall(since));
    c.userData.f = Math.max(open, 0.001); c.userData.t = t;
  });
  if (!can) return null;
  return (
    <>
    <group ref={group} visible={false}>
      <mesh castShadow><cylinderGeometry args={[R, R, H * 0.9, 32]} /><meshStandardMaterial color="#c9ced6" metalness={0.55} roughness={0.35} /></mesh>
      <mesh><cylinderGeometry args={[R * 1.004, R * 1.004, H * 0.42, 32, 1, true]} /><meshStandardMaterial color="#1f3a6e" roughness={0.6} /></mesh>
      {[1, -1].map((s) => <mesh key={s} position={[0, s * H * 0.475, 0]}><cylinderGeometry args={[s > 0 ? R * 0.84 : R, s > 0 ? R : R * 0.84, H * 0.05, 32]} /><meshStandardMaterial color="#aeb5bf" metalness={0.6} roughness={0.35} /></mesh>)}
    </group>
    {width > 0 && <Chute diameter={width} group={chute} active tether={H * 0.8} />}
    {afloat && <Splash of={afloat} wind={wind} fine={fine} />}
    </>
  );
}
const CAN_UP = new THREE.Vector3(0, 1, 0);

/** A thin white ring with a dark edge, to be seen on any sky. */
const ringMap = (): THREE.CanvasTexture => once('ring', () => { const c = document.createElement('canvas'); c.width = c.height = 128; const g = c.getContext('2d')!; for (const [w, k] of [[13, 'rgba(12,20,40,.45)'], [7, '#fff']] as const) { g.lineWidth = w; g.strokeStyle = k; g.beginPath(); g.arc(64, 64, 52, 0, Math.PI * 2); g.stroke(); } const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; return t; });

const NO_CRASH: Crash = { t: Infinity, speed: 40, vx: 0, vy: 0, vz: -40 }, ON_PAD = new THREE.Matrix4();

function Flight({ result: flight, plan: predicted, live, camera: mode, turn, bearing, wide, sunLight, real }: { sunLight: number; /** lit by the realistic view's sun and sky */ real: boolean; result: SimResult; /** the predicted flight: the same one, except for a rocket flown by radio */ plan: SimResult; /** it is being flown by hand now, and `result` still grows */ live: boolean; camera: CameraMode; /** how far the wind at the ground is turned to the right of the flight's direction, radians */ turn: number; /** compass bearing of the flight's direction */ bearing: number; wide: boolean }) {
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
  const frame = useMemo(() => mapFrame(live ? predicted : flight, bearing, wide), [live, predicted, flight, bearing, wide]);
  const a = useMemo(() => analyze(rocket), [rocket]);
  const info = predicted.staging;
  // the rocket as it is after each let-go: what is drawn, and how long it is
  const configRockets = useMemo(() => (info ? info.configs.map((c) => (c.removedStageIds.length || c.removedStrapOnIds.length ? without(rocket, c.removedStageIds, c.removedStrapOnIds) : rocket)) : [rocket]), [info, rocket]);
  const lengths = useMemo(() => configRockets.map((r) => analyze(r).length), [configRockets]);
  const finalRocket = configRockets[configRockets.length - 1]!;
  const chuteSpec = useMemo(() => finalRocket.stages.flatMap((s) => s.components.flatMap((p) => p.children)).find((c): c is Parachute => c.type === 'parachute'), [finalRocket]);
  const [cfgIndex, setCfgIndex] = useState(0);
  // the pad is built round the rocket: its rod runs through the lowest launch lug, or its rail along the buttons
  const fullGeo = useRocketGeometry(rocket);
  const mount = useMemo<PadMount>(() => {
    const low = (kind: 'lug' | 'rail') => fullGeo.hardware.filter((h) => h.kind === kind).sort((p, q) => p.y - q.y)[0], lug = low('lug'), rail = low('rail');
    if (rail) return { kind: 'rail', angle: rail.angle, radius: rail.surface ?? a.refDiameter / 2, inner: rail.inner ?? 0.006, outer: rail.outer ?? 0.011, reach: (rail.baseHeight ?? 0) + (rail.flangeHeight ?? 0), up: a.length + rail.y };
    if (lug) return { kind: 'lug', angle: lug.angle, radius: lug.radius, inner: lug.inner ?? 0.004, outer: lug.outer ?? 0.005, reach: 0, up: a.length + lug.y - (lug.length ?? 0) / 2 };
    // a glider goes up its rod on the lug of its engine pod
    const pod = podOf(rocket), set = pod && fullGeo.sets.find((q) => q.id === pod.id), cp = set?.copies[0], on = set?.pieces.hardware.filter((h) => h.kind === 'lug').sort((p, q) => p.y - q.y)[0];
    if (cp && on) { const px = cp.x + Math.cos(cp.turn + on.angle) * on.radius, pz = cp.z - Math.sin(cp.turn + on.angle) * on.radius; return { kind: 'lug', angle: Math.atan2(-pz, px), radius: Math.hypot(px, pz), inner: on.inner ?? 0.004, outer: on.outer ?? 0.005, reach: 0, up: a.length + on.y - (on.length ?? 0) / 2 }; }
    const fins = rocket.stages.flatMap((s) => s.components.flatMap((c) => c.children)).find((c) => c.type === 'fins');
    return { kind: 'none', angle: fins && fins.type === 'fins' ? ((fins.angle ?? 0) * Math.PI) / 180 + Math.PI / fins.count : 0, radius: 0, inner: 0, outer: 0, reach: 0, up: 0 };
  }, [fullGeo, a, rocket]);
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
  // the shock cord: about three times the rocket's length in all, with the parachute tied on a third of the way from the nose cone
  const mouth = useMemo(() => {
    const tube = finalRocket.stages[0]?.components[1], outer = (noseComp?.baseDiameter ?? (tube?.type === 'tube' ? tube.outerDiameter : a.refDiameter)) / 2;
    const wall = tube && tube.type !== 'nose' && !tube.filled ? tube.thickness : outer * 0.04, inner = Math.max(outer - Math.max(wall, 0.0003), outer * 0.6);
    return { outer, inner, depth: Math.max(Math.min((tube?.length ?? outer * 8) * 0.92, outer * 9), outer * 2) };
  }, [finalRocket, noseComp, a]);
  const cordLong = Math.min(Math.max((lengths[lengths.length - 1] ?? a.length) * 1.25, 0.2), 4), cordShort = cordLong * 0.44;
  const rope = useMemo(() => (chuteSpec ? new ShockCord(mouth.outer * 2, mouth.inner, cordLong * 1.012 + mouth.inner * 1.5, cordShort) : null), [chuteSpec, mouth, cordLong, cordShort]);
  useEffect(() => () => rope?.dispose(), [rope]);
  const hung = useMemo(() => ({ mouth: new THREE.Vector3(), nose: new THREE.Vector3(), turn: new THREE.Quaternion(), knot: new THREE.Vector3(), up: new THREE.Vector3(), eye: new THREE.Vector3(), tip: new THREE.Vector3(), a: new THREE.Vector3(), b: new THREE.Vector3(), q: new THREE.Quaternion() }), []);
  const cfgRef = useRef(0);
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
      const stack = set ? set.components : rocket.stages[m.stageIndex]!.components, last = stack[stack.length - 1];
      const d = found.mount.motorDiameter, back = motorEnd(m.x, last ? (a.layout[last.id]?.x ?? 0) + last.length : m.x, d);
      const copies = set ? setCopies(set) : [{ x: 0, z: 0, turn: 0 }];
      const spots = clusterSpots(found.mount.cluster ?? 1, d);
      copies.forEach((cp, i) => spots.forEach(([sx, sz], k) => out.push({ key: `${m.mountId}-${i}-${k}`, motor, tIgn: m.tIgn, stageId, strapOnId: set?.id ?? null, x: back, dia: d, at: [cp.x + sx * Math.cos(cp.turn) + sz * Math.sin(cp.turn), cp.z - sx * Math.sin(cp.turn) + sz * Math.cos(cp.turn)] })));
    }
    return out;
  }, [info, rocket, a]);
  // Fins set at an angle make a rocket spin. The simulated flight says how far it has turned at every moment, counted the way the fins push it, which is backwards round the axis of the scene.
  const roll = useMemo(() => Float64Array.from(predicted.track!.t, (_, i) => -(predicted.track!.roll?.[i] ?? 0)), [predicted]);
  const peakThrust = useMemo(() => Math.max(1, ...predicted.track!.thrust), [predicted]);
  const fallers = useMemo(() => new Set<Faller>(), []), [, setLetGo] = useState(0), letGo = useRef(0);
  const L = a.length;
  const { camera, controls } = useThree() as unknown as { camera: THREE.PerspectiveCamera; controls: { target: THREE.Vector3; update: () => void; getAzimuthalAngle: () => number } | null };
  const span = useRef(0); // how far away the Free camera was when the person took hold of it
  /** What dragging turns in the Free view. The real camera follows it, but never into the ground. */
  const free = useMemo(() => new THREE.PerspectiveCamera(), []);
  const rocketGroup = useRef<THREE.Group>(null);
  const flameLight = useRef<THREE.PointLight>(null);
  const chuteGroup = useRef<THREE.Group>(null);
  const sun = useRef<THREE.DirectionalLight>(null), sunAt = useMemo(() => new THREE.Object3D(), []), shade = useRef<THREE.Mesh>(null);
  const room = useRef(1e3);
  const quality = useSettings((st) => st.quality), fine = quality !== 'low';
  // how far the motor stands out of the back, the colour of its light, and its longest flame
  const out = useMemo(() => Math.max(0, ...flames.map((f) => f.x - a.length)), [flames, a]);
  const main = flames[0], glow = useMemo(() => { const q = main ? plumeLook(main.motor).mid : [1, 0.7, 0.3]; return new THREE.Color(q[0]!, q[1]! * 0.85, q[2]! * 0.75); }, [main]);
  const plan = useMemo(() => padPlan({ railLength: launch.railLength, bodyR: a.refDiameter / 2, drop: out, mount }), [launch.railLength, a, out, mount]);
  // what is drawn is the simulated flight with the rocket's tail standing on this pad
  const byHand = usePlayer((st) => st.radio) && !own; // how such a flight goes and ends is not known until it does
  const shown = useMemo(() => (byHand ? fromPadLive(flight, plan.lift, !!kit, leavesRail(predicted)) : { result: fromPad(flight, plan.lift, !!kit), more: () => {} }), [flight, predicted, byHand, plan.lift, kit]), { result } = shown, tr = result.track!;
  const turned = useMemo(() => (t: number) => roll[indexAt(predicted.track!, t)]! - (sampleBay(tr, t)?.twist ?? 0), [roll, predicted, tr]);
  const lean0 = useMemo(() => { const n = startsToward(predicted.track!), tilt = Math.acos(Math.min(Math.max(n[1], -1), 1)); return { tilt, aim: tilt > 1e-4 ? Math.atan2(-n[2], -n[0]) : 0 }; }, [predicted]);
  const longest = useMemo(() => Math.max(0.05, ...flames.map((f) => flameLength(f.motor.avgN, plumeLook(f.motor)))), [flames]);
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
  const tEnd = live ? Infinity : tr.t[tr.t.length - 1]!, floor = live ? 0 : tr.z[tr.z.length - 1]!; // how high the ground is where it comes down
  /** The lowest a camera may go: over real ground, what is drawn there. */
  const level = predicted.landingHeight === undefined, soil = (x: number, z: number) => (level ? 0 : drawnGround.at(x, z));
  // the electronics bay: its light and the tabs on the fins
  const bay = useRef<BayLive>({ stage: 0, a: 0, b: 0, t: 0 }), pack = useMemo(() => bayOf(rocket)?.bay ?? null, [rocket]);
  const opened = useRef(-1); // when the parachute came out of the flight that is in the air now
  // the way it was still sliding just before it touched the ground
  const endV = useMemo(() => { const b = sampleTrack(tr, Math.max(tEnd - 0.1, 0)); return { x: b.vx, y: b.vy }; }, [tr, tEnd]);
  // a glider: how it lies in the air and on the ground, its pod's place as it lets go, and its tailplane once that has popped up
  const flat3 = useMemo(() => (tr.att ? gliderBody(finalRocket) : null), [tr, finalRocket]), wide3 = Math.max(L, (flat3?.wide ?? 0) * 0.95); // how big it is for the shadow picture
  const popped = useMemo(() => configRockets.map((r) => { if (!glideParts(r).some((q) => q.f.popUp)) return r; const c = structuredClone(r); for (const q of glideParts(c)) q.f.popUp = false; return c; }), [configRockets]);
  const [up6, setUp6] = useState(false), up6Ref = useRef(false);
  const pod = useMemo(() => { const p = podOf(rocket); return p && p.atEjection ? p : null; }, [rocket]);
  /** when the pod's ejection charge pushes it off, and where its nozzle is on the glider */
  const podGone = useMemo(() => (pod && result.staging?.drops.find((d) => d.strapOnIds.includes(pod.id))?.t) || Infinity, [pod, result, live]), nozzle = useMemo(() => (pod ? podNozzle(rocket, pod) : null), [pod, rocket]);
  const podAt = (d: StagingInfo['drops'][number]) => {
    const w = sampleAttitude(tr, d.t); if (!w || !pod) return null;
    const turn = turnOf(w.nose, w.back), s = sampleTrack(tr, d.t + 0.02), [cp] = setCopies(pod), ends = pod.components[pod.components.length - 1]!, back = a.length - ((a.layout[ends.id]?.x ?? 0) + ends.length);
    return { turn, at: new THREE.Vector3(cp!.x, back - s.cgTail, cp!.z).applyQuaternion(turn).add(new THREE.Vector3(s.x, s.z, s.y)) };
  };
  const tDeploy = useMemo(() => { const i = tr.chute.findIndex((c) => c > 0); return i < 0 ? -1 : tr.t[i]!; }, [tr, live]); // (the record of a live flight grows, so it is looked through again once it is complete)
  // a fall with nothing open ends in a crash: how the rocket lies as it hits, for the pieces to start from
  const crash = useMemo(() => crashOf(result), [result]);
  const wreck = useMemo(() => {
    if (!crash) return null;
    const e = sampleTrack(tr, crash.t), ang = visualPitch(e, result.apogeeTime), lean = visualLean(e), n = new THREE.Vector3(Math.sin(ang) * Math.cos(lean), Math.cos(ang) * Math.cos(lean), Math.sin(lean)), length = lengths[lengths.length - 1] ?? 0;
    const w = sampleAttitude(tr, crash.t);
    if (w) n.set(w.nose[0]!, w.nose[2]!, w.nose[1]!).normalize();
    const pose = new THREE.Matrix4().compose(new THREE.Vector3(e.x - n.x * e.cgTail, floor + Math.max(-n.y * e.cgTail, 0), e.y - n.z * e.cgTail), w ? turnOf(w.nose, w.back) : new THREE.Quaternion().setFromEuler(new THREE.Euler(lean, 0, -ang, 'ZYX')), new THREE.Vector3(1, 1, 1));
    const middle = new THREE.Vector3(0, length / 2, 0).applyMatrix4(pose);
    return { pose, length, size: blastSize(length), at: new THREE.Vector3(middle.x, floor, middle.z) };
  }, [crash, tr, result, lengths, floor]);
  // coming down on water: it splashes, goes under, and floats up again
  const waterTurn = useWaterTurn(), level0 = useMemo(() => { const n = tr.t.length - 1; return own || live ? null : drawnWater.at(tr.x[n]!, tr.y[n]!); }, [waterTurn, own, live, tr]);
  const raft = useMemo<Afloat | null>(() => {
    if (level0 === null || !Number.isFinite(tEnd)) return null;
    const m = analyze(finalRocket);
    if (flat3) {
      // a glider touches the water with its lowest point
      let t = tEnd; for (let i = 0; i < 600 && GliderPose.low(flat3, tr, t) < level0; i++) t -= 0.004;
      const e = sampleTrack(tr, t), w = sampleAttitude(tr, t)!, b = sampleTrack(tr, Math.max(t - 0.05, 0));
      return comesDown({ t, at: new THREE.Vector3(e.x, level0, e.y), nose: new THREE.Vector3(w.nose[0]!, w.nose[2]!, w.nose[1]!), v: new THREE.Vector3(b.vx * 0.2, b.vz, b.vy * 0.2) /* it skims along the water */, mass: m.mass, long: m.length * 0.5, r: m.refDiameter / 2, wind: drift });
    }
    const pose = (t: number) => { const e = sampleTrack(tr, t), ang = visualPitch(e, result.apogeeTime), lean = visualLean(e), n = new THREE.Vector3(Math.sin(ang) * Math.cos(lean), Math.cos(ang) * Math.cos(lean), Math.sin(lean)); return { e, n, low: e.z - Math.max(n.y * e.cgTail, -n.y * (m.length - e.cgTail)) }; };
    let t = tEnd; for (let i = 0; i < 600 && pose(t).low < level0; i++) t -= 0.004; // the flight ends when its middle is down: the end that goes first is wet a little earlier
    const { e, n } = pose(t), b = sampleTrack(tr, Math.max(t - 0.05, 0));
    return comesDown({ t, at: new THREE.Vector3(e.x + n.x * (m.length / 2 - e.cgTail), level0, e.y + n.z * (m.length / 2 - e.cgTail)), nose: n, v: new THREE.Vector3(b.vx, b.vz, b.vy), mass: m.mass, long: m.length, r: m.refDiameter / 2, wind: drift });
  }, [level0, tr, tEnd, finalRocket, result, drift, flat3]);
  const glider = useMemo(() => (flat3 ? new GliderPose(flat3, tr, raft?.t ?? tEnd, endV, !!raft) : null), [flat3, tr, tEnd, raft, endV]);
  useEffect(() => {
    if (own || live) return;
    const wet = raft !== null, was = clock.duration; clock.duration = duration(result, wet);
    if (usePlayer.getState().wet !== wet) usePlayer.setState({ wet });
    if (was > clock.duration && clock.t > clock.duration) clock.t = clock.duration;
  }, [raft, result, own, live, clock]);
  const full = usePlayer((q) => q.groundView === 'wide') && !own, fullAt = useRef({ d: 0, y: 0, on: full }), dot = useRef<THREE.Sprite>(null);
  const fullFrom = useMemo(() => {
    // where a flight by hand goes is not known at the start, so it is watched from where the predicted one is seen best
    const f = byHand ? predicted : result, q = f.track!, i = indexAt(q, f.apogeeTime), n = tr.t.length - 1;
    return { way: wideWay(spectator(a.length, f.apogee), [q.x[i]!, q.y[i]!], f.apogee), landing: [tr.x[n]!, tr.y[n]!] as const, near: wideNear(a.length) };
  }, [tr, result, a, byHand, predicted]);
  const calm = useMemo(() => document.documentElement.dataset.motion === 'reduce' || window.matchMedia('(prefers-reduced-motion: reduce)').matches, []);
  const noises = useRef<FlightSound | null>(null);
  useEffect(() => {
    if (own) return;
    const n = new FlightSound(); noises.current = n;
    return () => { n.dispose(); noises.current = null; };
  }, [own]);
  useEffect(() => () => { fire.level = 0; }, []);
  const deployAt = useMemo(() => { if (pod && nozzle && podGone < Infinity && tr.att) { const w = sampleAttitude(tr, podGone)!, d = sampleTrack(tr, podGone), up = nozzle.up + a.length * 0.3 - d.cgTail; return { t: podGone, x: d.x + w.nose[0]! * up + w.back[0]! * nozzle.back, y: d.z + w.nose[2]! * up + w.back[2]! * nozzle.back, z: d.y + w.nose[1]! * up + w.back[1]! * nozzle.back }; } if (tDeploy < 0) return null; const d = sampleTrack(tr, tDeploy); return { t: tDeploy, x: d.x, y: d.z + (lengths[lengths.length - 1] ?? 0) * 0.5, z: d.y }; }, [tr, tDeploy, lengths, pod, nozzle, podGone, a]);
  useEffect(() => { if (live) opened.current = -1; }, [live, result]);
  const ghost = useRef<THREE.Mesh>(null);
  const stick = useRef<[number, number]>([0, 0]); // what the stick asks for, along the rocket's own two directions
  const tmp = useRef({ pos: new THREE.Vector3(), prev: new THREE.Vector3(), look: new THREE.Vector3(), look2: new THREE.Vector3(), desired: new THREE.Vector3(), off: new THREE.Vector3(), lag: new THREE.Vector3(), mode: '' as string, hud: 0, lastT: 0, /** the view is on the CanSat, not on the rocket */ out: false });

  useFrame((state, delta) => {
    const dt = Math.min(delta, 0.1);
    if (clock.playing) {
      clock.t += dt * clock.speed;
      if (clock.t >= clock.duration) { clock.t = clock.duration; clock.playing = false; if (!own) usePlayer.setState({ playing: false, hudT: clock.t }); }
    }
    // a rocket with radio control: where the stick is, and what that asks of the rocket as it lies now
    const flying = usePlayer.getState(), atSticks = !own && flying.radio && unflown(flying);
    if (atSticks) {
      const now = Math.min(clock.t, tr.t[tr.t.length - 1]!), q = sampleTrack(tr, now), tw = sampleBay(tr, now)?.twist ?? 0, c = Math.cos(tw), n = Math.sin(tw), st = Math.sin(q.th), ct = Math.cos(q.th), sl = Math.sin(q.lean), cl = Math.cos(q.lean);
      readPilot(Math.min(delta, 0.1), () => { if (flying.live && q.thrust < 0.5) pilot.chute = true; });
      const e = camera.matrixWorld.elements, X = [ct, -st, 0] as const, Z = [-sl * st, -sl * ct, cl] as const; // the drawn rocket's own axes across its length
      const [a, b] = stickToRocket(pilot.x, pilot.y, [e[0]!, e[1]!, e[2]!], [X[0] * c + Z[0] * n, X[1] * c + Z[1] * n, X[2] * c + Z[2] * n], [Z[0] * c - X[0] * n, Z[1] * c - X[1] * n, Z[2] * c - X[2] * n], [st * cl, ct * cl, sl]);
      if (flying.live) { flyOn(a, b, pilot.chute, pilot.x, pilot.y); shown.more(); const n = result.staging?.drops.length ?? 0; if (n !== letGo.current) { letGo.current = n; setLetGo(n); } } // what lets go in a flight by hand has to be drawn from then on
      stick.current = [a, b];
    }
    const top = live ? liveTop() : result.apogeeTime;
    if (live && opened.current < 0 && tr.chute[tr.chute.length - 1]! > 0) opened.current = tr.t[tr.chute.findIndex((v) => v > 0)]!;
    const tOpen = live ? opened.current : tDeploy;
    const was = tmp.current.lastT, swims = raft && clock.t > raft.t ? clock.t - raft.t : 0, s = sampleTrack(tr, swims ? raft!.t : clock.t), hit = crash && !raft && clock.t > crash.t ? clock.t - crash.t : 0; // seconds since it came down on water, and since it crashed
    const eb = pack ? sampleBay(tr, clock.t) : null, twist = eb?.twist ?? 0;
    if (eb) {
      const l = bay.current; l.stage = eb.stage; l.t = clock.playing ? clock.t : state.clock.elapsedTime; l.a = eb.a; l.b = eb.b;
      // on the pad the tabs already follow the stick, as when a pilot checks them before a launch
      if (atSticks && !flying.live && pack && eb.rc > 0) { const p = bayParts(pack), most = p.servos ? p.throw : 0; l.a = stick.current[0] * most; l.b = stick.current[1] * most; }
    }
    const gl = glider ? glider.at(clock.t, s, clock.t < top ? null : raft ? raft.at.y : live ? soil(s.x, s.y) : floor) : null;
    if (gl && (s.phase === 6) !== up6Ref.current) { up6Ref.current = s.phase === 6; setUp6(s.phase === 6); }
    const ang = gl ? Math.atan2(gl.nose.x, gl.nose.y) : visualPitch(s, top);
    // what is flying now (stages and boosters let go change it)
    if (s.cfg !== cfgRef.current) { cfgRef.current = s.cfg; setCfgIndex(s.cfg); }
    const Lc = lengths[cfgRef.current] ?? L;
    const lean = gl ? Math.asin(clampN(gl.nose.z, -1, 1)) : visualLean(s), flat = Math.cos(lean);
    const noseDir = new THREE.Vector3(Math.sin(ang) * flat, Math.cos(ang) * flat, Math.sin(lean));
    // the simulation follows the centre of gravity; the model is placed by its tail, a known distance behind it
    const base = clock.t < top ? 0 : live ? soil(s.x, s.y) : swims ? raft!.at.y : floor; // the ground it stands on or comes down to
    const ride = swims ? raft!.pose(swims) : null; if (ride) noseDir.copy(ride.nose);
    const rawTail = kit ? Math.max(s.z + s.cgTail * (1 - noseDir.y), base) + (clock.t < top ? 0 : below) : Math.max(s.z - noseDir.y * s.cgTail, base);
    spin.current = ride ? 0 : s.props;
    const tailX = gl ? gl.tail.x : ride ? ride.middle.x - noseDir.x * Lc * 0.5 : s.x - noseDir.x * s.cgTail, tailZ = gl ? gl.tail.y : ride ? ride.middle.y - noseDir.y * Lc * 0.5 : rawTail, tailY = gl ? gl.tail.z : ride ? ride.middle.z - noseDir.z * Lc * 0.5 : s.y - noseDir.z * s.cgTail;
    const g = rocketGroup.current;
    if (g) {
      g.position.set(tailX, tailZ, tailY); g.rotation.set(lean, 0, -ang, 'ZYX');
      if (gl) g.quaternion.copy(gl.q);
      const rt = predicted.track!.t, i = indexAt(predicted.track!, clock.t), j = Math.min(i + 1, roll.length - 1);
      const span = rt[j]! - rt[i]!, f = span > 0 ? Math.min(Math.max((clock.t - rt[i]!) / span, 0), 1) : 0;
      if (twist) g.rotateY(-twist);
      if (!gl && roll.length && roll[roll.length - 1]) g.rotateY(roll[i]! + (roll[j]! - roll[i]!) * f); // turn about the rocket's own length
      if (ride && !gl) g.quaternion.premultiply(ride.turn);
      if (kit && !raft && topples(result) && clock.t > tEnd) {
        // it touched down and did not stay up: it goes over the feet on the side it was moving to, faster and faster, until its nose is on the ground
        const v = Math.hypot(endV.x, endV.y), dx = v > 0.05 ? endV.x / v : 1, dz = v > 0.05 ? endV.y / v : 0, foot = kitFeet(kit);
        const over = (Math.PI / 2 + Math.asin(Math.min(foot / Lc, 0.9))) * Math.min((clock.t - tEnd) / TOPPLE, 1) ** 2.4;
        const pivot = new THREE.Vector3(tailX + dx * foot, floor, tailY + dz * foot), q = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(dz, 0, -dx), over);
        g.position.sub(pivot).applyQuaternion(q).add(pivot); g.quaternion.premultiply(q);
      }
    }

    fire.level = hit ? Math.max(Math.exp(-hit * 2.2), 0.55 * Math.max(0, 1 - hit / 7)) : s.thrust > 0.5 ? 1 : 0;
    const snd = noises.current;
    if (snd) {
      const on = clock.playing && soundRef.current, stepped = clock.t > was && clock.t - was < 0.5;
      snd.set(on && !hit, s.thrust, !hit && !swims && s.z - base > 0.5 ? s.speed : 0);
      if (on && stepped && tOpen >= 0 && was < tOpen && clock.t >= tOpen) snd.pop();
      if (on && stepped && was < podGone && clock.t >= podGone) snd.pop();
      if (on && stepped && crash && !raft && was <= crash.t && clock.t > crash.t) snd.crash(wreck!.length);
      if (on && stepped && raft && was <= raft.t && swims) snd.splash(raft.size);
    }

    // after a crash the whole rocket is gone. It is moved out of sight, not hidden: hiding it would take its light away, and every surface would have to be prepared again
    if (g && hit) g.position.y = -5000;

    // glow
    const k = Math.min(s.thrust / peakThrust, 1);
    const up = clock.t < top ? Math.max(rawTail - plan.lift, 0) / Math.max(Math.cos(lean0.tilt), 0.08) : 1e3; // how far up the rod it is
    room.current = up < Math.max(launch.railLength, 0.3) ? up + plan.gap - out + (nozzle?.up ?? 0) : rawTail - base < 0.3 && !nozzle ? rawTail - base + 0.012 : 1e3; // down to the blast plate, or to the grass
    if (flameLight.current) flameLight.current.intensity = s.thrust > 0.5 ? (0.6 + 5 * k) * longest * longest * (1 + 0.12 * Math.sin(clock.t * 171)) * (nozzle ? 0.7 : 1.8) : 0; // (a glider's flame is a hand's width from its wing)
    if (real && flameLight.current) { const f = flameLight.current, w = f.getWorldPosition(tmp.current.look2); lamp.flameAt.value.set(w.x, w.y, w.z, f.intensity); lamp.flameCol.value.set(f.color.r, f.color.g, f.color.b); }
    // the sun follows the rocket with a small, sharp shadow picture; near the ground it reaches down to the grass as well
    if (sun.current) {
      const mid = hit ? wreck!.at.clone().setY(floor + wreck!.size * 0.2) : new THREE.Vector3(tailX, tailZ, tailY).addScaledVector(noseDir, Lc * 0.5), low = (mid.y - base) / SUN.y, near = low < L * 60;
      // after a crash the shadow picture takes in all the ground the pieces lie on
      const span = hit ? Math.max(wreck!.size * 4.2, L * 2) : clock.t < top && rawTail < 2 ? Math.max(wide3 * 0.72, plan.reach * 1.2, Math.min(plan.guide.up * 0.6, 1.1)) : wide3 * 0.72, box = sun.current.shadow.camera;
      if (Math.abs(box.right - span) > 1e-6) { box.left = box.bottom = -span; box.right = box.top = span; box.updateProjectionMatrix(); shade.current?.scale.setScalar(Math.max((span * 2.2) / (L * 6), 1)); }
      sunAt.position.copy(mid); sunAt.updateMatrixWorld();
      sun.current.position.copy(mid).addScaledVector(SUN, Math.max(L * 4, span * 1.5));
      const cam = sun.current.shadow.camera, far = Math.max(L * 4, span * 1.5) + (near ? low + Math.max(L * 3, span * 1.4) : L * 2);
      if (Math.abs(cam.far - far) > L * 0.2) { cam.far = far; cam.updateProjectionMatrix(); }
      if (shade.current) {
        shade.current.visible = near;
        shade.current.position.set(mid.x - SUN.x * low, base + 0.014, mid.z - SUN.z * low);
        (shade.current.material as THREE.ShadowMaterial).opacity = 0.42 * Math.max(0, 1 - low / (L * 60));
      }
      if (real) {
        const c = lamp.sunCol.value, sky = lamp.skyUp.value, k = sunlit.at(mid), bright = k * SUN.y * (c.x + c.y + c.z);
        sun.current.color.setRGB(c.x * k, c.y * k, c.z * k);
        if (shade.current) (shade.current.material as THREE.ShadowMaterial).opacity = (bright / (bright + sky.x + sky.y + sky.z + 1e-6)) * 0.96 * Math.max(0, 1 - low / (L * 60));
      }
    }

    // parachute, and the nose cone that comes off with it
    const cg = chuteGroup.current;
    const age = clock.t - tOpen;
    const gone = chuteSpec !== undefined && !!noseBody && tOpen >= 0 && age >= 0 && cfgRef.current === configRockets.length - 1;
    if (gone !== noseOffRef.current) { noseOffRef.current = gone; setNoseOff(gone); }
    const wsnd = whistleRef.current;
    if (wsnd && whistleSpec) {
      const here = s.speed, flying = clock.playing && soundRef.current && !(tOpen >= 0 && clock.t >= tOpen) && s.z - base > 0.5;
      wsnd.set(whistlePitch(whistleSpec, here), flying ? whistleLevel(here) : 0);
    }
    // the body's open front end, where the shock cord is tied, once the nose is off
    const Lb = gone ? Lc - noseLen : Lc;
    const open = s.chute;
    // While the parachute opens it trails behind the rocket (against its direction of travel); once open it hangs straight up from the rocket
    const sp = Math.hypot(s.vx, s.vz, s.vy), kk = open < 1 ? 1 - open * open : 0;
    const dx = (sp > 2 ? -s.vx / sp : 0) * kk, dy = (sp > 2 ? -s.vz / sp : 1) * kk + (1 - kk), dz = (sp > 2 ? -s.vy / sp : 0) * kk;
    const dl = Math.hypot(dx, dy, dz) || 1, lines = swims ? linesLie(swims, raft!.way, tmp.current.desired) : null, ux = lines ? lines.x : dx / dl, uy = lines ? lines.y : dy / dl, uz = lines ? lines.z : dz / dl;
    const h = hung, cord = cordLong;
    h.mouth.set(tailX, tailZ, tailY).addScaledVector(noseDir, Lb); h.nose.copy(noseDir); h.up.set(ux, uy, uz); if (g) h.turn.copy(g.quaternion);
    // the charge throws everything out: the cord runs to its end in under half a second, and gives a little when it gets there
    const out01 = age > 0 ? 1 - Math.exp(-age * 9) : 0, run = age < 0 ? 0 : (0.1 + 0.9 * out01) * (1 - 0.05 * Math.exp(-age * 4) * Math.sin(age * 19));
    h.knot.copy(h.mouth).addScaledVector(h.up, cord * run);
    if (cg) {
      cg.visible = open > 0.001 && !!chuteSpec;
      cg.userData.f = Math.max(open, 0.001); cg.userData.t = clock.t;
      if (swims) h.knot.y += (base + 0.01 - h.knot.y) * canopyFall(swims);
      cg.position.copy(h.knot).addScaledVector(h.up, rope?.fitting ?? 0);
      const slack = swims ? canopyWidth(swims) : 1; cg.scale.set(slack, 1, slack);
      cg.rotation.set(Math.asin(uz), 0, -Math.atan2(ux, uy), 'ZYX');
    }
    const ng = noseGroup.current;
    if (ng) ng.visible = gone;
    if (gone && noseComp) {
      // The nose cone shoots off ahead of the rocket until its piece of the cord stops it, turns over, and then hangs tip down beside the long piece
      const w = smooth01((age - 0.12) / 0.75), clear = Math.asin(Math.min((mouth.outer * 1.25 + 0.004) / cordShort, 0.7)), th = clear + 0.055 * (1 + Math.sin(clock.t * 2.1)), ph = 0.9 + 0.7 * Math.sin(clock.t * 0.37);
      h.a.set(h.up.y, -h.up.x, 0); if (h.a.lengthSq() < 0.02) h.a.set(0, h.up.z, -h.up.y); h.a.normalize(); h.b.crossVectors(h.up, h.a);
      h.tip.copy(h.up).multiplyScalar(-Math.cos(th)).addScaledVector(h.a, Math.sin(th) * Math.cos(ph)).addScaledVector(h.b, Math.sin(th) * Math.sin(ph)); // from the knot down to the eyelet
      h.eye.copy(h.knot).addScaledVector(h.tip, cordShort * (0.985 - 0.06 * Math.exp(-Math.max(age - 0.8, 0) * 3)));
      h.eye.lerp(h.a.copy(h.mouth).addScaledVector(noseDir, (cord + cordShort) * out01 * 0.9), 1 - w);
      h.a.subVectors(h.eye, h.knot); if (h.a.length() > cordShort * 0.99) h.eye.copy(h.knot).addScaledVector(h.a.normalize(), cordShort * 0.99); // the cord does not stretch
      if (swims) h.eye.y = Math.max(h.eye.y, base);
      // it turns over once on the way
      h.tip.addScaledVector(h.up, -0.8).normalize(); h.a.crossVectors(noseDir, h.tip); if (h.a.lengthSq() < 0.01) h.a.set(-noseDir.y, noseDir.x, 0.01);
      const whole = Math.acos(clampN(noseDir.dot(h.tip), -1, 1)) + Math.PI * 2;
      h.q.setFromAxisAngle(h.a.normalize(), whole * smooth01(age / 1.15)); h.tip.copy(noseDir).applyQuaternion(h.q);
      if (ng) { ng.position.copy(h.eye).addScaledVector(h.tip, eyeBehind(noseComp) + noseLen / 2); ng.quaternion.setFromUnitVectors(h.b.set(0, 1, 0), h.tip); }
    }
    if (rope) {
      rope.group.visible = gone || (open > 0.001 && !noseBody);
      if (!gone) { h.eye.copy(h.knot); h.tip.copy(h.up); }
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

    // what let go is moved here, not by itself: a frame late it would be metres behind
    for (const f of fallers) f.move(clock.t);

    // camera
    const t = tmp.current;
    t.pos.set(tailX, tailZ, tailY).addScaledVector(noseDir, Lc * 0.5);
    const wake = swims ? smooth01(swims / 0.35) : 0, fallen = swims ? canopyFall(swims) : 0; // the same for a splash
    if (swims) t.pos.y = Math.max(t.pos.y, base) + raft!.size * 0.8 * wake * (1 - smooth01((swims - 1.2) / 2));
    const back = hit ? smooth01(hit / 0.7) : 0; // step back from a crash, to take in the whole of it
    if (hit) t.pos.lerp(t.look2.copy(wreck!.at).setY(floor + wreck!.size * (0.35 + 0.35 * smooth01(hit / 1.6) - 0.4 * smooth01((hit - 2.4) / 3))), back);
    const jumped = Math.abs(clock.t - t.lastT) > 0.6; // scrubbing: snap the camera instead of gliding
    t.lastT = clock.t;
    let firstGone: Faller | null = null; for (const f of fallers) if (!firstGone || f.t < firstGone.t) firstGone = f;
    const cam: CameraMode = (hit || swims) && (mode === 'onboard' || mode === 'motor') || (mode === 'motor' && clock.t > podGone + 0.4) ? 'chase' : mode; // a camera on the rocket does not outlive it
    const came = t.mode !== cam || fullAt.current.on !== full, fresh = came || jumped;
    t.mode = cam; fullAt.current.on = full;
    camera.up.set(0, 1, 0);
    const ease = 1 - Math.exp(-dt * 6);
    // how much hangs above the rocket once its parachute is open, and from how far away all of it can be seen
    const under = s.chute * (chuteSpec && chuteSpec.shape !== 'streamer' ? Math.max(cord + chuteSpec.diameter * 1.4, L) : 0), near0 = Math.max(L * 2.7, 0.9), close = near0 + under * (1.5 - 0.6 * fallen);
    // the transmitter covers the foot of the picture, so the rocket is shown a little higher, with its fins in sight: this much of the distance to it
    const raised = !own && flying.radio ? 0.8 * (state.size.width <= 800 || !level ? 0.11 : 0.075) * (1 - s.chute) * (1 - back) : 0;
    if (cam === 'drop' && firstGone && clock.t >= firstGone.t) {
      // the boosters or the stage that let go, with their parachutes in the picture
      const f = firstGone, far = Math.max(f.size * 3.4, 0.9) + f.over * 1.1;
      t.look.copy(f.pos); t.look.y += f.over * 0.5;
      camera.position.set(t.look.x + far * 0.7, Math.max(t.look.y + far * 0.22, soil(t.look.x + far * 0.7, t.look.z + far) + 0.4), t.look.z + far);
      camera.fov += (45 - camera.fov) * ease;
      camera.lookAt(t.look);
    } else if (cam === 'chase' || cam === 'drop') {
      // when something lets go it steps back for a moment, to see it fall behind
      let last: Faller | null = null; for (const f of fallers) if (clock.t >= f.t && (!last || f.t > last.t)) last = f;
      const ago = last && !calm && !hit ? clock.t - last.t : Infinity, glance = ago < 1.3 ? 1 - smooth01((ago - 0.4) / 0.9) : 0, gap = glance > 0 ? Math.min(t.pos.distanceTo(last!.pos), 8 * Math.max(L, 0.8)) : 0;
      if (glance > 0) t.pos.addScaledVector(t.look2.copy(last!.pos).sub(t.pos).normalize(), gap * 0.36 * glance);
      const near = close + gap * 1.02 * glance, dist = hit ? near + (Math.max(wreck!.size * (4.6 - 1.1 * smooth01((hit - 2.6) / 3.4)), near) - near) * back : near + (Math.max(near, (raft?.size ?? 0) * 13) - near) * wake * (1 - 0.5 * smooth01((swims - 2) / 3)); // close enough that the rocket is a clear shape, not a dot
      // The camera is smoothed in the rocket's own frame (its offset from the rocket), not in the world: the rocket flies at hundreds
      // of metres a second, and a camera that eased toward a point in the world would fall far behind and lose it.
      t.lag.set(s.vx, s.vz, s.vy).multiplyScalar(-0.012 * (1 - wake)); // trail a little behind the direction of travel, which gives a feel of speed
      if (t.lag.length() > dist * 0.5) t.lag.setLength(dist * 0.5);
      if (hit) t.lag.set(0, 0, 0);
      const round = hit && !calm ? hit * 0.075 : 0, cs = Math.cos(round), sn = Math.sin(round); // drifts slowly round the wreck
      t.desired.set(dist * (0.7 * cs + sn) + t.lag.x, dist * (hit ? 0.3 : 0.22) + t.lag.y, dist * (cs - 0.7 * sn) + t.lag.z * 0);
      if (fresh) t.off.copy(t.desired);
      t.off.lerp(t.desired, 1 - Math.exp(-dt * (5 + 11 * glance)));
      camera.position.set(t.pos.x + t.off.x, Math.max(t.pos.y + t.off.y, soil(t.pos.x + t.off.x, t.pos.z + t.off.z) + 0.25), t.pos.z + t.off.z);
      t.look.copy(t.pos); t.look.y += under * 0.5 * (1 - fallen); // on the rocket, or between it and its open parachute
      if (fallen) t.look.addScaledVector(raft!.way, under * 0.4 * fallen * Math.min(camera.aspect * 0.4, 1)); // on a narrow screen the rocket itself stays in the middle
      t.look.y -= (dist - gap * 1.02 * glance) * raised;
      camera.fov += (45 - camera.fov) * ease;
      camera.lookAt(t.look);
    } else if (cam === 'fixed' && full) {
      // the ground and the rocket in one picture: it backs away and rises as the rocket climbs
      const w = fullAt.current, near = fullFrom.near + (hit ? wreck!.size * 2 * back : 0), shape = camera.aspect, spot = wideAnchor(fullFrom.landing, live ? 0 : (clock.t - result.apogeeTime) / Math.max(tEnd - result.apogeeTime, 0.1));
      const anchor = [spot[0], soil(spot[0], spot[1]), spot[1]] as const, at = [t.pos.x, t.pos.y + s.chute * L * 0.8, t.pos.z] as const, d = wideDistance(anchor, at, fullFrom.way, near, shape);
      w.d = fresh ? d : w.d + (d - w.d) * (1 - Math.exp(-dt * 9));
      const ex = spot[0] + fullFrom.way[0] * w.d, ez = spot[1] + fullFrom.way[1] * w.d, stand = soil(ex, ez), high = Math.max(anchor[1] + wideHeight(w.d, near), stand + 1.7);
      const y = result.landingHeight === undefined ? high : overTheHills([ex, high, ez], [anchor[0], anchor[1] + 1, anchor[2]], soil);
      w.y = fresh ? y : Math.max(w.y + (y - w.y) * (1 - Math.exp(-dt * 9)), stand + 1.2);
      const eye = [ex, w.y, ez] as const, f = wideFrame(eye, anchor, at, shape), cp = Math.cos(f.pitch);
      camera.position.set(...eye); camera.fov = f.fov;
      t.look.set(ex + Math.sin(f.yaw) * cp * w.d, w.y + Math.sin(f.pitch) * w.d, ez + Math.cos(f.yaw) * cp * w.d); camera.lookAt(t.look);
    } else if (cam === 'fixed') {
      // a spectator with a long lens: it stays on the rocket and zooms so the rocket keeps a clear shape however high it is
      const [eyeX, eyeZ] = spectator(L, predicted.apogee);
      t.look.copy(t.pos);
      // where a hill would be in the way, it rises until it can see over it
      const stand = soil(eyeX, eyeZ) + 1.7, eyeY = level ? stand : overTheHills([eyeX, stand, eyeZ], [t.look.x, t.look.y, t.look.z], soil);
      camera.position.set(eyeX, fresh ? eyeY : camera.position.y + (eyeY - camera.position.y) * ease, eyeZ);
      if (tOpen >= 0) t.look.y += s.chute * L * 0.8;
      camera.lookAt(t.look);
      const distance = camera.position.distanceTo(t.look), half = L * 1.9 + (hit ? wreck!.size * 2.1 * back : 0) + (raft?.size ?? 0) * 3.5 * wake + distance * 0.008 + s.chute * (chuteSpec && chuteSpec.shape !== 'streamer' ? chuteSpec.diameter : 0.2) * 2;
      const fov = clampN((2 * Math.atan(half / distance) * 180) / Math.PI, 0.5, 55);
      camera.fov = fresh ? fov : camera.fov + (fov - camera.fov) * ease;
    } else if (cam === 'motor') {
      // close beside the nozzle and a little below it, so the motor in its mount and the whole flame are in the picture
      const dist = Math.max(a.refDiameter * 5, Math.min(longest * 1.3, a.refDiameter * 9), L * 0.34), tail = new THREE.Vector3(tailX, tailZ, tailY); if (gl && nozzle) tail.add(new THREE.Vector3(0, nozzle.up, -nozzle.back).applyQuaternion(gl.q));
      const across = new THREE.Vector3(0.62, 0, 0.78).addScaledVector(noseDir, -noseDir.dot(new THREE.Vector3(0.62, 0, 0.78))).normalize();
      camera.position.copy(tail).addScaledVector(across, dist).addScaledVector(noseDir, -dist * 0.42);
      camera.position.y = Math.max(camera.position.y, base + (clock.t < top ? plan.lift - plan.gap + 0.03 : 0.03)); // over the blast plate, while it stands there
      camera.up.copy(noseDir);
      camera.fov += (45 - camera.fov) * ease;
      camera.lookAt(tail.addScaledVector(noseDir, -dist * 0.1));
    } else if (cam === 'onboard' && gl) {
      // on the way up it looks back down along the wing, past the pod; in the glide it sits behind the tail and looks ahead, and the horizon leans as it turns
      const k = smooth01((clock.t - podGone) / 0.8), wing = new THREE.Vector3(1, 0, 0).applyQuaternion(gl.q), back3 = new THREE.Vector3(0, 0, -1).applyQuaternion(gl.q), at = (up: number, side: number, over: number) => new THREE.Vector3().copy(gl.tail).addScaledVector(gl.nose, up * L).addScaledVector(wing, side * L).addScaledVector(back3, over * L);
      camera.up.copy(gl.nose).lerp(back3, k).normalize();
      camera.position.copy(at(0.9, 0.3, 0.34).lerp(at(-0.34, 0, 0.3), k));
      camera.position.y = Math.max(camera.position.y, base + 0.05);
      camera.fov += (72 - camera.fov) * ease;
      camera.lookAt(at(0.1, 0.02, 0.04).lerp(at(1.6, 0, -0.1), k));
    } else if (cam === 'onboard') {
      // A camera strapped to the side of the body near the nose, looking back down it: the body, the fins, the flame and the ground
      // beyond all stay in the picture, as in the cameras people really fly. "Up" in the picture is the direction of the nose.
      const R = a.refDiameter / 2;
      const base = new THREE.Vector3(tailX, tailZ, tailY), out = new THREE.Vector3(-Math.sin(twist), 0, Math.cos(twist)).applyEuler(new THREE.Euler(lean, 0, -ang, 'ZYX'));
      camera.up.copy(noseDir);
      const side = Math.max(R * 8, Lc * 0.32);
      camera.position.copy(base).addScaledVector(noseDir, Lc * 0.65).addScaledVector(out, side);
      camera.fov += (75 - camera.fov) * ease;
      camera.lookAt(base.clone().addScaledVector(out, side * 0.12)); // at the tail, so the body runs down the picture and the fins and flame are at its end
    } else if (cam === 'orbit' || cam === 'can') {
      // both can be turned and zoomed. The CanSat view follows the rocket up, then the CanSat with its parachute down to the ground
      const out = cam === 'can' ? canAt.pos : null;
      if (came || t.out !== !!out) { freeView.zoomed = false; t.out = !!out; } // a distance chosen for one thing does not suit another
      // the home page demo is always free to look around: it starts beside the rocket, and steps back to take in the open parachute
      const away = Math.max(L * 3.5, 1.2, hit ? wreck!.size * 3.4 : 0) * (1 + 0.75 * (own ? s.chute : 0));
      // nearly level with the rocket, so the horizon and the sky are in the picture
      if (own) { t.pos.y += s.chute * L * 1.5; if (fresh) free.position.set(t.pos.x + away * 0.7, Math.max(t.pos.y + away * 0.1, 0.32), t.pos.z + away); }
      // it looks at the middle between the rocket and its open parachute, and at the rocket itself again when the person zooms in on that
      const all = out ? 1.86 : 1.24 * close;
      if (out) { t.pos.copy(out).add(canAt.beside); t.pos.y += 0.18; }
      else if (!own && under > 0) t.pos.y += under * 0.5 * (1 - fallen) * (freeView.zoomed ? smooth01((free.position.distanceTo(t.prev) - 1.24 * near0) / Math.max(all - 1.24 * near0, 0.01)) : 1);
      if (!out) t.pos.y -= raised * (freeView.zoomed ? Math.min(free.position.distanceTo(t.prev), all) : all);
      if (own ? fresh : came) t.prev.copy(t.pos);
      if (cam === 'can' && came) free.position.set(t.pos.x + 1, t.pos.y + (out ? 0.45 : 0.3), t.pos.z + 1.5);
      else if (!own && came) free.position.copy(camera.position);
      // from a view that was far away, start beside the rocket
      if (!own && came && free.position.distanceTo(t.pos) > away * 2.5) free.position.set(t.pos.x + away * 0.7, Math.max(t.pos.y + away * 0.25, soil(t.pos.x + away * 0.7, t.pos.z + away) + 0.3), t.pos.z + away);
      const delta3 = t.pos.clone().sub(t.prev);
      free.position.add(delta3);
      t.prev.copy(t.pos);
      if (own) free.position.sub(t.pos).setLength(Math.hypot(0.7, 0.1, 1) * away).add(t.pos);
      else if (!freeView.zoomed && !freeView.held) { // until the person zooms, it keeps everything in the picture by itself
        t.look.copy(free.position).sub(t.pos); const now = t.look.length(), want = Math.max(all, hit && !out ? wreck!.size * 3.4 : 0);
        free.position.copy(t.pos).add(t.look.setLength(came ? want : now + (want - now) * ease));
      }
      if (controls) { controls.target.copy(t.pos); controls.update(); } else free.lookAt(t.pos);
      camera.quaternion.copy(free.quaternion);
      if (own || !controls) camera.position.copy(free.position); else standFree(camera.position, free.position, t.pos, controls.getAzimuthalAngle(), (x, z) => drawnGround.at(x, z), 0.4); // never inside a hill
      camera.fov += (45 - camera.fov) * ease;
    }
    else if (cam === 'map') {
      // straight down with north at the top, from so high that the picture is nearly a flat map; the panels at the sides are left clear
      const w = state.size.width, h = state.size.height, phone = w <= 800, side = phone ? 170 : 720, ends = phone ? Math.min(440, h * 0.55) : 300;
      const fits = Math.max(frame.halfN * 1.12 * (h / Math.max(h - ends, 160)), (frame.halfE * 1.12 * (w / Math.max(w - side, 160))) / (w / h));
      // on a phone the summary fills the lower part, so the ground is shown a little higher up
      const lower = phone ? (Math.min(130, h * 0.15) * 2 * fits) / h : 0;
      const v = mapView.frame(delta, { east: frame.east, north: frame.north - lower, half: fits }, usePlayer.getState().flown?.site ?? { lat: 0, lon: 0 }, live ? predicted : result, fresh && !mapView.own);
      const fov = Math.max((2 * Math.atan(v.half / 24000) * 180) / Math.PI, 9);
      const c = groundToPlane(v.east, v.north, bearing), north = groundToPlane(0, 1, bearing);
      camera.up.set(north.along, 0, north.right);
      camera.position.set(c.along, Math.max(v.half / Math.tan((fov * Math.PI) / 360), 50), c.right);
      camera.fov = fov;
      camera.lookAt(c.along, 0, c.right);
    }
    if (dot.current) { // far away in the full ground view a thin ring shows where the rocket is
      const far = camera.position.distanceTo(t.pos), px = (2 * Math.tan((camera.fov * Math.PI) / 360) * far) / Math.max(state.size.height, 200), show = cam === 'fixed' && full && !hit ? smooth01((15 - Lc / px) / 7) * 0.9 : 0;
      dot.current.visible = show > 0.01; dot.current.material.opacity = show; dot.current.position.copy(t.pos); dot.current.scale.setScalar(px * 26);
    }
    if (hit > 0 && hit < 1.1 && !calm && cam !== 'map' && cam !== 'orbit') { // the ground shakes for a moment
      const amp = Math.exp(-hit * 5.5) * 0.028 * (camera.fov / 45);
      camera.rotateX(amp * Math.sin(hit * 71)); camera.rotateY(amp * 0.8 * Math.sin(hit * 57 + 1)); camera.rotateZ(amp * 0.6 * Math.sin(hit * 43 + 2));
    }
    camera.updateProjectionMatrix();
    // the cord is laid last: how thick it must be drawn depends on where the camera is
    if (rope?.group.visible) rope.lay({ ...hung, t: clock.t, camera, high: state.size.height });

    // throttled HUD update
    t.hud += delta;
    if (t.hud > 0.05) { t.hud = 0; if (!own) usePlayer.setState({ hudT: clock.t }); }
  });

  return (
    <>
      <group ref={rocketGroup}>
        <RocketModel rocket={(up6 ? popped : configRockets)[Math.min(cfgIndex, configRockets.length - 1)]!} anchor="tail" hideId={noseOff ? noseComp?.id : undefined} spin={kit ? spin : undefined} bay={pack ? bay : undefined} />
        {info && flames.map((f) => <Flame key={f.key} spec={f} info={info} lengths={lengths} cfgRef={cfgRef} room={room} fine={fine} />)}
        {noseOff && <group position={[0, (lengths[lengths.length - 1] ?? L) - noseLen, 0]}><TubeMouth {...mouth} diameter={mouth.outer * 2} /></group>}
        <pointLight ref={flameLight} position={[0, (nozzle ? nozzle.up : -out) - longest * 0.5, nozzle ? -nozzle.back : 0]} color={glow} distance={L * 25 + 20} decay={2} intensity={0} />
      </group>
      {noseBody && (
        <group ref={noseGroup} visible={false}>
          <mesh geometry={noseBody.geo} position={[0, noseLen / 2, 0]} castShadow receiveShadow><Paint color={noseBody.color} /></mesh>
          {noseComp && <group position={[0, -noseLen / 2, 0]}><NoseBase nose={noseComp} colour={noseBody.color} /></group>}
        </group>
      )}
      {rope && <primitive object={rope.group} />}
      {result.staging?.drops.map((d, i) => (d.canId ? <CanDrop key={i} d={d} rocket={rocket} follow={result.staging!.drops.findIndex((q) => q.canId) === i} wind={drift} fine={fine} /> : pod && d.strapOnIds.includes(pod.id) ? <PodDrop key={i} d={d} pod={pod} from={podAt(d)} fallers={fallers} wind={drift} fine={fine} canopy={(c, group, tether) => (c.shape === 'streamer' ? <StreamerStrip length={c.stripLength ?? 0.5} width={c.stripWidth ?? 0.05} group={group} /> : <Chute diameter={c.diameter} group={group} active tether={tether} />)} /> : <Drop key={i} d={d} rocket={rocket} fallers={fallers} turned={turned} wind={drift} fine={fine} />))}
      {chuteSpec && (chuteSpec.shape === 'streamer' ? <StreamerStrip length={chuteSpec.stripLength ?? 0.5} width={chuteSpec.stripWidth ?? 0.05} group={chuteGroup} /> : <Chute diameter={chuteSpec.diameter} group={chuteGroup} active />)}
      {full && <sprite ref={dot} visible={false} renderOrder={20}><spriteMaterial map={ringMap()} transparent opacity={0} depthTest={false} depthWrite={false} toneMapped={false} fog={false} /></sprite>}
      <mesh ref={ghost} visible={false}><sphereGeometry args={[1, 16, 16]} /><meshBasicMaterial color="#0f766e" transparent opacity={0.85} depthTest={false} /></mesh>
      {(mode === 'orbit' || mode === 'map') && <Trail result={result} plan={predicted} gap={mode === 'map' ? 0 : L * 14} flat={mode === 'map'} />}
      <Smoke result={result} plan={byHand ? predicted : result} live={live} rocket={rocket} wind={drift} padTop={plan.lift - plan.gap} deployAt={deployAt} puffSize={Math.max((chuteSpec ? (chuteSpec.shape === 'streamer' ? chuteSpec.stripWidth ?? 0.05 : chuteSpec.diameter) : 0) * 0.35, a.refDiameter * 1.5, 0.1)} fine={fine} />
      {/* the wreck of a flight by hand is made ready before the launch, like any other */ (byHand || (crash && wreck && !raft)) && <CrashScene floor={crash ? floor : 0} crash={raft ? NO_CRASH : crash ?? NO_CRASH} rocket={finalRocket} pose={wreck?.pose ?? ON_PAD} length={wreck?.length ?? lengths[lengths.length - 1] ?? L} wind={drift} fine={fine} />}
      {(raft || (byHand && drawnWater.some)) && <Splash of={raft} wind={drift} fine={fine} />}
      <primitive object={sunAt} />
      <directionalLight ref={sun} target={sunAt} intensity={sunLight} castShadow={fine} shadow-mapSize={quality === 'high' ? [4096, 4096] : [2048, 2048]} shadow-normalBias={L * 0.007} shadow-bias={-0.0004}
        shadow-camera-left={-L * 0.72} shadow-camera-right={L * 0.72} shadow-camera-top={L * 0.72} shadow-camera-bottom={-L * 0.72} shadow-camera-near={L * 0.2} />
      {fine && <mesh ref={shade} rotation={[-Math.PI / 2, 0, 0]} receiveShadow renderOrder={1}><planeGeometry args={[L * 6, L * 6]} /><shadowMaterial transparent opacity={0.4} depthWrite={false} /></mesh>}
      <LaunchPad plan={plan} mount={mount} tiltRad={lean0.tilt} aimRad={lean0.aim} drop={out} wind={drift} />
      <OrbitControls makeDefault camera={free} enabled={mode === 'orbit' || mode === 'can'} onStart={() => { freeView.theirs = freeView.held = true; span.current = free.position.distanceTo(controls?.target ?? free.position); }}
        onEnd={() => { freeView.held = false; if (controls && Math.abs(free.position.distanceTo(controls.target) - span.current) > span.current * 0.01) freeView.zoomed = true; }} enablePan={false} enableZoom={!own} maxPolarAngle={own ? Math.PI * 0.51 : Math.PI} />
    </>
  );
}

/** Tells the player when the whole scene has arrived and is on the screen, so that the countdown does not run over a half-finished picture. */
function Ready({ result }: { result: SimResult }) {
  const watch = useRef<{ of: SimResult; r: Readiness } | null>(null);
  useFrame(() => {
    const p = usePlayer.getState();
    if (p.waiting === null || p.result !== result) { watch.current = null; return; }
    if (watch.current?.of !== result) watch.current = { of: result, r: new Readiness() };
    const go = watch.current.r.frame(performance.now());
    p.sceneProgress(watch.current.r.share);
    if (go) p.sceneReady();
  });
  return null;
}

/** Its size on the page, also while the card it is on is still growing into place. */
const FULL_SIZE = { offsetSize: true };

/** Gets everything the demo draws with ready in the background, before its first picture, so the page around it keeps working. */
function Prepare({ done }: { done: () => void }) {
  const gl = useThree((s) => s.gl), scene = useThree((s) => s.scene), eye = useThree((s) => s.camera);
  useEffect(() => {
    // three's own compileAsync never finishes if a material goes away meanwhile, so this asks for itself, and gives up waiting after a while
    let timer = 0, left: Set<THREE.Material>;
    try { left = new Set(gl.compile(scene, eye)); } catch { left = new Set(); }
    const until = performance.now() + 10000;
    const look = () => {
      for (const m of left) {
        const program = (gl.properties.get(m) as { currentProgram?: { isReady(): boolean } }).currentProgram;
        if (!program || program.isReady()) left.delete(m);
      }
      if (left.size && performance.now() < until) timer = window.setTimeout(look, 30); else done();
    };
    timer = window.setTimeout(look, 30);
    return () => window.clearTimeout(timer);
  }, [gl, scene, eye, done]);
  return null;
}

export default function PlayerScene({ result, demo }: { result: SimResult; demo?: SceneInput & { frameloop: 'always' | 'never'; onReady?: () => void } }) {
  const extras = useSettings((s) => s.sceneryExtras), clear = useSettings((s) => s.clearSkies);
  const chosen = usePlayer((s) => s.camera);
  const live = usePlayer((s) => s.live) && !demo, planned = usePlayer((s) => s.plan), plan = demo ? result : planned ?? result;
  const today = useEffectiveWind();
  const world = useExtensions((s) => s.scene);
  const camera: CameraMode = demo ? 'orbit' : chosen === 'map' && !usePlayer.getState().flown?.site ? 'chase' : (chosen === 'can' || chosen === 'drop') && !plan.staging?.drops.some((d) => !!d.canId === (chosen === 'can')) ? 'chase' : chosen;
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
    void usePlayer.getState().refly();
  } : null), [placing]);
  const units = useSettings((s) => s.units), quality = useSettings((s) => s.quality);
  const detail = useDetail(!!demo || !!theme), real = detail.real;
  useMemo(() => { if (!real) resetSun(); }, [real]); // before anything below is lit by it
  const now = useSkyNow(day), padHeight = useMemo(() => (day?.terrain ? groundOf(day.terrain).pad : 0), [day?.terrain]);
  const breeze = useMemo(() => ({ x: wind * Math.cos(turn), z: wind * Math.sin(turn) }), [wind, turn]), length = useDesign((s) => analyze(s.rocket).length);
  const top = now.look.base + now.look.thick, spotted = site ? Math.abs(Math.sin(site.lat * 12.9898 + site.lon * 78.233) * 43758.5453) % 1 : 0.4;
  const skies = { cloudTop: top, pad: Math.max(padHeight, 0), apogee: plan.apogee, apogeeTime: plan.apogeeTime, ice: now.look.high, seed: spotted, simple: !real };
  const windLabel = `Wind ${units === 'metric' ? `${wind.toFixed(1)} m/s` : `${(wind * 2.23694).toFixed(0)} mph`}${day && (day.forecast || site) ? ` from ${compassName(day.windToDeg + 180)}` : ''}`;
  const far = (m: number) => (units === 'metric' ? `${m.toFixed(0)} m` : `${(m * 3.28084).toFixed(0)} ft`);
  return (
    <div className="sky player-sky" style={theme ? { background: theme.sky } : undefined}>
      <Canvas resize={demo && FULL_SIZE} camera={{ fov: 45, near: 0.03, far: 30000, position: [8, 3, 12] }} dpr={demo ? [1, 1.5] : [1, detail.sharp]} gl={{ alpha: true, antialias: true, logarithmicDepthBuffer: true }} shadows={{ type: THREE.PCFSoftShadowMap }}
        frameloop={demo?.frameloop ?? 'always'}
        // in the demo a sideways drag looks around and an up and down swipe still scrolls the page
        onCreated={demo ? ({ gl }) => requestAnimationFrame(() => { gl.domElement.style.touchAction = 'pan-y'; }) : undefined}>
        <SceneInputContext.Provider value={demo ?? null}>
        {!real && <fogExp2 key={map ? 'map' : 'haze'} attach="fog" args={[theme?.fog ?? '#dcebf6', map ? 1e-8 : site || !theme ? 1.25e-4 : 2.1e-4]} />}
        {!real && <Reflections strength={theme?.bare ? 0.12 : 0.42} />}
        {!real && <ambientLight intensity={(theme?.ambient ?? 1.0) * 0.2} />}
        {!real && <directionalLight position={[-40, 20, -30]} intensity={0.25} color="#bcd8ff" />}
        {real && <WorkLight size={length} />}
        {site && day ? <SatelliteGround detail={detail} result={plan} now={result} landed={!live} flown={{ ...day, site }} map={map} steady={steady} far={far} terrain={day.terrain ?? null} onPlace={map ? place : null} /> : theme ? <Ground colour={theme.ground} grid={theme.grid} /> : <Field detail={detail} result={plan} roam={!demo && planned !== null && usePlayer.getState().radio ? plan.apogee : 0} extras={extras} fine={!demo && quality !== 'low'} grass={!demo && quality !== 'low'} />}
        {!site && theme && !theme.bare && <Scenery />}
        {theme?.Extra && <theme.Extra />}
        {!map && <WindArrow wind={wind} label={windLabel} turn={turn} real={real} />}
        {!site && <RangeMarkers unit={units} real={real} />}
        <SkyExtras real={real} result={result} cover={map || (clear && !demo && !theme) ? 0 : site && day?.forecast ? day.forecast.hour.cloud / 100 : undefined} />
        {extras && !theme?.bare && !map && !(real && now.sun.y < -0.05) && <Birds />}
        {extras && !demo && !theme && !map && <Airliners skies={skies} real={real} metric={units === 'metric'} name={camera === 'orbit'} under={now.look.cover > 0.6 ? now.look.base : null} />}
        <Flight real={real} sunLight={real ? 1 : (theme?.sun ?? 1.7) * 1.75} result={result} plan={plan} live={live} camera={camera} turn={turn} bearing={bearing} wide={placing} />
        {!demo && <Heading planeBearing={bearing} />}
        {!demo && <Ready result={result} />}
        {demo?.onReady && <Prepare done={demo.onReady} />}
        {!demo && !real && quality !== 'low' && <Bloom />}
        {real && <RealView detail={detail} map={map} now={now} wind={breeze} padHeight={padHeight} />}
        </SceneInputContext.Provider>
      </Canvas>
    </div>
  );
}
