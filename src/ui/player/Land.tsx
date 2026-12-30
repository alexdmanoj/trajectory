import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { offsetToLatLon, placeTile, tileAt, tilesFor, type LatLon, type PlacedTile } from '../../engine/geo';
import { findTrees, inside, mostlyDry, readTile, seeded, signedArea, toSegment, type Pt } from '../../engine/land';
import { roadsIn, type Network, type RoadLine } from '../../engine/roads';
import { SUN } from '../lifelike';
import { groundOf, levelled, PAD_BLEND, SPOT_BLEND, treeLine, type LevelSpot, type Terrain } from '../../engine/ground';
import { insist, pixelsOf } from '../../store/terrain';
import { startJob } from './loading';
import { useImagery } from './imagery';
import type { Detail } from './real/detail';
import { forEye, Meadow, Trees, type Stand, type Tuft } from './real/plants';

/** Where the spectator of the Ground camera stands, in the scene's own axes: further back for a rocket that goes high. */
export function spectator(length: number, apogee: number): [number, number] {
  const k = Math.min(Math.max(24 + length * 26 + apogee * 0.15, 35), 155) / Math.hypot(70, 100);
  return [70 * k, 100 * k];
}
/** The height of the drawn ground anywhere in the scene, so that no camera ends up inside a hill. */
export const drawnGround = { at: (_x: number, _z: number) => 0 };

export type Relief = ((east: number, north: number) => number) & { /** where the drawn ground must be exact */ spots?: LevelSpot[]; /** how high above the pad trees and grass still grow */ trees?: number; grass?: number };
export const flat: Relief = () => 0;

/** The ground the flight came down on, level round every spot where something lies. */
export function reliefOf(terrain: Terrain | null | undefined, spots: LevelSpot[]): Relief {
  if (!terrain) return flat;
  const ground = groundOf(terrain), trees = treeLine(terrain.site.lat) - ground.pad;
  return Object.assign(levelled(ground, spots), { spots, trees, grass: trees + 700 });
}

export interface Building { rings: Pt[][]; height: number; low: number; west: number; east: number; south: number; north: number; seed: number }
export interface Town { buildings: Building[]; water: Pt[][][]; roads: RoadLine[] }

/** Building outlines, water and roads round the site from OpenStreetMap. Null until they are here; without internet there simply are none. */
export function useTown(site: LatLon, land: { east: number; north: number }, most: number): Town | null {
  const [town, setTown] = useState<Town | null>(null);
  useEffect(() => {
    let live = true;
    setTown(null);
    if (Math.abs(site.lat) > 80) return;
    const job = startJob();
    void (async () => {
      const buildings: Building[] = [], water: Pt[][][] = [], roads: RoadLine[] = [], end: Pt = [land.east, land.north];
      try {
        const url = await insist(async () => ((await (await fetch('https://tiles.openfreemap.org/planet')).json()) as { tiles?: string[] }).tiles?.[0] ?? null, () => live);
        if (!url) throw new Error('no tiles');
        const n = 2 ** 14, a = tileAt(offsetToLatLon(site, Math.min(0, land.east) - 1500, Math.max(0, land.north) + 1500), 14), b = tileAt(offsetToLatLon(site, Math.max(0, land.east) + 1500, Math.min(0, land.north) - 1500), 14);
        const spots: PlacedTile[] = [];
        for (let y = a.y; y <= b.y; y++) for (let x = a.x; ; x = (x + 1) % n) { spots.push(placeTile(site, { z: 14, x, y })); if (x === b.x || spots.length > 40) break; }
        await Promise.all(spots.slice(0, 40).map(async (t) => {
          const data = await insist(async () => { const res = await fetch(url.replace('{z}', '14').replace('{x}', `${t.x}`).replace('{y}', `${t.y}`)); return res.ok ? await res.arrayBuffer() : null; }, () => live);
          if (!data) return;
          const w = t.east - t.west, h = t.north - t.south;
          const all = readTile(new Uint8Array(data), ['building', 'water'], ['transportation']); roads.push(...roadsIn(all, t));
          for (const f of all) {
            if (f.props.hide_3d === true) continue;
            for (const poly of f.polygons) {
              const rings = poly.map((r) => r.map(([x, y]): Pt => [t.west + x * w, t.north - y * h])), xs = rings[0]!.map((p) => p[0]), ys = rings[0]!.map((p) => p[1]);
              if (f.layer === 'water') { if (!mostlyDry(f)) water.push(rings); continue; }
              const box = { west: Math.min(...xs), east: Math.max(...xs), south: Math.min(...ys), north: Math.max(...ys) };
              const mid: Pt = [(box.west + box.east) / 2, (box.south + box.north) / 2];
              if (mid[0] < t.west || mid[0] > t.east || mid[1] < t.south || mid[1] > t.north || Math.abs(signedArea(rings[0]!)) < 12) continue; // the next tile has it too
              const said = Number(f.props.render_height) || 5;
              buildings.push({ rings, ...box, height: Math.min(said === 5 && Math.abs(signedArea(rings[0]!)) < 260 ? 4 : said, 400), low: Number(f.props.render_min_height) || 0, seed: Math.abs(Math.round(mid[0] * 7 + mid[1] * 13)) });
            }
          }
        }));
      } catch { /* no buildings, then */ }
      if (!live) return;
      const far = (o: Building) => toSegment([(o.west + o.east) / 2, (o.south + o.north) / 2], [0, 0], end);
      const kept = buildings.map((o) => ({ o, d: far(o) })).filter((k) => k.d < 2600).sort((p, q) => p.d - q.d).slice(0, most).map((k) => k.o);
      if (kept.length || roads.length) useImagery.getState().credit('buildings');
      setTown({ buildings: kept, water, roads });
    })().finally(job.done);
    return () => { live = false; job.drop(); };
  }, [site, land, most]);
  return town;
}

