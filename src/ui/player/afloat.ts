import * as THREE from 'three';
import { FLOAT_NOSE, floating, splashSize } from '../../engine/splash';

const UP = new THREE.Vector3(0, 1, 0);
const ease = (x: number, a: number, b: number) => { const t = Math.min(Math.max((x - a) / (b - a), 0), 1); return t * t * (3 - 2 * t); };

/** Something that has come down on water: when, where on the surface, how big a splash it makes, and how it lies from then on. */
export interface Afloat {
  t: number; at: THREE.Vector3; size: number;
  /** the way the canopy falls over, level */ way: THREE.Vector3;
  /** `age` seconds after it hit: the middle of it, the way its nose points, and how far it has turned from how it hit */
  pose: (age: number) => { middle: THREE.Vector3; nose: THREE.Vector3; turn: THREE.Quaternion };
}

/** `nose` and `v` (scene axes) are how it points and moves as it hits, `at` where its middle is over the water. The pose it gives back is used again at the next call. */
export function comesDown(o: { t: number; at: THREE.Vector3; nose: THREE.Vector3; v: THREE.Vector3; mass: number; long: number; r: number; wind: { x: number; z: number } }): Afloat {
  const speed = Math.max(o.v.length(), 0.5), n0 = o.nose.clone().normalize(), level = (x: number, z: number) => { const v = new THREE.Vector3(x, 0, z); return v.length() > 0.12 ? v.normalize() : null; };
  const way = level(o.wind.x, o.wind.z) ?? level(n0.x, n0.z) ?? new THREE.Vector3(1, 0, 0), over = level(n0.x, n0.z) ?? way;
  const n1 = over.clone().multiplyScalar(Math.sqrt(1 - FLOAT_NOSE ** 2)).addScaledVector(UP, FLOAT_NOSE), axis = new THREE.Vector3().crossVectors(n0, n1), angle = n0.angleTo(n1);
  if (axis.lengthSq() < 1e-8) axis.set(over.z, 0, -over.x);
  axis.normalize();
  const f = floating({ mass: o.mass, long: o.long, r: o.r, speed: Math.abs(o.v.y), nose: n0.y }), middle = new THREE.Vector3(), nose = new THREE.Vector3(), turn = new THREE.Quaternion(), size = Math.max(splashSize(o.mass, speed), o.long * 0.13, 0.05);
  return { t: o.t, at: o.at.clone().add(new THREE.Vector3(o.v.x, 0, o.v.z).multiplyScalar(0.055)), size, way, pose: (age) => {
    const { y, lay } = f.at(age), slide = (1 - Math.exp(-12 * age)) / 12, calm = ease(age, 1.5, 4);
    turn.setFromAxisAngle(axis, angle * lay + 0.035 * calm * Math.sin(age * 1.9)); nose.copy(n0).applyQuaternion(turn);
    middle.set(o.at.x + o.v.x * slide + o.wind.x * 0.02 * age, o.at.y + y + calm * Math.min(o.r * 0.35, 0.02) * Math.sin(age * 2.3 + 1), o.at.z + o.v.z * slide + o.wind.z * 0.02 * age);
    return { middle, nose, turn };
  } };
}

/** The way a canopy falls over on land: with the wind, or to one side in a calm. */
export const downwind = (wind: { x: number; z: number }): THREE.Vector3 => { const calm = Math.hypot(wind.x, wind.z); return calm > 0.12 ? new THREE.Vector3(wind.x / calm, 0, wind.z / calm) : new THREE.Vector3(1, 0, 0); };
/** How far a canopy has fallen over once what hangs from it is down, 0 to 1. */
export const canopyFall = (age: number): number => ease(age, 0.15, 2.5);
/** The way the lines run from what hung from them to the canopy, once that is down: from straight up to lying downwind, half under. */
export const linesLie = (age: number, way: THREE.Vector3, out: THREE.Vector3): THREE.Vector3 => { const a = canopyFall(age) * 1.7; return out.copy(way).multiplyScalar(Math.sin(a)).addScaledVector(UP, Math.cos(a)); };
/** An empty canopy is narrower than a full one. */
export const canopyWidth = (age: number): number => 1 - 0.36 * canopyFall(age);
