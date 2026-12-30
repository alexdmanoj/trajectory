import * as THREE from 'three';
import { FullScreenQuad } from 'three/examples/jsm/postprocessing/Pass.js';
import { EARTH } from '../../../engine/air';
import { tileNoise } from '../textures';
import { lamp, SKY_AT } from './light';
import { AIR_BETWEEN, FLAT } from './sky';

/** How far the pattern of the clouds goes before it repeats, m. */
export const REPEAT = 26000;

/** Billows at every size, in a block of noise that repeats: made on the graphics card in a few thousandths of a second. */
function billows(gl: THREE.WebGLRenderer, N: number): THREE.WebGL3DRenderTarget {
  const t = new THREE.WebGL3DRenderTarget(N, N, N, { depthBuffer: false, generateMipmaps: false });
  t.texture.format = THREE.RGBAFormat; t.texture.wrapS = t.texture.wrapT = t.texture.wrapR = THREE.RepeatWrapping; t.texture.minFilter = t.texture.magFilter = THREE.LinearFilter;
  const quad = new FullScreenQuad(new THREE.ShaderMaterial({
    depthTest: false, depthWrite: false, uniforms: { z: { value: 0 } }, vertexShader: FLAT,
    fragmentShader: /* glsl */ `varying vec2 vUv; uniform float z;
      vec3 hash(ivec3 p, int n) { p = ((p % n) + n) % n; uvec3 q = uvec3(p) * uvec3(1597334673u, 3812015801u, 2798796415u); uint h = (q.x ^ q.y ^ q.z); uvec3 r = h * uvec3(1597334673u, 3812015801u, 2798796415u); r ^= r >> 15u; r *= 2246822519u; r ^= r >> 13u; return vec3(r) / 4294967295.0; }
      float cells(vec3 u, int n) { vec3 p = u * float(n); ivec3 i = ivec3(floor(p)); vec3 f = fract(p); float d = 1.0; for (int x = -1; x <= 1; x++) for (int y = -1; y <= 1; y++) for (int w = -1; w <= 1; w++) { ivec3 o = ivec3(x, y, w); vec3 r = vec3(o) + hash(i + o, n) - f; d = min(d, dot(r, r)); } return 1.0 - sqrt(d); }
      float grad(ivec3 i, vec3 f, int n) { return dot(hash(i, n) * 2.0 - 1.0, f); }
      float soft(vec3 u, int n) { vec3 p = u * float(n); ivec3 i = ivec3(floor(p)); vec3 f = fract(p), s = f * f * f * (f * (f * 6.0 - 15.0) + 10.0); float v = 0.0;
        for (int k = 0; k < 8; k++) { ivec3 o = ivec3(k & 1, (k >> 1) & 1, (k >> 2) & 1); vec3 w = mix(1.0 - s, s, vec3(o)); v += w.x * w.y * w.z * grad(i + o, f - vec3(o), n); } return v; }
      void main() {
        vec3 u = vec3(vUv, z);
        float p = clamp((soft(u, 4) + 0.5 * soft(u, 8) + 0.25 * soft(u, 16)) * 0.75 + 0.5, 0.0, 1.0);
        float w = cells(u, 5) * 0.6 + cells(u, 11) * 0.27 + cells(u, 23) * 0.13, fine = cells(u, 9) * 0.55 + cells(u, 19) * 0.3 + cells(u, 37) * 0.15;
        gl_FragColor = vec4(clamp((p - (w - 1.0)) / (2.0 - w), 0.0, 1.0) * 0.5 + w * 0.5, fine, 0.0, 1.0);
      }`,
  }));
  const u = (quad.material as THREE.ShaderMaterial).uniforms.z!;
  for (let i = 0; i < N; i++) { u.value = (i + 0.5) / N; gl.setRenderTarget(t, i); quad.render(gl); }
  gl.setRenderTarget(null); (quad.material as THREE.Material).dispose(); quad.dispose();
  return t;
}

