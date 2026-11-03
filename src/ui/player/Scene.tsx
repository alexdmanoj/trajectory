import { Html, Line, OrbitControls } from '@react-three/drei';
import { Canvas, useFrame, useThree } from '@react-three/fiber';
import { useEffect, useMemo, useRef, useState } from 'react';
import * as THREE from 'three';
import { analyze } from '../../engine/analysis';
import { motorMounts, type Parachute, type Rocket } from '../../engine/model';
import { sampleTrack, indexAt, visualPitch } from '../../engine/playback';
import type { SimResult, StagingInfo } from '../../engine/sim';
import { getMotor, thrustAt, type Motor } from '../../engine/motors';
import { without } from '../../engine/staging';
import { useDesign } from '../../store/design';
import { useFlightLog } from '../../store/flightlog';
import { useLaunch } from '../../store/launch';
import { useEffectiveWind } from '../../store/effectiveWind';
import { clock, usePlayer, type CameraMode } from '../../store/player';
import { useSettings } from '../../store/settings';
import { RocketModel } from '../RocketModel';
import { Scenery } from './Scenery';
import { SkyExtras } from './SkyExtras';
import { Birds } from './Birds';

const SMOKE_LIFE = 14; // seconds of simulated time a puff lives
const MAX_PUFFS = 700;

/** Speed colour ramp: blue (slow) → green → yellow → orange (fast). */
const RAMP = ['#2b6fd6', '#19a974', '#f2b01e', '#e8590c'].map((c) => new THREE.Color(c));
function speedColor(k: number, out = new THREE.Color()): THREE.Color {
  const x = Math.min(Math.max(k, 0), 1) * (RAMP.length - 1);
  const i = Math.min(Math.floor(x), RAMP.length - 2);
  return out.copy(RAMP[i]!).lerp(RAMP[i + 1]!, x - i);
}

function Ground() {
  return (
    <group>
      <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, -0.02, 0]} renderOrder={-3}>
        <circleGeometry args={[9000, 64]} />
        <meshStandardMaterial color="#7da768" roughness={1} />
      </mesh>
      <gridHelper args={[1000, 100, '#5f8c4d', '#6c9857']} position={[0, 0.01, 0]} renderOrder={-2} />
    </group>
  );
}

function Pad({ railLength, tiltRad }: { railLength: number; tiltRad: number }) {
  return (
    <group>
      <mesh position={[0, 0.04, 0]}><cylinderGeometry args={[1.0, 1.15, 0.08, 32]} /><meshStandardMaterial color="#b9b7b0" roughness={0.9} /></mesh>
      <group rotation={[0, 0, tiltRad]}>
        <mesh position={[0, railLength / 2, -0.04]}><boxGeometry args={[0.03, railLength, 0.03]} /><meshStandardMaterial color="#444b57" metalness={0.4} roughness={0.5} /></mesh>
        <mesh position={[0, 0.02, -0.04]}><boxGeometry args={[0.35, 0.04, 0.35]} /><meshStandardMaterial color="#444b57" /></mesh>
      </group>
    </group>
  );
}

