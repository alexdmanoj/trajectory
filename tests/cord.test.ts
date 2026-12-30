import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { cordFor, cordLine, Strap } from '../src/ui/player/cordShape';

const V = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);
const lengthOf = (l: Float32Array) => { let s = 0; for (let i = 3; i < l.length; i += 3) s += Math.hypot(l[i]! - l[i - 3]!, l[i + 1]! - l[i - 2]!, l[i + 2]! - l[i - 1]!); return s; };
describe('the shock cord', () => {
  it('is thin elastic in a small rocket and a Kevlar strap in a big one', () => {
    expect(cordFor(0.0249).width).toBeCloseTo(0.0032, 3); expect(cordFor(0.0249).kevlar).toBe(false);
    expect(cordFor(0.1).kevlar).toBe(true); expect(cordFor(0.1).width).toBeLessThan(0.017); expect(cordFor(0.0249).width).toBeLessThan(0.0249 / 5);
  });
  it('keeps its length, loose or tight, and ends where it is tied', () => {
    const n = 72, out = new Float32Array((n + 1) * 3);
    for (const far of [0.05, 0.2, 0.33, 0.36]) for (const t of [0, 3.3]) {
      cordLine(out, n, V(0.01, 0, 0), V(0.01, far * 0.3, 0), V(0, far * 0.7, 0), V(0, far, 0), 0.37, t, 2.6, 0.4);
      expect(lengthOf(out)).toBeGreaterThan(0.37 * 0.97); expect(lengthOf(out)).toBeLessThan(0.37 * 1.03);
      expect(out[0]).toBeCloseTo(0.01, 5); expect(out[n * 3 + 1]).toBeCloseTo(far, 5);
    }
  });
  it('stays straight when it is pulled to more than its length', () => {
    const out = new Float32Array(37 * 3); cordLine(out, 36, V(0, 0, 0), V(0, 0.2, 0), V(0, 0.4, 0), V(0, 0.6, 0), 0.5, 1, 1.4, 0);
    for (let i = 0; i < 37; i++) expect(Math.hypot(out[i * 3]!, out[i * 3 + 2]!)).toBeLessThan(0.004);
  });
  it('makes a strap with no broken points, quickly enough for every picture', () => {
    const s = new Strap(72, 0.0032, 0.0009, 0.37, () => 0), t0 = performance.now();
    for (let k = 0; k < 200; k++) { cordLine(s.line, 72, V(0.01, 0, 0), V(0.01, 0.1, 0), V(0, 0.25, 0), V(0, 0.36, 0), 0.37, k / 60, 2.6, 0.4); s.lay(0.001, 1.6, 0.2); }
    const each = (performance.now() - t0) / 200; console.log(`cord: ${each.toFixed(3)} ms a picture`);
    expect(each).toBeLessThan(3); expect([...(s.geo.getAttribute('position').array as Float32Array)].every(Number.isFinite)).toBe(true);
  });
});