/** Nothing may stand on the pad, on the landing spot, or between them and the spectator. */
export function keepClear(site: { land: Pt; eye: Pt }) {
  const { land, eye } = site;
  return (p: Pt, room: number) => Math.hypot(p[0], p[1]) < 24 + room || Math.hypot(p[0] - land[0], p[1] - land[1]) < 12 + room || Math.hypot(p[0] - eye[0], p[1] - eye[1]) < 8 + room || toSegment(p, eye, [0, 0]) < 3 + room || toSegment(p, eye, land) < 3 + room;
}
export type Clear = ReturnType<typeof keepClear>;
const reachOf = (b: Building) => { const c: Pt = [(b.west + b.east) / 2, (b.south + b.north) / 2]; return { c, r: Math.hypot(b.east - b.west, b.north - b.south) / 2 }; };
const turnOf = (a: Pt, b: Pt, c: Pt) => (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]);
/** Whether two lines from point to point cross. */
const cross = (a: Pt, b: Pt, c: Pt, d: Pt) => turnOf(a, b, c) * turnOf(a, b, d) < 0 && turnOf(c, d, a) * turnOf(c, d, b) < 0;
/** A long wall can stand in the way while all its corners are far off. `spots`: the pad, the landing spot and the spectator. */
const inTheWay = (b: Building, [pad, land, eye]: Pt[]) => !!eye && b.rings[0]!.some((q, i, all) => { const p = all[(i + all.length - 1) % all.length]!; return cross(p, q, eye, pad!) || cross(p, q, eye, land!) || [pad!, land!, eye].some((s) => toSegment(s, p, q) < 3); });
export const mayStand = (b: Building, clear: Clear, spots: Pt[]) => !inTheWay(b, spots) && !spots.some((s) => inside(s, b.rings)) && !(b.rings[0]!.some((p) => clear(p, 0))) && !(reachOf(b).r < 12 && clear(reachOf(b).c, 0));

/* ---------- the photograph as a surface ---------- */

/** A grey, repeating picture of rough ground: fine blades on top of soft patches. */
let grain: THREE.DataTexture | null = null;
export function groundGrain(): THREE.DataTexture {
  if (grain) return grain;
  const N = 256, v = new Float32Array(N * N), r = seeded(5);
  const layer = (cells: number, amount: number) => {
    const g = Float32Array.from({ length: cells * cells }, () => r() - 0.5), s = N / cells;
    for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
      const gx = x / s, gy = y / s, i = Math.floor(gx), j = Math.floor(gy), u = gx - i, w = gy - j, a = u * u * (3 - 2 * u), b = w * w * (3 - 2 * w), at = (p: number, q: number) => g[(q % cells) * cells + (p % cells)]!;
      v[y * N + x]! += amount * ((at(i, j) * (1 - a) + at(i + 1, j) * a) * (1 - b) + (at(i, j + 1) * (1 - a) + at(i + 1, j + 1) * a) * b);
    }
  };
  layer(8, 0.45); layer(24, 0.5); layer(64, 0.55); layer(128, 0.5);
  for (let k = 0; k < 2600; k++) { // short strokes, light and dark, in every direction
    const a = r() * Math.PI, len = 4 + r() * 9, tone = (r() - 0.45) * 0.5; let x = r() * N, y = r() * N;
    for (let s = 0; s < len; s++) { v[(Math.floor(y + N) % N) * N + (Math.floor(x + N) % N)]! += tone; x += Math.cos(a); y += Math.sin(a); }
  }
  const mean = v.reduce((s, x) => s + x, 0) / v.length, px = new Uint8Array(N * N * 4);
  for (let i = 0; i < N * N; i++) { const c = Math.min(Math.max(128 + (v[i]! - mean) * 190, 0), 255); px[i * 4] = px[i * 4 + 1] = px[i * 4 + 2] = c; px[i * 4 + 3] = 255; }
  grain = new THREE.DataTexture(px, N, N);
  grain.wrapS = grain.wrapT = THREE.RepeatWrapping; grain.minFilter = THREE.LinearMipmapLinearFilter; grain.magFilter = THREE.LinearFilter; grain.generateMipmaps = true; grain.anisotropy = 8; grain.needsUpdate = true;
  return grain;
}

/**
 * The photograph with its edges sharpened, and grain close to the camera, where the photograph itself has nothing more to show.
 * `clip` keeps a roof inside the piece of the picture its tile has.
 */