/** Where clouds stand (red, spread so that a share `c` of the map is above 1 - c), how tall they are (green), and streaks for the high thin ones (blue). */
function weather(): THREE.DataTexture {
  const N = 256, a = tileNoise(N, 301, [[5, 1], [11, 0.75], [23, 0.4], [47, 0.2]]), b = tileNoise(N, 302, [[7, 1], [17, 0.5]]), c = tileNoise(N, 303, [[4, 1], [13, 0.6], [40, 0.45], [100, 0.3]]), px = new Uint8Array(N * N * 4);
  const order = Uint32Array.from(a.keys()).sort((i, j) => a[i]! - a[j]!); // now every height is as common as every other
  order.forEach((i, k) => { px[i * 4] = (k / (N * N)) * 255.99; });
  for (let i = 0; i < N * N; i++) { px[i * 4 + 1] = b[i]! * 255; px[i * 4 + 2] = c[i]! * 255; px[i * 4 + 3] = 255; }
  const t = new THREE.DataTexture(px, N, N); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.minFilter = THREE.LinearMipmapLinearFilter; t.magFilter = THREE.LinearFilter; t.generateMipmaps = true; t.needsUpdate = true;
  return t;
}

const DENSE = /* glsl */ `
  precision highp sampler3D;
  uniform sampler3D shape; uniform sampler2D weather; uniform float cover; uniform vec2 drift, layer;
  #define BASE layer.x
  #define THICK layer.y
  /** How much cloud there is at a place whose height in the layer is h (0 to 1). */
  float dense(vec3 p, float h, bool fine) {
    vec2 at = p.xz + drift; vec4 w = textureLod(weather, at / ${REPEAT.toFixed(1)}, 0.0);
    float c = clamp((w.r - (1.0 - cover)) / 0.34, 0.0, 1.0); if (c <= 0.0) return 0.0;
    float top = mix(0.28, 1.0, c * (0.35 + 0.65 * w.g)), form = smoothstep(0.0, 0.06, h) * (1.0 - smoothstep(top * 0.35, top, h));
    c = pow(c, 0.7) * form * 0.86; if (c <= 0.0) return 0.0;
    vec3 q = vec3(at.x, p.y, at.y);
    float d = (textureLod(shape, q / 3100.0, 0.0).r - (1.0 - c)) / c; if (d <= 0.0) return 0.0;
    d *= c;
    if (fine) { float e = textureLod(shape, q / 640.0 + 0.3, 0.0).g; d = max(d - (h < 0.25 ? 1.0 - e : e * 0.75 + 0.1) * 0.34 * (1.0 - d), 0.0); }
    return d;
  }`;

/** What is left of the sun under the clouds, for the ground: painted a few times a second into a picture 16 km across. */
const SHADE = /* glsl */ `varying vec2 vUv; uniform vec3 sunDir; uniform float cloudSpan; uniform vec2 cloudAt; ${DENSE}
  void main() { vec2 g = (vUv - 0.5) * cloudSpan + cloudAt; vec3 d = sunDir / max(sunDir.y, 0.12); float t = 0.0;
    for (int i = 0; i < 10; i++) { float h = (float(i) + 0.5) / 10.0; vec3 p = vec3(g.x, 0.0, g.y) + d * (BASE + THICK * h); t += dense(p, h, false); }
    gl_FragColor = vec4(vec3(mix(0.1, 1.0, exp(-t * 2.6))), 1.0); }`;

