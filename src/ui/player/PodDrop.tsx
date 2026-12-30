import { useEffect, useMemo, useRef, type ReactNode, type RefObject } from 'react';
import * as THREE from 'three';
import { analyze } from '../../engine/analysis';
import type { NoseCone, Parachute, Rocket, StrapOn } from '../../engine/model';
import type { StagingInfo } from '../../engine/sim';
import { RocketModel } from '../RocketModel';
import { canopyFall, canopyWidth, comesDown, linesLie, type Afloat } from './afloat';
import { eyeBehind, NoseBase, TubeMouth } from './Recovery';
import type { Faller } from './Scene';
import { Splash } from './Splash';
import { drawnWater, useWaterTurn } from './water';

const UP = new THREE.Vector3(0, 1, 0);
const smooth = (k: number) => { const c = Math.min(Math.max(k, 0), 1); return c * c * (3 - 2 * c); };

/**
 * A glider's engine pod after the ejection charge has pushed it off: it starts where it sat on the glider, its nose cone comes off, and it hangs under
 * its own small parachute or streamer until it lies on the ground. `from` is where its tail was, and how it was turned, as it let go.
 */
export function PodDrop({ d, pod, from, fallers, wind, fine, canopy }: { fallers: Set<Faller>; wind: { x: number; z: number }; fine: boolean; d: StagingInfo['drops'][number]; pod: StrapOn; from: { at: THREE.Vector3; turn: THREE.Quaternion } | null; /** draws the parachute (its lines end at the group's origin) */ canopy: (chute: Parachute, group: RefObject<THREE.Group>, tether: number) => ReactNode }) {
  const piece = useMemo<Rocket>(() => ({ id: pod.id, name: pod.name, stages: [{ id: pod.id, name: pod.name, components: pod.components }] }), [pod]);
  const a = useMemo(() => analyze(piece), [piece]), L = a.length, cgTail = L - a.cg;
  const nose = pod.components[0]?.type === 'nose' ? (pod.components[0] as NoseCone) : null, tube = pod.components.find((c) => c.type === 'tube');
  const chute = pod.components.flatMap((p) => p.children).find((c): c is Parachute => c.type === 'parachute');
  const off = !!nose && !!chute, noseLen = nose?.length ?? 0, noseRocket = useMemo<Rocket | null>(() => (nose ? { id: nose.id, name: nose.name, stages: [{ id: nose.id, name: nose.name, components: [{ ...nose, children: [] }] }] } : null), [nose]);
  const cord = Math.max(L * 1.6, 0.25), short = cord * 0.5, R = tube?.type === 'tube' ? tube.outerDiameter / 2 : a.refDiameter / 2, inner = tube?.type === 'tube' ? R - tube.thickness : R * 0.9;
  const group = useRef<THREE.Group>(null), body = useRef<THREE.Group>(null), top = useRef<THREE.Group>(null), cone = useRef<THREE.Group>(null);
  const waterTurn = useWaterTurn(), over = !chute ? 0 : cord + (chute.shape === 'streamer' ? chute.stripLength ?? 0.5 : Math.max(chute.diameter * 1.1, 0.4) + chute.diameter * 0.4);
  const w = useMemo(() => ({ q: new THREE.Quaternion(), e: new THREE.Euler(), n: new THREE.Vector3(), p: new THREE.Vector3(), up: new THREE.Vector3(), e3: new THREE.Vector3(), start: null as THREE.Vector3 | null }), []);
  // where it comes down on water, if it does: hanging tail down, so its tail goes in first
  const afloat = useMemo<Afloat | null>(() => {
    const path = d.path, e = path[path.length - 1]!, b = path[Math.max(path.length - 4, 0)]!, top = drawnWater.at(e.x, e.y), dt = Math.max(e.t - b.t, 1e-3);
    if (top === null) return null;
    const v = new THREE.Vector3((e.x - b.x) / dt, (e.z - b.z) / dt, (e.y - b.y) / dt), early = Math.max(top + (chute ? cgTail : 0) - e.z, 0) / Math.max(-v.y, 0.5);
    return comesDown({ t: e.t - early, at: new THREE.Vector3(e.x - v.x * early, top, e.y - v.z * early), nose: new THREE.Vector3(0.05, 1, 0), v, mass: d.mass, long: L, r: R, wind });
  }, [d, chute, cgTail, L, R, wind, waterTurn]);
  const move = useRef<(t: number, f: Faller) => void>(() => {});
  useEffect(() => {
    const f: Faller = { t: d.t, pos: new THREE.Vector3(d.path[0]!.x, d.path[0]!.z, d.path[0]!.y), size: L, over: 0, move: (t) => move.current(t, f) };
    fallers.add(f);
    return () => { fallers.delete(f); };
  }, [d, L, fallers]);
  const calm = Math.hypot(wind.x, wind.z), blown = useMemo(() => (calm > 0.12 ? new THREE.Vector3(wind.x / calm, 0, wind.z / calm) : new THREE.Vector3(1, 0, 0)), [wind, calm]);
  move.current = (now, faller) => {
    const g = group.current, b = body.current; if (!g || !b) return;
    const swims = afloat && now > afloat.t ? now - afloat.t : 0, t = swims ? afloat!.t : now;
    const path = d.path, end = path[path.length - 1]!; g.visible = t >= d.t; if (t < d.t) return;
    let lo = 0, hi = path.length - 1; const tt = Math.min(t, end.t);
    while (hi - lo > 1) { const mid = (lo + hi) >> 1; if (path[mid]!.t <= tt) lo = mid; else hi = mid; }
    const p0 = path[lo]!, p1 = path[hi]!, f = p1.t > p0.t ? Math.min(Math.max((tt - p0.t) / (p1.t - p0.t), 0), 1) : 0, mix = (k: 'x' | 'y' | 'z' | 'th') => p0[k] + (p1[k] - p0[k]) * f;
    const age = t - d.t, down = t >= end.t, open = chute ? smooth((age - 0.25) / 0.6) : 0;
    // it turns from the way the glider was going to hanging from its cord, swinging a little; without a parachute it tumbles as simulated
    w.e.set(chute && !down ? 0.13 * open * Math.sin(age * 2.3) : 0, 0, chute && !down ? -mix('th') * (1 - open) - 0.1 * open * Math.sin(age * 1.7 + 0.6) : -mix('th'), 'ZYX'); w.q.setFromEuler(w.e);
    if (from) w.q.slerpQuaternions(from.turn, w.q, smooth(age / 0.7));
    w.n.set(0, 1, 0).applyQuaternion(w.q); w.p.set(mix('x'), mix('z'), mix('y')).addScaledVector(w.n, -cgTail);
    // the simulation lets it go from the glider's centre of gravity: it leaves from where it really sat, and joins that path in the next second
    if (from) { w.start ??= new THREE.Vector3(path[0]!.x, path[0]!.z, path[0]!.y).addScaledVector(new THREE.Vector3(0, 1, 0).applyQuaternion(from.turn), -cgTail).sub(from.at).negate(); w.p.addScaledVector(w.start, Math.exp(-age * 2.2)); }
    w.p.y = Math.max(w.p.y, end.z + (down ? R : 0));
    if (swims) { const r = afloat!.pose(swims); w.q.setFromUnitVectors(UP, r.nose); w.n.copy(r.nose); w.p.copy(r.middle).addScaledVector(r.nose, -L / 2); }
    const lain = swims || Math.max(now - end.t, 0), low = (swims ? afloat!.at.y : end.z) + 0.01;
    faller.pos.copy(w.p).addScaledVector(w.n, L / 2); faller.over = over * open * (1 - 0.8 * canopyFall(lain));
    g.position.copy(w.p); b.quaternion.copy(w.q);
    const c = top.current, out = chute ? 1 - Math.exp(-age * 8) : 0;
    if (c) {
      c.visible = open > 0.001; c.userData.f = Math.max(open, 0.001); c.userData.t = now;
      if (lain > 0) linesLie(lain, afloat ? afloat.way : blown, w.up); else w.up.copy(UP); // straight above its open end, and beside it once it is down
      c.position.copy(w.n).multiplyScalar(off ? L - noseLen : L).addScaledVector(w.up, cord); c.position.y += (low - w.p.y - c.position.y) * canopyFall(lain);
      if (lain > 0) { w.e3.copy(w.n).multiplyScalar(off ? L - noseLen : L); w.up.copy(c.position).sub(w.e3).normalize(); c.position.copy(w.e3).addScaledVector(w.up, cord); } // its cord still ends at the pod
      c.quaternion.setFromUnitVectors(UP, w.up); const slack = canopyWidth(lain); c.scale.set(slack, 1, slack);
    }
    const k = cone.current;
    if (k) {
      k.visible = off; const swing = 0.3 + 0.1 * Math.sin(age * 2.9);
      if (down || swims) { k.position.set(R * 6, low - 0.01 - g.position.y + (swims ? 0 : (nose?.baseDiameter ?? 0) / 2), R * 5); k.rotation.set(Math.PI / 2, 0, 0.8); return; }
      const away = short + eyeBehind(nose!) + noseLen / 2; // it hangs tip down on its own end of the cord
      w.p.copy(w.n).multiplyScalar(L - noseLen / 2 + 0.2 * out).lerp(new THREE.Vector3(Math.sin(swing) * away, L - noseLen + cord - Math.cos(swing) * away, 0), smooth(age / 0.7));
      k.position.copy(w.p); k.rotation.set(0, 0, (Math.PI + swing) * smooth(age / 0.7));
    }
  };
  return (
    <>
    <group ref={group} visible={false}>
      <group ref={body}>
        <RocketModel rocket={piece} anchor="tail" hideId={off ? nose!.id : undefined} />
        {off && <group position={[0, L - noseLen, 0]}><TubeMouth outer={R} inner={inner} depth={R * 4} diameter={R * 2} /></group>}
      </group>
      {off && noseRocket && <group ref={cone}><RocketModel rocket={noseRocket} /><group position={[0, -noseLen / 2, 0]}><NoseBase nose={nose!} colour={nose!.color ?? '#f6f5f2'} /></group></group>}
      {chute && canopy(chute, top, cord)}
    </group>
    {afloat && <Splash of={afloat} wind={wind} fine={fine} />}
    </>
  );
}