export function photoMaterial(map: THREE.Texture, clip?: { u: number; v: number; size: number }): THREE.MeshBasicMaterial {
  const m = new THREE.MeshBasicMaterial({ map, toneMapped: false });
  m.onBeforeCompile = (s) => {
    s.uniforms.grain = { value: groundGrain() };
    s.uniforms.piece = { value: new THREE.Vector4(clip?.u ?? 0, clip?.v ?? 0, (clip?.u ?? 0) + (clip?.size ?? 1), (clip?.v ?? 0) + (clip?.size ?? 1)) };
    s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nvarying vec2 vSpot; varying float vAway; varying float vHigh;').replace('#include <fog_vertex>', '#include <fog_vertex>\nvSpot = position.xz; vHigh = position.y; vAway = length(mvPosition.xyz) * 2.414 / projectionMatrix[1][1];');
    s.fragmentShader = s.fragmentShader.replace('#include <common>', '#include <common>\nuniform sampler2D grain; uniform vec4 piece; varying vec2 vSpot; varying float vAway; varying float vHigh;')
      // haze lies low: mountains stand partly out of it
      .replace('#include <fog_fragment>', '#ifdef USE_FOG\n gl_FragColor.rgb = mix(gl_FragColor.rgb, fogColor, (1.0 - exp(-fogDensity * fogDensity * vFogDepth * vFogDepth)) * (1.0 - 0.42 * smoothstep(120.0, 1300.0, vHigh)));\n#endif')
      .replace('#include <map_fragment>', `${clip ? 'if (vMapUv.x < piece.x || vMapUv.y < piece.y || vMapUv.x > piece.z || vMapUv.y > piece.w) discard;' : ''}
        #include <map_fragment>
        vec3 soft = texture2D(map, vMapUv, 2.2).rgb;
        diffuseColor.rgb = clamp(diffuseColor.rgb + (diffuseColor.rgb - soft) * 0.55, 0.0, 1.0);
        ${clip ? '' : `float hi = max(max(diffuseColor.r, diffuseColor.g), diffuseColor.b), lo = min(min(diffuseColor.r, diffuseColor.g), diffuseColor.b);
        float wild = mix(0.4, 1.0, smoothstep(0.08, 0.35, (hi - lo) / max(hi, 0.02)));
        if (vAway < 1500.0) {
          vec2 dx = dFdx(vSpot), dy = dFdy(vSpot);
          float k = (textureGrad(grain, vSpot / 41.0 + 0.7, dx / 41.0, dy / 41.0).r - 0.5) * 0.55 * (1.0 - smoothstep(300.0, 1500.0, vAway));
          if (vAway < 420.0) k += (textureGrad(grain, vSpot.yx / 7.7 + 0.31, dx.yx / 7.7, dy.yx / 7.7).r - 0.5) * 0.95 * (1.0 - smoothstep(40.0, 420.0, vAway));
          if (vAway < 70.0) k += (textureGrad(grain, vSpot / 1.3, dx / 1.3, dy / 1.3).r - 0.5) * 1.5 * (1.0 - smoothstep(6.0, 70.0, vAway));
          diffuseColor.rgb *= clamp(1.0 + k * wild, 0.35, 1.8);
        }`}`);
  };
  m.customProgramCacheKey = () => (clip ? 'photo-roof' : 'photo-ground');
  return m;
}

/** Into how many squares each way a tile of ground is cut. */
export function segmentsOf(t: PlacedTile, relief: Relief): number {
  const { west: w, east: e, north: n, south: s } = t, size = e - w, gap = (x: number, y: number) => Math.hypot(Math.max(w - x, 0, x - e), Math.max(s - y, 0, y - n));
  const close = gap(0, 0) < PAD_BLEND || !!relief.spots?.some((p) => gap(p.east, p.north) < SPOT_BLEND);
  return relief === flat ? 1 : close ? Math.min(Math.max(Math.ceil(size / 6), 1), 64) : Math.min(Math.max(Math.round(size / 40), 1), 24);
}
/** One tile of ground, bent over the hills, with a skirt so that tiles of different sizes show no gap between them. */
export function groundGeometry(t: PlacedTile, part: { u: number; v: number; size: number }, relief: Relief): THREE.BufferGeometry {
  const { west: w, east: e, north: n, south: s } = t, size = e - w;
  const seg = segmentsOf(t, relief), m = seg + 1;
  const pos: number[] = [], uv: number[] = [], idx: number[] = [];
  const put = (i: number, j: number, drop: number) => { const x = w + (size * i) / seg, y = n - ((n - s) * j) / seg; pos.push(x, relief(x, y) - drop, -y); uv.push(part.u + (part.size * i) / seg, part.v + part.size * (1 - j / seg)); };
  for (let j = 0; j < m; j++) for (let i = 0; i < m; i++) put(i, j, 0);
  for (let j = 0; j < seg; j++) for (let i = 0; i < seg; i++) { const a = j * m + i; idx.push(a, a + m, a + m + 1, a, a + m + 1, a + 1); }
  if (relief !== flat) {
    const rim: Array<[number, number]> = [];
    for (let i = 0; i < seg; i++) rim.push([i, 0]); for (let j = 0; j < seg; j++) rim.push([seg, j]); for (let i = seg; i > 0; i--) rim.push([i, seg]); for (let j = seg; j > 0; j--) rim.push([0, j]);
    const base = pos.length / 3;
    for (const [i, j] of rim) put(i, j, Math.max(size * 0.04, 3));
    rim.forEach(([i, j], k) => { const [i2, j2] = rim[(k + 1) % rim.length]!, a = j * m + i, b = j2 * m + i2, c = base + k, d = base + ((k + 1) % rim.length); idx.push(a, b, d, a, d, c); });
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2)); g.setIndex(idx);
  return g;
}

