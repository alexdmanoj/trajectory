import { useThree } from '@react-three/fiber';
import { useEffect, useMemo, useRef, useState } from 'react';
import * as THREE from 'three';
import { EARTH } from '../../../engine/air';
import { offsetToLatLon, placeTile, tileAt, tilesFor, type LatLon, type PlacedTile } from '../../../engine/geo';
import { signedArea, terrarium, type Pt } from '../../../engine/land';
import { mendHeights } from '../../../engine/spikes';
import { picture, pixelsOf } from '../../../store/terrain';
import { groundGrain, type Building, type Relief } from '../Land';
import { inTurn, startJob } from '../loading';
import { grassSkin, waveNormal } from '../textures';
import { litMaterial, NOTHING, SKY_AT } from './light';
import { useCaster } from './shadows';

/** Water of one flight's ground: white on black, and the piece of land the picture covers (west, south, 1 / width, 1 / height). */
const wet = { waterMap: { value: NOTHING as THREE.Texture }, waterBox: { value: new THREE.Vector4(0, 0, 1, 1) } };
let waves: THREE.Texture | null = null;
export const waveMap = () => (waves ??= waveNormal());

/** Water seen as it is: dark from above, a mirror of the sky from the side, with the sun glittering in its waves. */
export const WATER = /* glsl */ `uniform sampler2D waves; ${SKY_AT}
  vec3 waterLight(vec3 p, vec3 toEye, vec3 deep, float sunny, float away) {
    vec2 q = p.xz; float a1 = 1.0 - smoothstep(400.0, 5000.0, away), a2 = 1.0 - smoothstep(40.0, 700.0, away), a3 = 1.0 - smoothstep(8.0, 120.0, away), blow = 0.35 + 0.1 * min(length(windy.xz), 9.0);
    vec2 s = (texture2D(waves, q / 61.0 + time * vec2(0.011, 0.006)).xy - 0.5) * 0.5 * a1 + (texture2D(waves, q.yx / 17.0 - time * vec2(0.021, 0.013)).xy - 0.5) * 0.7 * a2 + (texture2D(waves, q / 4.1 + time * vec2(0.05, -0.037)).xy - 0.5) * 0.8 * a3;
    vec3 n = normalize(vec3(s.x * blow, 1.0, s.y * blow)); float up = max(dot(n, toEye), 0.0), f = 0.02 + 0.98 * pow(1.0 - up, 5.0); vec3 r = reflect(-toEye, n); r.y = abs(r.y) + 0.02;
    vec3 h = normalize(toEye + sunDir); float rough = mix(0.012, 0.05, smoothstep(60.0, 5000.0, away)), nh = max(dot(n, h), 0.0), k = nh * nh * (rough - 1.0) + 1.0, d = rough / (3.14159 * k * k);
    return deep * 0.3183 * (sunCol * sunny * max(sunDir.y, 0.0) + skyUp) * (1.0 - f) + skyAt(normalize(r)) * f + sunCol * sunny * min(d, 60.0) * (0.02 + 0.98 * pow(1.0 - max(dot(h, toEye), 0.0), 5.0)) * 0.25 / max(up, 0.08) * smoothstep(0.0, 0.05, sunDir.y);
  }`;

