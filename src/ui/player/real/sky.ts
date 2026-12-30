import * as THREE from 'three';
import { FullScreenQuad } from 'three/examples/jsm/postprocessing/Pass.js';
import { AIR_H, AIR_TOP, EARTH, HAZE_H, OZONE, RAYLEIGH, sunThrough, type Light, type SkyLook } from '../../../engine/air';
import { lamp, mood, SKY_AT } from './light';

const v3 = (l: Light) => `vec3(${l.map((x) => x.toExponential(4)).join(', ')})`;
export const FLAT = 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }';
/** The strength of the sun outside the air. A little bluer than white, because a camera is set to show a noon sun as white. */
export const SUN_TOP: Light = [3.5, 3.72, 4.25];
/** A full moon against the sun. In truth it is ten times fainter still; eyes and cameras make up for much of that. */
const MOON = 0.004;

/** The air between the eye and a thing: what is left of its light, for a way of `d` metres from height `y0` to height `y1` above the pad. */
export const AIR_BETWEEN = /* glsl */ `
  uniform float haze, padHeight;
  float airWay(float d, float a, float b, float H) { a = max(a, 0.0); b = max(b, 0.0); float t = (b - a) / H; return d * exp(-a / H) * (abs(t) < 0.001 ? 1.0 : (1.0 - exp(-t)) / t); }
  vec3 airBetween(float d, float y0, float y1) { y0 += padHeight; y1 += padHeight; return exp(-(${v3(RAYLEIGH)} * airWay(d, y0, y1, ${AIR_H.toFixed(1)}) + haze * 1.11 * airWay(d, y0, y1, ${HAZE_H.toFixed(1)}))); }`;

const AIR = /* glsl */ `
  uniform float haze; uniform sampler2D airMap, bounceMap;
  const float R = ${EARTH.toFixed(1)}, TOP = ${AIR_TOP.toFixed(1)}, DEEP = ${(AIR_TOP - EARTH).toFixed(1)}, PI = 3.14159265;
  float leave(float r, float m) { float b = r * m; return -b + sqrt(max(b * b + (TOP - r) * (TOP + r), 0.0)); }
  float high(float h, float m, float s) { float r = R + h, q = s * s + 2.0 * r * m * s; return h + q / (sqrt(max(r * r + q, 1.0)) + r); }
  float edge(float h) { return -sqrt(h * (2.0 * R + h)) / (R + h); }
  vec3 cut(float h) { return ${v3(RAYLEIGH)} * exp(-h / ${AIR_H.toFixed(1)}) + haze * 1.11 * exp(-h / ${HAZE_H.toFixed(1)}) + ${v3(OZONE)} * max(0.0, 1.0 - abs(h - 25000.0) / 15000.0); }
  /** What gets through the air to height h from a light at sine m. */
  vec3 through(float h, float m) { h = clamp(h, 0.0, DEEP); float e = edge(h); return textureLod(airMap, vec2((sqrt(clamp((m - e) / (1.0 - e), 0.0, 1.0)) * 255.0 + 0.5) / 256.0, (sqrt(h / DEEP) * 63.0 + 0.5) / 64.0), 0.0).rgb * smoothstep(e - 0.005, e + 0.005, m); }
  /** Light that has been scattered more than once: the same from all sides. */
  vec3 bounced(float h, float m) { return textureLod(bounceMap, vec2((sign(m) * sqrt(abs(m)) * 0.5 + 0.5) * 31.0 / 32.0 + 0.5 / 32.0, (sqrt(clamp(h / DEEP, 0.0, 1.0)) * 31.0 + 0.5) / 32.0), 0.0).rgb; }`;

const THROUGH = /* glsl */ `varying vec2 vUv; ${AIR}
  void main() { vec2 q = vec2((vUv.x * 256.0 - 0.5) / 255.0, (vUv.y * 64.0 - 0.5) / 63.0); float h = q.y * q.y * DEEP, e = edge(h), m = e + (1.0 - e) * q.x * q.x, r = R + h, far = leave(r, m), low = max(-r * m, 0.0), was = 0.0; vec3 o = vec3(0.0);
    for (int i = 1; i <= 40; i++) { float f = float(i) / 20.0 - 1.0, g = float(i) / 40.0, s = low > 0.0 ? (f < 0.0 ? low * (1.0 - f * f) : low + (far - low) * f * f) : far * g * g; o += cut(max(high(h, m, 0.5 * (s + was)), 0.0)) * (s - was); was = s; }
    gl_FragColor = vec4(exp(-o), 1.0); }`;
