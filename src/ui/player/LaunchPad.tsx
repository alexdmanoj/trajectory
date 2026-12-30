import { useFrame } from '@react-three/fiber';
import { useEffect, useMemo, useRef } from 'react';
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { seeded } from '../../engine/land';
import { rodWay, type PadMount, type PadPlan } from '../../engine/pad';
import { useSceneClock } from './sceneInput';
import { canvasOf, normalsOf, once, tileNoise, type Skin } from './textures';

/**
 * The launch pad, built from parts as the real ones are: three legs with feet, a hub with a hinge and a knob to set the tilt, a steel blast plate
 * black from earlier launches, and a rod or a slotted rail that runs exactly through the lug or along the buttons of the rocket. Everything that
 * leans turns about the point the rocket's tail stands on, so the two always fit.
 */

const { clamp, smoothstep, lerp } = THREE.MathUtils;
type V3 = [number, number, number];

/* ---------- surfaces ---------- */

/** The blast plate, seen from above: brushed steel with soot thrown out from the middle, colours from the heat round it, white ash, scratches and rust at the edge. */
const plateSkin = () => once('blastplate', () => {
  const N = 512, n = tileNoise(N, 91, [[5, 0.6], [15, 0.5], [47, 0.35], [130, 0.3]]), fine = tileNoise(N, 92, [[64, 0.4], [256, 0.8]]), ray = tileNoise(256, 93, [[11, 0.6], [34, 0.6], [90, 0.45]]), r = seeded(94);
  const cuts = Array.from({ length: 420 }, () => ({ x: r(), y: r(), a: r() * 6.28, len: 0.02 + r() * r() * 0.41, deep: 0.25 + 0.75 * r(), bend: (r() - 0.5) * 12 })); // scratches: long and thin, most of them slightly bent
  const cut = new Float32Array(N * N), dull = new Float32Array(N * N);
  for (const c of cuts) { let x = c.x * N, y = c.y * N, a = c.a; const len = c.len * N; for (let s = 0; s < len; s++) { const i = (y & (N - 1)) * N + (x & (N - 1)); cut[i] = Math.max(cut[i]!, c.deep * Math.min(1, s / 6, (len - s) / 6)); x += Math.cos(a); y += Math.sin(a); a += c.bend / N; } }
  const rough = canvasOf(N, (i, x, y) => {
    const u = (x / N) * 2 - 1, v = (y / N) * 2 - 1, d = Math.hypot(u, v), a = Math.floor(((Math.atan2(v, u) / Math.PI + 1) / 2) * 255.9), q = n[i]!, s = ray[a]!, f = fine[i]!, warp = (q - 0.5) * 0.2;
    const soot = clamp(smoothstep(0.42 + 0.62 * s + 0.2 * (q - 0.5) - d, 0, 0.4) * (0.72 + 0.4 * q), 0, 0.97), ash = clamp((q - 0.52) * 3.4, 0, 1) * smoothstep(0.34 - d, 0, 0.26) * 0.55, rust = clamp((q - 0.6) * 6, 0, 1) * smoothstep(d, 0.72, 0.98) * 0.8;
    const l = 0.8 + 0.12 * q + 0.1 * f, heat = d > 0.2 && d < 0.85 ? Math.exp(-(((d - 0.5 - warp) / 0.1) ** 2)) * 0.3 : 0, blue = d > 0.1 && d < 0.75 ? Math.exp(-(((d - 0.38 - warp) / 0.08) ** 2)) * 0.26 : 0;
    dull[i] = Math.max(soot, rust, ash);
    let R = 164 * l, G = 163 * l, B = 160 * l;
    R = lerp(R, 168, heat); G = lerp(G, 130, heat); B = lerp(B, 76, heat); R = lerp(R, 82, blue); G = lerp(G, 88, blue); B = lerp(B, 122, blue);
    R = lerp(R, 122 + 30 * f, rust); G = lerp(G, 68 + 18 * f, rust); B = lerp(B, 36, rust); R = lerp(R, 23 + 14 * f, soot); G = lerp(G, 21 + 13 * f, soot); B = lerp(B, 20 + 12 * f, soot);
    return [lerp(R, 178, ash), lerp(G, 174, ash), lerp(B, 166, ash)];
  }, true, false);
  // twice as fine for the scratches, which are drawn over it as lines
  const c = document.createElement('canvas'); c.width = c.height = N * 2; const g = c.getContext('2d')!; g.imageSmoothingQuality = 'high'; g.drawImage(rough.image as HTMLCanvasElement, 0, 0, N * 2, N * 2); g.lineCap = 'round'; rough.dispose();
  for (const k of cuts) { const L = k.len * N * 2, x = k.x * N * 2, y = k.y * N * 2, m = k.a + (k.bend * k.len) / 2; g.strokeStyle = `rgba(214,212,206,${(0.1 + 0.3 * k.deep).toFixed(3)})`; g.lineWidth = 0.6 + 0.9 * k.deep; g.beginPath(); g.moveTo(x, y); g.quadraticCurveTo(x + Math.cos(k.a) * L * 0.5, y + Math.sin(k.a) * L * 0.5, x + Math.cos(m) * L, y + Math.sin(m) * L); g.stroke(); }
  const map = new THREE.CanvasTexture(c); map.colorSpace = THREE.SRGBColorSpace; map.anisotropy = 8;
  // green: how rough, blue: how much of a metal
  const how = canvasOf(N, (i) => [0, 255 * clamp(0.42 + 0.14 * n[i]! + 0.5 * dull[i]! - 0.1 * cut[i]!, 0, 1), 255 * clamp(0.6 - 0.75 * dull[i]!, 0, 1)], false, false);
  const normal = normalsOf(Float32Array.from({ length: N * N }, (_, i) => 0.35 * fine[i]! + 0.25 * n[i]! - 0.5 * cut[i]!), N, 1.1); normal.wrapS = normal.wrapT = THREE.ClampToEdgeWrapping;
  return { map, how, normal };
});