/** The photograph as ground in the sun: lit by its slopes, with grass where it is green and close by, and water that mirrors the sky. */
export function groundMaterial(map: THREE.Texture, o: { clip?: { u: number; v: number; size: number }; /** far land: no detail, and nothing inside this distance from the flight */ beyond?: { value: THREE.Vector4 }; /** the zoom of the photograph: those from far up show the blue of the air as well, which is taken out */ zoom?: number } = {}): THREE.MeshStandardMaterial {
  const g = grassSkin(), c = o.clip;
  return litMaterial(c ? 'photo-roof' : o.beyond ? 'photo-far' : 'photo-ground', { map, side: c ? THREE.DoubleSide : THREE.FrontSide }, {
    uniforms: { veil: { value: Math.min(Math.max((13.5 - (o.zoom ?? 20)) / 3, 0), 1) }, grain: { value: groundGrain() }, blade: { value: g.map }, bladeN: { value: g.normal }, waves: { value: waveMap() }, ...wet, line: o.beyond ?? { value: new THREE.Vector4() }, piece: { value: new THREE.Vector4(c?.u ?? 0, c?.v ?? 0, (c?.u ?? 0) + (c?.size ?? 1), (c?.v ?? 0) + (c?.size ?? 1)) } },
    vertexTop: 'varying vec2 vSpot; varying float vZoom;', vertex: 'vSpot = position.xz; vZoom = 2.414 / projectionMatrix[1][1];',
    top: `uniform sampler2D grain, blade, bladeN, waterMap; uniform vec4 piece, waterBox, line; uniform float time, veil; uniform vec3 wind; varying vec2 vSpot; varying float vZoom; float lush, water, vAway;\n#define windy wind\n${WATER}`,
    albedo: `${c ? 'if (vMapUv.x < piece.x || vMapUv.y < piece.y || vMapUv.x > piece.z || vMapUv.y > piece.w) discard;' : ''}
      ${o.beyond ? 'vec2 lw = line.zw - line.xy, lq = vSpot - line.xy; if (length(lq - lw * clamp(dot(lq, lw) / max(dot(lw, lw), 1.0), 0.0, 1.0)) < 13200.0) discard;' : ''}
      vAway = length(vWorldAt - cameraPosition) * vZoom; lush = 0.0; water = 0.0;
      vec3 photo = texture2D(map, vMapUv).rgb, soft = texture2D(map, vMapUv, 2.2).rgb; photo = clamp(photo + (photo - soft) * 0.5, 0.0, 1.0); photo = max(photo - vec3(0.006, 0.014, 0.036) * veil, photo * 0.45) * (1.0 + 0.12 * veil); photo.b = mix(photo.b, min(photo.b, photo.g * 0.92 + photo.r * 0.1), veil * 0.8 * (1.0 - smoothstep(0.25, 0.5, photo.g)));
      ${c || o.beyond ? '' : `float hi = max(max(photo.r, photo.g), photo.b), lo = min(min(photo.r, photo.g), photo.b), wild = mix(0.4, 1.0, smoothstep(0.08, 0.35, (hi - lo) / max(hi, 0.02)));
      lush = smoothstep(0.0, 0.035, 2.0 * photo.g - photo.r - photo.b + 0.01);
      water = smoothstep(0.35, 0.65, texture2D(waterMap, (vSpot * vec2(1.0, -1.0) - waterBox.xy) * waterBox.zw).r); wild *= 1.0 - water;
      if (vAway < 1500.0) {
        vec2 dx = dFdx(vSpot), dy = dFdy(vSpot);
        float k = (textureGrad(grain, vSpot / 41.0 + 0.7, dx / 41.0, dy / 41.0).r - 0.5) * 0.55 * (1.0 - smoothstep(300.0, 1500.0, vAway));
        if (vAway < 420.0) k += (textureGrad(grain, vSpot.yx / 7.7 + 0.31, dx.yx / 7.7, dy.yx / 7.7).r - 0.5) * 0.8 * (1.0 - smoothstep(40.0, 420.0, vAway));
        if (vAway < 160.0) { float near = (1.0 - smoothstep(12.0, 160.0, vAway)); vec3 b1 = textureGrad(blade, vSpot * 0.55, dx * 0.55, dy * 0.55).rgb / vec3(0.235, 0.29, 0.105), b2 = textureGrad(blade, vSpot.yx * 0.13, dx.yx * 0.13, dy.yx * 0.13).rgb / vec3(0.235, 0.29, 0.105); float g1 = dot(b1, vec3(0.33)), g2 = dot(b2, vec3(0.33));
          photo *= mix(vec3(1.0), mix(vec3(mix(g1, g2, 0.4)), mix(b1, b2, 0.35), lush), near * mix(0.35, 0.95, lush) * (1.0 - water)); }
        photo *= clamp(1.0 + k * wild, 0.35, 1.8);
      }`}
      diffuseColor.rgb = photo * 0.86;`,
    normal: c || o.beyond ? '' : `if (vAway < 60.0) { vec2 b = texture2D(bladeN, vSpot * 0.55).xy - 0.5; N = normalize(N + vec3(b.x, 0.0, -b.y) * (1.0 - smoothstep(4.0, 60.0, vAway)) * 1.1 * (1.0 - water)); }`,
    after: c || o.beyond ? '' : 'if (water > 0.01) { vec3 wl = waterLight(vWorldAt, toEye, mix(diffuseColor.rgb * 0.45, vec3(0.012, 0.03, 0.034), 0.55), sunny, vAway); lit = mix(lit, wl, water); }',
  });
}

