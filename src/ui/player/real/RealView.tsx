import { useFrame, useThree } from '@react-three/fiber';
import { useEffect, useMemo, useRef } from 'react';
import * as THREE from 'three';
import { FullScreenQuad } from 'three/examples/jsm/postprocessing/Pass.js';
import { GALAXY } from '../../../engine/stars';
import { useSettings } from '../../../store/settings';
import { usePlayer } from '../../../store/player';
import { progress, startJob, type Job } from '../loading';
import { Clouds, REPEAT } from './clouds';
import { Governor, STEPS, usePace, type Detail } from './detail';
import { Falling, Stars } from './Heavens';
import { lamp, mood, resetSun, SKY_AT, sunlit, wisps } from './light';
import type { SkyNow } from './now';
import { Shadows, shadowsStale } from './shadows';
import { AIR_BETWEEN, FLAT, Sky } from './sky';

/** What the empty picture holds where nothing is drawn: how much of it is left at a dot says how much of the sky is seen through it. */
const OPEN = 512;
/** How far one can see at all, m. */
export const FAR = 260000;

const RAY = /* glsl */ `uniform mat4 eyeWorld; uniform vec2 slope; uniform vec3 eye; uniform float depthK; uniform sampler2D depthMap; varying vec2 vUv;
  vec3 rayAt(vec2 uv) { return vec3((uv * 2.0 - 1.0) * slope, -1.0); }`;
const SUN_DISC = /* glsl */ `uniform vec3 trueSun; float sunDisc(vec3 d) { return smoothstep(0.999962, 0.999982, dot(d, trueSun)) * smoothstep(skyDip - 0.002, skyDip + 0.001, d.y); }`;

