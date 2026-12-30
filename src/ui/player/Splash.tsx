import { useFrame } from '@react-three/fiber';
import { useEffect, useMemo, useRef } from 'react';
import * as THREE from 'three';
import { SUN } from '../lifelike';
import type { Afloat } from './afloat';
import { ease, LOG, rnd, usePuffs } from './Exhaust';
import { mood, wisps } from './real/light';
import { useSceneClock } from './sceneInput';

const G = 9.80665, UP = new THREE.Vector3(0, 1, 0);

const NOISE = /* glsl */ `
  float h2(vec2 p){ p = fract(p * vec2(0.1031, 0.1130)); p += dot(p, p.yx + 33.33); return fract((p.x + p.y) * p.x); }
  float n2(vec2 p){ vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f); return mix(mix(h2(i), h2(i + vec2(1, 0)), f.x), mix(h2(i + vec2(0, 1)), h2(i + vec2(1, 1)), f.x), f.y); }
  float fb(vec2 p){ return n2(p) * 0.5 + n2(p * 2.1 + 5.0) * 0.3 + n2(p * 4.3 + 11.0) * 0.2; }`;

/** Rings that run out over the water, each length of wave at its own speed as on deep water, and the foam in the middle. */
const ringMaterial = () => wisps.add(new THREE.ShaderMaterial({
  transparent: true, depthWrite: false, uniforms: { age: { value: 0 }, size: { value: 1 }, wide: { value: 1 }, day: mood.day, sun: { value: SUN }, eye: { value: new THREE.Vector3() } },
  vertexShader: `${LOG.vp}uniform float wide; varying vec2 at; void main(){ at = position.xz * wide; vec4 mvPosition = modelViewMatrix * vec4(position.x * wide, 0.0, position.z * wide, 1.0); gl_Position = projectionMatrix * mvPosition;${LOG.v}}`,
  fragmentShader: `${LOG.fp}uniform float age, size, wide; uniform vec3 day, sun, eye; varying vec2 at; ${NOISE}
    // how steep the water stands here: a bundle of rings of one length, that spreads as it runs
    float rings(float r, float len, float high, float from){ float t = max(age - from, 0.0), k = 6.2832 / len, w = sqrt(9.81 * k), mid = size * 0.5 + 0.5 * w / k * t, broad = len * (0.9 + 0.55 * t); return step(from, age) * high * sin(k * r - w * t) * exp(-pow((r - mid) / broad, 2.0)) * sqrt(size / (r + size)); }
    void main(){${LOG.f}
      float r = length(at); if (r > wide) discard; float edge = 1.0 - smoothstep(wide * 0.7, wide, r); vec2 out2 = at / max(r, 1e-4);
      float slope = rings(r, size * 3.2, 1.0, 0.0) + rings(r, size * 1.9, 0.9, 0.1) + rings(r, size * 1.1, 0.6, 0.35) + rings(r, size * 2.4, 0.55, 1.1) + rings(r, size * 1.5, 0.4, 1.9) + rings(r, size * 1.9, 0.25, 3.0);
      slope *= exp(-age * 0.3) * smoothstep(size * 0.25, size * 0.9, r);
      float lit = slope * (0.65 * dot(out2, normalize(eye.xz - at + 1e-4)) + 0.6 * dot(out2, normalize(sun.xz + 1e-4)));
      // foam: thick where it went in, torn into patches as it goes
      float reach = size * (1.0 + 1.7 * (1.0 - exp(-age * 2.4))), left = exp(-age * 0.55) * smoothstep(0.0, 0.06, age), foam = 0.0;
      if (r < reach * 1.1) foam = smoothstep(1.0 - 0.85 * left, 1.25 - 0.85 * left, fb(at / size * 3.4 + 3.0) + 0.55 * (1.0 - smoothstep(reach * 0.25, reach, r))) * (0.55 + 0.7 * n2(at / size * 11.0 - age * 0.15)) * (1.0 - smoothstep(reach * 0.75, reach * 1.1, r));
      float bright = clamp(lit, 0.0, 1.0) * 0.8, dark = clamp(-lit, 0.0, 1.0) * 0.75, a = max(max(bright, dark), clamp(foam, 0.0, 0.92)) * edge; if (a < 0.004) discard;
      vec3 c = mix(vec3(0.01, 0.035, 0.045), vec3(0.62, 0.75, 0.83), step(dark, bright)); c = mix(c, vec3(0.88, 0.93, 0.95), clamp(foam * 1.6, 0.0, 1.0));
      gl_FragColor = vec4(c * day, a);
      #include <colorspace_fragment>
    }`,
}));