/** Metal or paint that has been carried to many fields: faint streaks along it, dull patches and nicks. White, for the material to colour. */
const wornSkin = (): Skin => once('worn', () => {
  const N = 256, n = tileNoise(N, 95, [[5, 0.6], [22, 0.4], [80, 0.3]]), f = tileNoise(N, 96, [[128, 1]]), r = seeded(97), nick = new Float32Array(N * N), line = Float32Array.from({ length: N }, () => r());
  for (let k = 0; k < 130; k++) { const cx = r() * N, cy = r() * N, w = 0.6 + r() * 1.8, l = 1 + r() * 5, a = r() * 6.28; for (let y = -7; y <= 7; y++) for (let x = -7; x <= 7; x++) { const p = (x * Math.cos(a) + y * Math.sin(a)) / l, q = (-x * Math.sin(a) + y * Math.cos(a)) / w; if (p * p + q * q < 1) nick[((cy + y + N) & (N - 1)) * N + ((cx + x + N) & (N - 1))] = 1; } }
  const h = Float32Array.from({ length: N * N }, (_, i) => 0.25 * line[i % N]! + 0.2 * f[i]! + 0.55 * (1 - nick[i]!));
  return { map: canvasOf(N, (i, x) => { const v = 255 * clamp(0.8 + 0.12 * n[i]! + 0.07 * line[x]! - 0.28 * nick[i]!, 0, 1); return [v, v, v]; }), rough: canvasOf(N, (i, x) => { const v = 255 * clamp(0.62 + 0.3 * n[i]! + 0.12 * line[x]! + 0.2 * nick[i]!, 0, 1); return [v, v, v]; }, false), normal: normalsOf(h, N, 1.3) };
});

const woodMap = (): THREE.CanvasTexture => once('peg', () => { const N = 128, n = tileNoise(N, 98, [[3, 0.6], [12, 0.4]]), g = tileNoise(N, 99, [[64, 1]]); return canvasOf(N, (i, x, y) => { const k = 0.5 + 0.5 * Math.sin((x / N) * 44 + n[i]! * 9), l = 0.86 + 0.1 * k + 0.08 * g[((y >> 3) * N + x) % (N * N)]!; return [214 * l, 178 * l, 128 * l]; }); });

/** The ground the pad has stood on all season: trodden earth and stubble, black in the middle, dark right under the feet. Its edge fades into the grass. Three feet at `ring` of its half width. */
const groundSkin = () => once('padground', () => {
  const N = 512, S = 512, a = tileNoise(S, 101, [[4, 0.7], [11, 0.5], [33, 0.4], [100, 0.3]]), h = tileNoise(S, 102, [[40, 0.5], [120, 0.7], [256, 0.4]]), t = tileNoise(S, 103, [[9, 0.5], [60, 0.5]]), r = seeded(104);
  for (let k = 0; k < 900; k++) { const cx = r() * S, cy = r() * S, w = 0.8 + r() * r() * 3.2, up = 0.35 + r() * 0.5; for (let y = -4; y <= 4; y++) for (let x = -4; x <= 4; x++) { const d = Math.hypot(x, y) / w; if (d < 1) { const i = ((cy + y + S) & (S - 1)) * S + ((cx + x + S) & (S - 1)); h[i] = Math.max(h[i]!, up + (1 - up) * Math.sqrt(1 - d * d)); t[i] = 1 + r() * 0.1; } } } // stones
  return {
    map: canvasOf(N, (_, x, y) => {
      const u = (x / N) * 2 - 1, v = (y / N) * 2 - 1, d = Math.hypot(u, v), i = ((y * S / N) | 0) * S + ((x * S / N) | 0), q = a[i]!, stone = t[i]! > 1, l = 0.42 + 0.72 * h[i]!;
      const straw = clamp((q - 0.42) * 3, 0, 1) * smoothstep(d, 0.15, 0.6), burnt = smoothstep(0.52 + 0.4 * (q - 0.5) - d, 0, 0.4) * 0.9;
      let R = lerp(104, 150, straw), G = lerp(86, 134, straw), B = lerp(64, 84, straw); if (stone) { const k = 0.72 + 0.35 * q; R = 138 * k; G = 128 * k; B = 113 * k; }
      let feet = 0; for (let k = 0; k < 3; k++) { const w = (k * Math.PI * 2) / 3; feet = Math.max(feet, Math.exp(-(((u - Math.cos(w) * RING) ** 2 + (v - Math.sin(w) * RING) ** 2) / 0.0034))); }
      const dark = (1 - 0.8 * burnt) * (1 - 0.62 * feet) * (1 - 0.35 * Math.exp(-d * d * 14)), edge = smoothstep(0.9 - d + (q - 0.5) * 0.75, 0, 0.42);
      return [R * l * dark, G * l * dark, B * l * dark, 255 * clamp(edge * (0.55 + 0.6 * h[i]!) * (d < 0.985 ? 1 : 0), 0, 1)];
    }, true, false),
    normal: (() => { const m = normalsOf(h, S, 2.4); m.wrapS = m.wrapT = THREE.ClampToEdgeWrapping; return m; })(),
  };
});
/** Where the feet stand on the ground picture, as a share of its half width. */
const RING = 0.46;

/** Degrees on the hinge's quadrant. */
const scaleMap = (): THREE.CanvasTexture => once('degrees', () => {
  const N = 512, c = document.createElement('canvas'); c.width = c.height = N; const g = c.getContext('2d')!;
  g.fillStyle = '#d5d8dc'; g.fillRect(0, 0, N, N); g.translate(N / 2, N / 2); g.strokeStyle = g.fillStyle = '#17191d'; g.lineCap = 'butt'; g.font = '600 34px "IBM Plex Sans", sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle';
  for (let d = -90; d <= 90; d += 5) { g.save(); g.rotate((d * Math.PI) / 180); g.lineWidth = d % 15 ? 3 : 5; g.beginPath(); g.moveTo(0, -N * 0.485); g.lineTo(0, -N * (d % 15 ? 0.44 : 0.415)); g.stroke(); if (d % 30 === 0) g.fillText(String(Math.abs(d)), 0, -N * 0.36); g.restore(); }
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8; return t;
});