const foot = (b: Building, relief: Relief) => relief((b.west + b.east) / 2, (b.south + b.north) / 2);

/** The roofs over one tile, showing the piece of the photograph they were taken in. */
export function roofGeometry(t: PlacedTile, part: { u: number; v: number; size: number }, all: Building[], relief: Relief): THREE.BufferGeometry | null {
  const pos: number[] = [], uv: number[] = [], idx: number[] = [];
  for (const b of all) {
    if (b.east < t.west || b.west > t.east || b.north < t.south || b.south > t.north) continue;
    const rings = b.rings.map((r) => r.map(([x, y]) => new THREE.Vector2(x, y))), faces = THREE.ShapeUtils.triangulateShape(rings[0]!, rings.slice(1)), at = pos.length / 3, y = foot(b, relief) + b.height;
    for (const p of rings.flat()) { pos.push(p.x, y, -p.y); uv.push(part.u + (part.size * (p.x - t.west)) / (t.east - t.west), part.v + (part.size * (p.y - t.south)) / (t.north - t.south)); }
    const flatPts = rings.flat();
    for (const [i, j, k] of faces as [number, number, number][]) { const A = flatPts[i]!, B = flatPts[j]!, C = flatPts[k]!; const up = (B.x - A.x) * (C.y - A.y) - (B.y - A.y) * (C.x - A.x) > 0; idx.push(at + i, at + (up ? j : k), at + (up ? k : j)); }
  }
  if (!idx.length) return null;
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2)); g.setIndex(idx);
  return g;
}

const WALLS = ['#d8d2c4', '#c9c4ba', '#b9a48c', '#cfc8bd', '#a98f7a', '#dcdad4', '#b7b9ba', '#c6b59c'];
/** The sun as seen by things laid out with x = east and z = south. */
const localSun = (turn: number) => SUN.clone().applyAxisAngle(new THREE.Vector3(0, 1, 0), -turn);

export function Walls({ buildings, relief, turn }: { buildings: Building[]; relief: Relief; turn: number }) {
  const geo = useMemo(() => {
    const pos: number[] = [], col: number[] = [], wall: number[] = [], idx: number[] = [], sun = localSun(turn), c = new THREE.Color();
    for (const b of buildings) {
      const y0 = foot(b, relief) + b.low - (b.low ? 0 : 4), top = foot(b, relief) + b.height, h = b.height - b.low, tint = new THREE.Color(WALLS[b.seed % WALLS.length]!);
      for (const ring of b.rings) {
        const way = signedArea(ring) > 0 ? 1 : -1, outer = ring === b.rings[0] ? way : -way;
        for (let i = 0; i < ring.length; i++) {
          const p = ring[i]!, q = ring[(i + 1) % ring.length]!, len = Math.hypot(q[0] - p[0], q[1] - p[1]);
          if (len < 0.05) continue;
          const nx = ((q[1] - p[1]) / len) * outer, nz = ((q[0] - p[0]) / len) * outer; // outwards, with z to the south
          const light = 0.5 + 0.62 * Math.max(nx * sun.x + nz * sun.z, 0) + 0.06 * nz;
          c.copy(tint).multiplyScalar(light);
          const at = pos.length / 3;
          pos.push(p[0], y0, -p[1], q[0], y0, -q[1], q[0], top, -q[1], p[0], top, -p[1]);
          for (let k = 0; k < 4; k++) col.push(c.r, c.g, c.b);
          const under = b.low ? 0 : -4;
          wall.push(0, under, len, h, len, under, len, h, len, h, len, h, 0, h, len, h);
          idx.push(at, at + 1, at + 2, at, at + 2, at + 3);
        }
      }
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3)); g.setAttribute('wall', new THREE.Float32BufferAttribute(wall, 4)); g.setIndex(idx);
    return g;
  }, [buildings, relief, turn]);
  useEffect(() => () => geo.dispose(), [geo]);
  const mat = useMemo(() => {
    const m = new THREE.MeshBasicMaterial({ vertexColors: true, toneMapped: false, side: THREE.DoubleSide });
    m.onBeforeCompile = (s) => {
      s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nattribute vec4 wall; varying vec4 vWall;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvWall = wall;');
      // rows of windows 3.2 m apart, evened out into one tone where they would be too small to see
      s.fragmentShader = s.fragmentShader.replace('#include <common>', '#include <common>\nvarying vec4 vWall;').replace('#include <color_fragment>', `#include <color_fragment>
        float floors = floor((vWall.w - 0.3) / 3.2), across = max(floor(vWall.z / 3.0), 1.0);
        vec2 cell = vec2(vWall.x / (vWall.z / across), vWall.y / 3.2), f = fract(cell), px = max(fwidth(cell), 1e-4);
        vec2 on = smoothstep(vec2(0.24, 0.3) - px, vec2(0.24, 0.3) + px, f) * (1.0 - smoothstep(vec2(0.76, 0.8) - px, vec2(0.76, 0.8) + px, f));
        float glass = mix(on.x * on.y, 0.26, smoothstep(0.35, 0.8, max(px.x, px.y))) * step(0.5, floors) * step(0.0, vWall.y) * step(cell.y, floors) * step(2.4, vWall.z);
        diffuseColor.rgb = mix(diffuseColor.rgb, diffuseColor.rgb * vec3(0.3, 0.36, 0.44) + vec3(0.02, 0.03, 0.045), glass * 0.85);
        diffuseColor.rgb *= 0.8 + 0.2 * smoothstep(0.0, 2.5, vWall.y);`);
    };
    return m;
  }, []);
  useEffect(() => () => mat.dispose(), [mat]);
  return <mesh geometry={geo} material={mat} />;
}

