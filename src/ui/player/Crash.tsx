import { useFrame } from '@react-three/fiber';
import { useEffect, useMemo, useRef } from 'react';
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { analyze } from '../../engine/analysis';
import { parentRadius } from '../../engine/geometry';
import { seeded } from '../../engine/land';
import { motorMounts, type Parent, type Rocket } from '../../engine/model';
import { getMotor } from '../../engine/motors';
import { CRASH_TIME, type Crash } from '../../engine/playback';
import { caseKind } from '../../engine/plume';
import { DEFAULT_BODY_COLOR, useRocketGeometry } from '../RocketModel';
import { clamp, ease, flameMaterial, rnd, usePuffs } from './Exhaust';
import { burntSkin, scorchMap, soilSkin } from './textures';
import { useSceneClock } from './sceneInput';

/** How big the ball of fire gets for a rocket of this length, m. */
export const blastSize = (length: number) => 1.25 * Math.max(length, 0.2) ** 0.75;

interface Piece {
  geo: THREE.BufferGeometry; mat: THREE.Material;
  /** middle of the piece on the whole rocket (nose tip at 0, going down), and how it is turned there */
  home: THREE.Vector3; turn: THREE.Quaternion;
  /** the direction it is thin in, half its thickness that way, and half its length the other ways */
  thin: THREE.Vector3; half: number; reach: number;
  /** how much the air holds it back, 1/m */ drag: number; heavy: number;
}

const paint = (c: string) => new THREE.Color(c);
const CHAR = new THREE.Color('#15120f'), CARD = new THREE.Color('#a98a63');

/** A torn piece of a body part: painted outside, bare card inside, with a ragged burnt edge all round and real thickness. */
function shard(p: Parent, x0: number, xa: number, xb: number, pa: number, pb: number, colour: THREE.Color, whole: boolean, seed: number): { geo: THREE.BufferGeometry; mid: THREE.Vector3 } {
  const nu = 12, nv = whole ? 28 : 12, r = seeded(seed), len = xb - xa, wide = pb - pa;
  const wave = (n: number) => { const k = Array.from({ length: 5 }, () => [r() * n * 2 + 1.2, r() * 6.28, (r() - 0.5) * 0.5] as const); return (t: number) => k.reduce((s, [f, q, a]) => s + a * Math.sin(f * t * 6.28 + q), 0); };
  // on a whole tube the tear must meet itself again, so it is made of whole turns only
  const turnWave = () => { const k = [1, 2, 3, 5, 7].map((f) => [f, r() * 6.28, (r() - 0.5) * 0.5] as const); return (t: number) => k.reduce((s, [f, q, a]) => s + a * Math.sin(f * t * 6.28 + q), 0); };
  const top = whole ? turnWave() : wave(3), low = whole ? turnWave() : wave(3), left = wave(3), right = wave(3), dent = whole ? turnWave() : wave(1), dent2 = wave(1);
  const R = Math.max(parentRadius(p, (xa + xb) / 2), 1e-4), thick = clamp(R * 0.05, 0.0009, 0.006), pos: number[][] = [[], []], col: number[][] = [[], []], uv: number[] = [];
  const tear = Math.min(len * 0.22, R * 0.9), real = [xa > 1e-6, xb < p.length - 1e-6]; // the ends that were the ends of the part stay straight
  for (let i = 0; i <= nu; i++) for (let j = 0; j <= nv; j++) {
    const u = i / nu, v = j / nv, x = clamp(xa + len * u + (real[0] ? top(v) * tear * (1 - u) ** 2 : 0) + (real[1] ? low(v) * tear * u * u : 0), 0, p.length);
    const phi = pa + wide * v + (whole ? 0 : (left(u) * (1 - v) ** 2 + right(u) * v * v) * wide * 0.2);
    const bend = 1 + 0.16 * dent(v) * (0.4 + 0.6 * dent2(u)), rad = Math.max(parentRadius(p, x) * bend, 1e-5);
    const edge = Math.min(real[0] ? u * len : 9, real[1] ? (1 - u) * len : 9, whole ? 9 : v * wide * R, whole ? 9 : (1 - v) * wide * R) / Math.max(R * 0.5, 1e-5), burn = 1 - ease(edge + (r() - 0.5) * 0.25, 0.05, 1);
    for (const s of [0, 1]) {
      const q = Math.max(rad - s * thick, 1e-5), c = (s ? CARD : colour).clone().lerp(CHAR, Math.min(burn * 0.92 + (s ? 0.35 : 0), 0.96));
      pos[s]!.push(Math.cos(phi) * q, -(x0 + x), -Math.sin(phi) * q); col[s]!.push(c.r, c.g, c.b);
    }
    uv.push(phi * R * 6, x * 6);
  }
  const n = (nu + 1) * (nv + 1), at = (i: number, j: number, s: number) => s * n + i * (nv + 1) + j, idx: number[] = [];
  const quad = (a: number, b: number, c: number, d: number) => idx.push(a, b, c, a, c, d);
  for (let i = 0; i < nu; i++) for (let j = 0; j < nv; j++) { quad(at(i, j, 0), at(i + 1, j, 0), at(i + 1, j + 1, 0), at(i, j + 1, 0)); quad(at(i, j, 1), at(i, j + 1, 1), at(i + 1, j + 1, 1), at(i + 1, j, 1)); }
  for (let j = 0; j < nv; j++) { quad(at(0, j, 1), at(0, j, 0), at(0, j + 1, 0), at(0, j + 1, 1)); quad(at(nu, j, 0), at(nu, j, 1), at(nu, j + 1, 1), at(nu, j + 1, 0)); }
  if (!whole) for (let i = 0; i < nu; i++) { quad(at(i, 0, 0), at(i, 0, 1), at(i + 1, 0, 1), at(i + 1, 0, 0)); quad(at(i, nv, 1), at(i, nv, 0), at(i + 1, nv, 0), at(i + 1, nv, 1)); }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute([...pos[0]!, ...pos[1]!], 3)); geo.setAttribute('color', new THREE.Float32BufferAttribute([...col[0]!, ...col[1]!], 3)); geo.setAttribute('uv', new THREE.Float32BufferAttribute([...uv, ...uv], 2));
  geo.setIndex(idx); geo.computeVertexNormals(); geo.computeBoundingBox();
  const mid = geo.boundingBox!.getCenter(new THREE.Vector3());
  geo.translate(-mid.x, -mid.y, -mid.z);
  return { geo, mid };
}