let bareSoil: THREE.Material | null = null;
/** For a piece of ground whose photograph has not come. */
export const bareGround = () => (bareSoil ??= litMaterial('bare', { color: '#6f7a58' }));

/** Which way each corner of a piece of ground faces, from the land itself, so that no seam shows between the pieces. */
export function faceUp(g: THREE.BufferGeometry, relief: Relief | null): THREE.BufferGeometry {
  const p = g.getAttribute('position') as THREE.BufferAttribute, n = new Float32Array(p.count * 3), E = 14;
  for (let i = 0; i < p.count; i++) {
    if (!relief) { n[i * 3 + 1] = 1; continue; }
    const e = p.getX(i), k = -p.getZ(i), h = relief(e, k), a = h - relief(e + E, k), b = relief(e, k + E) - h, l = Math.hypot(a, E, b);
    n[i * 3] = a / l; n[i * 3 + 1] = E / l; n[i * 3 + 2] = b / l;
  }
  g.setAttribute('normal', new THREE.BufferAttribute(n, 3));
  return g;
}

/** Draws the lakes and rivers of the map into one picture for the ground. */
export function useWater(water: Pt[][][] | null, land: { east: number; north: number }, on: boolean) {
  useEffect(() => {
    if (!on || !water?.length) return;
    const N = 2048, box = { west: Math.min(0, land.east) - 1800, east: Math.max(0, land.east) + 1800, south: Math.min(0, land.north) - 1800, north: Math.max(0, land.north) + 1800 }, w = box.east - box.west, h = box.north - box.south;
    const c = document.createElement('canvas'); c.width = c.height = N; const g = c.getContext('2d')!;
    g.fillStyle = '#000'; g.fillRect(0, 0, N, N); g.fillStyle = '#fff';
    for (const rings of water) { g.beginPath(); for (const r of rings) r.forEach(([x, y], i) => { const X = ((x - box.west) / w) * N, Y = N - ((y - box.south) / h) * N; if (i) g.lineTo(X, Y); else g.moveTo(X, Y); }); g.fill('evenodd'); }
    const t = new THREE.CanvasTexture(c); t.anisotropy = 4;
    // its rim is dry, so that nothing beyond it turns to water
    g.lineWidth = 6; g.strokeStyle = '#000'; g.strokeRect(0, 0, N, N);
    wet.waterMap.value = t; wet.waterBox.value.set(box.west, box.south, 1 / w, 1 / h);
    return () => { wet.waterMap.value = NOTHING; t.dispose(); };
  }, [water, land, on]);
}

/* ---------- the land to the horizon ---------- */