/* ---------- trees ---------- */

/** A lumpy ball of leaves; `leaf` is 1 on leaves and 0 on the trunk. */
export function treeGeometry(blobs: Array<[number, number, number, number]>, trunk: boolean, detail: number): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [], r = seeded(77);
  for (const [x, y, z, k] of blobs) {
    const g = new THREE.IcosahedronGeometry(1, detail), p = g.getAttribute('position') as THREE.BufferAttribute, seen = new Map<string, number>();
    for (let i = 0; i < p.count; i++) {
      const key = `${p.getX(i).toFixed(3)},${p.getY(i).toFixed(3)},${p.getZ(i).toFixed(3)}`, s = seen.get(key) ?? 0.84 + r() * 0.32;
      seen.set(key, s);
      p.setXYZ(i, x + p.getX(i) * k * s, y + p.getY(i) * k * s * 0.86, z + p.getZ(i) * k * s);
    }
    g.computeVertexNormals();
    // round normals make it one soft crown instead of facets
    const n = g.getAttribute('normal') as THREE.BufferAttribute;
    for (let i = 0; i < p.count; i++) { const v = new THREE.Vector3(p.getX(i) - x, (p.getY(i) - y) * 1.1, p.getZ(i) - z).normalize().multiplyScalar(0.75).add(new THREE.Vector3(n.getX(i), n.getY(i), n.getZ(i)).multiplyScalar(0.25)).normalize(); n.setXYZ(i, v.x, v.y, v.z); }
    g.setAttribute('leaf', new THREE.Float32BufferAttribute(new Float32Array(p.count).fill(1), 1)); g.deleteAttribute('uv');
    parts.push(g);
  }
  if (trunk) { const g = new THREE.CylinderGeometry(0.02, 0.036, 0.5, 6, 1, true).toNonIndexed(); g.translate(0, 0.22, 0); g.setAttribute('leaf', new THREE.Float32BufferAttribute(new Float32Array(g.getAttribute('position').count), 1)); g.deleteAttribute('uv'); parts.push(g); }
  return mergeGeometries(parts)!;
}

function leafMaterial(turn: number): THREE.MeshBasicMaterial {
  const m = new THREE.MeshBasicMaterial({ toneMapped: false });
  m.onBeforeCompile = (s) => {
    s.uniforms.grain = { value: groundGrain() }; s.uniforms.sun = { value: localSun(turn) };
    s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nattribute float leaf; varying float vLeaf; varying vec3 vOut; varying vec3 vAt; varying float vFace; varying float vAway;')
      .replace('#include <fog_vertex>', `#include <fog_vertex>
        vLeaf = leaf; vOut = normalize(mat3(instanceMatrix) * normal); vAt = (instanceMatrix * vec4(position, 1.0)).xyz; vAway = length(mvPosition.xyz) * 2.414 / projectionMatrix[1][1];
        vFace = abs(dot(normalize(normalMatrix * mat3(instanceMatrix) * normal), normalize(mvPosition.xyz)));`);
    s.fragmentShader = s.fragmentShader.replace('#include <common>', '#include <common>\nuniform sampler2D grain; uniform vec3 sun; varying float vLeaf; varying vec3 vOut; varying vec3 vAt; varying float vFace; varying float vAway;')
      .replace('#include <color_fragment>', `#include <color_fragment>
        vec3 w = abs(vOut); w /= w.x + w.y + w.z;
        vec3 q = vAt * 0.32;
        float n = texture2D(grain, q.zy).r * w.x + texture2D(grain, q.xz).r * w.y + texture2D(grain, q.xy).r * w.z;
        float near = 1.0 - smoothstep(120.0, 500.0, vAway);
        if (vLeaf > 0.5 && vFace < (n - 0.28) * 1.15 * near) discard; // a ragged edge, as leaves have
        float lit = 0.42 + 0.72 * max(dot(vOut, sun), 0.0) + 0.16 * vOut.y;
        vec3 leaves = diffuseColor.rgb * lit * (1.0 + (n - 0.5) * 2.1 * mix(0.35, 1.0, near));
        diffuseColor.rgb = mix(vec3(0.13, 0.1, 0.075) * lit, leaves, step(0.5, vLeaf));`);
  };
  m.customProgramCacheKey = () => 'leaves';
  return m;
}