/** Looks through the cloud layer, step by step, at low resolution and a little differently every frame. */
const MARCH = (steps: number, taps: number) => /* glsl */ `
  layout(location = 0) out vec4 outLight; layout(location = 1) out vec4 outFar;
  in vec2 vUv; uniform mat4 eyeWorld; uniform vec2 slope; uniform vec3 eye; uniform float frame, depthK, seeAll; uniform sampler2D depthMap; uniform vec3 cloudDir, cloudCol, skyUp;
  #define texture2D texture
  ${DENSE} ${SKY_AT} ${AIR_BETWEEN}
  /** The ways along a ray to the shell at height H above the pad, on a round earth. */
  vec2 shell(float y, float m, float H) { float R = ${EARTH.toFixed(1)}, b = m * (R + y), c = (y - H) * (2.0 * R + y + H), q = b * b - c; if (q < 0.0) return vec2(-1.0); q = sqrt(q); return vec2(-b - q, -b + q); }
  float hg(float c, float g) { return 0.0795775 * (1.0 - g * g) / pow(max(1.0 + g * g - 2.0 * g * c, 1e-3), 1.5); }
  void main() {
    vec3 ray = vec3((vUv * 2.0 - 1.0) * slope, -1.0); float len = length(ray); vec3 d = mat3(eyeWorld) * (ray / len);
    outLight = vec4(0.0, 0.0, 0.0, 1.0); outFar = vec4(0.0);
    float z = textureLod(depthMap, vUv, 0.0).r, seen = z >= 1.0 ? 1e9 : (exp2(z * depthK) - 1.0) * len, y = eye.y, t0, t1;
    vec2 lo = shell(y, d.y, BASE), hi = shell(y, d.y, BASE + THICK);
    if (y < BASE) { if (d.y < -0.002 && seen < 1e8) return; t0 = lo.y; t1 = hi.y; }
    else if (y > BASE + THICK) { if (hi.x < 0.0) return; t0 = hi.x; t1 = lo.x > 0.0 ? lo.x : hi.y; }
    else { t0 = 0.0; t1 = lo.x > 0.0 ? lo.x : hi.y; }
    if (seen > t0 && seen > 60.0) t1 = min(t1, seen); // something near by does not cut a hole in the clouds behind it
    t1 = min(t1, t0 + 14000.0);
    if (t1 <= t0 || t0 > 42000.0) return;
    float noise = fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715))) + frame * 0.61803399);
    float size = clamp((t1 - t0) / float(${steps}), 24.0, 1000.0), t = t0 + size * noise, clear = 1.0, far = 0.0, wide = 0.0, c = dot(d, cloudDir);
    vec3 sum = vec3(0.0); float f1 = mix(hg(c, 0.72), hg(c, -0.18), 0.45), f2 = mix(hg(c, 0.36), hg(c, -0.09), 0.5), f3 = 0.0795775;
    for (int i = 0; i < ${steps}; i++) {
      if (t > t1 || clear < 0.03) break;
      vec3 p = eye + d * t; float up = p.y + t * t * (1.0 - d.y * d.y) / ${(2 * EARTH).toFixed(1)}, h = (up - BASE) / THICK, n = dense(vec3(p.x, up, p.z), clamp(h, 0.0, 1.0), true);
      if (n > 0.004) {
        float deep = 0.0, s = 0.0, step = 38.0;
        for (int k = 0; k < ${taps}; k++) { vec3 q = vec3(p.x, up, p.z) + cloudDir * (s + step * 0.5); float hh = (q.y - BASE) / THICK; if (hh > 1.0 || hh < 0.0) break; deep += dense(q, clamp(hh, 0.0, 1.0), k < 2) * step; s += step; step *= 1.9; }
        deep *= 0.045;
        // light that has bounced once, a few times, and many times
        float in1 = f1 * exp(-deep) + 0.62 * f2 * exp(-deep * 0.36) + 0.5 * f3 * exp(-deep * 0.11);
        vec3 light = cloudCol * in1 * 2.05 + skyUp * (0.1 + 0.2 * clamp(h * 1.3, 0.0, 1.0));
        float cut = exp(-n * 0.055 * size), here = clear * (1.0 - cut);
        sum += light * here; far += t * here; wide += here; clear *= cut;
      }
      t += size;
    }
    if (wide < 0.002) { outFar = vec4(t0); return; }
    far /= wide; clear = clear < 0.035 ? 0.0 : clear;
    vec3 air = airBetween(far, y, eye.y + d.y * far + far * far / ${(2 * EARTH).toFixed(1)});
    // from far away a cloud melts into the sky behind it
    float gone = smoothstep(24000.0, 40000.0, far); clear = mix(clear, 1.0, gone); sum *= 1.0 - gone;
    outLight = vec4(sum * air + skyAt(vec3(d.x, max(d.y, 0.012), d.z)) * (1.0 - air) * (1.0 - clear), clear); outFar = vec4(far);
  }`;