/** The sheet of water that is thrown up all round, with a torn edge, and falls back. */
const crownMaterial = () => wisps.add(new THREE.ShaderMaterial({
  transparent: true, depthWrite: false, side: THREE.DoubleSide, uniforms: { age: { value: 0 }, size: { value: 1 }, high: { value: 1 }, last: { value: 1 }, day: mood.day, sun: { value: SUN } },
  vertexShader: `${LOG.vp}uniform float age, size, high, last; varying vec2 on; varying vec3 dir, seen; varying float q; ${NOISE}
    void main(){
      float v = position.y, a = atan(position.z, position.x); q = clamp(age / last, 0.0, 1.0);
      float jag = 0.62 + 0.75 * n2(vec2(a * 3.2 + 20.0, 1.0)) * n2(vec2(a * 7.0 + 40.0, 4.0)) + 0.35 * n2(vec2(a * 13.0 + 80.0, 7.0));
      jag = mix(jag, 0.95, smoothstep(2.7, 3.1416, abs(a))); // the two ends of the sheet meet
      float up = high * jag * 4.0 * q * (1.0 - q) * (1.0 + 0.35 * (1.0 - q)), wide = size * (0.45 + 0.85 * (1.0 - exp(-q * 3.5))) * (1.0 + (0.35 + 0.65 * q) * v * v * jag);
      vec3 p = vec3(cos(a) * wide, up * v, sin(a) * wide); on = vec2(a, v); dir = vec3(cos(a), 0.35, sin(a));
      vec4 w = modelMatrix * vec4(p, 1.0); seen = normalize(cameraPosition - w.xyz); vec4 mvPosition = viewMatrix * w; gl_Position = projectionMatrix * mvPosition;${LOG.v}}`,
  fragmentShader: `${LOG.fp}uniform vec3 day, sun; varying vec2 on; varying vec3 dir, seen; varying float q; ${NOISE}
    void main(){${LOG.f}
      vec3 n = normalize(dir); float side = 1.0 - abs(dot(n, normalize(seen))), run = 0.6 * n2(vec2(on.x * 9.0, on.y * 2.2 - q * 2.5)) + 0.4 * n2(vec2(on.x * 21.0, on.y * 4.4 - q * 4.0)), hole = 0.65 * n2(vec2(on.x * 6.0 + 9.0, on.y * 3.5 - q * 1.5)) + 0.35 * n2(vec2(on.x * 15.0, on.y * 8.0 - q * 3.0));
      float a = (0.28 + 0.5 * side * side + 0.45 * run * on.y) * smoothstep(0.25 + 0.55 * on.y * q, 0.5 + 0.55 * on.y * q, hole + 0.28) * (1.0 - smoothstep(0.86, 1.0, on.y)) * (1.0 - smoothstep(0.72, 1.0, q)) * smoothstep(0.0, 0.05, q);
      if (a < 0.004) discard;
      vec3 c = mix(vec3(0.24, 0.4, 0.45), vec3(0.93, 0.97, 0.99), clamp(0.25 + 0.6 * run + 0.35 * on.y + 0.25 * max(dot(n, normalize(sun)), 0.0), 0.0, 1.0));
      gl_FragColor = vec4(c * c * day, min(a, 0.9));
      #include <colorspace_fragment>
    }`,
}));

/**
 * The splash. Water is thrown up in a crown, drops fly out of it, the hole closes and shoots a thin jet up from the middle, spray hangs in the air for a
 * moment, and rings run out. Everything is a function of the time since it hit, so skipping back and forth works.
 */