/** The motor case: a rolled rim, a nozzle, and the open front end. It is the one heavy part, so it survives. */
function motorCase(dia: number, length: number): THREE.BufferGeometry {
  const r = dia / 2, h = length / 2, line = (pts: Array<[number, number]>) => new THREE.LatheGeometry(pts.map(([a, b]) => new THREE.Vector2(a, b)), 28);
  return mergeGeometries([
    line([[r * 0.3, -h + r * 0.5], [r * 0.46, -h + r * 0.05], [r * 0.6, -h], [r * 0.94, -h], [r, -h + r * 0.08], [r, -h + r * 0.4], [r * 0.965, -h + r * 0.46], [r * 0.965, h - r * 0.4], [r, h - r * 0.34], [r, h - r * 0.05], [r * 0.95, h], [r * 0.8, h], [r * 0.78, h - r * 1.2], [r * 0.02, h - r * 1.3]]),
  ])!;
}

const STEP = 1 / 60;
interface Way { p: Float32Array; q: Float32Array }
/** Throws a piece out and follows it down: air, bounces, sliding, and coming to rest flat on the ground. Worked out once, so the time can be moved back and forth. */
function thrown(piece: Piece, at: THREE.Vector3, turn: THREE.Quaternion, v: THREE.Vector3, spin: THREE.Vector3): Way {
  const n = Math.ceil(CRASH_TIME / STEP) + 2, p = new Float32Array(n * 3), q = new Float32Array(n * 4), sub = 2, dt = STEP / sub;
  const x = at.clone(), o = turn.clone(), w = spin.clone(), dq = new THREE.Quaternion(), thin = new THREE.Vector3(), up = new THREE.Vector3(0, 1, 0), lay = new THREE.Quaternion(), goal = new THREE.Quaternion();
  let resting = 0;
  for (let i = 0; i < n; i++) {
    p.set([x.x, x.y, x.z], i * 3); q.set([o.x, o.y, o.z, o.w], i * 4);
    for (let k = 0; k < sub; k++) {
      const sp = v.length(), hold = Math.min(piece.drag * sp * dt, 0.5);
      v.multiplyScalar(1 - hold); v.y -= 9.81 * dt; x.addScaledVector(v, dt);
      const turnBy = w.length() * dt;
      if (turnBy > 1e-6) o.premultiply(dq.setFromAxisAngle(up.copy(w).normalize(), turnBy)).normalize();
      w.multiplyScalar(1 - 0.35 * dt);
      thin.copy(piece.thin).applyQuaternion(o); up.set(0, 1, 0);
      const flat = Math.abs(thin.y), low = piece.half + (piece.reach - piece.half) * Math.sqrt(Math.max(1 - flat * flat, 0));
      if (x.y < low) {
        x.y = Math.max(x.y, Math.min(low, x.y + (low - x.y) * 0.5));
        if (v.y < 0) v.y = v.y < -0.9 ? -v.y * 0.3 : 0;
        const rub = Math.exp(-7 * dt); v.x *= rub; v.z *= rub; w.multiplyScalar(Math.exp(-9 * dt));
        resting = Math.min(resting + dt * 3, 1);
        // it topples over onto its flat side
        lay.setFromUnitVectors(thin, up.set(0, thin.y < 0 ? -1 : 1, 0)); goal.copy(lay).multiply(o);
        o.slerp(goal, 1 - Math.exp(-dt * 9 * resting)); up.set(0, 1, 0);
      }
    }
  }
  return { p, q };
}