/** How far the far land reaches, m. */
const REACH = 105000;
/** Heights to the horizon, about 400 m apart: enough for mountains on the skyline. */
async function farHeights(site: LatLon): Promise<((e: number, n: number) => number) | null> {
  const z = Math.min(Math.max(Math.round(Math.log2((40075016 * Math.cos((site.lat * Math.PI) / 180)) / 100000)), 4), 9), n = 2 ** z, a = tileAt(offsetToLatLon(site, -REACH, REACH), z), b = tileAt(offsetToLatLon(site, REACH, -REACH), z), cols = ((b.x - a.x + n) % n) + 1, rows = b.y - a.y + 1;
  if (cols > 5 || rows > 5 || rows < 1) return null;
  const first = placeTile(site, a), wide = cols * 256, tall = rows * 256, h = new Float32Array(wide * tall);
  const got = await Promise.all(Array.from({ length: cols * rows }, async (_, i) => {
    const cx = i % cols, cy = Math.floor(i / cols), img = await inTurn(150, () => picture(`https://s3.amazonaws.com/elevation-tiles-prod/terrarium/${z}/${(a.x + cx) % n}/${a.y + cy}.png`)), px = img && pixelsOf(img, 256);
    if (!px) return false;
    for (let y = 0; y < 256; y++) for (let x = 0; x < 256; x++) { const q = (y * 256 + x) * 4; h[(cy * 256 + y) * wide + cx * 256 + x] = Math.max(terrarium(px[q]!, px[q + 1]!, px[q + 2]!), 0); }
    return true;
  }));
  if (got.includes(false)) return null;
  mendHeights(h, wide, tall, (40075016 * Math.cos((site.lat * Math.PI) / 180)) / n / 256);
  const tops = Array.from({ length: rows + 1 }, (_, i) => placeTile(site, { z, x: a.x, y: a.y + i }).north), size = first.east - first.west;
  return (e, k) => {
    let r = 0; while (r < rows - 1 && k < tops[r + 1]!) r++;
    const fx = Math.min(Math.max(((e - first.west) / size) * 256 - 0.5, 0), wide - 1.001), fy = Math.min(Math.max((r + (tops[r]! - k) / (tops[r]! - tops[r + 1]!)) * 256 - 0.5, 0), tall - 1.001), x = Math.floor(fx), y = Math.floor(fy), u = fx - x, v = fy - y, i = y * wide + x;
    return (h[i]! * (1 - u) + h[i + 1]! * u) * (1 - v) + (h[i + wide]! * (1 - u) + h[i + wide + 1]! * u) * v;
  };
}
/** The country beyond the sharp ground, bent with the earth, so that a rocket that goes high sees a real horizon. */
export function FarLand({ site, land, pad, load }: { site: LatLon; land: { east: number; north: number }; /** the pad's height above the sea */ pad: number; load: (t: { z: number; x: number; y: number }) => Promise<THREE.Texture | null> }) {
  const tiles = useMemo(() => tilesFor(site, land, { maxZoom: 11, minZoom: Math.max(3, Math.floor(Math.log2((40075016 * Math.cos((site.lat * Math.PI) / 180)) / 60000))), radius: REACH, limit: 90, near: 0.5 }), [site, land]);
  const [high, setHigh] = useState<{ at: ((e: number, n: number) => number) | null } | null>(null);
  useEffect(() => { let live = true; const job = startJob(true); setHigh(null); void farHeights(site).catch(() => null).then((at) => { if (live) setHigh({ at }); }).finally(job.done); return () => { live = false; job.drop(); }; }, [site]);
  const line = useMemo(() => ({ value: new THREE.Vector4(0, 0, land.east, -land.north) }), [land]);
  return high ? <>{tiles.map((t) => <FarTile key={`${t.z}/${t.x}/${t.y}`} t={t} high={high.at} pad={pad} load={load} line={line} />)}</> : null;
}
function FarTile({ t, high, pad, load, line }: { t: PlacedTile; high: ((e: number, n: number) => number) | null; pad: number; load: (t: { z: number; x: number; y: number }) => Promise<THREE.Texture | null>; line: { value: THREE.Vector4 } }) {
  const gl = useThree((s) => s.gl), [tex, setTex] = useState<THREE.Texture | null>(null);
  useEffect(() => { let live = true; const job = startJob(true); void load(t).then((x) => { if (live && x) { gl.initTexture(x); setTex(x); } }).finally(job.done); return () => { live = false; job.drop(); }; }, [t, load, gl]);
  const geo = useMemo(() => {
    const seg = high ? 28 : 8, m = seg + 1, pos = new Float32Array(m * m * 3), uv = new Float32Array(m * m * 2), idx: number[] = [], w = t.east - t.west, h = t.north - t.south;
    for (let j = 0; j < m; j++) for (let i = 0; i < m; i++) { const e = t.west + (w * i) / seg, n = t.north - (h * j) / seg, k = j * m + i; pos[k * 3] = e; pos[k * 3 + 1] = (high ? high(e, n) - pad : 0) - (e * e + n * n) / (2 * EARTH) - 14; pos[k * 3 + 2] = -n; uv[k * 2] = i / seg; uv[k * 2 + 1] = 1 - j / seg; }
    for (let j = 0; j < seg; j++) for (let i = 0; i < seg; i++) { const a = j * m + i; idx.push(a, a + m, a + m + 1, a, a + m + 1, a + 1); }
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(pos, 3)); g.setAttribute('uv', new THREE.BufferAttribute(uv, 2)); g.setIndex(idx); g.computeVertexNormals();
    return g;
  }, [t, high, pad]);
  useEffect(() => () => geo.dispose(), [geo]);
  const mat = useMemo(() => (tex ? groundMaterial(tex, { beyond: line, zoom: t.z }) : null), [tex, line, t]);
  useEffect(() => () => mat?.dispose(), [mat]);
  return mat ? <mesh geometry={geo} material={mat} renderOrder={-4} /> : null;
}