/** The picture as a camera takes it: sky and haze behind and between things, clouds, fog, glare, and film that copes with bright light. */
const FINISH = /* glsl */ `${RAY} uniform vec3 sunDir, sunCol, skyUp, iceCol, trueMoon, galaxyPole, galaxyMid, flameCol, postAt, postCol; uniform vec4 flameAt; uniform mat3 starsBack; uniform sampler2D shot, cloud, glow, weather; uniform vec2 drift, layer, shotTexel;
  uniform float plain, frame, expo, closed, ice, fog, fogDeep, fogUp, night; ${SKY_AT} ${SUN_DISC} ${AIR_BETWEEN}
  vec3 film(vec3 c) { // the ACES curve, as three.js has it
    c = mat3(0.59719, 0.07600, 0.02840, 0.35458, 0.90834, 0.13383, 0.04823, 0.01566, 0.83777) * c;
    c = (c * (c + 0.0245786) - 0.000090537) / (c * (0.983729 * c + 0.4329510) + 0.238081);
    return clamp(mat3(1.60475, -0.10208, -0.00327, -0.53108, 1.10813, -0.07276, -0.07367, -0.00605, 1.07602) * c, 0.0, 1.0); }
  vec3 screen(vec3 c) { return mix(c * 12.92, 1.055 * pow(max(c, vec3(0.0031308)), vec3(1.0 / 2.4)) - 0.055, step(vec3(0.0031308), c)); }
  /** Soft noise, without the edges between its dots, which a long lens would show. */
  float wx(vec2 p) { vec2 q = p * 256.0 - 0.5, i = floor(q), f = q - i, g = 1.0 - f, w0 = g * g * g / 6.0, w1 = 2.0 / 3.0 - 0.5 * f * f * (2.0 - f), w3 = f * f * f / 6.0, w2 = 1.0 - w0 - w1 - w3, s0 = w0 + w1, s1 = w2 + w3, a = (i - 0.5 + w1 / s0) / 256.0, b = (i + 1.5 + w3 / s1) / 256.0;
    return (textureLod(weather, a, 0.0).b * s0.x + textureLod(weather, vec2(b.x, a.y), 0.0).b * s1.x) * s0.y + (textureLod(weather, vec2(a.x, b.y), 0.0).b * s0.x + textureLod(weather, b, 0.0).b * s1.x) * s1.y; }
  /** The Milky Way: brightest towards its middle, with dark lanes of dust along it. */
  vec3 milky(vec3 d) { vec3 q = starsBack * d; float b = dot(q, galaxyPole), toward = dot(q, galaxyMid), l = atan(dot(q, cross(galaxyPole, galaxyMid)), toward);
    float n = wx(vec2(l * 0.55, b * 0.7)) * 0.55 + wx(vec2(l * 1.6 + 0.3, b * 2.0)) * 0.45, wide = 0.11 + 0.09 * smoothstep(0.0, 1.0, toward), band = exp(-pow(abs(b) / wide, 1.5)), dust = smoothstep(0.035 + 0.05 * n, 0.0, abs(b + (n - 0.5) * 0.09)) * smoothstep(-0.5, 0.6, toward);
    return mix(vec3(0.62, 0.74, 1.0), vec3(1.0, 0.86, 0.68), smoothstep(0.2, 1.0, toward)) * band * (0.35 + 0.95 * smoothstep(-0.2, 1.0, toward)) * (0.35 + 1.3 * n * n) * (1.0 - 0.72 * dust); }
  /** The countless faint stars that only a long lens brings out: one in each small square of the sky. */
  vec3 faintStars(vec3 d) { vec3 q = starsBack * d, a = abs(q); vec3 f = a.z >= max(a.x, a.y) ? vec3(q.xy / a.z, 3.0 + sign(q.z)) : a.x >= a.y ? vec3(q.yz / a.x, 7.0 + sign(q.x)) : vec3(q.xz / a.y, 11.0 + sign(q.y));
    vec2 g = f.xy * 150.0, c = floor(g); vec3 r = fract(sin(vec3(dot(c, vec2(12.99, 78.23)) + f.z, dot(c, vec2(39.35, 11.14)) + f.z * 1.7, dot(c, vec2(73.16, 52.24)) + f.z * 2.3)) * vec3(43758.55, 24634.63, 35718.27));
    float away = length(g - c - 0.2 - 0.6 * r.xy) / (150.0 * 2.0 * slope.y * shotTexel.y), light = pow(r.z, 7.0) * exp(-away * away * 0.55);
    return mix(vec3(0.75, 0.86, 1.0), vec3(1.0, 0.85, 0.68), r.x) * light * smoothstep(0.32, 0.1, slope.y); }
  /** The moon, with its seas, lit from where the sun really is. */
  vec4 moon(vec3 d) { float c = dot(d, trueMoon); if (c < 0.99985) return vec4(0.0); vec3 side = normalize(cross(vec3(0.0, 1.0, 0.0), trueMoon)), over = cross(trueMoon, side); vec2 p = vec2(dot(d, side), dot(d, over)) / 0.0072; float r = dot(p, p); if (r > 1.0) return vec4(0.0);
    vec3 n = side * p.x + over * p.y - trueMoon * sqrt(1.0 - r); float seas = smoothstep(0.42, 0.62, wx(p * 0.11 + vec2(0.23, 0.61))) * 0.5 + 0.16 * wx(p * 0.55), lit = smoothstep(-0.03, 0.12, dot(n, trueSun)); return vec4(vec3(1.0, 0.97, 0.9) * (1.0 - seas) * (lit + 0.004) * min(0.5 * expo, 1.5), smoothstep(1.0, 0.94, r)); }
  /** What a lamp in the open lights up of the fog between it and the eye. */
  float halo(vec3 d, float far, vec3 at) { vec3 q = at - eye; float b = dot(q, d), h = sqrt(max(dot(q, q) - b * b, 0.01)); return (atan((far - b) / h) + atan(b / h)) / h; }
  float hg(float c, float g) { return 0.0795775 * (1.0 - g * g) / pow(max(1.0 + g * g - 2.0 * g * c, 1e-3), 1.5); }
  vec3 inFog(vec3 c, vec3 d, float far) {
    float k = exp(-max(eye.y, -60.0) / fogDeep), s = d.y * far / fogDeep, way = far > 9e5 ? (d.y > 0.0004 ? k * fogDeep / d.y : 1e6) : k * far * (abs(s) < 0.001 ? 1.0 : (1.0 - exp(min(-s, 12.0))) / s), left = exp(-fog * way);
    vec3 veil = skyUp * 0.33 + sunCol * exp(-fogUp * k * 0.6) * (hg(dot(d, sunDir), 0.62) * 0.9 + 0.04);
    float near = min(far, 260.0), dense = fog * k * 0.0796; vec3 lamps = postCol * night * halo(d, near, postAt) + flameCol * flameAt.w * halo(d, near, flameAt.xyz);
    return mix(veil, c, left) + lamps * dense * exp(-fog * k * length(postAt - eye) * 0.5);
  }
  // a thing with colour c, far away by that many metres, which fills the share has of the dot, as it looks through air, clouds and fog
  vec3 seenAt(vec3 c, vec3 d, float far, float has, vec4 cl) {
    vec3 air = airBetween(far, eye.y, eye.y + d.y * far);
    c = c * air + skyAt(normalize(vec3(d.x, max(d.y, 0.02), d.z))) * mix(1.0, 0.55, smoothstep(0.0, 0.7, -d.y)) * (1.0 - air) * has;
    float lo = layer.x, hi = layer.x + layer.y, into = eye.y < lo ? (d.y > 0.0 ? (lo - eye.y) / d.y : 1e9) : eye.y > hi ? (d.y < 0.0 ? (eye.y - hi) / -d.y : 1e9) : 0.0;
    if (far > into && far > 60.0) c = c * cl.a + cl.rgb * has;
    return fog > 0.0 ? inFog(c / max(has, 0.02), d, far) * has : c;
  }
  void main() {
    vec4 c = texture2D(shot, vUv);
    if (plain > 0.5) { gl_FragColor = vec4(screen(c.rgb), 1.0); return; }
    float open = clamp((c.a - 1.0) / ${(OPEN - 1).toFixed(1)}, 0.0, 1.0), z = texture2D(depthMap, vUv).r;
    if (z >= 1.0 && open < 0.998) for (int i = 0; i < 4; i++) z = min(z, texture2D(depthMap, vUv + vec2(i < 2 ? float(i) * 2.0 - 1.0 : 0.0, i < 2 ? 0.0 : float(i) * 2.0 - 5.0) * shotTexel).r);
    vec3 ray = rayAt(vUv); float len = length(ray); vec3 d = mat3(eyeWorld) * (ray / len); float past = 1.0 - closed * step(eye.y, layer.x + layer.y * 0.5) * step(0.0, d.y); // no star, moon or sun behind a closed cover
    vec4 cl = texture2D(cloud, vUv); vec3 back = vec3(0.0), front = c.rgb;
    if (open > 0.002) {
      back = skySoft(d); vec3 beyond = vec3(0.0);
      if (open > 0.999) { beyond = c.rgb; front = vec3(0.0); } // nothing before it: what shines there is a star
      if (expo > 8.0) beyond += (milky(d) * 0.00034 * min(slope.y / 0.4, 1.0) + faintStars(d) * 0.0011) * expo * night;
      vec4 m = moon(d); beyond = mix(beyond, m.rgb, m.a);
      back += beyond * exp(-vec3(0.047, 0.11, 0.27) / max(d.y - skyDip * 0.7 + 0.03, 0.03)) * smoothstep(skyDip - 0.001, skyDip + 0.002, d.y) * past;
      if (d.y > 0.02 && ice > 0.01) { // thin ice clouds, very high up
        vec2 q = (eye.xz + d.xz / (d.y + 0.05) * max(8500.0 - eye.y, 0.0)) / ${(REPEAT * 1.6).toFixed(1)}; float s = wx(vec2(q.x * 0.45 + q.y * 0.2, q.y * 1.7 - q.x * 0.5) + drift / 90000.0) * 0.65 + wx(q * vec2(2.3, 0.7) + 0.4) * 0.35;
        float k = smoothstep(0.74 - 0.5 * ice, 1.12 - 0.42 * ice, s) * (0.3 + 0.5 * ice) * smoothstep(0.02, 0.22, d.y) * step(eye.y, 8500.0), a = max(dot(d, sunDir), 0.0); back = mix(back, iceCol * (0.12 + 0.3 * pow(a, 6.0)) + back * 0.45, k);
      }
      back += sunCol * past * (sunDisc(d) * 60.0 + 0.4 * pow(max(dot(d, trueSun), 0.0), 1800.0));
      back = back * cl.a + cl.rgb;
      if (fog > 0.0) back = inFog(back, d, 1e6);
    }
    float has = 1.0 - open, way = length(flameAt.xyz - eye); // the smoke is about as far away as the rocket
    if (z < 1.0) {
      float far = (exp2(z * depthK) - 1.0) * len, thin = clamp((1.0 - c.a) * 0.625 - 0.25, 0.0, 1.0); vec3 raw = front; // the edges of leaves are a little below 1 too
      front = seenAt(raw, d, far, has, cl);
      if (thin > 0.0) { // smoke or fire before something solid
        vec3 veil = seenAt(vec3(0.0), d, far, has, cl), by = raw; way = min(way, far); if (fog > 0.0) by = inFog(raw, d, way) - inFog(vec3(0.0), d, way) * (1.0 - thin);
        front = mix(front - veil, by, smoothstep(0.0, 0.65, thin)) + veil * (1.0 - thin);
      }
    } else if (fog > 0.0 && has > 0.004) front = inFog(front / has, d, way) * has;
    vec3 col = front + back * open + texture2D(glow, vUv).rgb * 0.12;
    float grey = dot(col, vec3(0.2126, 0.7152, 0.0722)); col = max(mix(vec3(grey), col, mix(1.0, 0.85, night * smoothstep(0.35, 0.02, grey))), 0.0); // eyes see little colour in the dark
    col = screen(film(col)) + (fract(52.9829189 * fract(dot(gl_FragCoord.xy + frame, vec2(0.06711056, 0.00583715)))) - 0.5) / 255.0;
    gl_FragColor = vec4(col, 1.0);
  }`;