function WindArrow({ wind, label }: { wind: number; label: string }) {
  if (wind < 0.05) return null;
  const len = Math.min(3 + wind * 0.9, 16);
  return (
    <group position={[-14 - len / 2, 0.3, 8]}>
      <mesh rotation={[0, 0, -Math.PI / 2]}><cylinderGeometry args={[0.12, 0.12, len, 12]} /><meshBasicMaterial color="#e8590c" /></mesh>
      <mesh position={[len / 2 + 0.5, 0, 0]} rotation={[0, 0, -Math.PI / 2]}><coneGeometry args={[0.4, 1, 16]} /><meshBasicMaterial color="#e8590c" /></mesh>
      <Html position={[0, 1.2, 0]} center className="scene-label">{label}</Html>
    </group>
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
function Smoke({ result, windSpeed }: { result: SimResult; windSpeed: number }) {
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
      pos.setXYZ(n, tr.x[i]! + windSpeed * 0.5 * age, tr.z[i]! + 0.25 * age, tr.y[i]! + ((i * 7919) % 100) / 100 * 0.3 - 0.15 + 0.15 * age * Math.sin(i));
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
      speedColor(Math.hypot(tr.vx[i]!, tr.vz[i]!) / vmax, col);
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

function Chute({ diameter, group, active }: { diameter: number; group: React.RefObject<THREE.Group>; active: boolean }) {
  const lines = useRef<THREE.BufferGeometry>(null);
  const canopy = useRef<THREE.Mesh>(null);
  const lineLen = Math.max(diameter * 1.1, 0.4);
  useEffect(() => { if (lines.current) lines.current.setAttribute('position', new THREE.BufferAttribute(new Float32Array(8 * 2 * 3), 3)); }, []);
  useFrame(() => {
    const g = group.current, geo = lines.current;
    if (!g || !geo) return;
    const attr = geo.getAttribute('position') as THREE.BufferAttribute | undefined;
    if (!attr) return;
    const f = Math.max((g.userData.f as number | undefined) ?? 0.001, 0.001); // opening fraction 0..1
    const r = (diameter / 2) * f;
    const h = lineLen * (0.35 + 0.65 * f);
    canopy.current?.scale.set(f, f, f);
    // lines run from the canopy rim DOWN to the rocket's nose, which is the group's attach point below the canopy
    for (let i = 0; i < 8; i++) {
      const ang = (i / 8) * Math.PI * 2;
      attr.setXYZ(i * 2, Math.cos(ang) * r, 0, Math.sin(ang) * r);
      attr.setXYZ(i * 2 + 1, 0, -h, 0);
    }
    attr.needsUpdate = true;
  });
  if (!active) return null;
  return (
    <group ref={group}>
      <mesh ref={canopy}>
        <sphereGeometry args={[diameter / 2, 28, 12, 0, Math.PI * 2, 0, Math.PI / 2]} />
        <meshStandardMaterial color="#e8590c" side={THREE.DoubleSide} roughness={0.8} />
      </mesh>
      <lineSegments frustumCulled={false}><bufferGeometry ref={lines} /><lineBasicMaterial color="#333" /></lineSegments>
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
    const nx = Math.sin(th), nz = Math.cos(th);
    grp.position.set(x - nx * cgTail, Math.max(z - nz * cgTail, 0), y);
    grp.rotation.set(0, 0, -th);
    const spread = Math.min(1 + 0.6 * (t - d.t), 8); // boosters drift apart a little as they fall
    copies.forEach((cp, i) => { inner.current[i]?.position.set(cp.x * spread, 0, cp.z * spread); });
  });
  return (
    <group ref={group} visible={false}>
      {copies.map((cp, i) => <group key={i} ref={(el) => { inner.current[i] = el; }}><RocketModel rocket={piece} anchor="tail" /></group>)}
    </group>
  );
}

function Flight({ result, camera: mode }: { result: SimResult; camera: CameraMode }) {
  const rocket = useDesign((s) => s.rocket);
  const log = useFlightLog((s) => s.log);
  const launch = useLaunch();
  const wind = useEffectiveWind();
  const a = useMemo(() => analyze(rocket), [rocket]);
  const info = result.staging;
  // the rocket as it is after each let-go: what is drawn, and how long it is
  const configRockets = useMemo(() => (info ? info.configs.map((c) => (c.removedStageIds.length || c.removedStrapOnIds.length ? without(rocket, c.removedStageIds, c.removedStrapOnIds) : rocket)) : [rocket]), [info, rocket]);
  const lengths = useMemo(() => configRockets.map((r) => analyze(r).length), [configRockets]);
  const finalRocket = configRockets[configRockets.length - 1]!;
  const chuteSpec = useMemo(() => finalRocket.stages.flatMap((s) => s.components.flatMap((p) => p.children)).find((c): c is Parachute => c.type === 'parachute'), [finalRocket]);
  const [cfgIndex, setCfgIndex] = useState(0);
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
      const v = Math.hypot(tr.vx[i]!, tr.vz[i]!);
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
  const ghost = useRef<THREE.Mesh>(null);
  const tmp = useRef({ pos: new THREE.Vector3(), prev: new THREE.Vector3(), look: new THREE.Vector3(), desired: new THREE.Vector3(), off: new THREE.Vector3(), lag: new THREE.Vector3(), mode: '' as string, hud: 0, lastT: 0 });

  useFrame((state, delta) => {
    const dt = Math.min(delta, 0.1);
    if (clock.playing) {
      clock.t += dt * clock.speed;
      if (clock.t >= clock.duration) { clock.t = clock.duration; clock.playing = false; usePlayer.setState({ playing: false, hudT: clock.t }); }
    }
    const s = sampleTrack(tr, clock.t);
    const ang = visualPitch(s, result.apogeeTime);
    // what is flying now (stages and boosters let go change it)
    if (s.cfg !== cfgRef.current) { cfgRef.current = s.cfg; setCfgIndex(s.cfg); }
    const Lc = lengths[cfgRef.current] ?? L;
    const noseDir = new THREE.Vector3(Math.sin(ang), Math.cos(ang), 0);
    // the simulation follows the centre of gravity; the model is placed by its tail, a known distance behind it
    const tailX = s.x - noseDir.x * s.cgTail, tailZ = Math.max(s.z - noseDir.y * s.cgTail, 0);
    const g = rocketGroup.current;
    if (g) {
      g.position.set(tailX, tailZ, s.y); g.rotation.set(0, 0, -ang);
      const i = indexAt(tr, clock.t), j = Math.min(i + 1, roll.length - 1);
      const span = tr.t[j]! - tr.t[i]!, f = span > 0 ? Math.min(Math.max((clock.t - tr.t[i]!) / span, 0), 1) : 0;
      if (roll.length && roll[roll.length - 1]) g.rotateY(roll[i]! + (roll[j]! - roll[i]!) * f); // turn about the rocket's own length
    }

    // glow
    const k = Math.min(s.thrust / peakThrust, 1);
    if (flameLight.current) flameLight.current.intensity = s.thrust > 0.5 ? 3 + 18 * k : 0;

    // parachute
    const cg = chuteGroup.current;
    if (cg) {
      const open = s.chute;
      cg.visible = open > 0.001 && !!chuteSpec;
      const f = Math.max(open, 0.001);
      cg.userData.f = f;
      // the canopy rim sits one line-length above the nose; the rocket hangs below it
      const noseUp = new THREE.Vector3(noseDir.x, noseDir.y, 0).multiplyScalar(Lc);
      const h = Math.max((chuteSpec?.diameter ?? 0.3) * 1.1, 0.4) * (0.35 + 0.65 * f);
      cg.position.set(tailX + noseUp.x, tailZ + noseUp.y + h, s.y);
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
    t.pos.set(tailX, tailZ, s.y).addScaledVector(noseDir, Lc * 0.5);
    const jumped = Math.abs(clock.t - t.lastT) > 0.6; // scrubbing: snap the camera instead of gliding
    t.lastT = clock.t;
    const fresh = t.mode !== mode || jumped;
    t.mode = mode;
    camera.up.set(0, 1, 0);
    const ease = 1 - Math.exp(-dt * 6);
    if (mode === 'chase') {
      const dist = Math.max(L * 3.5, 1.2); // close enough that the rocket is a clear shape, not a dot
      // The camera is smoothed in the rocket's own frame (its offset from the rocket), not in the world: the rocket flies at hundreds
      // of metres a second, and a camera that eased toward a point in the world would fall far behind and lose it.
      t.lag.set(s.vx, s.vz, 0).multiplyScalar(-0.012); // trail a little behind the direction of travel, which gives a feel of speed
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
      const base = new THREE.Vector3(tailX, tailZ, s.y);
      camera.up.copy(noseDir);
      const side = Math.max(R * 8, Lc * 0.32);
      camera.position.copy(base).addScaledVector(noseDir, Lc * 0.65).add(new THREE.Vector3(0, 0, side));
      camera.fov += (75 - camera.fov) * ease;
      camera.lookAt(base.clone().add(new THREE.Vector3(0, 0, side * 0.12))); // at the tail, so the body runs down the picture and the fins and flame are at its end
    } else if (mode === 'orbit') {
      if (fresh) t.prev.copy(t.pos);
      const delta3 = t.pos.clone().sub(t.prev);
      camera.position.add(delta3);
      t.prev.copy(t.pos);
      if (controls) { controls.target.copy(t.pos); controls.update(); }
      camera.fov += (45 - camera.fov) * ease;
    }
    camera.updateProjectionMatrix();

    // throttled HUD update
    t.hud += delta;
    if (t.hud > 0.05) { t.hud = 0; usePlayer.setState({ hudT: clock.t }); }
  });

  return (
    <>
      <group ref={rocketGroup}>
        <RocketModel rocket={configRockets[Math.min(cfgIndex, configRockets.length - 1)]!} anchor="tail" />
        {info && flames.map((f) => <Flame key={f.key} spec={f} info={info} lengths={lengths} cfgRef={cfgRef} />)}
        <pointLight ref={flameLight} position={[0, -L * 0.3, 0]} color="#ffa040" distance={L * 25 + 20} decay={1.6} intensity={0} />
      </group>
      {info && info.drops.map((d, i) => <Drop key={i} d={d} rocket={rocket} />)}
      {chuteSpec && <Chute diameter={chuteSpec.diameter} group={chuteGroup} active />}
      <mesh ref={ghost} visible={false}><sphereGeometry args={[1, 16, 16]} /><meshBasicMaterial color="#0f766e" transparent opacity={0.85} depthTest={false} /></mesh>
      <Trail result={result} />
      <Smoke result={result} windSpeed={wind} />
      <Pad railLength={launch.railLength} tiltRad={(launch.launchAngle * Math.PI) / 180} />
      <OrbitControls makeDefault enabled={mode === 'orbit'} enablePan={false} maxPolarAngle={Math.PI * 0.51} />
    </>
  );
}

export default function PlayerScene({ result }: { result: SimResult }) {
  const extras = useSettings((s) => s.sceneryExtras);
  const camera = usePlayer((s) => s.camera);
  const wind = useEffectiveWind();
  const units = useSettings((s) => s.units);
  const windLabel = units === 'metric' ? `Wind ${wind.toFixed(1)} m/s` : `Wind ${(wind * 2.23694).toFixed(0)} mph`;
  return (
    <div className="sky player-sky">
      <Canvas camera={{ fov: 45, near: 0.03, far: 30000, position: [8, 3, 12] }} dpr={[1, 2]} gl={{ alpha: true, antialias: true, logarithmicDepthBuffer: true }}>
        <fog attach="fog" args={['#e2f1fb', 600, 9000]} />
        <ambientLight intensity={1.0} />
        <directionalLight position={[60, 120, 80]} intensity={1.7} />
        <directionalLight position={[-40, 20, -30]} intensity={0.4} color="#bcd8ff" />
        <Ground />
        <Scenery />
        <WindArrow wind={wind} label={windLabel} />
        <RangeMarkers unit={units} />
        <SkyExtras result={result} />
        {extras && <Birds />}
        <Flight result={result} camera={camera} />
      </Canvas>
    </div>
  );
}