/* ---------- houses ---------- */

/** A roof with two slopes: its four corners, the first two along a short side, and how high the ridge stands above the walls. */
interface Gable { corners: [Pt, Pt, Pt, Pt]; rise: number }
const gables = new WeakMap<Building, { gable: Gable | null }>();
export function gableOf(b: Building): Gable | null {
  const known = gables.get(b); if (known) return known.gable;
  const ring = b.rings[0]!, area = Math.abs(signedArea(ring));
  let best: { area: number; u: Pt; box: [number, number, number, number] } | null = null;
  if (b.rings.length === 1 && b.height <= 9 && !b.low && area > 30 && area < 650) for (let i = 0; i < ring.length; i++) {
    const p = ring[i]!, q = ring[(i + 1) % ring.length]!, l = Math.hypot(q[0] - p[0], q[1] - p[1]); if (l < 2) continue;
    const u: Pt = [(q[0] - p[0]) / l, (q[1] - p[1]) / l]; let a0 = Infinity, a1 = -Infinity, b0 = Infinity, b1 = -Infinity;
    for (const [x, y] of ring) { const a = x * u[0] + y * u[1], c = -x * u[1] + y * u[0]; a0 = Math.min(a0, a); a1 = Math.max(a1, a); b0 = Math.min(b0, c); b1 = Math.max(b1, c); }
    const s = (a1 - a0) * (b1 - b0); if (!best || s < best.area) best = { area: s, u, box: [a0, a1, b0, b1] };
  }
  let gable: Gable | null = null;
  if (best && area / best.area > 0.8) {
    let { u, box: [a0, a1, b0, b1] } = best; const o = 0.4;
    if (a1 - a0 < b1 - b0) { u = [-u[1], u[0]]; [a0, a1, b0, b1] = [b0, b1, -a1, -a0]; } // u runs along the ridge
    a0 -= o; a1 += o; b0 -= o; b1 += o;
    const at = (a: number, c: number): Pt => [a * u[0] - c * u[1], a * u[1] + c * u[0]];
    gable = { corners: [at(a0, b0), at(a0, b1), at(a1, b1), at(a1, b0)], rise: Math.min(((b1 - b0) / 2) * (0.42 + (b.seed % 7) * 0.035), 4.2) };
  }
  gables.set(b, { gable });
  return gable;
}
const foot = (b: Building, relief: Relief) => relief((b.west + b.east) / 2, (b.south + b.north) / 2);