const BOUNCE = /* glsl */ `varying vec2 vUv; ${AIR}
  void main() { vec2 q = vec2((vUv.x * 32.0 - 0.5) / 31.0 * 2.0 - 1.0, (vUv.y * 32.0 - 0.5) / 31.0); float up = sign(q.x) * q.x * q.x, h = max(q.y * q.y * DEEP, 1.0), r = R + h, e = edge(h); vec3 sun = vec3(sqrt(1.0 - up * up), up, 0.0), sum = vec3(0.0), again = vec3(0.0);
    for (int n = 0; n < 48; n++) { float y = 1.0 - (float(n) + 0.5) / 24.0, a = float(n) * 2.3999632, k = sqrt(1.0 - y * y), c = k * cos(a) * sun.x + y * sun.y; bool land = y < e; float far = land ? -r * y - sqrt(max(r * r * y * y - h * (r + R), 0.0)) : leave(r, y), was = 0.0; vec3 left = vec3(1.0);
      for (int i = 1; i <= 12; i++) { float s = far * pow(float(i) / 12.0, 1.6), m = 0.5 * (s + was), hh = max(high(h, y, m), 0.0); vec3 ext = cut(hh), t = exp(-ext * (s - was)), sc = ${v3(RAYLEIGH)} * exp(-hh / ${AIR_H.toFixed(1)}) + haze * exp(-hh / ${HAZE_H.toFixed(1)}), part = left * sc * (1.0 - t) / max(ext, vec3(1e-12)); was = s;
        sum += part * through(hh, (r * up + m * c) / (R + hh)) * 0.0795775; again += part; left *= t; }
      if (land) { float g = (r * up + far * c) / R; sum += left * through(0.0, g) * max(g, 0.0) * 0.2 / PI; } }
    gl_FragColor = vec4(sum / 48.0 / (1.0 - again / 48.0), 1.0); }`;
const SKY = /* glsl */ `varying vec2 vUv; uniform float y, expo; uniform vec4 dull; uniform vec3 sun0, col0, sun1, col1, soil; ${AIR}
  void main() {
    float dip = asin(edge(y)), k = (vUv.y - 0.5) * 2.0, e = k > 0.0 ? dip + (PI * 0.5 - dip) * k * k : dip - (PI * 0.5 + dip) * k * k, a = (vUv.x - 0.5) * 2.0 * PI; vec3 d = vec3(cos(e) * cos(a), sin(e), cos(e) * sin(a));
    float r = R + y, b = r * d.y; bool land = k < 0.0; float far = land ? max(-b - sqrt(max(b * b - y * (r + R), 0.0)), 1.0) : leave(r, d.y);
    float c0 = dot(d, sun0), c1 = dot(d, sun1), g = 0.76, f = 0.0795775 * (1.0 - g * g), pm0 = f / pow(1.0 + g * g - 2.0 * g * c0, 1.5), pm1 = f / pow(1.0 + g * g - 2.0 * g * c1, 1.5), pr0 = 0.0596831 * (1.0 + c0 * c0), pr1 = 0.0596831 * (1.0 + c1 * c1), was = 0.0; bool moon = col1.g > 0.0;
    vec3 sum = vec3(0.0), left = vec3(1.0);
    for (int i = 1; i <= 24; i++) {
      float s = far * pow(float(i) / 24.0, 2.0), ds = s - was, m = 0.5 * (s + was), h = max(high(y, d.y, m), 0.0); was = s;
      vec3 sr = ${v3(RAYLEIGH)} * exp(-h / ${AIR_H.toFixed(1)}), ext = cut(h), t = exp(-ext * ds); float sm = haze * exp(-h / ${HAZE_H.toFixed(1)}), u0 = (r * sun0.y + m * c0) / (R + h);
      vec3 l = through(h, u0), more = bounced(h, u0), src = col0 * (sr * (l * pr0 + more) + sm * (l * pm0 + more));
      if (moon) { float u1 = (r * sun1.y + m * c1) / (R + h); l = through(h, u1); more = bounced(h, u1); src += col1 * (sr * (l * pr1 + more) + sm * (l * pm1 + more)); }
      sum += left * src * (1.0 - t) / max(ext, vec3(1e-12)); left *= t;
    }
    if (land) sum += left * soil;
    sum = sum * expo + vec3(0.00012, 0.00017, 0.00026) * expo; // the air itself glows a very little at night
    if (!land) sum = mix(sum, dull.rgb * (0.78 + 0.35 * max(d.y, 0.0)), dull.a); // under a closed cover of clouds
    gl_FragColor = vec4(sum, 1.0);
  }`;
