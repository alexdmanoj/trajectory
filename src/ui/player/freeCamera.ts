import * as THREE from 'three';

const to = new THREE.Vector3();
/**
 * Where the free camera really stands. `eye` is where turning round the rocket (`target`) would put it, which can be under the ground when one looks up.
 * It then stands on the ground instead, as far from the rocket as before and on the same side, and still looks the way it was turned: up into the sky.
 * `turn` is the angle round the rocket, `clear` how high above the ground it stays.
 */
export function standFree(out: THREE.Vector3, eye: THREE.Vector3, target: THREE.Vector3, turn: number, groundAt: (x: number, z: number) => number, clear: number): THREE.Vector3 {
  out.copy(eye);
  let low = groundAt(eye.x, eye.z) + clear;
  if (eye.y >= low) return out;
  const far = to.copy(eye).sub(target).length();
  for (let i = 0; i < 3; i++) { // on a slope the ground there is not as high as here
    const side = Math.sqrt(Math.max(far * far - (target.y - low) ** 2, 0));
    out.set(target.x + Math.sin(turn) * side, low, target.z + Math.cos(turn) * side); low = groundAt(out.x, out.z) + clear;
  }
  out.y = low;
  return out;
}