/** Mixes this frame's rough picture of the clouds into the ones before, moved to where the camera looks now. */
const BLEND = /* glsl */ `varying vec2 vUv; uniform sampler2D now, dist, old; uniform mat4 eyeWorld, before; uniform vec2 slope, texel; uniform vec3 eye; uniform float keep;
  void main() {
    vec4 c = texture2D(now, vUv), lo = c, hi = c, sum = c;
    for (int i = 0; i < 8; i++) { int k = i < 4 ? i : i + 1; vec4 q = texture2D(now, vUv + vec2(float(k % 3) - 1.0, float(k / 3) - 1.0) * texel); lo = min(lo, q); hi = max(hi, q); sum += q; }
    vec4 mean = sum / 9.0; float far = max(texture2D(dist, vUv).r, 400.0);
    vec3 d = mat3(eyeWorld) * normalize(vec3((vUv * 2.0 - 1.0) * slope, -1.0)); vec4 p = before * vec4(eye + d * far, 1.0); vec2 uv = p.xy / p.w * 0.5 + 0.5;
    if (keep < 0.01 || p.w <= 0.0 || min(uv.x, uv.y) < 0.0 || max(uv.x, uv.y) > 1.0) { gl_FragColor = mix(c, mean, 0.7); return; }
    vec4 slack = (hi - lo) * 0.35 + 0.01;
    gl_FragColor = mix(mix(c, mean, 0.35), clamp(texture2D(old, uv), lo - slack, hi + slack), keep);
  }`;