export function Splash({ of, wind, fine }: { /** null: get ready, for a flight of which nobody knows yet where it ends */ of: Afloat | null; wind: { x: number; z: number }; fine: boolean }) {
  const clock = useSceneClock(), all = useRef<THREE.Group>(null), drops = useRef<THREE.InstancedMesh>(null), warm = useRef(0);
  const R = of?.size ?? 0.3, high = R * 2.6, last = 2 * Math.sqrt((2 * high) / G) * 1.05, DROPS = fine ? 260 : 110;
  const kit = useMemo(() => {
    const flat = new THREE.PlaneGeometry(2, 2); flat.rotateX(-Math.PI / 2);
    const sheet = new THREE.CylinderGeometry(1, 1, 1, 128, 12, true); sheet.translate(0, 0.5, 0);
    return { flat, sheet, drop: new THREE.IcosahedronGeometry(1, 1), ring: ringMaterial(), crown: crownMaterial(), water: new THREE.MeshPhysicalMaterial({ color: '#dbe9ef', roughness: 0.06, metalness: 0, clearcoat: 1, clearcoatRoughness: 0.05, transparent: true, opacity: 0.78, depthWrite: false }) };
  }, []);
  useEffect(() => () => Object.values(kit).forEach((k) => k.dispose()), [kit]);
  const MAX = fine ? 60 : 32, { geo: puffs, mat: puffMat, a, b, c } = usePuffs(MAX);
  const tmp = useMemo(() => ({ m: new THREE.Matrix4(), p: new THREE.Vector3(), v: new THREE.Vector3(), s: new THREE.Vector3(), q: new THREE.Quaternion() }), []);

  useFrame(({ camera }) => {
    const g = all.current, age = of ? clock.t - of.t : -1;
    if (!g) return;
    // drawn out of sight for a few frames at the start, so that the graphics card has everything ready and the splash itself does not stutter
    const early = age <= 0 && warm.current < 4; if (early) warm.current++;
    g.visible = age > 0 || early; if (early) g.position.set(0, -5000, 0); else if (of) g.position.copy(of.at);
    if (age <= 0 && !early) { puffs.instanceCount = 0; return; }
    const ring = kit.ring.uniforms, crown = kit.crown.uniforms, now = Math.max(age, 0.01);
    ring.age!.value = now; ring.size!.value = R; ring.wide!.value = R * (5 + 0.5 * Math.sqrt((G * R * 3.2) / 6.2832) / R * now * 1.7); (ring.eye!.value as THREE.Vector3).copy(camera.position).sub(g.position);
    crown.age!.value = now; crown.size!.value = R; crown.high!.value = high; crown.last!.value = last;

    // drops: most leave with the crown, the rest with the jet from the middle
    const d = drops.current;
    if (d) {
      for (let i = 0; i < DROPS; i++) {
        const jet = rnd(i, 1) > 0.72, from = jet ? last * (0.5 + 0.12 * rnd(i, 2)) : last * 0.3 * rnd(i, 2) ** 1.6, th = rnd(i, 3) * 6.2832;
        const reach = high * (jet ? 0.5 + 1.5 * rnd(i, 4) : 0.35 + 1.75 * rnd(i, 4) ** 2), vy = Math.sqrt(2 * G * reach), out = vy * (jet ? 0.05 + 0.08 * rnd(i, 5) : 0.22 + 0.5 * rnd(i, 5)), start = R * (jet ? 0.1 : 0.85);
        const t = now - from, y = vy * t - 4.9 * t * t, big = R * (0.012 + 0.06 * rnd(i, 6) ** 4) * (jet ? 1.4 : 1), on = t > 0 && y > -big ? 1 : 0;
        tmp.v.set(Math.cos(th) * out, vy - G * t, Math.sin(th) * out); const long = 1 + Math.min(tmp.v.length() * 0.12, 1.1);
        tmp.p.set(Math.cos(th) * (start + out * t), y, Math.sin(th) * (start + out * t));
        d.setMatrixAt(i, tmp.m.compose(tmp.p, tmp.q.setFromUnitVectors(UP, tmp.v.normalize()), tmp.s.set(big * on, big * long * on, big * on)));
      }
      d.instanceMatrix.needsUpdate = true;
    }

    // spray: a fine mist that hangs a little longer and goes with the wind
    let n = 0;
    for (let i = 0; i < MAX; i++) {
      const jet = i % 5 === 0, t = now - (jet ? last * 0.5 : last * 0.35 * rnd(i, 21)), life = last * (0.7 + 0.9 * rnd(i, 22)), th = rnd(i, 23) * 6.2832;
      if (t <= 0 || t > life) continue;
      const up = high * (jet ? 0.9 : 0.25 + 0.85 * rnd(i, 24)), vy = Math.sqrt(2 * G * up), out = jet ? 0.05 : 0.2 + 0.4 * rnd(i, 25), far = (1 - Math.exp(-1.6 * t)) / 1.6, size = R * (0.16 + 0.3 * rnd(i, 26) + 0.75 * (t / life));
      a.setXYZW(n, Math.cos(th) * (R * (jet ? 0.05 : 0.8) + vy * out * far) + wind.x * 0.25 * t * t, Math.max(vy * far - 0.5 * G * t * t * 0.62, size * 0.3), Math.sin(th) * (R * (jet ? 0.05 : 0.8) + vy * out * far) + wind.z * 0.25 * t * t, size);
      b.setXYZW(n, rnd(i, 11) * 6.28, Math.floor(rnd(i, 12) * 6) + (rnd(i, 13) > 0.5 ? 0.5 : 0), 0.46 * ease(t, 0, 0.05) * (1 - ease(t, life * 0.25, life)), 0); c.setXYZ(n, 0.93, 0.97, 1); n++;
    }
    puffs.instanceCount = n; a.needsUpdate = b.needsUpdate = c.needsUpdate = true;
  });
  return (
    <group ref={all} visible={false}>
      <mesh geometry={kit.flat} material={kit.ring} position={[0, 0.02, 0]} frustumCulled={false} renderOrder={1.5} />
      <mesh geometry={kit.sheet} material={kit.crown} frustumCulled={false} renderOrder={6.2} />
      <instancedMesh ref={drops} args={[kit.drop, kit.water, DROPS]} frustumCulled={false} renderOrder={6.4} />
      <mesh geometry={puffs} material={puffMat} frustumCulled={false} renderOrder={6.3} />
    </group>
  );
}