const HOT = /* glsl */ `${RAY} uniform vec3 sunCol, sunDir; uniform sampler2D shot, cloud; uniform vec2 texel; uniform float fogUp; ${SKY_AT} ${SUN_DISC}
  void main() { vec3 c = vec3(0.0); for (int i = 0; i < 4; i++) { vec2 o = vec2(i & 1, i >> 1) - 0.5; vec3 q = texture2D(shot, vUv + o * texel * 2.0).rgb; c += min(q, vec3(24.0)); } c *= 0.25;
    if (texture2D(depthMap, vUv).r >= 1.0) { vec3 d = mat3(eyeWorld) * normalize(rayAt(vUv)); c += min(sunCol, vec3(4.0)) * smoothstep(0.9997, 0.99995, dot(d, trueSun)) * step(skyDip, d.y) * 14.0 * texture2D(cloud, vUv).a * exp(-fogUp * 3.0); }
    float hi = max(c.r, max(c.g, c.b)); gl_FragColor = vec4(c * smoothstep(2.6, 6.0, hi), 1.0); }`;
const SMALLER = /* glsl */ `varying vec2 vUv; uniform sampler2D from; uniform vec2 texel; void main() { vec3 c = texture2D(from, vUv).rgb * 4.0; for (int i = 0; i < 4; i++) c += texture2D(from, vUv + (vec2(i & 1, i >> 1) * 2.0 - 1.0) * texel).rgb; gl_FragColor = vec4(c / 8.0, 1.0); }`;
const LARGER = /* glsl */ `varying vec2 vUv; uniform sampler2D from; uniform vec2 texel; void main() { vec3 c = vec3(0.0); for (int i = 0; i < 4; i++) { vec2 o = vec2(i & 1, i >> 1) * 2.0 - 1.0; c += texture2D(from, vUv + o * texel).rgb * 2.0 + texture2D(from, vUv + vec2(o.x + o.y, o.x - o.y) * texel).rgb; } gl_FragColor = vec4(c / 12.0, 1.0); }`;