/** The roofs over one tile, with slopes on small houses, showing the piece of the photograph they were taken in. */
export function realRoofs(t: PlacedTile, part: { u: number; v: number; size: number }, all: Building[], relief: Relief): THREE.BufferGeometry | null {
  const pos: number[] = [], nor: number[] = [], uv: number[] = [];
  const put = (p: Pt, y: number, n: [number, number, number]) => { pos.push(p[0], y, -p[1]); nor.push(...n); uv.push(part.u + (part.size * (p[0] - t.west)) / (t.east - t.west), part.v + (part.size * (p[1] - t.south)) / (t.north - t.south)); };
  for (const b of all) {
    if (b.east + 1 < t.west || b.west - 1 > t.east || b.north + 1 < t.south || b.south - 1 > t.north) continue;
    const y = foot(b, relief) + b.height, g = gableOf(b);
    if (g) {
      const [p, q, r, s] = g.corners, m0: Pt = [(p[0] + q[0]) / 2, (p[1] + q[1]) / 2], m1: Pt = [(r[0] + s[0]) / 2, (r[1] + s[1]) / 2], low = y - 0.15, ridge = y + g.rise;
      const side = (a: Pt, c: Pt, d: Pt, e: Pt) => { const out: Pt = [a[0] - d[0], a[1] - d[1]], run = Math.hypot(...out), l = Math.hypot(g.rise, run), n: [number, number, number] = [(out[0] / run) * (g.rise / l), run / l, (-out[1] / run) * (g.rise / l)]; put(a, low, n); put(c, low, n); put(e, ridge, n); put(a, low, n); put(e, ridge, n); put(d, ridge, n); };
      side(p, s, m0, m1); side(r, q, m1, m0);
      continue;
    }
    const rings = b.rings.map((r) => r.map(([x, k]) => new THREE.Vector2(x, k))), faces = THREE.ShapeUtils.triangulateShape(rings[0]!, rings.slice(1)), flat = rings.flat();
    for (const f of faces) for (const i of f) put([flat[i!]!.x, flat[i!]!.y], y, [0, 1, 0]);
  }
  if (!pos.length) return null;
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  return g;
}

