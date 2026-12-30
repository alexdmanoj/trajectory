import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { WIDE_MAX, WIDE_MIN, wideAnchor, wideDistance, wideFrame, wideHeight, wideNear, wideWay } from '../src/ui/player/wideView';

/** Both ends of the picture, from -1 to 1, as a real camera draws them. */
function picture(rocket: [number, number, number], landing: [number, number], down: number, aspect: number, length = 0.5) {
  const way = wideWay([70, 100], landing, Math.max(rocket[1], 100)), near = wideNear(length), [ax, az] = wideAnchor(landing, down), anchor = [ax, 0, az] as const, d = wideDistance(anchor, rocket, way, near, aspect);
  const eye = [ax + way[0] * d, wideHeight(d, near), az + way[1] * d] as const, f = wideFrame(eye, anchor, rocket, aspect), cam = new THREE.PerspectiveCamera(f.fov, aspect, 0.01, 1e6);
  cam.position.set(...eye); cam.lookAt(eye[0] + Math.sin(f.yaw) * Math.cos(f.pitch), eye[1] + Math.sin(f.pitch), eye[2] + Math.cos(f.yaw) * Math.cos(f.pitch)); cam.updateMatrixWorld(); cam.updateProjectionMatrix();
  return { ground: new THREE.Vector3(...anchor).project(cam), rocket: new THREE.Vector3(...rocket).project(cam), fov: f.fov, eye, d };
}

describe('full ground view', () => {
  it('keeps the rocket and the ground in the picture, on the pad and kilometres up', () => {
    for (const aspect of [0.5, 1, 1.78, 2.4]) for (const h of [0, 1, 5, 20, 80, 360, 1500, 6000]) for (const off of [0, 0.2, 1, 2]) for (const turn of [0, 1, 2.2, 4, 5.5]) {
      const x = Math.cos(turn) * off * h, z = Math.sin(turn) * off * h;
      for (const down of [0, 0.5, 1]) {
        const p = picture([x, h, z], [x, z], down, aspect), what = JSON.stringify({ aspect, h, off, turn, down, p });
        for (const q of [p.ground, p.rocket]) { expect(Math.abs(q.x), what).toBeLessThan(0.9); expect(Math.abs(q.y), what).toBeLessThan(0.9); expect(q.z, what).toBeLessThan(1); }
        expect(p.fov).toBeGreaterThanOrEqual(WIDE_MIN - 1e-6); expect(p.fov).toBeLessThanOrEqual(WIDE_MAX + 1e-6); expect(p.eye[1]).toBeGreaterThan(1.6);
      }
    }
  });
  it('starts close to the pad and moves without jumps', () => {
    let last = picture([0, 0, 0], [30, 10], 0, 1.78); expect(last.d).toBeCloseTo(8, 0);
    for (let h = 0.5; h < 400; h += 0.5) { const p = picture([h * 0.1, h, 0], [30, 10], 0, 1.78); expect(p.d - last.d).toBeLessThan(0.7); expect(Math.abs(p.fov - last.fov)).toBeLessThan(4); last = p; }
  });
});