/** Soft glare round what is too bright for the film: the sun, flames, sunlight on water. */
class Glare {
  private small: THREE.WebGLRenderTarget[]; private hot: FullScreenQuad; private down: FullScreenQuad; private up: FullScreenQuad;
  constructor(uniforms: Record<string, { value: unknown }>) {
    const o = { type: THREE.HalfFloatType, depthBuffer: false, minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter } as const, off = { depthTest: false, depthWrite: false, vertexShader: FLAT };
    this.small = Array.from({ length: 5 }, () => new THREE.WebGLRenderTarget(4, 4, o));
    this.hot = new FullScreenQuad(new THREE.ShaderMaterial({ ...off, uniforms: { ...uniforms, texel: { value: new THREE.Vector2() } }, fragmentShader: HOT }));
    const plain = () => ({ from: { value: null }, texel: { value: new THREE.Vector2() } });
    this.down = new FullScreenQuad(new THREE.ShaderMaterial({ ...off, uniforms: plain(), fragmentShader: SMALLER }));
    this.up = new FullScreenQuad(new THREE.ShaderMaterial({ ...off, uniforms: plain(), fragmentShader: LARGER, blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneFactor, transparent: true }));
  }
  get picture() { return this.small[0]!.texture; }
  resize(w: number, h: number) { this.small.forEach((t, i) => t.setSize(Math.max(w >> (i + 2), 2), Math.max(h >> (i + 2), 2))); (this.hot.material as THREE.ShaderMaterial).uniforms.texel!.value.set(1 / w, 1 / h); }
  render(gl: THREE.WebGLRenderer) {
    const go = (q: FullScreenQuad, from: THREE.WebGLRenderTarget, to: THREE.WebGLRenderTarget) => { const u = (q.material as THREE.ShaderMaterial).uniforms; u.from!.value = from.texture; u.texel!.value.set(1 / from.width, 1 / from.height); gl.setRenderTarget(to); q.render(gl); };
    gl.setRenderTarget(this.small[0]!); this.hot.render(gl);
    for (let i = 1; i < 5; i++) go(this.down, this.small[i - 1]!, this.small[i]!);
    gl.autoClear = false; for (let i = 4; i > 0; i--) go(this.up, this.small[i]!, this.small[i - 1]!); gl.autoClear = true;
  }
  dispose() { this.small.forEach((t) => t.dispose()); for (const q of [this.hot, this.down, this.up]) { (q.material as THREE.Material).dispose(); q.dispose(); } }
}