/** All the light the sky sends down on level ground. */
const GATHER = /* glsl */ `varying vec2 vUv; ${SKY_AT}
  void main() { vec3 s = vec3(0.0); for (int i = 0; i < 160; i++) { float q = (float(i) + 0.5) / 160.0, k = sqrt(q), a = float(i) * 2.3999632; s += skyAt(vec3(cos(a) * k, sqrt(1.0 - q), sin(a) * k)); } gl_FragColor = vec4(s * 3.14159265 / 160.0, 1.0); }`;

/** What shines on a place now. Directions are in the scene's axes. */
export interface Lights { sun: THREE.Vector3; moon: THREE.Vector3; /** lit share of the moon, 0 to 1 */ lit: number }

const half = { type: THREE.HalfFloatType, minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter, depthBuffer: false, generateMipmaps: false } as const;
const shader = (fragmentShader: string, uniforms: Record<string, { value: unknown }>) => new FullScreenQuad(new THREE.ShaderMaterial({ depthTest: false, depthWrite: false, uniforms, vertexShader: FLAT, fragmentShader }));

/**
 * The sky of any hour, worked out from what sunlight does on its way through the air: blue at noon, orange at sunset, dark blue at dusk, and moonlit or
 * black at night. It is painted into a small picture (across: all the way round; up: height above the horizon) that everything else reads.
 */
export class Sky {
  private air = new THREE.WebGLRenderTarget(256, 64, half); private bounce = new THREE.WebGLRenderTarget(32, 32, half);
  readonly target = new THREE.WebGLRenderTarget(192, 128, { ...half, wrapS: THREE.RepeatWrapping });
  private one = new THREE.WebGLRenderTarget(1, 1, { type: THREE.FloatType, depthBuffer: false, minFilter: THREE.NearestFilter, magFilter: THREE.NearestFilter });
  private u = { haze: { value: 0 }, airMap: { value: this.air.texture }, bounceMap: { value: this.bounce.texture }, y: { value: 0 }, expo: { value: 1 }, dull: { value: new THREE.Vector4() }, sun0: { value: new THREE.Vector3() }, col0: { value: new THREE.Vector3() }, sun1: { value: new THREE.Vector3() }, col1: { value: new THREE.Vector3() }, soil: { value: new THREE.Vector3() } };
  private quads = { through: shader(THROUGH, this.u), bounce: shader(BOUNCE, this.u), sky: shader(SKY, this.u), gather: shader(GATHER, { skyMap: { value: this.target.texture }, skyDip: lamp.skyDip }) };
  private hazeWas = -1; private was = ''; private closed = 0; private cover = [0, 1];
  /** how strongly the picture is lit up: the pupil of the eye */ expo = 1;
  /** how much of that the sky itself gets. In the dark the ground is lit up so that the flight can be followed; a sky lit up as much would be grey, with no stars. */ own = 1;

