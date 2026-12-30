import * as THREE from 'three';
import { analyze } from '../../engine/analysis';
import { glideParts } from '../../engine/glider';
import { parentRadius } from '../../engine/geometry';
import type { Rocket, StrapOn } from '../../engine/model';
import { sampleAttitude, sampleTrack, SETTLE, type Sample } from '../../engine/playback';
import type { FlightTrack } from '../../engine/sim';

/**
 * How a glider lies in the air, and on the ground once it is down. The simulation follows its centre of gravity and the way its nose and its back point;
 * the picture also has to keep its wing tips and its fin out of the grass, and to let it slide to a stop and lean over on one wing tip.
 */
const DEG = Math.PI / 180;

/** Where the nozzle of an engine pod is: how far above the glider's tail, and how far out on its back. */
export function podNozzle(r: Rocket, pod: StrapOn): { up: number; back: number } {
  const a = analyze(r), end = pod.components[pod.components.length - 1]!;
  return { up: a.length - ((a.layout[end.id]?.x ?? 0) + end.length), back: Math.sin((pod.angle ?? 0) * DEG) * pod.radialOffset };
}

export interface GliderBody { /** its outermost points, from the tail: +Y to the nose, -Z to its back */ points: THREE.Vector3[]; /** which way is up when it lies on the ground, leaning to the left and to the right */ rest: [THREE.Vector3, THREE.Vector3]; /** how wide it is */ wide: number }

export function gliderBody(r: Rocket): GliderBody {
  const a = analyze(r), L = a.length, points = [new THREE.Vector3(0, L, 0), new THREE.Vector3(0, 0, 0)];
  let cg = new THREE.Vector3(0, L - a.cg, 0), heft = 0;
  for (const { f, host } of glideParts(r)) {
    const x = a.parts.find((p) => p.id === f.id)?.x ?? 0, R = parentRadius(host, Math.min(Math.max(x + f.rootChord / 2 - (a.layout[host.id]?.x ?? 0), 0), host.length)), out = R + f.span;
    const turns = f.glide === 'fin' ? [(f.angle ?? 0) * DEG] : [(f.dihedral ?? 0) * DEG, Math.PI - (f.dihedral ?? 0) * DEG];
    for (const t of turns) for (const back of [f.sweep, f.sweep + f.tipChord]) points.push(new THREE.Vector3(Math.cos(t) * out, L - x - back, -Math.sin(t) * out));
    if (f.glide === 'wing') heft = Math.sin((f.dihedral ?? 0) * DEG) * out * 0.2;
  }
  cg = cg.setZ(-heft);
  return { points, wide: 2 * Math.max(...points.map((p) => Math.abs(p.x))), rest: [lies(points, cg, -1), lies(points, cg, 1)] };
}

/** It rests on three of its points, with its weight between them: the ones that leave it the most upright, leaning to the side `s`. */
function lies(points: THREE.Vector3[], cg: THREE.Vector3, s: 1 | -1): THREE.Vector3 {
  const back = new THREE.Vector3(0, 0, -1), up = new THREE.Vector3(), e = new THREE.Vector3(), d = new THREE.Vector3(), best = back.clone();
  let most = 0.3;
  const n = points.length;
  for (let i = 0; i < n; i++) for (let j = i + 1; j < n; j++) for (let k = j + 1; k < n; k++) {
    const A = points[i]!, B = points[j]!, C = points[k]!;
    up.crossVectors(e.subVectors(B, A), d.subVectors(C, A)); if (up.lengthSq() < 1e-10) continue;
    up.normalize(); if (up.dot(back) < 0) up.negate();
    const score = up.dot(back) + (up.x * s > 1e-4 ? 0 : -0.02); // up leans to -s·X when it lies on the tip at +s·X
    if (score <= most || points.some((p) => d.subVectors(p, A).dot(up) < -1e-4)) continue;
    // is its weight over the triangle?
    const inside = [[A, B], [B, C], [C, A]].map(([p, q]) => e.subVectors(q!, p!).cross(d.subVectors(cg, p!)).dot(up));
    if (inside.some((v) => v > 1e-7) && inside.some((v) => v < -1e-7)) continue;
    most = score; best.copy(up);
  }
  return best;
}