/* ---------- building ---------- */

/** Gathers shapes by the material they are made of, so that a pad of a hundred parts is drawn in a handful of calls. */
class Parts {
  private lists = new Map<string, THREE.BufferGeometry[]>();
  add(kind: string, g: THREE.BufferGeometry, at: V3 = [0, 0, 0], turn: V3 = [0, 0, 0]) {
    const q = g.index ? g.toNonIndexed() : g; if (q !== g) g.dispose();
    for (const k of Object.keys(q.attributes)) if (!['position', 'normal', 'uv'].includes(k)) q.deleteAttribute(k);
    q.applyMatrix4(new THREE.Matrix4().compose(new THREE.Vector3(...at), new THREE.Quaternion().setFromEuler(new THREE.Euler(...turn)), new THREE.Vector3(1, 1, 1)));
    const l = this.lists.get(kind) ?? []; l.push(q); this.lists.set(kind, l); return this;
  }
  /** A round or square bar between two points. */
  bar(kind: string, a: THREE.Vector3, b: THREE.Vector3, r: number, square = false) {
    const d = b.clone().sub(a), len = d.length(), g = square ? tube4(r, len) : new THREE.CylinderGeometry(r, r, len, 18, 1);
    const uv = g.getAttribute('uv') as THREE.BufferAttribute; for (let i = 0; i < uv.count; i++) uv.setY(i, uv.getY(i) * Math.max(len / (r * 9), 1));
    const y = d.normalize(), x = new THREE.Vector3(-y.z, 0, y.x); if (x.lengthSq() < 1e-6) x.set(1, 0, 0); x.normalize(); // a square one keeps two sides upright
    g.applyMatrix4(new THREE.Matrix4().makeBasis(x, y, new THREE.Vector3().crossVectors(x, y)));
    return this.add(kind, g, a.clone().add(b).multiplyScalar(0.5).toArray() as V3);
  }
  done() { return [...this.lists].map(([kind, l]) => { const geo = mergeGeometries(l)!; for (const g of l) g.dispose(); return { kind, geo }; }); }
}

/** A square tube with rounded corners, standing on its middle. */
function tube4(half: number, len: number) {
  const s = new THREE.Shape(), r = half * 0.22, h = half;
  s.moveTo(-h + r, -h).lineTo(h - r, -h); s.quadraticCurveTo(h, -h, h, -h + r).lineTo(h, h - r); s.quadraticCurveTo(h, h, h - r, h).lineTo(-h + r, h); s.quadraticCurveTo(-h, h, -h, h - r).lineTo(-h, -h + r); s.quadraticCurveTo(-h, -h, -h + r, -h);
  const g = new THREE.ExtrudeGeometry(s, { depth: len, bevelEnabled: false, curveSegments: 3 }), uv = g.getAttribute('uv') as THREE.BufferAttribute, p = g.getAttribute('position') as THREE.BufferAttribute;
  for (let i = 0; i < uv.count; i++) uv.setXY(i, (p.getX(i) + p.getY(i)) / (4 * h) + 0.5, p.getZ(i) / len);
  g.translate(0, 0, -len / 2); g.rotateX(-Math.PI / 2); return g;
}
const lathe = (pts: Array<[number, number]>, seg = 32) => new THREE.LatheGeometry(pts.map(([r, y]) => new THREE.Vector2(Math.max(r, 1e-6), y)), seg);
/** A hexagon-headed bolt or nut, its head standing up from y = 0. */
const hexHead = (r: number) => { const g = lathe([[r, 0], [r, r * 0.95], [r * 0.86, r * 1.12], [0, r * 1.12]], 6); return g.toNonIndexed(); };
/** A round-headed bolt. */
const domeHead = (r: number) => lathe([[r, 0], [r * 0.92, r * 0.28], [r * 0.62, r * 0.52], [0, r * 0.6]], 18);
/** A knob with five lobes to grip, y = 0 at its back. */
function knob(r: number, thick: number) {
  const s = new THREE.Shape(), n = 60; for (let i = 0; i <= n; i++) { const a = (i / n) * Math.PI * 2, q = r * (0.86 + 0.14 * Math.cos(a * 5)); if (i) s.lineTo(Math.cos(a) * q, Math.sin(a) * q); else s.moveTo(q, 0); }
  const g = new THREE.ExtrudeGeometry(s, { depth: thick * 0.7, bevelEnabled: true, bevelSize: thick * 0.15, bevelThickness: thick * 0.15, bevelSegments: 3 }); g.translate(0, 0, thick * 0.15); g.rotateX(-Math.PI / 2); return g;
}
/** A flat strap or cheek, `long` between its ends' middles, rounded at both ends, lying in x and y, `t` thick about z = 0. */
function cheek(long: number, r: number, t: number, foot = false) {
  const s = new THREE.Shape(); if (foot) { s.moveTo(-r, 0).lineTo(r, 0).lineTo(r, long); } else { s.moveTo(0, -r); s.absarc(0, 0, r, Math.PI, 0, false); s.lineTo(r, long); }
  s.absarc(0, long, r, 0, Math.PI, false); s.closePath();
  const b = t * 0.12, g = new THREE.ExtrudeGeometry(s, { depth: t - 2 * b, bevelEnabled: true, bevelSize: b, bevelThickness: b, bevelSegments: 2, curveSegments: 12 }); g.translate(0, 0, -t / 2 + b); return g;
}
/** A slotted aluminium rail (the "1010" kind and its bigger brother), standing on y = 0, with its middle on the axis. */
function railShape(half: number, len: number) {
  const k = half / 0.0127, q: Array<[number, number]> = [[12.7, 12.1], [12.7, 3.3], [10.5, 3.3], [10.5, 7.3], [8.6, 7.3], [4.6, 3.3], [4.6, 0]]; // one eighth, in millimetres from the middle
  const pts: Array<[number, number]> = [];
  for (let s = 0; s < 4; s++) { const c = Math.round(Math.cos((s * Math.PI) / 2)), n = Math.round(Math.sin((s * Math.PI) / 2)), one: Array<[number, number]> = [...q.map(([x, y]) => [x, -y] as [number, number]), ...q.slice(0, -1).reverse()]; for (const [x, y] of one) pts.push([(x * c - y * n) * k * 0.001, (x * n + y * c) * k * 0.001]); }
  const sh = new THREE.Shape(pts.map(([x, y]) => new THREE.Vector2(x, y))), hole = new THREE.Path(); hole.absarc(0, 0, 2.6 * k * 0.001, 0, Math.PI * 2, true); sh.holes.push(hole);
  const g = new THREE.ExtrudeGeometry(sh, { depth: len, bevelEnabled: false, curveSegments: 6 }), uv = g.getAttribute('uv') as THREE.BufferAttribute, p = g.getAttribute('position') as THREE.BufferAttribute;
  for (let i = 0; i < uv.count; i++) uv.setXY(i, (p.getX(i) + p.getY(i)) / (4 * half) + 0.5, p.getZ(i) / (half * 16));
  g.rotateX(-Math.PI / 2); return g;
}
/** Lays the plate's picture on a shape from above. */
function fromAbove(g: THREE.BufferGeometry, half: number) { const p = g.getAttribute('position') as THREE.BufferAttribute, uv = new Float32Array(p.count * 2); for (let i = 0; i < p.count; i++) { uv[i * 2] = p.getX(i) / (2 * half) + 0.5; uv[i * 2 + 1] = 0.5 - p.getZ(i) / (2 * half); } g.setAttribute('uv', new THREE.BufferAttribute(uv, 2)); return g; }
const wire = (pts: THREE.Vector3[], r: number, seg = 10, sides = 7) => new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts, false, 'centripetal'), pts.length * seg, r, sides);