  private draw(gl: THREE.WebGLRenderer, height: number) {
    this.u.dull.value.w = this.closed * (1 - THREE.MathUtils.smoothstep(height, this.cover[0]!, this.cover[1]!));
    this.u.y.value = Math.max(height, 1); lamp.skyDip.value = -Math.acos(EARTH / (EARTH + this.u.y.value)); this.u.expo.value = this.expo * this.own;
    gl.setRenderTarget(this.target); this.quads.sky.render(gl); gl.setRenderTarget(null); lamp.skyMap.value = this.target.texture;
  }
  /** Sets every lamp for this moment, over a pad `height` metres above the sea. */
  set(gl: THREE.WebGLRenderer, height: number, l: Lights, look: SkyLook) {
    const u = this.u, y = Math.max(height, 0), haze = look.haze;
    if (haze !== this.hazeWas) { this.hazeWas = u.haze.value = haze; gl.setRenderTarget(this.air); this.quads.through.render(gl); gl.setRenderTarget(this.bounce); this.quads.bounce.render(gl); gl.setRenderTarget(null); }
    const moon = MOON * l.lit ** 1.5, scaled = (t: Light, k: number) => new THREE.Vector3(t[0] * SUN_TOP[0] * k, t[1] * SUN_TOP[1] * k, t[2] * SUN_TOP[2] * k);
    u.sun0.value.copy(l.sun); u.col0.value.set(...SUN_TOP); u.sun1.value.copy(l.moon); u.col1.value.set(...SUN_TOP).multiplyScalar(l.moon.y > -0.1 ? moon : 0);
    // once as it is, to see how bright it is; the eye is then set to that
    this.expo = this.own = 1; this.closed = 0; u.soil.value.set(0, 0, 0); this.draw(gl, y);
    const px = new Float32Array(4); gl.setRenderTarget(this.one); this.quads.gather.render(gl); gl.readRenderTargetPixels(this.one, 0, 0, 1, 1, px); gl.setRenderTarget(null);
    const top = y + look.base + look.thick * 0.6, sunHigh = scaled(sunThrough(top, l.sun.y, haze), 1), bySun = sunHigh.y > 2e-3, main = bySun ? l.sun : l.moon, k = bySun ? 1 : moon;
    const direct = scaled(sunThrough(y, main.y, haze), k), level = direct.clone().multiplyScalar(Math.max(main.y, 0)), sky = new THREE.Vector3(px[0], px[1], px[2]);
    // a closed cover of clouds hides the sun and sends about a quarter of its light down, evenly and without colour; fog does much the same
    const closed = look.cover ** 3, veil = 1 - Math.exp(-(look.fog * look.fogDeep * 0.35) / Math.max(main.y, 0.12)), grey = (level.x + level.y + level.z) / 3;
    const dim = sky.clone().multiplyScalar(0.55).addScalar(grey * 0.27); sky.lerp(dim, closed); sky.addScalar(grey * veil * 0.45 * (1 - closed));
    const open = level.clone().multiplyScalar((1 - 0.85 * closed) * (1 - veil)).add(sky), bright = (0.25 * open.x + 0.65 * open.y + 0.1 * open.z) / Math.PI;
    // set for the ground, but never so far open that a grey sky turns white
    const above = (0.25 * sky.x + 0.65 * sky.y + 0.1 * sky.z) / Math.PI, dark = 1 - THREE.MathUtils.smoothstep(l.sun.y, -0.2, -0.02), want = ((1 - 0.62 * dark) * 2.35) / Math.max(bright, 0.00016) ** 0.82, most = 1.05 / Math.max(above, 1e-6), facing = 14 / Math.max(0.25 * direct.x + 0.65 * direct.y + 0.1 * direct.z, 1e-6), expo = (this.expo = (want ** -4 + most ** -4 + (facing / (1 - closed * 0.8)) ** -4) ** -0.25); // nor so far that what stands in a low sun burns out
    lamp.sunDir.value.copy(main); if (main.y < 0.03) { lamp.sunDir.value.y = 0.03; lamp.sunDir.value.normalize(); }
    lamp.sunCol.value.copy(direct).multiplyScalar(expo); lamp.skyUp.value.copy(sky).multiplyScalar(expo);
    lamp.skyDown.value.copy(open).multiply(new THREE.Vector3(0.16, 0.15, 0.1)).multiplyScalar(expo);
    this.own = 1 - 0.85 * (1 - THREE.MathUtils.smoothstep(l.sun.y, -0.27, -0.1)); lamp.skyOwn.value.copy(lamp.skyUp.value).multiplyScalar(this.own); lamp.skyUp.value.multiplyScalar(1 + (1 - this.own) * 1.1);
    lamp.fogDeep.value = look.fogDeep; lamp.fogUp.value = (look.fog * look.fogDeep * 0.35) / Math.max(main.y, 0.12);
    lamp.night.value = 1 - THREE.MathUtils.smoothstep(l.sun.y, -0.12, 0.03);
    mood.day.value.copy(lamp.sunCol.value).multiplyScalar(0.5 * (1 - veil) * (1 - 0.8 * closed)).add(lamp.skyUp.value).multiplyScalar(1 / Math.PI);
    u.soil.value.copy(open).multiply(new THREE.Vector3(0.075, 0.085, 0.05)).multiplyScalar(0.4 / Math.PI / Math.max(this.own, 0.4)); this.was = '';
    this.closed = closed * 0.92; this.cover = [y + look.base, y + look.base + look.thick]; const even = lamp.skyOwn.value; u.dull.value.set(even.x / Math.PI, even.y / Math.PI, even.z / Math.PI, 0);
    const iceCol = scaled(sunThrough(y + 9500, main.y, haze), k).multiplyScalar(expo); lamp.highCol.value.copy(iceCol);
    return { expo, cloudDir: (bySun || l.sun.y > l.moon.y ? l.sun : l.moon).clone(), cloudCol: (bySun ? sunHigh : scaled(sunThrough(top, l.moon.y, haze), moon)).multiplyScalar(expo), iceCol, night: lamp.night.value };
  }
  /** Paints it as seen from the camera, `y` metres above the sea. Only again when that has changed enough to be seen. */
  paint(gl: THREE.WebGLRenderer, y: number) {
    const key = `${Math.round(Math.log(Math.max(y, 1) + 400) * 60)}`;
    if (key === this.was) return;
    this.was = key; this.draw(gl, y);
  }
  dispose() { for (const t of [this.air, this.bounce, this.target, this.one]) t.dispose(); for (const q of Object.values(this.quads)) { (q.material as THREE.Material).dispose(); q.dispose(); } }
}
