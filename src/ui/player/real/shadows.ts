import { useEffect, type RefObject } from 'react';
import * as THREE from 'three';
import { lamp } from './light';

/** Everything that stands still and throws a shadow, with the plain material it is drawn in for that. */
const casters = new Map<THREE.Mesh, THREE.Material>();
const LAYER = 5;
const state = { stale: true, /** the two places where the finest shadows are: the pad and the landing spot */ a: new THREE.Vector3(), b: new THREE.Vector3() };

export function shadowsAt(pad: THREE.Vector3, down: THREE.Vector3) { state.a.copy(pad); state.b.copy(down); state.stale = true; }
export const shadowsStale = () => { state.stale = true; };
export const plainCaster = new THREE.MeshBasicMaterial({ colorWrite: false, side: THREE.DoubleSide });

/** Adds a mesh to those that throw a shadow, for as long as it is there. `key` changes when its shape does. */
export function useCaster(ref: RefObject<THREE.Mesh>, key: unknown, material: THREE.Material | null = plainCaster) {
  useEffect(() => {
    const m = ref.current;
    if (!m || !material) return;
    casters.set(m, material); m.layers.enable(LAYER); state.stale = true;
    return () => { casters.delete(m); state.stale = true; };
  }, [ref, material, key]);
}

/**
 * The shadows of hills, houses and trees. The sun and all of these stand still during a flight, so each picture is drawn once and then only read,
 * instead of sixty times a second.
 */
export class Shadows {
  private sets: Array<{ target: THREE.WebGLRenderTarget; camera: THREE.OrthographicCamera; half: number; deep: number; matrix: THREE.Matrix4; at: () => THREE.Vector3 }>;
  private drawn = 0;
  constructor(size: number) {
    const make = (half: number, deep: number, matrix: THREE.Matrix4, at: () => THREE.Vector3) => {
      const target = new THREE.WebGLRenderTarget(size, size, { depthTexture: new THREE.DepthTexture(size, size, THREE.FloatType) }), d = target.depthTexture!;
      d.compareFunction = THREE.LessEqualCompare; d.minFilter = d.magFilter = THREE.LinearFilter;
      const camera = new THREE.OrthographicCamera(-half, half, half, -half, 1, deep * 2); camera.layers.set(LAYER);
      return { target, camera, half, deep, matrix, at };
    };
    this.sets = [make(210, 900, lamp.shadeMA.value, () => state.a), make(210, 900, lamp.shadeMB.value, () => state.b), make(3400, 6000, lamp.shadeMC.value, () => state.b)];
    lamp.shadeTexel.value = 1 / size; state.stale = true;
  }
  /** Draws them again when something was added or the sun has moved, but not more than a few times a second. */
  update(gl: THREE.WebGLRenderer, scene: THREE.Scene, now: number) {
    if (!state.stale || now - this.drawn < 350) return false;
    this.drawn = now; state.stale = false;
    const worn = [...casters.keys()].map((m) => [m, m.material] as const), auto = gl.shadowMap.autoUpdate, back = scene.background, env = scene.environment;
    for (const [m, c] of casters) m.material = c;
    gl.shadowMap.autoUpdate = false; scene.background = null; scene.environment = null;
    const mid = state.a.clone().add(state.b).multiplyScalar(0.5);
    this.sets.forEach((s, i) => {
      const at = i === 2 ? mid : s.at(), half = i === 2 ? Math.max(s.half, state.a.distanceTo(state.b) / 2 + 1500) : s.half, c = s.camera;
      if (i !== 1) lamp.shadeSpan.value.setComponent(i ? 1 : 0, half * 2);
      c.left = c.bottom = -half; c.right = c.top = half; c.updateProjectionMatrix();
      c.position.copy(at).addScaledVector(lamp.sunDir.value, s.deep); c.up.set(0, 1, 0); c.lookAt(at); c.updateMatrixWorld();
      gl.setRenderTarget(s.target); gl.clear(); gl.render(scene, c);
      s.matrix.makeTranslation(0.5, 0.5, 0.5).multiply(new THREE.Matrix4().makeScale(0.5, 0.5, 0.5)).multiply(c.projectionMatrix).multiply(c.matrixWorldInverse);
    });
    gl.setRenderTarget(null); gl.shadowMap.autoUpdate = auto; scene.background = back; scene.environment = env;
    for (const [m, was] of worn) m.material = was;
    lamp.shadeA.value = this.sets[0]!.target.depthTexture; lamp.shadeB.value = this.sets[1]!.target.depthTexture; lamp.shadeC.value = this.sets[2]!.target.depthTexture; lamp.shaded.value = 1;
    return true;
  }
  dispose() { lamp.shaded.value = 0; for (const s of this.sets) { s.target.depthTexture?.dispose(); s.target.dispose(); } }
}