interface Tree { /** metres east, up and north of the pad */ x: number; y: number; n: number; wide: number; tall: number; turn: number; colour: THREE.Color; d: number }

function Crowd({ trees, geometry, material }: { trees: Tree[]; geometry: THREE.BufferGeometry; material: THREE.Material }) {
  const mesh = useRef<THREE.InstancedMesh>(null);
  useLayoutEffect(() => {
    if (!mesh.current) return;
    const o = new THREE.Object3D();
    trees.forEach((t, i) => { o.position.set(t.x, t.y, -t.n); o.rotation.y = t.turn; o.scale.set(t.wide, t.tall, t.wide); o.updateMatrix(); mesh.current!.setMatrixAt(i, o.matrix); mesh.current!.setColorAt(i, t.colour); });
    mesh.current.instanceMatrix.needsUpdate = true;
    if (mesh.current.instanceColor) mesh.current.instanceColor.needsUpdate = true;
    mesh.current.computeBoundingSphere();
  }, [trees]);
  return trees.length ? <instancedMesh key={trees.length} ref={mesh} args={[geometry, material, trees.length]} /> : null;
}

/** From this length on, trees stand round the pad and round the landing spot, m. All along such a flight they would only make a narrow strip. */
const LONG = 900;
export const woodsFrom = (p: Pt, end: Pt) => (Math.hypot(end[0], end[1]) > LONG ? Math.min(Math.hypot(p[0], p[1]), Math.hypot(p[0] - end[0], p[1] - end[1])) : toSegment(p, [0, 0], end));
/** The pieces of the photograph to look for trees in. */
export function woods(site: LatLon, land: { east: number; north: number }): PlacedTile[] {
  const o = { maxZoom: 16, minZoom: 14, near: 1, radius: 2600, limit: 90 };
  if (Math.hypot(land.east, land.north) <= LONG) return tilesFor(site, land, o);
  const none = { east: 0, north: 0 }, out = tilesFor(site, none, { ...o, limit: 60 });
  // where the two rounds meet, a place is taken once
  const covers = (a: PlacedTile, b: { z: number; x: number; y: number }) => { const [big, small] = a.z <= b.z ? [a, b] : [b, a], k = 2 ** (small.z - big.z); return Math.floor(small.x / k) === big.x && Math.floor(small.y / k) === big.y; };
  for (const t of tilesFor(offsetToLatLon(site, land.east, land.north), none, { ...o, limit: 60 })) if (!out.some((a) => covers(a, t))) out.push(placeTile(site, t));
  return out;
}
/** Puts trees in the order they are planted in until there are enough: closest first, but loosely, so that a wood thins out instead of ending at a line. */
export function thinning<T extends { d: number }>(trees: T[]): T[] {
  const r = seeded(41);
  return trees.map((t) => ({ t, k: t.d / (0.22 + 1.5 * r()) })).sort((a, b) => a.k - b.k).map((q) => q.t);
}

/** Trees where the photograph shows trees, in the colour they have there. */
export function Forest({ site, land, town, roads, relief, clear, turn, most, load, detail }: { /** the realistic view's trees, or the simple ones */ detail: Detail; site: LatLon; land: { east: number; north: number }; town: Pick<Town, 'buildings' | 'water'> | null; roads: Network | null; relief: Relief; clear: Clear; turn: number; most: number; load: (t: { z: number; x: number; y: number }) => Promise<HTMLImageElement | null> }) {
  const [found, setFound] = useState<Array<Omit<Tree, 'y'>>>([]);
  useEffect(() => {
    let live = true;
    setFound([]);
    const job = startJob();
    void (async () => {
      const end: Pt = [land.east, land.north], list: Array<Omit<Tree, 'y'>> = [], tiles = woods(site, land);
      const got = await Promise.all(tiles.map(async (t) => ({ t, img: await load(t) })));
      for (const { t, img } of got) {
        await new Promise((go) => setTimeout(go)); // one picture at a time, so the flight keeps moving meanwhile
        if (!live) return;
        const px = img && pixelsOf(img, 256);
        if (!px) continue;
        const w = t.east - t.west, h = t.north - t.south, m = w / 256, cell = Math.max(8, m * 3.2);
        for (const s of findTrees(px, 256, cell / m, t.x * 31 + t.y * 17 + t.z)) {
          const x = t.west + s.x * w, n = t.north - s.y * h;
          const wide = cell * (0.42 + s.r * 0.26), light = 1.3 / 255;
          list.push({ x, n, wide, tall: Math.min(5.5 + s.r * 5.5 + (cell - 8) * 0.12, 13), turn: s.r * 40, colour: new THREE.Color().setRGB(Math.min(s.colour[0] * light, 1), Math.min(s.colour[1] * light, 1), Math.min(s.colour[2] * light * 0.84, 1), THREE.SRGBColorSpace), d: woodsFrom([x, n], end) });
        }
      }
      if (live) setFound(thinning(list));
    })().finally(job.done);
    return () => { live = false; job.drop(); };
  }, [site, land, load]);
  const standing = useMemo(() => {
    const standing: Tree[] = [];
    const boxes = (town?.water ?? []).map((rings) => { const xs = rings[0]!.map((p) => p[0]), ys = rings[0]!.map((p) => p[1]); return { rings, west: Math.min(...xs), east: Math.max(...xs), south: Math.min(...ys), north: Math.max(...ys) }; });
    const stop = [...boxes, ...(town?.buildings ?? [])];
    for (const t of found) {
      if (standing.length >= most) break;
      const p: Pt = [t.x, t.n];
      if (clear(p, t.wide) || stop.some((b) => p[0] > b.west - 1 && p[0] < b.east + 1 && p[1] > b.south - 1 && p[1] < b.north + 1 && inside(p, b.rings)) || roads?.on(p, 0.8)) continue;
      const y = relief(t.x, t.n);
      if (y > (relief.trees ?? Infinity)) continue; // too high up: what looked like a tree is a rock
      standing.push({ ...t, y });
    }
    return standing.sort((a, b) => a.d - b.d);
  }, [found, town, roads, relief, clear, most]);
  if (detail.real) return <RealWoods trees={standing} site={site} land={land} detail={detail} high={relief.trees} />;
  return <PlainWoods standing={standing} turn={turn} />;
}

