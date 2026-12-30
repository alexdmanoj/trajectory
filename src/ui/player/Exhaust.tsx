import { useFrame } from '@react-three/fiber';
import { useEffect, useMemo, useRef } from 'react';
import * as THREE from 'three';
import smokeUrl from '../../assets/smoke.webp';
import { getMotor, thrustAt, type Motor } from '../../engine/motors';
import { indexAt } from '../../engine/playback';
import { flameLength, plumeLook, smokeWidth, type PlumeLook, type RGB } from '../../engine/plume';
import { delayOf, delaySmokeEnds } from '../../engine/staging';
import type { Rocket } from '../../engine/model';
import { motorMounts } from '../../engine/model';
import { podOf } from '../../engine/glider';
import { podNozzle } from './gliderPose';
import type { SimResult, StagingInfo } from '../../engine/sim';
import { useSceneClock } from './sceneInput';
import { mood, wisps } from './real/light';

export const LOG = { vp: '#include <common>\n#include <logdepthbuf_pars_vertex>\n', v: '\n#include <logdepthbuf_vertex>\n', fp: '#include <logdepthbuf_pars_fragment>\n', f: '\n#include <logdepthbuf_fragment>\n' };
export const clamp = (x: number, a: number, b: number) => Math.min(Math.max(x, a), b);
export const ease = (x: number, a: number, b: number) => { const t = clamp((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };
/** A steady random number for each whole number, so scrubbing back shows the same smoke. */
export const rnd = (i: number, k: number) => { const s = Math.sin(i * 127.1 + k * 311.7) * 43758.5453; return s - Math.floor(s); };

export interface FlameSpec { key: string; motor: Motor; tIgn: number; stageId: string; strapOnId: string | null; /** back end of the motor, from the nose tip */ x: number; at: [number, number]; dia: number }

const SPARKS = 80;

/** Glowing gas in a cylinder that hangs down from y = 0 to -1, looked through step by step. */
export const flameMaterial = (look: Pick<PlumeLook, 'core' | 'mid' | 'edge' | 'knots'>, steps: number) => wisps.add(new THREE.ShaderMaterial({
  transparent: true, depthWrite: false, blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor, blendSrcAlpha: THREE.OneFactor, blendDstAlpha: THREE.OneMinusSrcAlphaFactor,
  defines: { STEPS: steps },
  uniforms: { hot: mood.hot, time: { value: 0 }, slim: { value: 6 }, start: { value: 0.3 }, power: { value: 1 }, knots: { value: look.knots }, core: { value: new THREE.Vector3(...look.core) }, mid: { value: new THREE.Vector3(...look.mid) }, edge: { value: new THREE.Vector3(...look.edge) } },
  vertexShader: `${LOG.vp}varying vec3 at; varying vec3 eye; void main(){ at = position; eye = (inverse(modelMatrix) * vec4(cameraPosition, 1.0)).xyz; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);${LOG.v}}`,
  fragmentShader: `${LOG.fp}varying vec3 at; varying vec3 eye; uniform float hot, time, slim, start, power, knots; uniform vec3 core, mid, edge;
    float h3(vec3 p){ p = fract(p * vec3(0.1031, 0.1030, 0.0973)); p += dot(p, p.yxz + 33.33); return fract((p.x + p.y) * p.z); }
    float n3(vec3 p){ vec3 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
      return mix(mix(mix(h3(i), h3(i + vec3(1,0,0)), f.x), mix(h3(i + vec3(0,1,0)), h3(i + vec3(1,1,0)), f.x), f.y), mix(mix(h3(i + vec3(0,0,1)), h3(i + vec3(1,0,1)), f.x), mix(h3(i + vec3(0,1,1)), h3(i + vec3(1,1,1)), f.x), f.y), f.z); }
    void main(){${LOG.f}
      vec3 d = normalize(at - eye);
      // where the line of sight leaves the cylinder
      float a = dot(d.xz, d.xz), b = dot(at.xz, d.xz), side = a > 1e-6 ? (-b + sqrt(max(b * b - a * (dot(at.xz, at.xz) - 1.0), 0.0))) / a : 1e3;
      float cap = d.y > 1e-5 ? -at.y / d.y : (d.y < -1e-5 ? (-1.0 - at.y) / d.y : 1e3);
      float far = min(side, cap), dt = far / float(STEPS), s = dt * fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715))));
      vec3 light = vec3(0.0); float clear = 1.0;
      for (int i = 0; i < STEPS; i++) {
        vec3 p = at + d * s; s += dt;
        float y = clamp(-p.y, 0.0, 1.0), rho = length(p.xz);
        vec3 q = vec3(p.x * 1.6, y * slim * 1.15 + time * -9.0, p.z * 1.6);
        float n = n3(q) * 0.55 + n3(q * 2.3 + 7.0) * 0.3 + n3(q * 5.1 + 3.0) * 0.15;
        float w = mix(start, 0.62, smoothstep(0.0, 0.32, y)) * mix(1.0, 0.42, smoothstep(0.35, 1.0, y));
        w *= 1.0 + (n - 0.5) * 1.5 * smoothstep(0.02, 0.4, y);
        float body = smoothstep(w, w * 0.25, rho), along = 1.0 - smoothstep(0.42, 1.0, y + (n - 0.5) * 0.7);
        float heat = body * along * mix(1.0, 0.62, y);
        float inner = smoothstep(w * 0.7, 0.0, rho) * (1.0 - smoothstep(0.22, 0.8, y + (n - 0.5) * 0.5));
        float knot = knots * exp(-y * 4.0) * pow(0.5 + 0.5 * cos(y * slim * 7.0), 4.0) * smoothstep(w * 0.45, 0.0, rho);
        vec3 c = mix(edge, mid, smoothstep(0.12, 0.6, heat)); c = mix(c, core, clamp(inner * 1.25 + knot, 0.0, 1.0));
        float dens = (heat * 1.7 + inner * 4.0 + knot * 5.0) * power, stepA = 1.0 - exp(-dens * dt * 2.6);
        light += clear * stepA * c * (0.72 + 0.5 * n + inner * 0.6); clear *= 1.0 - stepA * 0.92;
      }
      float al = 1.0 - clear;
      light = min(light, vec3(1.0)); gl_FragColor = vec4(pow(light, vec3(2.2)) * hot, al * 0.86); if (hot > 1.0) gl_FragColor.a *= 0.8;
      #include <colorspace_fragment>
    }`,
}));


/**
 * One motor's flame: a small volume of glowing gas behind the nozzle that is looked through step by step, so it is right from every side, even
 * from straight behind. It shows while the motor burns and is still on the rocket. `room` is the clear space under the rocket (the pad stops it).
 */
export function Flame({ spec, info, lengths, cfgRef, room, fine }: { spec: FlameSpec; info: StagingInfo; lengths: number[]; cfgRef: React.MutableRefObject<number>; room: React.MutableRefObject<number>; fine: boolean }) {
  const g = useRef<THREE.Group>(null);
  const clock = useSceneClock();
  const look = useMemo(() => plumeLook(spec.motor), [spec.motor]);
  const paper = spec.motor.type === 'SU' && look.knots === 0;
  const geo = useMemo(() => { const c = new THREE.CylinderGeometry(1, 1, 1, 24, 1); c.translate(0, -0.5, 0); return c; }, []);
  const mat = useMemo(() => flameMaterial(look, fine ? 22 : 12), [look, fine]);
  const sparks = useMemo(() => { const b = new THREE.BufferGeometry(); b.setAttribute('position', new THREE.BufferAttribute(new Float32Array(SPARKS * 6), 3)); b.setAttribute('color', new THREE.BufferAttribute(new Float32Array(SPARKS * 8), 4)); return b; }, []);
  useEffect(() => () => { geo.dispose(); sparks.dispose(); }, [geo, sparks]);
  useEffect(() => () => mat.dispose(), [mat]);
  const vol = useRef<THREE.Mesh>(null), line = useRef<THREE.LineSegments>(null);
  useFrame(() => {
    const grp = g.current, v = vol.current;
    if (!grp || !v) return;
    const cfg = info.configs[cfgRef.current], t = clock.t;
    const attached = !!cfg && !cfg.removedStageIds.includes(spec.stageId) && !(spec.strapOnId && cfg.removedStrapOnIds.includes(spec.strapOnId));
    const F = attached ? thrustAt(spec.motor, t - spec.tIgn) : 0;
    const flick = 1 + 0.06 * Math.sin(t * 171) + 0.05 * Math.sin(t * 97 + 1);
    const full = flameLength(F, look) * flick, len = Math.min(full, Math.max(room.current, spec.dia * 0.4));
    grp.visible = len > 0.004;
    grp.position.y = (lengths[cfgRef.current] ?? lengths[0] ?? 0) - spec.x;
    if (!grp.visible) return;
    const exit = spec.dia * (paper ? 0.17 : 0.2), wide = Math.max(full * 0.15, exit * 1.9) * (1 + 0.8 * clamp(1 - len / full, 0, 1));
    v.scale.set(wide, len, wide);
    const u = mat.uniforms; u.time!.value = t % 1000; u.slim!.value = clamp(len / wide, 1, 12); u.start!.value = exit / wide; u.power!.value = 1.5;
    const ln = line.current;
    if (!ln) return;
    const p = sparks.getAttribute('position') as THREE.BufferAttribute, c = sparks.getAttribute('color') as THREE.BufferAttribute, n = Math.round(SPARKS * look.sparks);
    for (let i = 0; i < SPARKS; i++) {
      const life = 0.16 + 0.2 * rnd(i, 1), turn = Math.floor((t + rnd(i, 2)) / life), k = (t + rnd(i, 2)) / life - turn, id = i + turn * 97;
      if (i >= n) { c.setW(i * 2, 0); c.setW(i * 2 + 1, 0); continue; }
      const a = rnd(id, 3) * Math.PI * 2, out = (0.05 + 0.2 * rnd(id, 4) ** 2) * full, reach = full * (0.8 + 2.4 * rnd(id, 5)), at = (q: number): [number, number, number] => [Math.cos(a) * (exit * 0.5 + out * q), -Math.min(reach * q, Math.max(room.current, 0.02)), Math.sin(a) * (exit * 0.5 + out * q)];
      p.setXYZ(i * 2, ...at(k)); p.setXYZ(i * 2 + 1, ...at(Math.min(k + 0.07, 1)));
      const glow = 1 - k * k; c.setXYZW(i * 2, 1, 0.62, 0.25, glow * 0.5); c.setXYZW(i * 2 + 1, 1, 0.9, 0.6, glow);
    }
    p.needsUpdate = c.needsUpdate = true;
  });
  return (
    <group position={[spec.at[0], 0, spec.at[1]]}>
      <group ref={g} visible={false}>
        <mesh ref={vol} geometry={geo} material={mat} renderOrder={6} frustumCulled={false} />
        {look.sparks > 0 && <lineSegments ref={line} geometry={sparks} renderOrder={7} frustumCulled={false}><lineBasicMaterial vertexColors transparent depthWrite={false} toneMapped={false} /></lineSegments>}
      </group>
    </group>
  );
}

const LIFE = 14; // seconds a puff can be seen
const BLAST = 90;

interface Path { s: number[]; x: number[]; y: number[]; z: number[]; force: number[]; look: PlumeLook[]; /** last moment smoke is made */ end: number; /** follows a flight that is still going on up to where it has got to */ more: () => void }

/** The way the motor's back end went, how far along it that was, and how hard which motor was pushing. With `live` the flight is still going on. */
function smokePath(result: SimResult, rocket: Rocket, live = false): Path {
  const pod = podOf(rocket), podGone = (pod?.atEjection && result.staging?.drops.find((d) => d.strapOnIds.includes(pod.id))?.t) || Infinity, high = result.track!.att && pod ? podNozzle(rocket, pod) : null; // a glider's smoke comes out of its engine pod
  const tr = result.track!, info = result.staging, mounts = motorMounts(rocket);
  const burning = (info?.motors ?? []).flatMap((m) => { const mount = mounts.find((q) => q.mount.id === m.mountId)?.mount, motor = getMotor(mount?.motorId); return mount && motor ? [{ motor, t0: m.tIgn, t1: m.tIgn + m.burn, delay: delayOf(mount, motor), look: plumeLook(motor) }] : []; });
  const smokeEnds = delaySmokeEnds(burning.map((b) => ({ end: b.t1, delay: b.delay })));
  const first = burning[0]?.look ?? plumeLook({ prop: '', maker: '', type: '' });
  const lastFire = live ? Math.max(0, ...burning.map((b) => b.t1)) : tr.t[tr.thrust.reduce((last, f, i) => (f > 0.3 ? i : last), 0)]!;
  let now = first, out = false;
  const add = (i: number) => {
    if (tr.chute[i]! > 0 || tr.t[i]! >= podGone) out = true;
    const back = tr.cgTail[i] ?? 0, c = Math.cos(tr.lean[i] ?? 0);
    p.x[i] = tr.x[i]! - Math.sin(tr.th[i]!) * c * back; p.y[i] = Math.max(tr.z[i]! - Math.cos(tr.th[i]!) * c * back, 0); p.z[i] = tr.y[i]! - Math.sin(tr.lean[i] ?? 0) * back;
    if (high) { const k = tr.att!, along = high.up - back; p.x[i] = tr.x[i]! + k[0]![i]! * along + k[3]![i]! * high.back; p.y[i] = Math.max(tr.z[i]! + k[2]![i]! * along + k[5]![i]! * high.back, 0); p.z[i] = tr.y[i]! + k[1]![i]! * along + k[4]![i]! * high.back; }
    p.s[i] = !i ? 0 : p.s[i - 1]! + Math.hypot(p.x[i]! - p.x[i - 1]!, p.y[i]! - p.y[i - 1]!, p.z[i]! - p.z[i - 1]!);
    const on = burning.filter((b) => tr.t[i]! >= b.t0 && tr.t[i]! <= b.t1).sort((a, b) => b.motor.avgN - a.motor.avgN)[0];
    if (on) now = on.look;
    p.look.push(now);
    // after burnout the delay grain leaves a thin line of smoke, until it is used up or the parachute is out
    p.force[i] = tr.thrust[i]! > 0.3 ? tr.thrust[i]! : tr.t[i]! > lastFire && tr.t[i]! <= smokeEnds && !out && lastFire > 0 ? -1 : 0;
    if (p.force[i]) p.end = i;
  };
  const p: Path = { s: [], x: [], y: [], z: [], force: [], look: [], end: 0, more: () => { for (let i = p.s.length; i < tr.t.length; i++) add(i); } };
  p.more();
  return p;
}

/** Soft, shaded puffs that always face the camera, up to `MAX` of them. Used for all smoke, dust and rolling fire (heat 0 is smoke, 1 orange, 2 white hot). */
export function usePuffs(MAX: number) {
  const { geo, a, b, c } = useMemo(() => {
    const g = new THREE.InstancedBufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute([-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0], 3)); g.setIndex([0, 1, 2, 0, 2, 3]);
    const at = (name: string, n: number) => { const q = new THREE.InstancedBufferAttribute(new Float32Array(MAX * n), n); q.setUsage(THREE.DynamicDrawUsage); g.setAttribute(name, q); return q; };
    return { geo: g, a: at('spot', 4), b: at('kind', 4), c: at('tint', 3) };
  }, [MAX]);
  const mat = useMemo(() => {
    const map = new THREE.TextureLoader().load(smokeUrl); map.generateMipmaps = true; map.minFilter = THREE.LinearMipmapLinearFilter;
    return wisps.add(new THREE.ShaderMaterial({
      transparent: true, depthWrite: false, uniforms: { map: { value: map }, hot: mood.hot, day: mood.day },
      vertexShader: `${LOG.vp}attribute vec4 spot; attribute vec4 kind; attribute vec3 tint; varying vec2 uvAt; varying vec3 colour; varying float al; varying float heat; varying float up; void main(){
        float cs = cos(kind.x), sn = sin(kind.x), cell = floor(kind.y); vec2 q = position.xy; vec2 uv = q * 0.5 + 0.5; if (fract(kind.y) > 0.4) uv.x = 1.0 - uv.x;
        uvAt = (vec2(mod(cell, 3.0), 1.0 - floor(cell / 3.0)) + uv) / vec2(3.0, 2.0);
        q = vec2(q.x * cs - q.y * sn, q.x * sn + q.y * cs) * spot.w;
        vec4 mv = modelViewMatrix * vec4(spot.xyz, 1.0); mv.xy += q; vec4 mvPosition = mv; gl_Position = projectionMatrix * mv;
        // one that comes right up to the camera thins out instead of filling the picture, and it fades where it touches the grass
        al = kind.z * smoothstep(spot.w * 0.4, spot.w * 1.8, -mv.z); heat = kind.w; colour = tint;
        up = (spot.y + viewMatrix[1][0] * q.x + viewMatrix[1][1] * q.y) / max(spot.w * 0.35, 0.02);${LOG.v}}`,
      fragmentShader: `${LOG.fp}uniform sampler2D map; uniform float hot; uniform vec3 day; varying vec2 uvAt; varying vec3 colour; varying float al; varying float heat; varying float up; void main(){${LOG.f}
        vec4 t = texture2D(map, uvAt); float o = t.a * al * smoothstep(0.0, 1.0, up); if (o < 0.004) discard;
        vec3 q = pow(min(mix(t.rgb, vec3(1.0), 0.42) * colour * 1.04, vec3(1.0)), vec3(2.2)) * day; float glow = mix(1.0, hot * 0.7, min(heat, 1.0));
        q = mix(q, pow(min(vec3(1.0, 0.62, 0.24) * (0.55 + 0.6 * t.r), vec3(1.0)), vec3(2.2)) * glow, min(heat, 1.0)); q = mix(q, pow(vec3(1.0, 0.9, 0.66), vec3(2.2)) * glow, clamp(heat - 1.0, 0.0, 1.0) * (0.45 + 0.55 * t.r));
        gl_FragColor = vec4(q, o);
        #include <colorspace_fragment>
      }`,
    }));
  }, []);
  useEffect(() => () => { mat.uniforms.map!.value.dispose(); mat.dispose(); }, [mat]);
  useEffect(() => () => geo.dispose(), [geo]);
  return { geo, mat, a, b, c };
}

/**
 * The smoke: the commercial's shaded puffs, laid along the way the rocket really went and left there to spread and drift with the wind. Close behind
 * the rocket they stand close together; further back only every second, fourth, eighth one is drawn, fading in and out so nobody sees it happen.
 */
export function Smoke({ result, plan, live, rocket, wind, padTop, deployAt, puffSize, fine }: { result: SimResult; /** the predicted flight: how hard the motors push and how soon it is clear of the ground */ plan: SimResult; /** `result` is still growing */ live: boolean; rocket: Rocket; wind: { x: number; z: number }; padTop: number; deployAt: { t: number; x: number; y: number; z: number } | null; puffSize: number; fine: boolean }) {
  const MAX = fine ? 1100 : 480;
  const clock = useSceneClock();
  const path = useMemo(() => smokePath(result, rocket, live), [result, rocket, live]);
  const { geo, mat, a, b, c } = usePuffs(MAX);

  const { F0, clearOf, peak } = useMemo(() => {
    const tr = plan.track!, F0 = Math.max(...tr.thrust.slice(0, Math.max(indexAt(tr, 0.4), 2))), i = smokePath(plan, rocket).y.findIndex((v) => v > smokeWidth(F0) * 5 + 0.4);
    return { F0, clearOf: i > 0 ? clamp(tr.t[i]!, 0.12, 0.8) : 0.12, peak: Math.max(1, ...tr.thrust) };
  }, [plan, rocket]);

  useFrame(() => {
    if (live) path.more();
    const tr = result.track!, now = clock.t, { s, x, y, z, force } = path;
    let n = 0;
    const put = (px: number, py: number, pz: number, size: number, id: number, alpha: number, heat: number, tint: RGB, spin = 0) => {
      if (n >= MAX || alpha < 0.006) return;
      a.setXYZW(n, px, py, pz, size); b.setXYZW(n, (rnd(id, 11) - 0.5) * 1.3 + spin, Math.floor(rnd(id, 12) * 6) + (rnd(id, 13) > 0.5 ? 0.5 : 0), alpha, heat); c.setXYZ(n, ...tint); n++;
    };
    // the cloud that rolls out along the ground at ignition
    const W0 = smokeWidth(F0), L0 = path.look[0]!;
    if (now < 9) for (let i = 0; i < BLAST; i++) {
      const t0 = 0.01 + (i / BLAST) * clearOf, age = now - t0, life = 3 + 4 * rnd(i, 1);
      if (age <= 0 || age > life) continue;
      const th = rnd(i, 2) * Math.PI * 2, go = W0 * (5 + 11 * rnd(i, 3)) * (1 - Math.exp(-age * 3.2)) / 1.6, size = W0 * (0.22 + (0.9 + 0.9 * rnd(i, 4)) * (1 - Math.exp(-age * 2)) + 0.12 * age);
      put(Math.cos(th) * go + wind.x * 0.6 * age, padTop * Math.exp(-age * 5) + size * 0.42 + age * 0.12 * W0, Math.sin(th) * go + wind.z * 0.6 * age, size, i, L0.thick * 0.9 * ease(age, 0, 0.05) * (1 - ease(age, life * 0.3, life)), 0.6 * Math.exp(-age * 13), L0.smoke, age * (rnd(i, 5) - 0.5) * 0.3);
    }
    // the trail
    const iNow = indexAt(tr, now), span = (tr.t[iNow + 1] ?? tr.t[iNow]!) - tr.t[iNow]!, f = span > 0 ? clamp((now - tr.t[iNow]!) / span, 0, 1) : 0;
    const here = s[iNow]! + ((s[iNow + 1] ?? s[iNow]!) - s[iNow]!) * f, last = s[Math.min(path.end, iNow + 1)]!;
    const base = clamp(smokeWidth(peak) * 0.2, 0.03, 1), K = fine ? 110 : 44;
    let lo = 0, hi = tr.t.length - 1, first = 0;
    for (let i = Math.floor(Math.min(here, last) / base); i > 0 && n < MAX - 14;) {
      const back = here - i * base, level = Math.max(0, Math.log2(Math.max(back, 0.001) / (base * K))), step = 2 ** Math.floor(level);
      if (i % step) { i -= i % step; continue; }
      const share = i % (2 * step) === 0 ? 1 : 1 - (level % 1), at = i * base; i -= step;
      // where on the path this puff was left
      lo = 0; hi = first || tr.t.length - 1;
      while (hi - lo > 1) { const m = (lo + hi) >> 1; if (s[m]! <= at) lo = m; else hi = m; }
      first = Math.min(hi + 1, tr.t.length - 1);
      const k = s[hi]! > s[lo]! ? (at - s[lo]!) / (s[hi]! - s[lo]!) : 0, t0 = tr.t[lo]! + (tr.t[hi]! - tr.t[lo]!) * k, age = now - t0;
      if (age > LIFE) break;
      const push = force[lo]!;
      if (!push || age < 0) continue;
      const thin = push < 0, F = thin ? peak * 0.05 : push, L = path.look[lo]!, W = smokeWidth(thin ? F : Math.max(F, peak * 0.3)), fl = thin ? 0 : flameLength(F, L), id = Math.round(at / base);
      const spread = 1 - Math.exp(-(age * 2.4 + back / (26 * W + 0.4))), size = Math.max(W * (0.26 + 1.15 * spread) + 0.14 * Math.sqrt(age) * (0.5 + W), back / K * 1.5) * (0.8 + 0.45 * rnd(id, 6));
      const j = size * 0.4, speed = Math.hypot(tr.vx[lo]!, tr.vz[lo]!);
      const alpha = (thin ? 0.2 : L.thick * clamp(1.15 - speed / 700, 0.5, 1)) * share * ease(back, fl * 0.6, fl * 1.7 + 0.05) * (1 - ease(age, LIFE * 0.12, LIFE)) * 0.8;
      put(x[lo]! + (x[hi]! - x[lo]!) * k + (rnd(id, 7) - 0.5) * j + wind.x * 0.8 * age, y[lo]! + (y[hi]! - y[lo]!) * k + (rnd(id, 8) - 0.5) * j + 0.1 * age, z[lo]! + (z[hi]! - z[lo]!) * k + (rnd(id, 9) - 0.5) * j + wind.z * 0.8 * age, size, id, alpha, thin ? 0 : 0.6 * Math.exp(-back / (fl * 0.7 + 0.01)), L.smoke, age * (rnd(id, 10) - 0.5) * 0.4);
    }
    // the ejection charge's puff
    if (deployAt) for (let i = 0; i < 12; i++) {
      const age = now - deployAt.t - i * 0.008, life = 1.6;
      if (age <= 0 || age > life) continue;
      const m = (1 - Math.exp(-age * 5)) * puffSize * 1.6, th = rnd(i, 21) * Math.PI * 2;
      put(deployAt.x + Math.cos(th) * m * rnd(i, 22) + wind.x * 0.6 * age, deployAt.y + (rnd(i, 23) - 0.2) * m, deployAt.z + Math.sin(th) * m * rnd(i, 24) + wind.z * 0.6 * age, puffSize * (0.3 + 1.1 * (1 - Math.exp(-age * 4))), i + 40, 0.6 * (1 - ease(age, 0.3, life)), 0, [0.9, 0.9, 0.91]);
    }
    geo.instanceCount = n;
    a.needsUpdate = b.needsUpdate = c.needsUpdate = true;
  });
  return <mesh geometry={geo} material={mat} frustumCulled={false} renderOrder={5} />;
}