/* ---------- the pad ---------- */

function useMaterials() {
  const mats = useMemo(() => {
    const p = plateSkin(), w = wornSkin(), g = groundSkin(), worn = (o: THREE.MeshStandardMaterialParameters, bump = 0.5) => { const m = new THREE.MeshStandardMaterial({ map: w.map, roughnessMap: w.rough, normalMap: w.normal, ...o }); m.normalScale.setScalar(bump); return m; };
    return {
      plate: new THREE.MeshStandardMaterial({ map: p.map, roughnessMap: p.how, metalnessMap: p.how, normalMap: p.normal, roughness: 1, metalness: 1, side: THREE.DoubleSide }),
      alu: worn({ color: '#d3d7dc', metalness: 0.92, roughness: 0.5 }, 0.35), paint: worn({ color: '#4a4e55', metalness: 0.3, roughness: 0.6 }, 0.5), zinc: worn({ color: '#b7b6a8', metalness: 0.95, roughness: 0.42 }, 0.25),
      rubber: new THREE.MeshStandardMaterial({ color: '#17181a', roughness: 0.92 }), plastic: new THREE.MeshPhysicalMaterial({ color: '#16171a', roughness: 0.42, clearcoat: 0.3, clearcoatRoughness: 0.4 }),
      rod: new THREE.MeshStandardMaterial({ color: '#dfe2e6', metalness: 1, roughness: 0.2, vertexColors: true }), scale: new THREE.MeshStandardMaterial({ map: scaleMap(), metalness: 0.5, roughness: 0.45 }),
      wood: new THREE.MeshStandardMaterial({ map: woodMap(), roughness: 0.82 }), red: new THREE.MeshStandardMaterial({ color: '#b3201b', roughness: 0.5 }), box: worn({ color: '#e2a417', metalness: 0, roughness: 0.75 }, 0.3), cable: new THREE.MeshStandardMaterial({ color: '#2b2b2e', roughness: 0.6 }), lead: new THREE.MeshStandardMaterial({ color: '#c8773a', metalness: 0.7, roughness: 0.4 }),
      ribbon: new THREE.MeshStandardMaterial({ color: '#ff5a12', roughness: 0.6, side: THREE.DoubleSide }), stone: new THREE.MeshStandardMaterial({ roughness: 0.95 }),
      ground: new THREE.MeshStandardMaterial({ map: g.map, normalMap: g.normal, roughness: 1, transparent: true, depthWrite: false }),
    } as Record<string, THREE.Material>;
  }, []);
  useEffect(() => () => { for (const m of Object.values(mats)) m.dispose(); }, [mats]);
  return mats;
}

function Built({ parts, mats }: { parts: Array<{ kind: string; geo: THREE.BufferGeometry }>; mats: Record<string, THREE.Material> }) {
  useEffect(() => () => { for (const p of parts) p.geo.dispose(); }, [parts]);
  return <>{parts.map((p) => <mesh key={p.kind} geometry={p.geo} material={mats[p.kind]} castShadow receiveShadow />)}</>;
}