/** The same trees with real leaves. Firs grow in the cold: far from the equator, and high up. */
function RealWoods({ trees, site, land, detail, high = Infinity }: { trees: Tree[]; site: LatLon; land: { east: number; north: number }; detail: Detail; high?: number }) {
  const items = useMemo(() => {
    const r = seeded(63), north = Math.min(Math.max((Math.abs(site.lat) - 36) / 22, 0), 1);
    return trees.map((t): Stand & { d: number } => {
      const firs = Math.max(north * 0.8, Math.min(Math.max(1 - (high - t.y) / 1400, 0), 1) * 0.9), fir = r() < firs, k = 0.86 + r() * 0.3;
      const c = t.colour.clone(), grey = (c.r + c.g + c.b) / 3; c.lerp(new THREE.Color(grey * 0.92, grey * 1.12, grey * 0.62), 0.4).multiplyScalar(0.95 + r() * 0.35);
      return { x: t.x, y: t.y - 0.1, z: -t.n, wide: t.wide * (fir ? 0.98 : 1.02) * k, tall: t.tall * (fir ? 1.2 : 1.05) * k, turn: t.turn, colour: c, kind: fir ? 2 : r() < 0.55 ? 0 : 1, d: Math.min(Math.hypot(t.x, t.n), Math.hypot(t.x - land.east, t.n - land.north)) };
    }).sort((a, b) => a.d - b.d); // the places where people stand and look come first
  }, [trees, site, land, high]);
  return <Trees items={items} close={near} most={detail.whole} />;
}
const near = (t: Stand) => (t as Stand & { d: number }).d < 170;

function PlainWoods({ standing, turn }: { standing: Tree[]; turn: number }) {
  const [near, mid, far] = useMemo(() => {
    // the full shape only for the closest, which are the ones that can be seen well
    const close = standing.slice(0, 420).filter((t) => t.d < 160), rest = standing.slice(close.length);
    return [close, rest.filter((t) => t.d < 450), rest.filter((t) => t.d >= 450)];
  }, [standing]);
  const kit = useMemo(() => ({ near: treeGeometry([[0, 0.68, 0, 0.62], [0.42, 0.5, 0.22, 0.42], [-0.36, 0.52, 0.3, 0.44], [0.02, 0.5, -0.44, 0.42]], true, 2), mid: treeGeometry([[0.05, 0.62, 0, 0.66], [-0.3, 0.5, 0.3, 0.46]], true, 1), far: treeGeometry([[0, 0.55, 0, 0.8]], false, 1), mat: leafMaterial(turn) }), [turn]);
  useEffect(() => () => { kit.near.dispose(); kit.mid.dispose(); kit.far.dispose(); kit.mat.dispose(); }, [kit]);
  return <><Crowd trees={near} geometry={kit.near} material={kit.mat} /><Crowd trees={mid} geometry={kit.mid} material={kit.mat} /><Crowd trees={far} geometry={kit.far} material={kit.mat} /></>;
}

/* ---------- grass by the pad ---------- */