export class Clouds {
  private shape: THREE.WebGL3DRenderTarget; private map = weather();
  readonly shadow = new THREE.WebGLRenderTarget(320, 320, { depthBuffer: false, minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter });
  private raw: THREE.WebGLRenderTarget; private a: THREE.WebGLRenderTarget; private b: THREE.WebGLRenderTarget;
  private march: FullScreenQuad; private blend: FullScreenQuad; private shade: FullScreenQuad;
  private before = new THREE.Matrix4(); private lastEye = new THREE.Vector3(1e9, 0, 0); private lastFov = 0; private frame = 0; private shadeAt = -1e9;
  readonly shared = { shape: { value: null as THREE.Texture | null }, weather: { value: null as THREE.Texture | null }, cover: { value: 0.4 }, drift: { value: new THREE.Vector2(0, 0) }, layer: { value: new THREE.Vector2(1050, 1150) }, cloudDir: { value: new THREE.Vector3(0, 1, 0) }, cloudCol: { value: new THREE.Vector3() } };
  private heights: Uint8Array;
  constructor(gl: THREE.WebGLRenderer, view: { eyeWorld: { value: THREE.Matrix4 }; slope: { value: THREE.Vector2 }; eye: { value: THREE.Vector3 }; depthMap: { value: THREE.Texture | null }; depthK: { value: number }; haze: { value: number }; padHeight: { value: number } }, steps: number, taps: number) {
    this.shape = billows(gl, 96); this.shared.shape.value = this.shape.texture; this.shared.weather.value = this.map; this.heights = this.map.image.data as Uint8Array;
    const half = { type: THREE.HalfFloatType, depthBuffer: false, minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter, generateMipmaps: false } as const;
    this.raw = new THREE.WebGLRenderTarget(4, 4, { ...half, count: 2 }); this.a = new THREE.WebGLRenderTarget(4, 4, half); this.b = new THREE.WebGLRenderTarget(4, 4, half);
    const off = { depthTest: false, depthWrite: false };
    this.march = new FullScreenQuad(new THREE.ShaderMaterial({ ...off, glslVersion: THREE.GLSL3, uniforms: { ...view, ...this.shared, frame: { value: 0 }, seeAll: { value: 0 }, skyUp: lamp.skyOwn, skyMap: lamp.skyMap, skyDip: lamp.skyDip }, vertexShader: 'out vec2 vUv; void main(){ vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }', fragmentShader: MARCH(steps, taps) }));
    this.blend = new FullScreenQuad(new THREE.ShaderMaterial({ ...off, uniforms: { now: { value: this.raw.textures[0] }, dist: { value: this.raw.textures[1] }, old: { value: null }, before: { value: this.before }, texel: { value: new THREE.Vector2() }, keep: { value: 0 }, eyeWorld: view.eyeWorld, slope: view.slope, eye: view.eye }, vertexShader: FLAT, fragmentShader: BLEND }));
    this.shade = new FullScreenQuad(new THREE.ShaderMaterial({ ...off, uniforms: { ...this.shared, sunDir: lamp.sunDir, cloudSpan: lamp.cloudSpan, cloudAt: lamp.cloudAt }, vertexShader: FLAT, fragmentShader: SHADE }));
  }
  get picture() { return this.a.texture; }
  /** A place in the pattern that is clear for some 900 m round, with as many clouds as can be further out: the launch pad goes there. */
  clearSpot(): THREE.Vector2 {
    const N = 256, step = REPEAT / N, bar = (1 - this.shared.cover.value) * 255 - 4, at = (x: number, y: number) => this.heights[((((y % N) + N) % N) * N + (((x % N) + N) % N)) * 4]!;
    let best = new THREE.Vector2(5200, 1900), most = -Infinity;
    for (let y = 0; y < N; y += 4) for (let x = 0; x < N; x += 4) {
      let near = 0, far = 0;
      for (let k = 0; k < 12; k++) { const a = (k / 12) * 6.283; near = Math.max(near, at(Math.round(x + Math.cos(a) * 9), Math.round(y + Math.sin(a) * 9)), at(Math.round(x + Math.cos(a) * 4), Math.round(y + Math.sin(a) * 4))); far += at(Math.round(x + Math.cos(a) * 30), Math.round(y + Math.sin(a) * 30)) / 12; }
      const good = far - Math.max(Math.max(near, at(x, y)) - bar, 0) * 6;
      if (good > most) { most = good; best = new THREE.Vector2((x + 0.5) * step, (y + 0.5) * step); }
    }
    return best;
  }
  /** Roughly how much of the sun gets past the clouds to one spot, for things that are lit as a whole. */
  sunAt(p: THREE.Vector3): number {
    const N = 256, { layer, drift, cover } = this.shared, d = lamp.sunDir.value, up = layer.value.x + layer.value.y * 0.4 - p.y;
    if (up < 0) return 1;
    const x = Math.floor(((p.x + (d.x / d.y) * up + drift.value.x) / REPEAT) * N), y = Math.floor(((p.z + (d.z / d.y) * up + drift.value.y) / REPEAT) * N), w = this.heights[((((y % N) + N) % N) * N + (((x % N) + N) % N)) * 4]! / 255;
    return 1 - 0.85 * THREE.MathUtils.smoothstep((w - (1 - cover.value)) / 0.34, 0.12, 0.6);
  }
  resize(w: number, h: number) { for (const t of [this.raw, this.a, this.b]) t.setSize(w, h); (this.blend.material as THREE.ShaderMaterial).uniforms.texel!.value.set(1 / w, 1 / h); this.lastEye.x = 1e9; }
  /** `now` in seconds. */
  shadows(gl: THREE.WebGLRenderer, now: number, force: boolean) {
    if (!force && now - this.shadeAt < 0.6) return;
    this.shadeAt = now; gl.setRenderTarget(this.shadow); this.shade.render(gl); lamp.cloudMap.value = this.shadow.texture;
  }
  render(gl: THREE.WebGLRenderer, camera: THREE.PerspectiveCamera) {
    const jump = this.lastEye.distanceTo(camera.position) > 160 || Math.abs(this.lastFov / camera.fov - 1) > 0.2, m = (this.march.material as THREE.ShaderMaterial).uniforms, b = (this.blend.material as THREE.ShaderMaterial).uniforms;
    m.frame!.value = this.frame = (this.frame + 1) % 1024;
    gl.setRenderTarget(this.raw); this.march.render(gl);
    b.old!.value = this.a.texture; b.keep!.value = jump ? 0 : 0.9;
    gl.setRenderTarget(this.b); this.blend.render(gl);
    [this.a, this.b] = [this.b, this.a];
    this.before.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse); this.lastEye.copy(camera.position); this.lastFov = camera.fov;
  }
  dispose() {
    for (const t of [this.raw, this.a, this.b, this.shadow, this.shape]) t.dispose(); this.map.dispose(); lamp.cloudMap.value = WHITE_AGAIN;
    for (const q of [this.march, this.blend, this.shade]) { (q.material as THREE.Material).dispose(); q.dispose(); }
  }
}
const WHITE_AGAIN = lamp.cloudMap.value;
