import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { standFree } from '../src/ui/player/freeCamera';

const v = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);
/** The eye `far` from the rocket, turned `turn` round it and `polar` down from straight above. */
const eyeAt = (t: THREE.Vector3, far: number, turn: number, polar: number) => v(t.x + Math.sin(turn) * Math.sin(polar) * far, t.y + Math.cos(polar) * far, t.z + Math.cos(turn) * Math.sin(polar) * far);
const flat = () => 0;

describe('the free camera near the ground', () => {
  it('is left alone while it is above the ground, also right under a rocket in the air', () => {
    const t = v(3, 80, -4), under = eyeAt(t, 5, 0.7, Math.PI - 1e-6);
    expect(standFree(v(0, 0, 0), under, t, 0.7, flat, 0.4).distanceTo(under)).toBe(0);
  });
  it('never goes under the ground, keeps its distance and its side', () => {
    const t = v(1, 0.7, 2);
    for (let p = 0.1; p < Math.PI; p += 0.05) for (const turn of [-2.5, 0, 1.1, 3]) {
      const at = standFree(v(0, 0, 0), eyeAt(t, 3, turn, p), t, turn, flat, 0.4);
      expect(at.y).toBeGreaterThanOrEqual(0.4 - 1e-9); expect(at.distanceTo(t)).toBeCloseTo(3, 6);
    }
    const up = standFree(v(0, 0, 0), eyeAt(t, 3, 0, Math.PI - 1e-6), t, 0, flat, 0.4); expect(up.z - t.z).toBeGreaterThan(2.9); expect(up.x).toBeCloseTo(1, 6);
  });
  it('moves without a jump when the eye goes into the ground', () => {
    const t = v(0, 0.9, 0); let was: THREE.Vector3 | null = null;
    for (let p = 1.2; p < 3.1; p += 0.01) { const at = standFree(v(0, 0, 0), eyeAt(t, 2.5, 0.5, p), t, 0.5, flat, 0.4); if (was) expect(at.distanceTo(was)).toBeLessThan(0.03); was = at.clone(); }
  });
  it('stands on the hill there is where it stands', () => {
    const hill = (x: number, z: number) => 0.3 * z + 0.05 * x, t = v(0, 1, 0), at = standFree(v(0, 0, 0), eyeAt(t, 3, 0, 2.8), t, 0, hill, 0.4);
    expect(at.y).toBeCloseTo(hill(at.x, at.z) + 0.4, 6);
  });
});