const ROCK = new THREE.Quaternion(), Y = new THREE.Vector3(0, 1, 0), M = new THREE.Matrix4(), M2 = new THREE.Matrix4(), X = new THREE.Vector3(), N = new THREE.Vector3(), Z = new THREE.Vector3(), P = new THREE.Vector3();
/** The model's turn for a nose and a back that point these ways (in the simulator's axes: along the wind, to the right of it, up). */
export function turnOf(nose: readonly number[], back: readonly number[], out = new THREE.Quaternion()): THREE.Quaternion {
  N.set(nose[0]!, nose[2]!, nose[1]!).normalize(); Z.set(-back[0]!, -back[2]!, -back[1]!); Z.addScaledVector(N, -Z.dot(N)).normalize(); X.crossVectors(N, Z);
  return out.setFromRotationMatrix(M.makeBasis(X, N, Z));
}

/** Lying on the ground with its nose still pointing the way it was, or level on the water. */
function lying(body: GliderBody, end: THREE.Quaternion, wet: boolean): THREE.Quaternion {
  const nose = Y.clone().applyQuaternion(end), wing = new THREE.Vector3(1, 0, 0).applyQuaternion(end), up = wet ? new THREE.Vector3(0, 0, -1) : body.rest[wing.y < 0 ? 1 : 0];
  const f = Y.clone().addScaledVector(up, -up.y).normalize(), ahead = nose.setY(0).lengthSq() > 1e-6 ? nose.normalize() : new THREE.Vector3(1, 0, 0);
  M.makeBasis(new THREE.Vector3().crossVectors(up, f), up, f); M2.makeBasis(new THREE.Vector3().crossVectors(Y, ahead), Y, ahead);
  return new THREE.Quaternion().setFromRotationMatrix(M2.multiply(M.transpose()));
}

const FRICTION = 0.8 * 9.81; // grass stops a light glider quickly
export class GliderPose {
  q = new THREE.Quaternion(); nose = new THREE.Vector3(); tail = new THREE.Vector3();
  private rest: THREE.Quaternion; private end: THREE.Quaternion; private lifted = 0;
  constructor(readonly body: GliderBody, readonly tr: FlightTrack, readonly tEnd: number, readonly endV: { x: number; y: number }, /** it comes down on water, and floats */ readonly wet = false) {
    const e = sampleAttitude(tr, tEnd)!; this.end = turnOf(e.nose, e.back); this.rest = lying(body, this.end, wet);
  }
  /** The lowest point of it at a moment. */
  static low(body: GliderBody, tr: FlightTrack, t: number): number {
    const w = sampleAttitude(tr, t)!, s = sampleTrack(tr, t), q = turnOf(w.nose, w.back), y = s.z - s.cgTail * P.set(0, 1, 0).applyQuaternion(q).y;
    return y + Math.min(...body.points.map((p) => P.copy(p).applyQuaternion(q).y));
  }
  /** `base` is the height of the ground, or null while it cannot touch it. */
  at(t: number, s: Sample, base: number | null): this {
    const { q, nose, tail } = this, late = t - this.tEnd;
    let slide = 0;
    if (late > 0) {
      const v = Math.hypot(this.endV.x, this.endV.y), brake = FRICTION * (this.wet ? 2 : 1), stop = Math.min(late, v / brake); slide = v > 0.01 ? (stop - (brake * stop * stop) / (2 * v)) : 0;
      const k = Math.min(late / (SETTLE * 0.55), 1); q.slerpQuaternions(this.end, this.rest, k * k * (3 - 2 * k));
    } else { const a = sampleAttitude(this.tr, t)!; turnOf(a.nose, a.back, q); }
    nose.set(0, 1, 0).applyQuaternion(q);
    tail.set(s.x + this.endV.x * slide, s.z, s.y + this.endV.y * slide).addScaledVector(nose, -s.cgTail);
    if (base !== null && this.wet) {
      if (late > 0) { const k = 1 - Math.exp(-late * 2.6); tail.y += (base + 0.004 + 0.005 * Math.sin(late * 2.1) - tail.y - (nose.y * this.body.points[0]!.y) / 2) * k; q.premultiply(ROCK.setFromAxisAngle(nose, 0.05 * k * Math.sin(late * 1.6))); }
    } else if (base !== null) {
      let low = Infinity; for (const p of this.body.points) low = Math.min(low, P.copy(p).applyQuaternion(q).y + tail.y);
      this.lifted = late > 0 ? base - low : Math.max(base - low, 0); tail.y += this.lifted;
    }
    return this;
  }
}