/** One tuft: seven bent blades. */
export function tuftGeometry(): THREE.BufferGeometry {
  const pos: number[] = [], shade: number[] = [], r = seeded(3);
  for (let i = 0; i < 7; i++) {
    const a = (i / 7) * Math.PI * 2 + r(), w = 0.0028 + r() * 0.002, h = 0.03 + r() * 0.04, out = 0.012 + r() * 0.03, x = Math.cos(a) * 0.012, z = Math.sin(a) * 0.012, sx = -Math.sin(a) * w, sz = Math.cos(a) * w;
    pos.push(x - sx, 0, z - sz, x + sx, 0, z + sz, x + Math.cos(a) * out, h, z + Math.sin(a) * out); shade.push(0.55, 0.55, 0.55, 0.55, 0.55, 0.55, 1.25, 1.25, 1.1);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('color', new THREE.Float32BufferAttribute(shade, 3));
  return g;
}

/**
 * How much a colour in the photograph looks like something that grows: about 0.2 for dry grass and 0.45 for a lawn, and hardly anything for concrete, asphalt, gravel
 * and bare soil, which can be a little yellow too but never green.
 */
export function growing(r: number, g: number, b: number): number { const top = Math.max(r, g, b, 1); return (Math.min(r, g) - b) / top + (1.6 * (g - r)) / top; }
/** Tufts of grass round the pad, only where the photograph shows something that grows, and never on a road. */
export function Grass({ tile, eye, relief, load, detail, roads }: { detail: Detail; roads: Network | null; tile: PlacedTile; relief: Relief; /** the spectator, whose long lens looks along the ground */ eye: Pt; load: (t: { z: number; x: number; y: number }) => Promise<HTMLImageElement | null> }) {
  const mesh = useRef<THREE.InstancedMesh>(null);
  const [found, setFound] = useState<Array<{ x: number; z: number; k: number; colour: THREE.Color }>>([]);
  useEffect(() => {
    let live = true;
    const job = startJob();
    void load(tile).then((img) => {
      const px = img && live ? pixelsOf(img, 256) : null;
      if (!px) return;
      const r = seeded(9), out: typeof found = [];
      const away = Math.hypot(eye[0], eye[1]) || 1, fx = -eye[0] / away, fz = eye[1] / away; // on past the pad, as the spectator looks
      for (let i = 0; i < (detail.real ? detail.grass * 1.6 : 8200); i++) {
        const a = r() * Math.PI * 2, d = detail.real ? 0.7 + 52 * r() ** 1.1 : 0.3 + 15 * r() ** 1.5, deep = i >= (detail.real ? detail.grass : 5200), along = -12 + 150 * r() ** 1.3, side = (r() - 0.5) * 2 * (3 + Math.max(along, 0) * 0.09);
        const x = deep ? fx * along - fz * side : Math.cos(a) * d, z = deep ? fz * along + fx * side : Math.sin(a) * d;
        if (deep && Math.hypot(x, z) < 0.5) continue;
        const u = Math.min(Math.max(Math.floor(((x - tile.west) / (tile.east - tile.west)) * 256), 0), 255), v = Math.min(Math.max(Math.floor(((tile.north + z) / (tile.north - tile.south)) * 256), 0), 255), q = (v * 256 + u) * 4;
        // the colour of the place with all that is next to it, for a single dot says little
        let sr = 0, sg = 0, sb = 0; for (let j = -1; j <= 1; j++) for (let k = -1; k <= 1; k++) { const o = (Math.min(Math.max(v + j, 0), 255) * 256 + Math.min(Math.max(u + k, 0), 255)) * 4; sr += px[o]!; sg += px[o + 1]!; sb += px[o + 2]!; }
        const R = px[q]!, G = px[q + 1]!, B = px[q + 2]!, grows = growing(sr, sg, sb);
        if (grows < 0.13 || r() > (grows - 0.13) / 0.15 + 0.1) continue;
        const l = detail.real ? 0.7 + r() * 0.38 : 0.8 + r() * 0.55;
        out.push({ x, z, k: (0.55 + r() * 0.8) * (deep ? 1 + Math.max(along, 0) * 0.02 : 1), colour: new THREE.Color().setRGB(Math.min((R * l) / 255, 1), Math.min((G * l * 1.04) / 255, 1), Math.min((B * l * 0.85) / 255, 1), THREE.SRGBColorSpace) });
      }
      setFound(out);
    }).finally(job.done);
    return () => { live = false; job.drop(); };
  }, [tile, load, eye, detail]);
  const tufts = useMemo(() => (roads ? found.filter((t) => !roads.on([t.x, -t.z], 0.5)) : found), [found, roads]);
  const geo = useMemo(tuftGeometry, []);
  useEffect(() => () => geo.dispose(), [geo]);
  useLayoutEffect(() => {
    if (!mesh.current) return;
    const o = new THREE.Object3D();
    tufts.forEach((t, i) => { o.position.set(t.x, relief(t.x, -t.z), t.z); o.rotation.y = t.k * 90; o.scale.setScalar(t.k); o.updateMatrix(); mesh.current!.setMatrixAt(i, o.matrix); mesh.current!.setColorAt(i, t.colour); });
    mesh.current.instanceMatrix.needsUpdate = true;
    if (mesh.current.instanceColor) mesh.current.instanceColor.needsUpdate = true;
  }, [tufts, relief]);
  const long = useMemo(() => (detail.real ? forEye(tufts.map((t): Tuft => { const d = Math.hypot(t.x, t.z), k = 0.24 + 0.4 * Math.min(Math.max((d - 1) / 9, 0), 1) + Math.min(d / 70, 0.6); return { x: t.x, y: relief(t.x, -t.z), z: t.z, k: Math.min(t.k, 1.5) * k, colour: t.colour }; }), [eye[0], -eye[1]]) : []), [tufts, relief, detail, eye]);
  if (0 > (relief.grass ?? 0)) return null;
  if (detail.real) return <Meadow tufts={long} />;
  return tufts.length ? <instancedMesh key={tufts.length} ref={mesh} args={[geo, undefined, tufts.length]} frustumCulled={false}><meshBasicMaterial vertexColors side={THREE.DoubleSide} toneMapped={false} /></instancedMesh> : null;
}
