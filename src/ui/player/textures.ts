import * as THREE from 'three';
import { seeded } from '../../engine/land';

/** Textures drawn on a canvas when they are first needed: no downloads, and the same every time. */
export interface Skin { map: THREE.CanvasTexture; rough: THREE.CanvasTexture; normal: THREE.CanvasTexture }

/** Seamless layered noise, 0 to 1, N x N. `octaves` are [cells across, amount]. */
export function tileNoise(N: number, seed: number, octaves: Array<[number, number]>): Float32Array {
  const v = new Float32Array(N * N), r = seeded(seed);
  for (const [cells, amount] of octaves) {
    const g = Float32Array.from({ length: cells * cells }, () => r()), s = N / cells;
    for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
      const gx = x / s, gy = y / s, i = Math.floor(gx), j = Math.floor(gy), u = gx - i, w = gy - j, a = u * u * (3 - 2 * u), b = w * w * (3 - 2 * w), at = (p: number, q: number) => g[(q % cells) * cells + (p % cells)]!;
      v[y * N + x]! += amount * ((at(i, j) * (1 - a) + at(i + 1, j) * a) * (1 - b) + (at(i, j + 1) * (1 - a) + at(i + 1, j + 1) * a) * b);
    }
  }
  let lo = Infinity, hi = -Infinity;
  for (const x of v) { lo = Math.min(lo, x); hi = Math.max(hi, x); }
  for (let i = 0; i < v.length; i++) v[i] = (v[i]! - lo) / (hi - lo || 1);
  return v;
}

export function canvasOf(N: number, colour: (i: number, x: number, y: number) => [number, number, number, number?], srgb = true, repeat = true): THREE.CanvasTexture {
  const c = document.createElement('canvas'); c.width = c.height = N;
  const g = c.getContext('2d')!, img = g.createImageData(N, N);
  for (let i = 0; i < N * N; i++) { const [R, G, B, A = 255] = colour(i, i % N, Math.floor(i / N)); img.data[i * 4] = R; img.data[i * 4 + 1] = G; img.data[i * 4 + 2] = B; img.data[i * 4 + 3] = A; }
  g.putImageData(img, 0, 0);
  const t = new THREE.CanvasTexture(c);
  if (srgb) t.colorSpace = THREE.SRGBColorSpace;
  if (repeat) t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.anisotropy = 8;
  return t;
}

/** Turns heights (0 to 1) into a normal map. */
export function normalsOf(h: Float32Array, N: number, strength: number): THREE.CanvasTexture {
  return canvasOf(N, (_, x, y) => {
    const at = (a: number, b: number) => h[((b + N) % N) * N + ((a + N) % N)]!;
    const dx = (at(x - 1, y) - at(x + 1, y)) * strength, dy = (at(x, y + 1) - at(x, y - 1)) * strength, l = Math.hypot(dx, dy, 1);
    return [(dx / l) * 127 + 128, (dy / l) * 127 + 128, (1 / l) * 127 + 128];
  }, false);
}

const mix = (a: number, b: number, k: number) => a + (b - a) * k;
const cache = new Map<string, unknown>();
export function once<T>(name: string, make: () => T): T { if (!cache.has(name)) cache.set(name, make()); return cache.get(name) as T; }