/** Where the fires stand and how tall they are, for a blast of size 1: x, z, height, how long they last. */
const FLAMES: Array<[number, number, number, number]> = [[0.02, -0.03, 0.62, 1], [0.2, 0.1, 0.36, 0.5], [-0.19, 0.13, 0.42, 0.7], [-0.08, -0.22, 0.3, 0.3], [0.17, -0.19, 0.27, 0.1]];
const SPARKS = 110, CLODS = 90, CHIPS = 90;

interface Props { crash: Crash; rocket: Rocket; /** where the whole rocket is as it hits: maps its own axes (tail at 0, nose up) into the scene */ pose: THREE.Matrix4; length: number; wind: { x: number; z: number }; fine: boolean; canopy?: string; /** how high the ground is there */ floor: number }

/**
 * A rocket that comes down with nothing to slow it breaks apart: a short ball of fire, black smoke, earth and sparks, and its own nose, tubes, fins and
 * motor thrown out and left lying round a scorched hole. Everything is a function of the time since it hit, so skipping back and forth works.
 */
export function CrashScene({ crash, rocket, pose: placed, length, wind, fine, floor }: Props) {
  // everything here is worked out with the ground at height 0, and then put on the real ground as a whole
  const pose = useMemo(() => new THREE.Matrix4().makeTranslation(0, -floor, 0).multiply(placed), [placed, floor]);
  const clock = useSceneClock(), all = useRef<THREE.Group>(null), meshes = useRef<Array<THREE.Mesh | null>>([]), light = useRef<THREE.PointLight>(null);
  const geo = useRocketGeometry(rocket), B = blastSize(length);
  const centre = useMemo(() => { const c = new THREE.Vector3(0, length / 2, 0).applyMatrix4(pose); c.y = 0; return c; }, [pose, length]);

  const pieces = useMemo(() => {
    const out: Piece[] = [], r = seeded(7), skin = burntSkin(), a = analyze(rocket);
    const torn = new THREE.MeshPhysicalMaterial({ vertexColors: true, map: skin.map, roughnessMap: skin.rough, normalMap: skin.normal, normalScale: new THREE.Vector2(0.6, 0.6), roughness: 0.95, clearcoat: 0.18, clearcoatRoughness: 0.5, side: THREE.DoubleSide });
    const most = fine ? 26 : 13;
    const cut = (parents: Parent[], off: THREE.Vector3, turn: number) => {
      for (const p of parents) {
        const x0 = a.layout[p.id]?.x ?? 0, R = Math.max(parentRadius(p, p.length * 0.7), 1e-4), colour = paint(p.color ?? DEFAULT_BODY_COLOR);
        const n = p.type === 'nose' ? 2 : clamp(Math.round(p.length / (R * 6)), 1, fine ? 5 : 3);
        let x = 0;
        for (let i = 0; i < n && out.length < most; i++) {
          const to = i === n - 1 ? p.length : p.type === 'nose' ? p.length * 0.55 : (p.length * (i + 0.75 + r() * 0.5)) / n;
          const split = p.type === 'nose' && i === 0 ? 1 : r() < 0.3 ? 1 : r() < 0.6 ? 2 : 3, from = r() * 6.28;
          for (let k = 0; k < split; k++) {
            const { geo: g, mid } = shard(p, x0, x, to, from + (k * 2 * Math.PI) / split, from + ((k + 1) * 2 * Math.PI) / split, colour, split === 1, 100 + out.length * 13);
            const half = split === 1 ? R * 0.92 : split === 2 ? R * 0.5 : R * 0.26, c = from + ((k + 0.5) * 2 * Math.PI) / split;
            out.push({ geo: g, mat: torn, home: mid.applyAxisAngle(new THREE.Vector3(0, 1, 0), turn).add(off), turn: new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), turn), thin: split === 1 ? new THREE.Vector3(1, 0, 0) : new THREE.Vector3(Math.cos(c), 0, -Math.sin(c)), half, reach: Math.max((to - x) / 2, R), drag: split === 1 ? 0.05 : 0.11, heavy: p.type === 'nose' ? 1 : 0.6 });
          }
          x = to;
        }
      }
    };
    const none = new THREE.Vector3();
    cut(rocket.stages.flatMap((s) => s.components), none, 0);
    for (const s of geo.sets) for (const c of s.copies) cut(s.parents, new THREE.Vector3(c.x, 0, c.z), c.turn);
    const finMats = new Map<string, THREE.Material>();
    const finsOf = (list: typeof geo.fins, off: THREE.Vector3, turn: number) => {
      for (const f of list) {
        const g = f.geo.clone(); g.computeBoundingBox();
        const mid = g.boundingBox!.getCenter(new THREE.Vector3()), size = g.boundingBox!.getSize(new THREE.Vector3()), q = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), f.angle + turn);
        g.translate(-mid.x, -mid.y, -mid.z);
        if (!finMats.has(f.color)) finMats.set(f.color, new THREE.MeshPhysicalMaterial({ color: f.color, map: skin.map, roughnessMap: skin.rough, normalMap: skin.normal, normalScale: new THREE.Vector2(0.4, 0.4), roughness: 0.9, clearcoat: 0.3, clearcoatRoughness: 0.35, side: THREE.DoubleSide }));
        out.push({ geo: g, mat: finMats.get(f.color)!, home: mid.applyQuaternion(q).add(off), turn: q, thin: new THREE.Vector3(0, 0, 1), half: size.z / 2, reach: Math.max(size.x, size.y) / 2, drag: 0.09, heavy: 0.7 });
      }
    };
    finsOf(geo.fins, none, 0);
    for (const s of geo.sets) for (const c of s.copies) finsOf(s.pieces.fins, new THREE.Vector3(c.x, 0, c.z), c.turn);
    for (const m of motorMounts(rocket)) {
      const d = m.mount.motorDiameter, l = m.mount.motorLength, motor = getMotor(m.mount.motorId), kind = motor ? caseKind(motor) : 'plastic', part = a.parts.find((q) => q.id === m.mount.id);
      const mat = new THREE.MeshStandardMaterial({ color: kind === 'paper' ? '#8d6b49' : kind === 'metal' ? '#b9a27c' : '#3c3f45', map: skin.map, roughnessMap: skin.rough, normalMap: skin.normal, normalScale: new THREE.Vector2(0.35, 0.35), roughness: kind === 'metal' ? 0.6 : 0.95, metalness: kind === 'metal' ? 0.85 : 0, side: THREE.DoubleSide });
      const many = Math.min(m.mount.cluster ?? 1, fine ? 4 : 1);
      for (let i = 0; i < many; i++) out.push({ geo: motorCase(d, l), mat, home: new THREE.Vector3((i - (many - 1) / 2) * d, -((part?.x ?? a.length - l) + l / 2), 0), turn: new THREE.Quaternion(), thin: new THREE.Vector3(1, 0, 0), half: d / 2, reach: l / 2, drag: 0.012, heavy: 1.5 });
    }
    return out;
  }, [rocket, geo.sets, geo.fins, fine]); // not `geo` itself: that is a new object at every draw
  useEffect(() => () => { pieces.forEach((p) => p.geo.dispose()); new Set(pieces.map((p) => p.mat)).forEach((m) => m.dispose()); }, [pieces]);

  const kick = 1.15 * Math.sqrt(9.81 * Math.max(length, 0.35)) * clamp(crash.speed / 16, 0.8, 1.5);
  const ways = useMemo(() => {
    const r = seeded(17), turn = new THREE.Quaternion().setFromRotationMatrix(pose);
    return pieces.map((p) => {
      const at = p.home.clone(); at.y += length; at.applyMatrix4(pose); at.y = Math.max(at.y, p.half + 0.01);
      const a = Math.atan2(at.z - centre.z, at.x - centre.x) + (r() - 0.5) * 2.4, up = 0.45 + r() * 0.95, go = (kick * (0.55 + r() * 0.95)) / Math.sqrt(p.heavy);
      const v = new THREE.Vector3(Math.cos(a) * Math.cos(up) * go + crash.vx * 0.1, Math.sin(up) * go * 1.15, Math.sin(a) * Math.cos(up) * go + crash.vy * 0.1);
      const w = new THREE.Vector3(r() - 0.5, r() - 0.5, r() - 0.5).normalize().multiplyScalar((6 + r() * 16) / Math.sqrt(p.heavy) / Math.max(length, 0.6) ** 0.4);
      return thrown(p, at, turn.clone().multiply(p.turn), v, w);
    });
  }, [pieces, pose, length, centre, kick, crash]);

  // the hole: churned earth thrown up in a ring, over a patch of soot
  const earth = useMemo(() => {
    const g = new THREE.PlaneGeometry(2, 2, 72, 72); g.rotateX(-Math.PI / 2);
    const p = g.getAttribute('position') as THREE.BufferAttribute, r = seeded(27), uv = g.getAttribute('uv') as THREE.BufferAttribute, col = new Float32Array(p.count * 4), k = Array.from({ length: 9 }, (_, i) => [i + 1, r() * 6.28, r()] as const);
    for (let i = 0; i < p.count; i++) {
      const x = p.getX(i), z = p.getZ(i), d = Math.hypot(x, z), a = Math.atan2(z, x), lump = k.reduce((s, [f, q, m]) => s + m * Math.sin(f * a + q + d * 7), 0) / 4.5, n = (r() - 0.5) * 0.05;
      const ring = Math.exp(-(((d - 0.5) / 0.17) ** 2)) * (0.75 + 0.5 * lump), dish = Math.exp(-((d / 0.3) ** 2)) * 0.03;
      p.setY(i, Math.max(ring * 0.15 + dish + n * ease(d, 0, 0.5), 0) * ease(0.98 - d, 0, 0.25)); uv.setXY(i, x * 1.4, z * 1.4);
      const dark = 0.2 + 0.8 * ease(d, 0.15, 0.75); col.set([dark, dark * 0.97, dark * 0.94, ease(0.86 + lump * 0.12 - d, 0, 0.22)], i * 4);
    }
    g.setAttribute('color', new THREE.BufferAttribute(col, 4)); g.computeVertexNormals();
    const s = soilSkin();
    return { g, m: new THREE.MeshStandardMaterial({ map: s.map, roughnessMap: s.rough, normalMap: s.normal, normalScale: new THREE.Vector2(1.2, 1.2), roughness: 1, vertexColors: true, transparent: true, depthWrite: false }), soot: new THREE.MeshStandardMaterial({ map: scorchMap(), roughness: 1, transparent: true, depthWrite: false }) };
  }, []);
  useEffect(() => () => { earth.g.dispose(); earth.m.dispose(); earth.soot.dispose(); }, [earth]);
  const hole = useRef<THREE.Mesh>(null), soot = useRef<THREE.Mesh>(null);

  // clods of earth and torn chips of the rocket: many small things on plain arcs
  const small = useMemo(() => {
    const clod = new THREE.IcosahedronGeometry(1, 1), p = clod.getAttribute('position') as THREE.BufferAttribute, seen = new Map<string, number>(), r = seeded(37);
    for (let i = 0; i < p.count; i++) { const key = `${p.getX(i).toFixed(2)},${p.getY(i).toFixed(2)},${p.getZ(i).toFixed(2)}`, s = seen.get(key) ?? 0.65 + r() * 0.6; seen.set(key, s); p.setXYZ(i, p.getX(i) * s, p.getY(i) * s * 0.8, p.getZ(i) * s); }
    clod.computeVertexNormals();
    const chip = new THREE.PlaneGeometry(2, 1.2, 3, 2), c = chip.getAttribute('position') as THREE.BufferAttribute;
    for (let i = 0; i < c.count; i++) c.setXYZ(i, c.getX(i) + (r() - 0.5) * 0.5, c.getY(i) + (r() - 0.5) * 0.4, 0.22 * c.getX(i) ** 2 + (r() - 0.5) * 0.1);
    chip.computeVertexNormals();
    const s = soilSkin(), b = burntSkin();
    return { clod, chip, earth: new THREE.MeshStandardMaterial({ map: s.map, normalMap: s.normal, roughness: 1 }), card: new THREE.MeshStandardMaterial({ map: b.map, roughnessMap: b.rough, roughness: 0.9, side: THREE.DoubleSide }) };
  }, []);
  useEffect(() => () => { small.clod.dispose(); small.chip.dispose(); small.earth.dispose(); small.card.dispose(); }, [small]);
  const clods = useRef<THREE.InstancedMesh>(null), chips = useRef<THREE.InstancedMesh>(null);
  const colours = useMemo(() => [...geo.bodies.map((q) => q.color), ...geo.fins.map((q) => q.color), '#a98a63', '#26211c'], [geo.bodies, geo.fins]);
  useEffect(() => {
    const c = new THREE.Color();
    for (let i = 0; i < CHIPS; i++) chips.current?.setColorAt(i, c.set(colours[Math.floor(rnd(i, 81) * colours.length)]!).multiplyScalar(0.5 + 0.5 * rnd(i, 82)));
    if (chips.current?.instanceColor) chips.current.instanceColor.needsUpdate = true;
  }, [colours]);

  const sparks = useMemo(() => { const b = new THREE.BufferGeometry(); b.setAttribute('position', new THREE.BufferAttribute(new Float32Array(SPARKS * 6), 3)); b.setAttribute('color', new THREE.BufferAttribute(new Float32Array(SPARKS * 8), 4)); return b; }, []);
  useEffect(() => () => sparks.dispose(), [sparks]);
  const flames = useRef<Array<THREE.Mesh | null>>([]);
  const tongue = useMemo(() => { const g = new THREE.CylinderGeometry(1, 1, 1, 24, 1); g.translate(0, -0.5, 0); return g; }, []);
  const blaze = useMemo(() => { const m = flameMaterial({ core: [1, 0.9, 0.62], mid: [1, 0.55, 0.16], edge: [0.8, 0.2, 0.04], knots: 0 }, fine ? 20 : 11); m.uniforms.start!.value = 0.5; m.uniforms.slim!.value = 2.1; m.uniforms.power!.value = 1.15; return m; }, [fine]);
  useEffect(() => () => tongue.dispose(), [tongue]); useEffect(() => () => blaze.dispose(), [blaze]);
  const MAX = fine ? 420 : 190, { geo: puffs, mat: puffMat, a, b, c } = usePuffs(MAX), list = useRef<number[][]>([]);

  const warm = useRef(0);
  useFrame(({ camera }) => {
    const age = clock.t - crash.t, g = all.current;
    if (!g) return;
    // drawn out of sight for a few frames at the start, so the graphics card has everything ready and the crash itself does not stutter
    const early = age <= 0 && warm.current < 4; if (early) warm.current++;
    g.visible = age > 0 || early; g.position.y = early ? -5000 : floor;
    // the light is always there, only dark, so nothing has to be prepared at the very moment of the crash
    const flick = 0.75 + 0.25 * Math.sin(clock.t * 31) * Math.sin(clock.t * 19 + 1);
    if (light.current) light.current.intensity = age > 0 ? B * B * (26 * Math.exp(-age * 6.5) + 1.3 * flick * (1 - ease(age, 3, CRASH_TIME))) : 0;
    if (age <= 0) { puffs.instanceCount = 0; return; }

    const f = Math.min(age, CRASH_TIME) / STEP, i0 = Math.floor(f), k = f - i0, qa = new THREE.Quaternion(), qb = new THREE.Quaternion();
    ways.forEach((w, i) => {
      const m = meshes.current[i];
      if (!m) return;
      const at = i0 * 3, L = (o: number) => w.p[at + o]! + (w.p[at + 3 + o]! - w.p[at + o]!) * k;
      m.position.set(L(0), L(1), L(2)); m.quaternion.copy(qa.fromArray(w.q, i0 * 4)).slerp(qb.fromArray(w.q, i0 * 4 + 4), k);
    });

    const grown = 1 - Math.exp(-age * 16);
    if (hole.current) { hole.current.scale.set(B * 0.5, B * 0.5 * grown, B * 0.5); }
    if (soot.current) { soot.current.scale.setScalar(B * 1.6 * (0.55 + 0.45 * grown)); earth.soot.opacity = 0.93 * grown; }

    const M = new THREE.Matrix4(), P = new THREE.Vector3(), S = new THREE.Vector3(), Q = new THREE.Quaternion(), X = new THREE.Vector3();
    const arc = (i: number, seed: number, fast: number, hold: number, size: number) => {
      const th = rnd(i, seed) * 6.283, up = 0.5 + rnd(i, seed + 1) * 0.95, v = fast * (0.35 + 0.95 * rnd(i, seed + 2)), vy = Math.sin(up) * v, vh = Math.cos(up) * v;
      const land = (vy + Math.sqrt(vy * vy + 2 * 9.81 * 0.1)) / 9.81 * (1 + hold), t = Math.min(age, land), slow = (1 - Math.exp(-hold * t * 2)) / Math.max(hold * 2, 1e-3), far = hold > 0 ? slow : t;
      P.set(centre.x + Math.cos(th) * vh * far, Math.max(0.1 + (vy * t) / (1 + hold) - (4.905 * t * t) / (1 + hold) ** 2, size * 0.3), centre.z + Math.sin(th) * vh * far);
      return { t, land };
    };
    if (clods.current) {
      for (let i = 0; i < CLODS; i++) { const size = B * (0.012 + 0.045 * rnd(i, 60) ** 3), { t } = arc(i, 61, kick * 1.25, 0, size); Q.setFromAxisAngle(X.set(rnd(i, 65) - 0.5, rnd(i, 66) - 0.5, 0.3).normalize(), t * 9 + i); clods.current.setMatrixAt(i, M.compose(P, Q, S.setScalar(size))); }
      clods.current.instanceMatrix.needsUpdate = true;
    }
    if (chips.current) {
      const R = Math.max(geo.a.refDiameter / 2, 0.006);
      for (let i = 0; i < CHIPS; i++) {
        const size = R * (0.12 + 0.4 * rnd(i, 70) ** 2), { t, land } = arc(i, 71, kick * 1.5, 0.9, size), down = ease(t, land * 0.8, land);
        const spin = t * (7 + 14 * rnd(i, 75)); Q.setFromEuler(new THREE.Euler(-Math.PI / 2 * down + spin * (1 - down), rnd(i, 76) * 6, spin * 0.6 * (1 - down), 'YXZ'));
        chips.current.setMatrixAt(i, M.compose(P, Q, S.setScalar(size)));
      }
      chips.current.instanceMatrix.needsUpdate = true;
    }

    // sparks
    const sp = sparks.getAttribute('position') as THREE.BufferAttribute, sc = sparks.getAttribute('color') as THREE.BufferAttribute;
    for (let i = 0; i < SPARKS; i++) {
      const life = 0.35 + 1.1 * rnd(i, 90) ** 2, on = age < life, th = rnd(i, 91) * 6.283, up = 0.15 + rnd(i, 92) * 1.3, v = kick * (1.2 + 2.6 * rnd(i, 93)), slow = (t: number) => (1 - Math.exp(-2.2 * t)) / 2.2;
      const at = (t: number): [number, number, number] => [centre.x + Math.cos(th) * Math.cos(up) * v * slow(t), Math.max(B * 0.1 + Math.sin(up) * v * slow(t) - 4.9 * t * t, 0.01), centre.z + Math.sin(th) * Math.cos(up) * v * slow(t)];
      const q = on ? 1 - (age / life) ** 2 : 0;
      sp.setXYZ(i * 2, ...at(Math.max(age - 0.035, 0))); sp.setXYZ(i * 2 + 1, ...at(age)); sc.setXYZW(i * 2, 1, 0.5, 0.16, q * 0.4); sc.setXYZW(i * 2 + 1, 1, 0.86, 0.52, q);
    }
    sp.needsUpdate = sc.needsUpdate = true;

    // fire, smoke and dust
    const L = list.current, up1 = S; L.length = 0;
    const put = (x: number, y: number, z: number, size: number, id: number, alpha: number, heat: number, r: number, gr: number, bl: number, spin = 0) => { if (alpha > 0.006) L.push([x, y, z, size, id, alpha, heat, r, gr, bl, spin, camera.position.distanceToSquared(P.set(x, y + floor, z))]); };
    const blown = (t: number) => (0.4 * t * t) / (t + 1.3); // near the ground the wind is weak, and smoke takes a moment to be carried along
    const n1 = fine ? 95 : 46;
    for (let i = 0; i < n1; i++) { // the ball of fire, which cools into black smoke as it climbs
      const t = age - 0.09 * rnd(i, 1) ** 2, life = 2.2 + 2.6 * rnd(i, 2);
      if (t <= 0 || t > life) continue;
      const th = rnd(i, 3) * 6.283, up = Math.asin(0.05 + 0.95 * rnd(i, 4)), far = B * (0.25 + 0.75 * rnd(i, 5) ** 0.6) * (1 - Math.exp(-t * 8)), cool = 0.32 + 0.75 * rnd(i, 6), rise = B * (1.05 * t + 0.2 * t * t) * (0.5 + 0.7 * rnd(i, 7));
      const size = B * (0.16 + (0.2 + 0.24 * rnd(i, 8)) * (1 - Math.exp(-t * 7)) + 0.13 * t), shade = 0.1 + 0.16 * rnd(i, 9) + 0.05 * t, pull = Math.exp(-t * 0.5);
      put(centre.x + Math.cos(th) * Math.cos(up) * far * (0.65 + 0.35 * pull) + wind.x * blown(t), B * 0.12 + Math.sin(up) * far * 0.85 + rise, centre.z + Math.sin(th) * Math.cos(up) * far * (0.65 + 0.35 * pull) + wind.z * blown(t), size, i, 0.95 * ease(t, 0, 0.03) * (1 - ease(t, life * 0.3, life)), 2 * Math.exp(-t * 2.6) * (1 - ease(t, cool * 0.5, cool * 1.35)), shade, shade * 0.95, shade * 0.9, t * (rnd(i, 10) - 0.5) * 1.6);
    }
    const every = fine ? 0.055 : 0.12, from = Math.max(0, Math.floor((age - 4.6) / every));
    for (let i = from; i * every < age; i++) { // the wreck goes on smoking
      const t = age - i * every, life = 3 + 1.6 * rnd(i, 21), strong = ease(i * every, 0.2, 0.7) * (1 - 0.6 * ease(i * every, 2.5, CRASH_TIME));
      if (t > life) continue;
      const sh = 0.13 + 0.12 * rnd(i, 22) + 0.07 * t, th = rnd(i, 23) * 6.283, o = B * 0.2 * rnd(i, 24);
      put(centre.x + Math.cos(th) * o + wind.x * blown(t) + 0.1 * B * Math.sin(t * 1.7 + i), B * (0.12 + 0.62 * t), centre.z + Math.sin(th) * o + wind.z * blown(t), B * (0.13 + 0.2 * t) * (0.8 + 0.4 * rnd(i, 25)), 200 + i, 0.62 * strong * ease(t, 0, 0.12) * (1 - ease(t, life * 0.25, life)), 0, sh, sh * 0.97, sh * 0.94, t * (rnd(i, 26) - 0.5));
    }
    flames.current.forEach((f, i) => { // flames on what is left, dying down
      if (!f) return;
      const q = FLAMES[i]!, left = ease(age, 0.25, 0.9) * (1 - ease(age, 2.2 + 1.2 * q[3], CRASH_TIME + 1 + q[3] * 3)), beat = 1 + 0.13 * Math.sin(clock.t * 11 + i * 2) + 0.08 * Math.sin(clock.t * 23 + i), h = B * q[2] * left * beat;
      f.visible = h > 0.01; if (!f.visible) return;
      const lean = Math.min(Math.hypot(wind.x, wind.z) * 0.07, 0.6), way = Math.atan2(wind.z, wind.x);
      f.position.set(centre.x + q[0] * B, 0.02, centre.z + q[1] * B); f.scale.set(h * 0.42, h, h * 0.42);
      f.quaternion.setFromAxisAngle(X.set(Math.sin(way), 0, -Math.cos(way)), lean).multiply(Q.setFromAxisAngle(up1.set(1, 0, 0), Math.PI));
    });
    blaze.uniforms.time!.value = (clock.t * 0.33) % 1000;
    const n4 = fine ? 60 : 26;
    for (let i = 0; i < n4; i++) { // dust running out along the ground
      const t = age - 0.02, life = 1.8 + 2.2 * rnd(i, 41);
      if (t <= 0 || t > life) continue;
      const th = rnd(i, 42) * 6.283, far = B * (0.5 + 2 * rnd(i, 43)) * (1 - Math.exp(-t * 3.4)), size = B * (0.1 + 0.42 * (1 - Math.exp(-t * 2)) * (0.6 + 0.7 * rnd(i, 44)));
      put(centre.x + Math.cos(th) * far + wind.x * blown(t) * 0.7, size * 0.42, centre.z + Math.sin(th) * far + wind.z * blown(t) * 0.7, size, 900 + i, 0.5 * ease(t, 0, 0.06) * (1 - ease(t, life * 0.2, life)), 0, 0.62, 0.53, 0.41, t * 0.3);
    }
    L.sort((p, q) => q[11]! - p[11]!); // far ones first, so near smoke covers the fire behind it
    const n = Math.min(L.length, MAX), skip = L.length - n;
    for (let j = 0; j < n; j++) {
      const [x, y, z, size, id, alpha, heat, r, gr, bl, spin] = L[j + skip]! as [number, number, number, number, number, number, number, number, number, number, number];
      a.setXYZW(j, x, y, z, size); b.setXYZW(j, (rnd(id, 11) - 0.5) * 6.28 + spin, Math.floor(rnd(id, 12) * 6) + (rnd(id, 13) > 0.5 ? 0.5 : 0), alpha, heat); c.setXYZ(j, r, gr, bl);
    }
    puffs.instanceCount = n; a.needsUpdate = b.needsUpdate = c.needsUpdate = true;
  });

  return (
    <>
      <pointLight ref={light} position={[centre.x, floor + B * 0.5, centre.z]} color="#ff9a4a" distance={B * 26} decay={2} intensity={0} />
      <group ref={all} visible={false}>
        <mesh ref={soot} position={[centre.x, 0.016, centre.z]} rotation={[-Math.PI / 2, 0, 0]} material={earth.soot} receiveShadow renderOrder={0.4}><planeGeometry args={[2, 2]} /></mesh>
        <mesh ref={hole} position={[centre.x, 0.018, centre.z]} geometry={earth.g} material={earth.m} receiveShadow renderOrder={0.5} />
        {pieces.map((p, i) => <mesh key={i} ref={(m) => { meshes.current[i] = m; }} geometry={p.geo} material={p.mat} castShadow receiveShadow frustumCulled={false} />)}
        <instancedMesh ref={clods} args={[small.clod, small.earth, CLODS]} castShadow receiveShadow frustumCulled={false} />
        <instancedMesh ref={chips} args={[small.chip, small.card, CHIPS]} castShadow frustumCulled={false} />
        {FLAMES.map((_, i) => <mesh key={i} ref={(m) => { flames.current[i] = m; }} geometry={tongue} material={blaze} renderOrder={5.5} frustumCulled={false} />)}
        <lineSegments geometry={sparks} renderOrder={7} frustumCulled={false}><lineBasicMaterial vertexColors transparent depthWrite={false} toneMapped={false} /></lineSegments>
        <mesh geometry={puffs} material={puffMat} frustumCulled={false} renderOrder={6} />
      </group>
    </>
  );
}