const PAINT = ['#d9d4c8', '#cbc6bc', '#b8a48e', '#cfc9bf', '#a2705a', '#e2e0da', '#aab0b4', '#c3b196', '#8f5f4c', '#bfc7c4'].map((c) => new THREE.Color(c));
/** Walls in the sun, with windows that mirror the sky by day; after dark, people are home in some of them. */
export function RealWalls({ buildings, relief }: { buildings: Building[]; relief: Relief }) {
  const ref = useRef<THREE.Mesh>(null);
  const geo = useMemo(() => {
    const pos: number[] = [], nor: number[] = [], col: number[] = [], wall: number[] = [], idx: number[] = [];
    for (const b of buildings) {
      const base = foot(b, relief), y0 = base + b.low - (b.low ? 0 : 4), top = base + b.height, h = b.height - b.low, c = PAINT[b.seed % PAINT.length]!, under = b.low ? 0 : -4;
      for (const ring of b.rings) {
        const way = signedArea(ring) > 0 ? 1 : -1, outer = ring === b.rings[0] ? way : -way;
        for (let i = 0; i < ring.length; i++) {
          const p = ring[i]!, q = ring[(i + 1) % ring.length]!, len = Math.hypot(q[0] - p[0], q[1] - p[1]); if (len < 0.05) continue;
          const nx = ((q[1] - p[1]) / len) * outer, nz = ((q[0] - p[0]) / len) * outer, at = pos.length / 3;
          pos.push(p[0], y0, -p[1], q[0], y0, -q[1], q[0], top, -q[1], p[0], top, -p[1]);
          for (let k = 0; k < 4; k++) { nor.push(nx, 0, nz); col.push(c.r, c.g, c.b); }
          wall.push(0, under, len, h, len, under, len, h, len, h, len, h, 0, h, len, h); idx.push(at, at + 1, at + 2, at, at + 2, at + 3);
        }
      }
      const g = gableOf(b);
      if (g) for (const [p, q, m] of [[g.corners[0], g.corners[1], g.corners[2]], [g.corners[2], g.corners[3], g.corners[0]]] as [Pt, Pt, Pt][]) { // the triangles under the ridge
        const out: Pt = [q[0] - m[0], q[1] - m[1]], l = Math.hypot(...out), inn = 0.4, at = pos.length / 3, mid: Pt = [(p[0] + q[0]) / 2, (p[1] + q[1]) / 2];
        for (const [v, y] of [[p, top - 0.2], [q, top - 0.2], [mid, top + g.rise - 0.05]] as [Pt, number][]) { pos.push(v[0] - (out[0] / l) * inn, y, -(v[1] - (out[1] / l) * inn)); nor.push(out[0] / l, 0, -out[1] / l); col.push(c.r, c.g, c.b); wall.push(0, 3, 0, 0); }
        idx.push(at, at + 1, at + 2);
      }
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3)); g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3)); g.setAttribute('wall', new THREE.Float32BufferAttribute(wall, 4)); g.setIndex(idx);
    return g;
  }, [buildings, relief]);
  useEffect(() => () => geo.dispose(), [geo]);
  const mat = useMemo(() => litMaterial('walls', { vertexColors: true, side: THREE.DoubleSide }, {
    vertexTop: 'attribute vec4 wall; varying vec4 vWall; flat varying float vHouse;', vertex: 'vWall = wall; vHouse = wall.z * 37.7 + wall.w * 3.1;', uniforms: { grain: { value: groundGrain() } },
    top: `uniform sampler2D grain; varying vec4 vWall; /* the same all over a wall, to the last digit: it decides who is at home */ flat varying float vHouse; float glass, home; ${SKY_AT}`,
    albedo: `float floors = floor((vWall.w - 0.3) / 3.2), across = max(floor(vWall.z / 3.0), 1.0); vec2 cell = vec2(vWall.x / (vWall.z / across), vWall.y / 3.2), f = fract(cell), px = max(fwidth(cell), 1e-4);
      vec2 on = smoothstep(vec2(0.24, 0.3) - px, vec2(0.24, 0.3) + px, f) * (1.0 - smoothstep(vec2(0.76, 0.8) - px, vec2(0.76, 0.8) + px, f)), rim = smoothstep(vec2(0.2, 0.26) - px, vec2(0.2, 0.26) + px, f) * (1.0 - smoothstep(vec2(0.8, 0.84) - px, vec2(0.8, 0.84) + px, f));
      float tiny = smoothstep(0.35, 0.8, max(px.x, px.y)), there = step(0.5, floors) * step(0.0, vWall.y) * step(cell.y, floors) * step(2.4, vWall.z); glass = mix(on.x * on.y, 0.26, tiny) * there;
      home = mix(step(0.62, fract(sin(dot(floor(cell), vec2(12.99, 78.23)) + vHouse) * 43758.5)), 0.38, tiny);
      diffuseColor.rgb = vColor * (0.82 + 0.3 * texture2D(grain, vWall.xy * vec2(0.11, 0.17)).r) * (0.86 + 0.14 * smoothstep(0.0, 1.6, vWall.y));
      diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.72), rim.x * rim.y * there * 0.6 * (1.0 - tiny)); diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.03, 0.035, 0.04), glass);`,
    normal: 'shade = 0.55 + 0.45 * smoothstep(0.0, 4.0, vWall.y);',
    after: 'if (glass > 0.01) { vec3 r = reflect(-toEye, N); float fr = 0.05 + 0.95 * pow(1.0 - max(dot(N, toEye), 0.0), 5.0); r.y = abs(r.y); lit += glass * (skyAt(r) * fr + night * home * vec3(1.5, 0.92, 0.42)); }',
  }), []);
  useEffect(() => () => mat.dispose(), [mat]);
  useCaster(ref, geo);
  return <mesh ref={ref} geometry={geo} material={mat} />;
}