/** Takes over the drawing of the whole scene. Everything in it that is not made by `litMaterial` gets its light from the same sun and sky. */
export function RealView({ detail, map, now, wind, padHeight }: { detail: Detail; /** the flat map: the photographs as they are */ map: boolean; now: SkyNow; /** the way the wind blows, m/s, in the scene's axes */ wind: { x: number; z: number }; /** the pad's height above the sea, m */ padHeight: number }) {
  const { gl, scene } = useThree(), camera = useThree((s) => s.camera) as THREE.PerspectiveCamera;
  const kit = useMemo(() => {
    const view = { eyeWorld: { value: new THREE.Matrix4() }, slope: { value: new THREE.Vector2() }, eye: { value: new THREE.Vector3() }, depthMap: { value: null as THREE.Texture | null }, depthK: { value: 1 }, haze: { value: 0 }, padHeight: { value: 0 } };
    const shot = new THREE.WebGLRenderTarget(4, 4, { type: THREE.HalfFloatType, samples: detail.samples, depthTexture: new THREE.DepthTexture(4, 4, THREE.FloatType) });
    view.depthMap.value = shot.depthTexture;
    const clouds = new Clouds(gl, view, detail.cloudSteps, detail.cloudTaps), sky = new Sky(), shadows = new Shadows(detail.shade);
    const shared = { ...view, shot: { value: shot.texture }, cloud: { value: null as THREE.Texture | null }, sunDir: lamp.sunDir, sunCol: lamp.sunCol, skyMap: lamp.skyMap, skyDip: lamp.skyDip, fogUp: lamp.fogUp, trueSun: { value: new THREE.Vector3() } };
    const glare = new Glare(shared);
    const u = { ...shared, glow: { value: glare.picture }, weather: clouds.shared.weather, drift: clouds.shared.drift, layer: clouds.shared.layer, skyUp: lamp.skyOwn, fogDeep: lamp.fogDeep, night: lamp.night, flameAt: lamp.flameAt, flameCol: lamp.flameCol, postAt: lamp.postAt, postCol: lamp.postCol,
      iceCol: { value: new THREE.Vector3() }, trueMoon: { value: new THREE.Vector3() }, starsBack: { value: new THREE.Matrix3() }, galaxyPole: { value: new THREE.Vector3(...GALAXY.pole) }, galaxyMid: { value: new THREE.Vector3(...GALAXY.middle) }, shotTexel: { value: new THREE.Vector2() }, plain: { value: 0 }, frame: { value: 0 }, expo: { value: 1 }, closed: { value: 0 }, ice: { value: 0 }, fog: { value: 0 } };
    const finish = new FullScreenQuad(new THREE.ShaderMaterial({ depthTest: false, depthWrite: false, uniforms: u, vertexShader: FLAT, fragmentShader: FINISH }));
    // the world as shiny things see it: this same sky, and ground below
    const ball = new THREE.Mesh(new THREE.SphereGeometry(10, 48, 32), new THREE.ShaderMaterial({ side: THREE.BackSide, depthWrite: false, uniforms: { skyMap: lamp.skyMap, skyDip: lamp.skyDip }, vertexShader: 'varying vec3 at; void main(){ at = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }', fragmentShader: `varying vec3 at; ${SKY_AT} void main(){ gl_FragColor = vec4(skyAt(normalize(at)), 1.0); }` }));
    const world = new THREE.Scene(); world.add(ball);
    return { view, shot, clouds, sky, shadows, glare, u, finish, world, ball, mirror: null as THREE.WebGLRenderTarget | null, size: new THREE.Vector2(), full: new THREE.Vector2(), governor: new Governor(), last: 0, start: null as THREE.Vector2 | null, moved: new THREE.Vector2(), key: '', mirrorDue: 0, warm: 0, jobs: -1, trial: null as Job | null, trialSince: 0, slow: false };
  }, [gl, detail]);
  useEffect(() => {
    mood.hot.value = 5; wisps.turn(true);
    // the first time, the picture is tried out for speed before the countdown
    if (!usePace.getState().known) kit.trial = startJob();
    const far = camera.far, p = new THREE.Vector3(); camera.far = FAR; camera.updateProjectionMatrix();
    sunlit.at = (q) => { p.copy(q); return kit.clouds.sunAt(p) * Math.exp(-lamp.fogUp.value * Math.exp(-Math.max(q.y, -60) / lamp.fogDeep.value)); };
    return () => {
      sunlit.at = () => 1; camera.far = far; camera.updateProjectionMatrix();
      if (kit.slow) usePace.setState({ slow: true, at: Date.now() }); // from the next flight on
      kit.trial?.drop(); kit.trial = null; mood.day.value.set(1, 1, 1); mood.hot.value = 1; wisps.turn(false); resetSun();
      kit.shot.depthTexture?.dispose(); kit.shot.dispose(); kit.clouds.dispose(); kit.sky.dispose(); kit.shadows.dispose(); kit.glare.dispose(); (kit.finish.material as THREE.Material).dispose(); kit.finish.dispose(); kit.ball.geometry.dispose(); (kit.ball.material as THREE.Material).dispose(); kit.mirror?.dispose(); scene.environment = null;
    };
  }, [kit, scene, camera]);
  const hold = useRef(map); hold.current = map;

  useFrame((_, delta) => {
    const t = performance.now(), { u, view, clouds, governor } = kit, pace = usePace.getState(), { done, needed } = progress();
    /* how fast it goes */
    if (done !== kit.jobs) { kit.jobs = done; governor.calm(kit.trial ? 8 : 20); }
    const waiting = usePlayer.getState().waiting !== null, trying = !!kit.trial && needed <= 1;
    if (kit.last && !map && (trying || !waiting)) {
      const say = governor.frame(t - kit.last, pace.step, kit.trial ? 20 : 36);
      if (say === 'smaller') usePace.setState({ step: pace.step + 1, at: Date.now() });
      else if (say === 'simple' && useSettings.getState().realism === 'auto') { kit.slow = true; if (kit.trial) { kit.trial.drop(); kit.trial = null; usePace.setState({ slow: true, known: true, at: Date.now() }); } }
      else if (say !== 'wait' && kit.trial) { kit.trial.done(); kit.trial = null; usePace.setState({ known: true }); }
    }
    if (trying) kit.trialSince ||= t;
    if (kit.trial && trying && t - kit.trialSince > 8000) { kit.trial.done(); kit.trial = null; }
    kit.last = t;
    /* the size of the picture */
    const full = gl.getDrawingBufferSize(kit.full), k = map ? 1 : STEPS[usePace.getState().step]!, w = Math.max(Math.round(full.x * k), 2), h = Math.max(Math.round(full.y * k), 2);
    if (kit.size.x !== w || kit.size.y !== h) {
      kit.size.set(w, h); kit.shot.setSize(w, h); u.shotTexel.value.set(1 / w, 1 / h); kit.glare.resize(w, h); clouds.resize(Math.max(Math.round(w * detail.cloudScale), 2), Math.max(Math.round(h * detail.cloudScale), 2)); governor.calm(6);
    }
    camera.updateMatrixWorld();
    const tan = Math.tan((camera.fov * Math.PI) / 360);
    view.eyeWorld.value.copy(camera.matrixWorld); view.slope.value.set(tan * camera.aspect, tan); view.eye.value.copy(camera.position); view.depthK.value = Math.log2(camera.far + 1); view.padHeight.value = Math.max(padHeight, 0);
    /* the light of the hour */
    const c = clouds.shared, key = `${now.key},${padHeight.toFixed(0)}`;
    if (key !== kit.key) {
      const light = kit.sky.set(gl, padHeight, now, now.look); kit.key = key;
      view.haze.value = now.look.haze; u.fog.value = now.look.fog; u.ice.value = now.look.high; u.expo.value = light.expo; u.closed.value = THREE.MathUtils.smoothstep(now.look.cover, 0.88, 1); u.iceCol.value.copy(light.iceCol); u.trueSun.value.copy(now.sun); u.trueMoon.value.copy(now.moon); u.starsBack.value.copy(now.stars).transpose();
      c.cover.value = now.look.cover; c.layer.value.set(now.look.base, now.look.thick); c.cloudDir.value.copy(light.cloudDir); c.cloudCol.value.copy(light.cloudCol);
      if (!kit.start) { const d = lamp.sunDir.value, up = (now.look.base + now.look.thick * 0.4) / d.y; kit.start = clouds.clearSpot().sub(new THREE.Vector2(d.x * up, d.z * up)); }
      shadowsStale(); kit.mirrorDue = kit.mirror ? t + 220 : t; kit.warm = Math.min(kit.warm, 1);
    }
    kit.sky.paint(gl, camera.position.y + padHeight);
    if (kit.mirrorDue && t >= kit.mirrorDue) {
      kit.mirrorDue = 0; const make = new THREE.PMREMGenerator(gl), made = make.fromScene(kit.world, 0, 0.1, 50); make.dispose(); kit.mirror?.dispose(); kit.mirror = made; scene.environment = made.texture; scene.environmentIntensity = 1 + 0.9 * (1 / kit.sky.own - 1);
    }
    /* clouds move with the wind */
    const dt = Math.min(delta, 0.1); lamp.time.value = (t / 1000) % 3600; lamp.wind.value.set(wind.x, 0, wind.z);
    kit.moved.x -= wind.x * dt * 1.3; kit.moved.y -= wind.z * dt * 1.3; c.drift.value.copy(kit.start!).add(kit.moved);
    const cx = Math.round(camera.position.x / 1500) * 1500, cz = Math.round(camera.position.z / 1500) * 1500, shifted = lamp.cloudAt.value.x !== cx || lamp.cloudAt.value.y !== cz; lamp.cloudAt.value.set(cx, cz);
    const fresh = kit.shadows.update(gl, scene, t);
    if (!map) clouds.shadows(gl, t / 1000, fresh || shifted || kit.warm < 2);
    /* the things in the scene, on nothing; then all that lies between and behind them */
    if (kit.warm === 3) gl.compile(scene, camera); // also what is not in view yet
    kit.warm++;
    const clear = gl.getClearAlpha(); gl.setClearAlpha(OPEN); gl.setRenderTarget(kit.shot); gl.clear(); gl.render(scene, camera); gl.setRenderTarget(null); gl.setClearAlpha(clear);
    u.plain.value = map ? 1 : 0; u.frame.value = kit.warm % 64;
    if (!map) { clouds.render(gl, camera); u.cloud.value = clouds.picture; kit.glare.render(gl); gl.setRenderTarget(null); }
    kit.finish.render(gl);
  }, 1);
  return <>{!map && <Stars now={now} expo={kit.u.expo} faint={detail.stars} />}{!map && now.look.rain + now.look.snow > 0 && <Falling rain={now.look.rain} snow={now.look.snow} />}</>;
}