/** Short grass with bare patches, brown bits and blades lying every way. */
export const grassSkin = (): Skin => once('grass', () => {
  const N = 512, base = tileNoise(N, 21, [[5, 0.5], [13, 0.45], [37, 0.4], [97, 0.35]]), h = tileNoise(N, 22, [[60, 0.5], [128, 0.8]]), r = seeded(23), tone = new Float32Array(N * N);
  for (let k = 0; k < 15000; k++) { // blades
    const a = r() * Math.PI * 2, len = 5 + r() * 15, up = r(), light = (r() - 0.42) * 0.6; let x = r() * N, y = r() * N, turn = a;
    for (let s = 0; s < len; s++) { const i = (Math.floor(y + N) % N) * N + (Math.floor(x + N) % N); h[i] = Math.max(h[i]!, 0.35 + up * 0.65 * (1 - s / len / 2)); tone[i] = light * (0.5 + s / len); x += Math.cos(turn); y += Math.sin(turn); turn += (r() - 0.5) * 0.2; }
  }
  const map = canvasOf(N, (i) => {
    const b = base[i]!, l = 0.62 + 0.3 * h[i]! + tone[i]! * 0.5, dry = Math.min(Math.max((b - 0.55) * 2.4, 0), 1), soil = Math.min(Math.max((0.23 - b) * 6, 0), 1) * (1 - h[i]! * 0.6);
    return [mix(mix(116, 164, dry), 118, soil) * l * 1.25, mix(mix(131, 152, dry), 100, soil) * l * 1.25, mix(mix(74, 100, dry), 76, soil) * l * 1.2];
  });
  return { map, rough: canvasOf(N, (i) => { const v = 205 + 50 * (1 - h[i]!); return [v, v, v]; }, false), normal: normalsOf(h, N, 2.2) };
});

/** Paint that has been through a fire: soot in smears, blisters and scratches. White where it is clean, so the paint's own colour shows. */
export const burntSkin = (): Skin => once('burnt', () => {
  const N = 256, a = tileNoise(N, 41, [[3, 0.7], [9, 0.5], [31, 0.3], [90, 0.2]]), h = tileNoise(N, 42, [[14, 0.5], [40, 0.5], [128, 0.4]]);
  const soot = (i: number) => Math.min(Math.max((a[i]! - 0.46) * 3.2, 0), 1);
  return {
    map: canvasOf(N, (i) => { const k = soot(i), v = 1 - 0.12 * h[i]!; return [mix(255, 34, k) * v, mix(255, 30, k) * v, mix(255, 28, k) * v]; }),
    rough: canvasOf(N, (i) => { const v = mix(120, 245, soot(i)); return [v, v, v]; }, false),
    normal: normalsOf(h, N, 1.6),
  };
});

/** Churned earth: clods, stones and crumbs. */
export const soilSkin = (): Skin => once('soil', () => {
  const N = 256, h = tileNoise(N, 51, [[6, 0.4], [17, 0.5], [44, 0.5], [110, 0.35]]), t = tileNoise(N, 52, [[8, 0.5], [30, 0.4]]);
  return {
    map: canvasOf(N, (i) => { const l = 0.45 + 0.75 * h[i]!, k = t[i]!; return [mix(92, 122, k) * l, mix(77, 104, k) * l, mix(61, 84, k) * l]; }),
    rough: canvasOf(N, (i) => { const v = 225 + 30 * h[i]!; return [v, v, v]; }, false), normal: normalsOf(h, N, 3),
  };
});

/** The burnt patch round a crash: soot thrown out in streaks, thinning to nothing. Not repeating. */
export const scorchMap = (): THREE.CanvasTexture => once('scorch', () => {
  const N = 512, n = tileNoise(N, 61, [[6, 0.5], [18, 0.5], [60, 0.5]]), ray = tileNoise(256, 62, [[9, 0.6], [26, 0.6], [70, 0.5]]);
  return canvasOf(N, (i, x, y) => {
    const u = (x / N) * 2 - 1, v = (y / N) * 2 - 1, d = Math.hypot(u, v), a = Math.floor(((Math.atan2(v, u) / Math.PI + 1) / 2) * 255.9), s = ray[a]! * 0.7 + n[i]! * 0.3;
    const reach = 0.34 + 0.62 * s, k = Math.min(Math.max((reach - d) / (0.1 + 0.3 * s), 0), 1) * (d < 0.97 ? 1 : 0), ash = Math.max(n[i]! - 0.68, 0) * 2.2 * (d < 0.4 ? 1 : 0.3);
    const c = 17 + ash * 120;
    return [c * 1.06, c, c * 0.95, 255 * k * (0.7 + 0.3 * n[i]!)];
  }, true, false);
});

/** Small waves, for water. */
export const waveNormal = (): THREE.CanvasTexture => once('waves', () => normalsOf(tileNoise(256, 71, [[5, 0.6], [12, 0.5], [29, 0.35], [70, 0.2]]), 256, 1.4));