export function LaunchPad({ plan, mount, tiltRad, aimRad, drop, wind }: { plan: PadPlan; mount: PadMount; tiltRad: number; aimRad: number; /** how far the motor stands out below the rocket's tail */ drop: number; wind: { x: number; z: number } }) {
  const mats = useMaterials(), clock = useSceneClock(), { kind, lift, gap, hinge, plate, foot, guide } = plan, rail = kind === 'rail';
  // the rod leans the way the simulated rocket starts: turned about the same axes, so the two stand side by side
  const lean = -Math.asin(Math.sin(tiltRad) * Math.sin(aimRad)), pitch = Math.atan2(Math.sin(tiltRad) * Math.cos(aimRad), Math.cos(tiltRad));
  const where = useMemo(() => {
    const way = new THREE.Vector3(...rodWay(tiltRad, aimRad)), turn = new THREE.Quaternion().setFromEuler(new THREE.Euler(lean, 0, pitch, 'ZYX')), off = new THREE.Vector3(Math.cos(guide.angle) * guide.off, 0, -Math.sin(guide.angle) * guide.off), side = off.clone().applyQuaternion(turn);
    // the stand is turned so that its hinge folds the way the rod leans
    return { turn, off, side, yaw: Math.atan2(Math.sin(aimRad), -Math.cos(aimRad)), hub: new THREE.Vector3(0, lift, 0).add(side).addScaledVector(way, -gap - hinge) };
  }, [tiltRad, aimRad, lean, pitch, guide, lift, gap, hinge]);
  const s = rail ? 1.55 : clamp(plate / 0.125, 0.95, 1.5); // how sturdy the fittings are

  /* what leans with the rocket: the plate, the rod or rail, and what holds the rocket off the plate */
  const head = useMemo(() => {
    const p = new Parts(), { off } = where;
    if (rail) {
      const c = plate * 0.16, sh = new THREE.Shape(); sh.moveTo(-plate + c, -plate).lineTo(plate - c, -plate).lineTo(plate, -plate + c).lineTo(plate, plate - c).lineTo(plate - c, plate).lineTo(-plate + c, plate).lineTo(-plate, plate - c).lineTo(-plate, -plate + c).closePath();
      const flat = new THREE.ExtrudeGeometry(sh, { depth: 0.002, bevelEnabled: true, bevelSize: 0.0006, bevelThickness: 0.0006, bevelSegments: 2 }); flat.rotateX(-Math.PI / 2); flat.translate(0, -gap - 0.0026, 0); p.add('plate', fromAbove(flat, plate));
      // two edges are bent up to stiffen it
      for (const q of [-1, 1]) { const lip = new THREE.BoxGeometry(0.0026, 0.022, (plate - c) * 2); lip.translate(q * (plate + 0.0008), -gap + 0.0088, 0); const g = lip.toNonIndexed(); lip.dispose(); const at = g.getAttribute('position') as THREE.BufferAttribute, uv = g.getAttribute('uv') as THREE.BufferAttribute; for (let i = 0; i < at.count; i++) uv.setXY(i, 0.5 + q * (0.49 - (at.getY(i) + gap) / (2 * plate)), 0.5 - at.getZ(i) / (2.04 * plate)); p.add('plate', g); }
      for (const x of [-1, 1]) for (const z of [-1, 1]) p.add('zinc', domeHead(0.0075), [x * plate * 0.55, -gap, z * plate * 0.55]);
      p.add('alu', railShape(guide.half, guide.up + gap + hinge * 0.75), [off.x, -gap - hinge * 0.75, off.z], [0, guide.angle, 0]);
      // a stop screwed into the slot under the lowest button, and the end cap
      const up = mount.kind === 'rail' ? mount.up - mount.outer / 2 : 0.004, near = guide.off - guide.half, A = guide.angle, stop = new THREE.BoxGeometry(0.006, 0.014, 0.0145 * (guide.half / 0.0127)); p.add('zinc', stop, [Math.cos(A) * (near + 0.0005), up - 0.0075, -Math.sin(A) * (near + 0.0005)], [0, A, 0]);
      const screw = hexHead(0.0036); screw.rotateZ(Math.PI / 2); p.add('zinc', screw, [Math.cos(A) * (near - 0.0024), up - 0.0075, -Math.sin(A) * (near - 0.0024)], [0, A, 0]);
      p.add('plastic', new THREE.BoxGeometry(guide.half * 2.02, 0.004, guide.half * 2.02), [off.x, guide.up + 0.002, off.z], [0, guide.angle, 0]);
    } else {
      // a turned plate with its edge rolled over, the rod through the hole in its middle
      const R = plate, e = 0.0042 * s, disc = lathe([[guide.half * 1.5, -0.0014], [R - e * 1.4, -0.0014], [R - e * 0.9, -0.002], [R - e * 0.35, -e * 0.9], [R - e * 0.5, -e * 1.9], [R - e * 0.1, -e * 2], [R + e * 0.2, -e], [R - e * 0.35, -e * 0.12], [R - e * 1.2, 0.0002], [R * 0.9, 0], [guide.half * 1.5, 0]], 72);
      const g = disc.toNonIndexed(); disc.dispose(); p.add('plate', fromAbove(g, R), [off.x, -gap, off.z]);
      for (let i = 0; i < 3; i++) { const a = (i * Math.PI * 2) / 3 + 0.4; p.add('zinc', domeHead(0.0042 * s), [off.x + Math.cos(a) * R * 0.34, -gap, off.z + Math.sin(a) * R * 0.34]); }
      // the chuck that grips the rod
      const c = guide.half + 0.0022 * s; p.add('zinc', lathe([[c * 1.9, 0], [c * 1.9, 0.0035 * s], [c * 1.55, 0.005 * s], [c * 1.25, 0.011 * s], [guide.half, 0.012 * s]], 28), [off.x, -gap, off.z]);
      const screw = domeHead(0.0022 * s); screw.rotateX(Math.PI / 2); p.add('zinc', screw, [off.x, -gap + 0.0072 * s, off.z + c * 1.25]);
    }
    return p.done();
  }, [where, rail, plate, gap, hinge, guide, mount, s]);

  /** The rod, black near the plate and bright above. Drawn a little thicker from far away, so that it does not break up into dots. */
  const rod = useMemo(() => {
    if (rail) return null;
    const len = guide.up + gap + hinge * 0.4, g = new THREE.CylinderGeometry(1, 1, len, 14, 24), p = g.getAttribute('position') as THREE.BufferAttribute, c = new Float32Array(p.count * 3), r = seeded(7);
    for (let i = 0; i < p.count; i++) { const y = p.getY(i) + len / 2 - hinge * 0.4, k = 1 - 0.86 * Math.exp(-Math.max(y, 0) / (0.1 + 0.05 * r())); c[i * 3] = k; c[i * 3 + 1] = k * 0.985; c[i * 3 + 2] = k * 0.96; }
    g.setAttribute('color', new THREE.BufferAttribute(c, 3)); g.translate(0, len / 2 - gap - hinge * 0.4, 0); return g;
  }, [rail, guide, gap, hinge]);
  useEffect(() => () => rod?.dispose(), [rod]);

  /** A clothes peg on the rod: the launch lug rests on it, which keeps the rocket clear of the plate. */
  const peg = useMemo(() => {
    if (rail) return null;
    const p = new Parts(), L = 0.072, half = new THREE.Shape([[0, 0.0006], [0.006, 0.0002], [0.03, 0.0012], [L, 0.0085], [L, 0.0118], [0.034, 0.0072], [0.014, 0.0066], [0, 0.0036]].map(([x, y]) => new THREE.Vector2(x, y)));
    for (const q of [1, -1]) { const g = new THREE.ExtrudeGeometry(half, { depth: 0.0078, bevelEnabled: true, bevelSize: 0.0005, bevelThickness: 0.0005, bevelSegments: 1 }); g.translate(-0.008, 0, -0.0039); const uv = g.getAttribute('uv') as THREE.BufferAttribute; for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getY(i) * 40, uv.getX(i) * 9); g.rotateX(q > 0 ? 0 : Math.PI); p.add('wood', g); }
    for (let i = 0; i < 4; i++) p.add('zinc', new THREE.TorusGeometry(0.0042, 0.00065, 7, 18), [0.024, 0, -0.0026 + i * 0.0017]);
    for (const q of [1, -1]) p.bar('zinc', new THREE.Vector3(0.024, q * 0.0042, 0.0052), new THREE.Vector3(0.011, q * 0.0062, 0.0052), 0.00065);
    return p.done();
  }, [rail]);
  const pegAt = mount.kind === 'lug' ? mount.up - 0.006 : -0.006;

  /* what folds at the hinge, and the stand under it */
  const tongue = useMemo(() => {
    const p = new Parts(), w = 0.011 * s;
    p.add('paint', lathe([[0.026 * s, 0], [0.026 * s, -0.004 * s], [0.014 * s, -0.007 * s], [0.012 * s, -hinge * 0.5]].reverse() as Array<[number, number]>, 28)); const t = cheek(hinge * 0.72, 0.012 * s, w, false); p.add('paint', t, [0, -hinge, 0]);
    if (rail) p.add('paint', tube4(guide.half * 1.35, hinge * 0.5), [0, -hinge * 0.3, 0]);
    return p.done();
  }, [s, hinge, rail, guide]);
  const stand = useMemo(() => {
    const p = new Parts(), hy = where.hub.y, w = 0.0125 * s, base = Math.min(hy * 0.42, 0.034 * s), r = rail ? 0.0125 : 0.0068 * s, V = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);
    // two cheeks hold the tongue between them; the bolt through all three carries the knob
    for (const q of [1, -1]) p.add('paint', cheek(base, 0.0125 * s, 0.0045 * s, true), [0, -base, q * (w * 0.5 + 0.0025 * s)]);
    const pin = new THREE.CylinderGeometry(0.0034 * s, 0.0034 * s, w + 0.034 * s, 14); pin.rotateX(Math.PI / 2); p.add('zinc', pin, [0, 0, 0.005 * s]);
    const hex = hexHead(0.0066 * s); hex.rotateX(-Math.PI / 2); p.add('zinc', hex, [0, 0, -w * 0.5 - 0.0048 * s]); const k = knob(0.0155 * s, 0.012 * s); k.rotateX(Math.PI / 2); p.add('plastic', k, [0, 0, w * 0.5 + 0.0085 * s]);
    // the hub, with a socket for every leg
    const hr = 0.024 * s; p.add('paint', lathe([[0, -base - 0.026 * s], [hr * 0.7, -base - 0.026 * s], [hr * 0.92, -base - 0.022 * s], [hr, -base - 0.016 * s], [hr, -base - 0.004 * s], [hr * 0.92, -base], [0, -base]], 36));
    for (let i = 0; i < 3; i++) {
      const a = (i * Math.PI * 2) / 3, c = Math.cos(a), d = Math.sin(a), at = (x: number, y: number, z = 0) => V(c * x - d * z, y, d * x + c * z), top = at(hr * 0.75, -base - 0.012 * s), low = at(foot, -hy + (rail ? 0.05 : r + 0.011)), way = low.clone().sub(top).normalize();
      p.bar(rail ? 'paint' : 'alu', top, low, r, rail);
      const s0 = top.clone().addScaledVector(way, hr * 0.15), s1 = top.clone().addScaledVector(way, hr * 1.5); p.bar('paint', s0, s1, r * 1.42, rail); // the socket and its screw
      const screw = hexHead(0.0036 * s), mid = s0.clone().lerp(s1, 0.62), out = V(-d, 0, c); screw.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(V(0, 1, 0), out)); p.add('zinc', screw, mid.addScaledVector(out, r * 1.4).toArray() as V3);
      // a brace from the middle of the leg to a ring round the middle
      if (hy > 0.12) { const b0 = top.clone().lerp(low, 0.52), b1 = at(hr * 0.5, -base - 0.022 * s - (hy - base) * 0.42); p.bar('zinc', b0, b1, r * 0.34); const ear = new THREE.SphereGeometry(r * 0.62, 12, 8); p.add('zinc', ear, b0.toArray() as V3); }
      if (rail) { // a screw foot: thread, lock nut and a plate that finds its own angle
        p.bar('zinc', at(foot, -hy + 0.008), at(foot, -hy + 0.075), 0.006); p.add('zinc', hexHead(0.0125), at(foot, -hy + 0.03).toArray() as V3); p.add('zinc', lathe([[0.034, 0.0006], [0.034, 0.004], [0.016, 0.007], [0.009, 0.016], [0, 0.016]], 28), at(foot, -hy).toArray() as V3); p.add('paint', tube4(0.0135, 0.03), at(foot, -hy + 0.052).toArray() as V3);
      } else { const f = r * 1.55; p.bar('rubber', low.clone().addScaledVector(way, -0.022 * s), low.clone().addScaledVector(way, 0.004), r * 1.3); p.add('rubber', lathe([[f * 1.35, 0.0006], [f * 1.4, 0.004], [f * 1.05, 0.0085], [f * 0.6, 0.016], [0, 0.017]], 24), at(foot + 0.002, -hy).toArray() as V3); }
    }
    if (hy > 0.12) { const y = -base - 0.022 * s - (hy - base) * 0.42; p.add('zinc', lathe([[hr * 0.42, y - 0.006 * s], [hr * 0.62, y - 0.006 * s], [hr * 0.62, y + 0.006 * s], [hr * 0.42, y + 0.006 * s]], 24)); p.bar('zinc', V(0, y, 0), V(0, -base - 0.02 * s, 0), 0.0045 * s); }
    // the quadrant with the degrees, on the side of the knob
    const q = new THREE.CircleGeometry(0.03 * s, 40, 0, Math.PI); p.add('scale', q, [0, 0, w * 0.5 + 0.0052 * s]);
    if (rail) { // a screw jack between a leg and the rail sets the lean
      p.bar('zinc', V(-hr * 1.6, -base - 0.02, 0), V(-hr * 0.6, hinge * 0.2, 0), 0.0045); p.add('zinc', hexHead(0.009), [-hr * 1.25, -base * 0.6, 0]);
    }
    return p.done();
  }, [where, s, foot, rail, hinge]);

  /* the wires: into the nozzle until it lights, on the plate after that */
  const wires = useMemo(() => {
    const world = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z).applyQuaternion(where.turn).add(new THREE.Vector3(0, lift, 0)), A = guide.angle + Math.PI * 0.8, R = plate * 0.55, ca = Math.cos(A), sa = -Math.sin(A), cx = rail ? 0 : where.off.x, cz = rail ? 0 : where.off.z;
    const clip = (p: Parts, at: THREE.Vector3, way: THREE.Vector3, boot: string) => { // a crocodile clip: two jaws, a pivot and a rubber boot
      const y = way.clone().normalize(), g1 = new THREE.CylinderGeometry(0.0011, 0.0024, 0.02, 6), g2 = new THREE.CylinderGeometry(0.0028, 0.0022, 0.018, 10), q = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), y);
      g1.translate(0, -0.01, 0); g2.translate(0, -0.028, 0); for (const [g, k] of [[g1, 'zinc'], [g2, boot]] as const) { g.applyQuaternion(q); p.add(k, g, at.toArray() as V3); } return at.clone().addScaledVector(y, -0.036);
    };
    const before = new Parts(), after = new Parts(), ends: THREE.Vector3[][] = [[], []], low = -gap + 0.004;
    [1, -1].forEach((q, i) => {
      const kind = i ? 'plastic' : 'red', nx = 0.0008 * q, tx = (d: number, w: number) => [ca * d - sa * w, sa * d + ca * w] as const, [hx, hz] = tx(0.024, 0.011 * q), [mx, mz] = tx(0.012, 0.004 * q);
      before.add('lead', wire([world(nx, -drop + 0.004, 0), world(nx, -drop - 0.006, 0), world(mx, -drop - 0.012, mz), world(hx, Math.max(-drop - 0.01, low), hz)], 0.0004, 8, 5));
      const [ex, ez] = tx(0.05, 0.022 * q); ends[0]!.push(clip(before, world(hx, Math.max(-drop - 0.01, low), hz), world(hx, Math.max(-drop - 0.01, low) + 0.012, hz).sub(world(ex, low, ez)), kind));
      const [fx, fz] = tx(R * 0.7, 0.03 * q), [gx, gz] = tx(R * 0.7 + 0.03, 0.045 * q); ends[1]!.push(clip(after, world(cx + fx, low - 0.001, cz + fz), world(cx + fx, low, cz + fz).sub(world(cx + gx, low, cz + gz)), kind));
    });
    // from the clips over the edge of the plate, down, and through the grass to the launch controller
    const g = (x: number, z: number) => new THREE.Vector3(x, 0.006, z), [rx, rz] = [cx + ca * plate * 0.97, cz + sa * plate * 0.97], rim = world(rx, -gap + 0.004, rz), over = world(cx + ca * plate * 1.1, -gap - 0.03, cz + sa * plate * 1.1), far = new THREE.Vector3(BOX[0], 0, BOX[1]), out = over.clone().setY(0).normalize(), r = seeded(12);
    for (const [parts, list] of [[before, ends[0]!], [after, ends[1]!]] as const) for (const e of list) parts.add('cable', wire([e, e.clone().lerp(rim, 0.5).setY(Math.max(e.y, rim.y) - 0.002), rim], 0.00105, 8, 6));
    const a0 = out.clone().multiplyScalar(over.clone().setY(0).length() + 0.09), run = [rim, over, a0.clone().multiplyScalar(0.9).setY(0.03), g(a0.x, a0.z)], steps = 9;
    for (let i = 1; i < steps; i++) { const k = i / steps, w = Math.sin(k * Math.PI) * 0.26; run.push(g(lerp(a0.x, far.x, k) + (r() - 0.5) * w, lerp(a0.z, far.z, k) + (r() - 0.5) * w)); }
    run.push(g(far.x, far.z), new THREE.Vector3(far.x, 0.03, far.z)); const both = new Parts(); both.add('cable', wire(run, 0.0021, 9, 7));
    // the controller: a yellow box with a key, a lamp and the button, lying in the grass
    const box = (b: THREE.BufferGeometry, k: string, y: number, x = 0, z = 0) => both.add(k, b, [far.x + 0.02 + x, y, far.z + z]);
    box(new THREE.BoxGeometry(0.17, 0.05, 0.1), 'box', 0.027); box(new THREE.BoxGeometry(0.158, 0.003, 0.088), 'paint', 0.0535); box(new THREE.CylinderGeometry(0.012, 0.013, 0.012, 24), 'red', 0.06, 0.045); box(new THREE.CylinderGeometry(0.007, 0.007, 0.006, 18), 'zinc', 0.057, -0.045); box(new THREE.BoxGeometry(0.0025, 0.022, 0.012), 'zinc', 0.068, -0.045); box(new THREE.SphereGeometry(0.005, 14, 10), 'red', 0.056, 0, 0.012);
    return { before: before.done(), after: after.done(), both: both.done() };
  }, [where, lift, gap, plate, drop, guide, rail]);

  /** A stake with a strip of tape, to see the wind by. */
  const stake = useMemo(() => new Parts().bar('wood', new THREE.Vector3(0, 0, 0), new THREE.Vector3(0, 0.62, 0), 0.0045).done(), []);
  const tape = useMemo(() => new THREE.PlaneGeometry(0.34, 0.024, 22, 1), []);
  useEffect(() => () => tape.dispose(), [tape]);
  const stones = useMemo(() => { const g = new THREE.IcosahedronGeometry(1, 1), p = g.getAttribute('position') as THREE.BufferAttribute, r = seeded(31), seen = new Map<string, number>(); for (let i = 0; i < p.count; i++) { const k = [p.getX(i), p.getY(i), p.getZ(i)].map((v) => v.toFixed(3)).join(); if (!seen.has(k)) seen.set(k, 0.72 + 0.5 * r()); const m = seen.get(k)!; p.setXYZ(i, p.getX(i) * m, p.getY(i) * m * 0.62, p.getZ(i) * m); } g.computeVertexNormals(); return g; }, []);
  useEffect(() => () => stones.dispose(), [stones]);
  const patch = foot / RING, scatter = useRef<THREE.InstancedMesh>(null), COUNT = 60;
  useEffect(() => { const m = scatter.current; if (!m) return; const r = seeded(33), o = new THREE.Object3D(), tint = new THREE.Color(); for (let i = 0; i < COUNT; i++) { const a = r() * 6.283, d = patch * (0.12 + 0.8 * Math.sqrt(r())), k = 0.0028 + 0.0085 * r() ** 3; o.position.set(Math.cos(a) * d, k * 0.25, Math.sin(a) * d); o.rotation.set(r(), r() * 6, r()); o.scale.setScalar(k); o.updateMatrix(); m.setMatrixAt(i, o.matrix); const l = 0.07 + 0.13 * r(), w = 0.86 + 0.14 * r(); m.setColorAt(i, tint.setRGB(l, l * (0.9 + 0.08 * w), l * 0.8 * w)); } m.instanceMatrix.needsUpdate = true; if (m.instanceColor) m.instanceColor.needsUpdate = true; }, [patch]);

  const rodRef = useRef<THREE.Mesh>(null), live = useRef<THREE.Group>(null), spent = useRef<THREE.Group>(null), flag = useRef<THREE.Mesh>(null), tmp = useMemo(() => new THREE.Vector3(), []);
  useFrame(({ camera, size, clock: real }) => {
    if (rodRef.current) { const cam = camera as THREE.PerspectiveCamera, d = cam.position.distanceTo(tmp.set(0, lift + guide.up * 0.4, 0)), half = Math.max(guide.half, (Math.tan((cam.fov * Math.PI) / 360) * d) / Math.max(size.height, 200) * 1.5); rodRef.current.scale.set(half, 1, half); }
    const lit = clock.t > 0.02; if (live.current) live.current.visible = !lit; if (spent.current) spent.current.visible = lit;
    if (flag.current) { // it points down the wind, hangs in a calm, and flutters more the harder it blows
      const v = Math.hypot(wind.x, wind.z), t = real.elapsedTime, up = clamp(v / 6, 0.06, 1), p = tape.getAttribute('position') as THREE.BufferAttribute, hang = (1 - up) * 1.35;
      flag.current.rotation.y = -Math.atan2(wind.z, wind.x || 1e-6);
      let x = 0, y = 0, z = 0; const step = 0.34 / 22;
      for (let k = 0; k < 23; k++) {
        const u = k / 22, th = hang * (1.18 - 0.42 * u) + Math.sin(u * 7 - t * (3 + v * 1.3)) * 0.34 * u * Math.min(0.35 + v * 0.14, 1), sw = Math.cos(u * 8.5 - t * (3.6 + v * 1.5) + 1) * 0.75 * Math.min(0.3 + u, 1) * Math.min(0.35 + v * 0.14, 1);
        if (k) { x += Math.cos(th) * Math.cos(sw) * step; y -= Math.sin(th) * step; z += Math.cos(th * 0.5) * Math.sin(sw) * step; }
        const tw = 0.5 * Math.sin(u * 5 - t * 2.3) * u, w = 0.012; for (const q of [1, -1]) p.setXYZ(q > 0 ? k : 23 + k, x + q * w * Math.sin(th) * Math.cos(tw), y + q * w * Math.cos(th) * Math.cos(tw), z + q * w * Math.sin(tw));
      }
      p.needsUpdate = true; tape.computeVertexNormals();
    }
  });
  const hub = where.hub;
  return (
    <group>
      <mesh position={[hub.x, 0.006, hub.z]} rotation={[-Math.PI / 2, 0, where.yaw]} renderOrder={0.4} material={mats.ground}><planeGeometry args={[patch * 2, patch * 2]} /></mesh>
      <instancedMesh ref={scatter} args={[stones, mats.stone, COUNT]} castShadow receiveShadow />
      <group position={hub} rotation={[0, where.yaw, 0]}><Built parts={stand} mats={mats} /></group>
      <group position={hub} rotation={[0, where.yaw, 0]}><group rotation={[0, 0, -tiltRad]}><group position={[0, hinge, 0]}><Built parts={tongue} mats={mats} /></group></group></group>
      <group position={[0, lift, 0]} rotation={[lean, 0, pitch, 'ZYX']}>
        <Built parts={head} mats={mats} />
        {rod && <mesh ref={rodRef} geometry={rod} material={mats.rod} position={[where.off.x, 0, where.off.z]} castShadow receiveShadow />}
        {peg && <group position={[where.off.x, pegAt, where.off.z]} rotation={[0, guide.angle, 0]}><Built parts={peg} mats={mats} /></group>}
      </group>
      <Built parts={wires.both} mats={mats} />
      <group ref={live}><Built parts={wires.before} mats={mats} /></group>
      <group ref={spent} visible={false}><Built parts={wires.after} mats={mats} /></group>
      <group position={[-1.15, 0, -1.35]}><Built parts={stake} mats={mats} /><mesh ref={flag} geometry={tape} material={mats.ribbon} position={[0, 0.6, 0]} castShadow /></group>
    </group>
  );
}
/** Where the launch controller lies, across from where people mostly look from. */
const BOX: [number, number] = [-3.1, 2.4];
