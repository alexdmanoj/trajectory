import { Html } from '@react-three/drei';
import { useFrame } from '@react-three/fiber';
import { useEffect, useMemo, useRef } from 'react';
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { airliners, along, type Airliner, type Skies } from './airRoutes';
import { lamp, SKY_AT, wisps } from './real/light';

/* ---------- the aircraft: a twin-engined wide-body of 64 m, nose along +x, right wing along +z ---------- */

type Rgb = [number, number, number];
const WHITE: Rgb = [0.86, 0.87, 0.88], GREY: Rgb = [0.5, 0.53, 0.57], DARK: Rgb = [0.03, 0.035, 0.04], METAL: Rgb = [0.62, 0.64, 0.67];
/** `tail` marks what is painted in the colour of the airline. */
function part(at: number[], uv: number[] | null, index: number[], colour: Rgb, tail = 0): THREE.BufferGeometry {
  const g = new THREE.BufferGeometry(), n = at.length / 3, col = new Float32Array(n * 4); for (let i = 0; i < n; i++) col.set([...colour, tail], i * 4);
  g.setAttribute('position', new THREE.Float32BufferAttribute(at, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(uv ?? new Array(n * 2).fill(0.004), 2)); g.setAttribute('paint', new THREE.BufferAttribute(col, 4)); g.setIndex(index); g.computeVertexNormals();
  return g;
}
/** A round body along x through rings of [x, radius, height of its middle]. */
function tube(rings: Array<[number, number, number]>, sides: number, colour: Rgb, z = 0, skin = false, inside = false): THREE.BufferGeometry {
  const at: number[] = [], uv: number[] = [], index: number[] = [], x0 = rings[0]![0], x1 = rings[rings.length - 1]![0];
  rings.forEach(([x, r, y]) => { for (let i = 0; i <= sides; i++) { const a = (i / sides) * Math.PI * 2; at.push(x, y - Math.cos(a) * r, z + Math.sin(a) * r); uv.push((x - x0) / (x1 - x0), skin ? 0.02 + 0.98 * (i / sides) : 0.004); } });
  for (let j = 0; j < rings.length - 1; j++) for (let i = 0; i < sides; i++) { const a = j * (sides + 1) + i, b = a + sides + 1; index.push(...(inside ? [a, b, a + 1, a + 1, b, b + 1] : [a, a + 1, b, a + 1, b + 1, b])); }
  return part(at, uv, index, colour);
}
/** A wing, a tailplane or a fin through sections of [x of the front edge, y, z, depth, thickness], from the root to the tip. */
function blade(sections: Array<[number, number, number, number, number]>, colour: Rgb, up: 'y' | 'z', tail = 0): THREE.BufferGeometry {
  const shape: Array<[number, number]> = [[0, 0], [0.06, 0.34], [0.3, 0.5], [0.65, 0.3], [1, 0], [0.65, -0.2], [0.3, -0.36], [0.06, -0.28]], n = shape.length, at: number[] = [], index: number[] = [];
  for (const [x, y, z, depth, thick] of sections) for (const [c, t] of shape) at.push(x - c * depth, up === 'y' ? y + t * thick : y, up === 'y' ? z : z + t * thick);
  const flip = up === 'y' ? sections[1]![2] > sections[0]![2] : true;
  for (let j = 0; j < sections.length - 1; j++) for (let i = 0; i < n; i++) { const a = j * n + i, b = j * n + ((i + 1) % n), c = a + n, d = b + n; index.push(...(flip ? [a, c, b, b, c, d] : [a, b, c, b, d, c])); }
  const e = (sections.length - 1) * n; for (let i = 1; i < n - 1; i++) index.push(...(flip ? [e, e + i + 1, e + i] : [e, e + i, e + i + 1]));
  return part(at, null, index, colour, tail);
}
export function airlinerGeometry(): THREE.BufferGeometry {
  const parts = [tube([[31.8, 0.04, -0.75], [31.2, 0.8, -0.62], [29.8, 1.65, -0.38], [27.6, 2.45, -0.14], [24.5, 2.92, 0], [19, 3, 0], [6, 3, 0], [-8, 3, 0], [-15, 2.9, 0.08], [-21, 2.35, 0.55], [-26.5, 1.5, 1.2], [-30.5, 0.72, 1.75], [-32, 0.2, 1.95]], 20, WHITE, 0, true)];
  for (const s of [1, -1]) {
    parts.push(blade([[9.5, -1.5, s * 2.2, 12.4, 1.7], [3.2, -0.75, s * 10.4, 7.6, 0.95], [-6.6, 0.65, s * 27, 3.1, 0.34], [-8.6, 1.35, s * 29.4, 2.1, 0.22], [-10.6, 3, s * 30.4, 1, 0.1]], GREY, 'y'));
    parts.push(blade([[-23.4, 1.5, s * 0.9, 5.8, 0.6], [-29.4, 2.2, s * 9.8, 2.2, 0.2]], GREY, 'y'));
    // engine: cowling, the dark mouth, the hot end, and what it hangs from
    parts.push(tube([[9.6, 1.62, -3.05], [9.3, 1.86, -3.05], [7.4, 1.98, -3.05], [4.9, 1.7, -3], [4.4, 1.5, -3]], 14, METAL, s * 9.8), tube([[9.55, 1.6, -3.05], [8.6, 1.3, -3.05], [8.5, 0.02, -3.05]], 14, DARK, s * 9.8, false, true), tube([[4.6, 1.1, -3], [3, 0.72, -2.95], [2, 0.08, -2.9]], 10, DARK, s * 9.8));
    parts.push(blade([[7.4, -1.25, s * 9.8, 6.6, 0.4], [5.4, -0.7, s * 9.8, 5.2, 0.4]], METAL, 'z'));
  }
  parts.push(blade([[-20.4, 2, 0, 9.6, 0.75], [-23.4, 5, 0, 7.4, 0.55], [-29.6, 12.4, 0, 3.6, 0.28]], WHITE, 'z', 1));
  const all = mergeGeometries(parts)!; parts.forEach((g) => g.dispose());
  return all;
}

let skin: THREE.CanvasTexture | null = null;
/** What is painted on the body: windows, doors, the cockpit, a grey belly and a name. */
function skinMap(): THREE.CanvasTexture {
  if (skin) return skin;
  const c = document.createElement('canvas'); c.width = 1024; c.height = 256; const g = c.getContext('2d')!, W = c.width, H = c.height;
  g.fillStyle = '#fff'; g.fillRect(0, 0, W, H);
  // round the body: 0 and 1 are the belly, 1/4 the right side, 1/2 the top, 3/4 the left side. The picture stands on its head in v.
  const row = (v: number) => H * (1 - v);
  for (const side of [0.27, 0.73]) {
    const y = row(side), up = side < 0.5 ? -1 : 1;
    g.fillStyle = '#273142'; for (let x = 118; x < 838; x += 9) if (Math.abs(x - 300) > 9 && Math.abs(x - 560) > 9) g.fillRect(x, y - 2.5, 4, 6);
    g.strokeStyle = '#9aa3b0'; g.lineWidth = 1.4; for (const x of [96, 296, 556, 846]) g.strokeRect(x, y - 9, 11, 20);
    g.fillStyle = '#1b222e'; g.beginPath(); g.moveTo(34, y + up * 14); g.lineTo(58, y + up * 12); g.lineTo(60, y + up * 23); g.lineTo(42, y + up * 27); g.fill();
    g.save(); g.translate(226, y + up * 24); g.scale(up, -up); // to be read from outside: the nose is on the right on one side and on the left on the other
    g.fillStyle = '#1f4b8f'; g.font = '700 21px sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText('TRAJECTORY', 0, 0); g.restore();
  }
  g.fillStyle = 'rgba(120,130,146,.75)'; g.fillRect(6, row(0.13), W, row(0) - row(0.13)); g.fillRect(6, 0, W, row(0.87));
  g.fillStyle = '#fff'; g.fillRect(0, H - 4, 8, 4); // what is not the body takes its colour from this corner
  skin = new THREE.CanvasTexture(c); skin.colorSpace = THREE.SRGBColorSpace; skin.anisotropy = 4;
  return skin;
}

export const LOG = ['#include <common>\n#include <logdepthbuf_pars_vertex>\n', '\n#include <logdepthbuf_vertex>\n', '#include <logdepthbuf_pars_fragment>\n', '\n#include <logdepthbuf_fragment>\n'];
export const OUT = '\n#include <tonemapping_fragment>\n#include <colorspace_fragment>\n';
/** The light in the simple view, where it is always a fine afternoon. */
export const plainLight = () => ({ sunDir: lamp.sunDir, sunCol: { value: new THREE.Vector3(2.6, 2.5, 2.3) }, skyOwn: { value: new THREE.Vector3(0.75, 0.95, 1.25) }, skyDown: { value: new THREE.Vector3(0.3, 0.32, 0.3) }, night: { value: 0 }, time: { value: 0 } });
const realLight = () => ({ sunDir: lamp.sunDir, sunCol: lamp.highCol, skyOwn: lamp.skyOwn, skyDown: lamp.skyDown, night: lamp.night, time: lamp.time });

/** Up there nothing is in the shade of the clouds, so an aircraft has the whole sun, and shines where the light glances off it. */
const bodyMaterial = (real: boolean) => new THREE.ShaderMaterial({
  uniforms: { ...(real ? realLight() : plainLight()), skin: { value: skinMap() }, skyMap: lamp.skyMap, skyDip: lamp.skyDip },
  vertexShader: `${LOG[0]}attribute vec4 paint; varying vec3 vN, vAt, vPaint; varying vec2 vUv2;
    void main() { vUv2 = uv; vPaint = mix(paint.rgb, instanceColor, paint.a); vN = mat3(instanceMatrix) * normal; vec4 at = instanceMatrix * vec4(position, 1.0); vAt = at.xyz; vec4 mvPosition = viewMatrix * at; gl_Position = projectionMatrix * mvPosition;${LOG[1]}}`,
  fragmentShader: `${LOG[2]}uniform sampler2D skin; uniform float night; uniform vec3 sunDir, sunCol, skyOwn, skyDown; varying vec3 vN, vAt, vPaint; varying vec2 vUv2; ${SKY_AT}
    void main() {${LOG[3]} vec3 n = normalize(vN), eye = normalize(cameraPosition - vAt), look = texture2D(skin, vUv2).rgb, c = vPaint * look, r = reflect(-eye, n); float fresnel = 0.04 + 0.5 * pow(1.0 - max(dot(n, eye), 0.0), 5.0);
      vec3 lit = c * 0.3183 * (sunCol * max(dot(n, sunDir), 0.0) + mix(skyDown * 1.4, skyOwn, 0.5 + 0.5 * n.y)), sky = ${real ? 'skyAt(r)' : 'mix(skyDown, skyOwn, 0.5 + 0.5 * r.y) * 0.4'};
      lit += vec3(1.0, 0.8, 0.52) * night * 0.9 * smoothstep(0.1, 0.055, look.b); // the cabin windows after dark
      gl_FragColor = vec4(lit + sky * fresnel + sunCol * (0.6 * pow(max(dot(r, sunDir), 0.0), 90.0)), 1.0);${OUT}}`,
});

const STEPS = 72;
/** A strip that always turns its face to the eye. `position.x` runs from the engines (0) to the old end (1), `position.y` across. */
function trailGeometry(count: number): THREE.InstancedBufferGeometry {
  const g = new THREE.InstancedBufferGeometry(), at: number[] = [], index: number[] = [];
  for (let i = 0; i <= STEPS; i++) { at.push(i / STEPS, -1, 0, i / STEPS, 1, 0); if (i < STEPS) { const a = i * 2; index.push(a, a + 1, a + 2, a + 1, a + 3, a + 2); } }
  g.setAttribute('position', new THREE.Float32BufferAttribute(at, 3)); g.setIndex(index); g.instanceCount = count;
  g.setAttribute('head', new THREE.InstancedBufferAttribute(new Float32Array(count * 4), 4)); g.setAttribute('way', new THREE.InstancedBufferAttribute(new Float32Array(count * 4), 4));
  return g;
}
/**
 * Before the sky (`low` false) trails keep their distance in the realistic view, so that it can put clouds, air and fog before them. Before the ground and the clouds
 * below (`low`) that would take the haze off what shines through them, so there they mark what they cover, as smoke does.
 */
const trailMaterial = (real: boolean, low: boolean) => new THREE.ShaderMaterial({
  transparent: true, depthWrite: real && !low, side: THREE.DoubleSide, blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor, blendSrcAlpha: THREE.OneFactor, blendDstAlpha: THREE.OneMinusSrcAlphaFactor,
  uniforms: { ...(real ? realLight() : plainLight()), skyDip: lamp.skyDip, dot1: { value: 0.001 }, sight: { value: real ? 1e6 : 26000 } },
  vertexShader: `${LOG[0]}attribute vec4 head, way; uniform float dot1; varying vec4 vRun; varying vec3 vAt; varying float vThick, vSeed, vHalf;
    void main() { float k = position.x, s = 48.0 + head.w * pow(k, 2.3); vec3 dir = vec3(way.x, 0.0, way.y), c = head.xyz - dir * s; c.y -= 3.0 + 55.0 * (1.0 - exp(-s / 2600.0));
      float wide = 16.0 + 26.0 * smoothstep(0.0, 1800.0, s) + s * 0.0072, d = length(cameraPosition - c); vHalf = max(wide, 1.1 * dot1 * d);
      vec3 side = normalize(cross(dir, cameraPosition - c) + vec3(0.0, 1e-4, 0.0)), at = c + side * position.y * vHalf; vAt = at; vRun = vec4(s, position.y * wide, wide, k); vThick = way.z * min(1.0, 0.25 + wide / vHalf); vSeed = way.w; vRun.w = k;
      vec4 mvPosition = viewMatrix * vec4(at, 1.0); gl_Position = projectionMatrix * mvPosition; if (head.w < 1.0) gl_Position = vec4(2.0, 2.0, 2.0, 0.0);${LOG[1]}}`,
  fragmentShader: `${LOG[2]}uniform vec3 sunDir, sunCol, skyOwn; uniform float sight, skyDip; varying vec4 vRun; varying vec3 vAt; varying float vThick, vSeed, vHalf;
    float h(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
    float n(vec2 p) { vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f); return mix(mix(h(i), h(i + vec2(1.0, 0.0)), f.x), mix(h(i + vec2(0.0, 1.0)), h(i + 1.0), f.x), f.y); }
    void main() {${LOG[3]} vec3 way = normalize(vAt - cameraPosition); ${real ? `if (way.y ${low ? '>=' : '<'} skyDip) discard;` : ''} float s = vRun.x, old = smoothstep(300.0, 9000.0, s), run = dot(vAt.xz, vec2(0.71, 0.70)) + vAt.x * 0.31; // the pattern stays where it is while the aircraft flies on
      float y = vRun.y + (n(vec2(run / 420.0, vSeed * 91.0)) - 0.5) * vRun.z * 0.55 * old, apart = 9.8 + s * 0.0016, soft = 3.2 + 5.0 * smoothstep(0.0, 900.0, s) + s * 0.0023;
      float a = exp(-pow((y - apart) / soft, 2.0)) + exp(-pow((y + apart) / soft, 2.0)), puff = 0.55 * n(vec2(run / 230.0, y / vRun.z * 2.0 + vSeed * 37.0)) + 0.45 * n(vec2(run / 74.0, y / vRun.z * 5.0));
      a *= mix(1.0, 0.25 + 1.5 * puff, 0.25 + 0.75 * old) * smoothstep(48.0, 130.0, s) * (1.0 - smoothstep(0.35, 1.0, vRun.w)) * mix(1.0, 0.6, old) * (1.0 - pow(abs(vRun.y / vRun.z), 6.0));
      float d = length(vAt - cameraPosition); a = min(a * vThick, 0.94) * (1.0 - smoothstep(sight * 0.6, sight, d)); if (a < 0.006) discard;
      float to = max(dot(way, sunDir), 0.0); gl_FragColor = vec4(0.3183 * (sunCol * (0.72 + 1.5 * pow(to, 14.0)) + skyOwn * 1.15), 1.0);${OUT} gl_FragColor = vec4(gl_FragColor.rgb * a, a * ${low ? '0.85' : '0.66'}); }` // ice lets a good part of the sky through, so a trail is never darker than what is behind it,
});

/** Lights as pilots know them: red on the left wing, green on the right, white behind, a red beacon that pulses and white flashes from the wing tips. */
const LAMPS: Array<{ at: Rgb; colour: Rgb; power: number; kind: number }> = [
  { at: [-10, 2, -30], colour: [1, 0.06, 0.03], power: 1, kind: 0 }, { at: [-10, 2, 30], colour: [0.05, 1, 0.3], power: 1, kind: 0 }, { at: [-32, 2, 0], colour: [1, 0.95, 0.85], power: 0.9, kind: 0 },
  { at: [2, 3.2, 0], colour: [1, 0.08, 0.04], power: 2.4, kind: 1 }, { at: [2, -3.4, 0], colour: [1, 0.08, 0.04], power: 2.4, kind: 1 }, { at: [-9, 1.6, -29.6], colour: [1, 1, 1], power: 7, kind: 2 }, { at: [-9, 1.6, 29.6], colour: [1, 1, 1], power: 7, kind: 2 },
];
const lampMaterial = () => new THREE.ShaderMaterial({
  transparent: true, depthWrite: false, blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneFactor, blendSrcAlpha: THREE.ZeroFactor, blendDstAlpha: THREE.OneFactor, uniforms: { night: lamp.night, time: lamp.time, dots: { value: 1 } },
  vertexShader: `${LOG[0]}attribute vec3 colour; attribute vec3 how; uniform float night, time, dots; varying vec3 vCol;
    void main() { float d = length(position - cameraPosition), beat = fract(time * 0.82 + how.z), on = how.y < 0.5 ? 1.0 : how.y < 1.5 ? smoothstep(0.0, 0.06, beat) * smoothstep(0.32, 0.12, beat) : step(beat, 0.045) + step(0.1, beat) * step(beat, 0.145);
      float light = how.x * on * night * clamp(5.0e8 / (d * d), 0.35, 12.0), size = clamp(1.8 + 0.8 * log(max(light, 1.0)), 1.8, 5.5); vCol = colour * light * 1.4; gl_PointSize = light < 0.02 ? 0.0 : size * dots;
      vec4 mvPosition = viewMatrix * vec4(position, 1.0); gl_Position = projectionMatrix * mvPosition;${LOG[1]}}`,
  fragmentShader: `${LOG[2]}varying vec3 vCol; void main() {${LOG[3]} vec2 q = gl_PointCoord * 2.0 - 1.0; float r = dot(q, q); if (r > 1.0) discard; gl_FragColor = vec4(vCol * exp(-r * 2.6) * (1.0 - r), 0.0); }`,
});

/** Airliners above the clouds, with their trails and lights. In the free view the one that is looked at says what it is. */
export function Airliners({ skies, real, metric, name, under }: { skies: Skies; real: boolean; metric: boolean; /** the free view */ name: boolean; /** height of the clouds that hide them from below, m, when the sky is mostly covered */ under: number | null }) {
  const list = useMemo<Airliner[]>(() => airliners(skies), [skies.cloudTop, skies.pad, skies.apogee, skies.apogeeTime, skies.ice, skies.seed, skies.simple]); // eslint-disable-line react-hooks/exhaustive-deps
  const kit = useMemo(() => {
    const n = list.length, body = new THREE.InstancedMesh(airlinerGeometry(), bodyMaterial(real), n), trail = new THREE.Mesh(trailGeometry(n), trailMaterial(real, false)), under = real ? new THREE.Mesh(trail.geometry, wisps.add(trailMaterial(true, true))) : null, lights = new THREE.Points(new THREE.BufferGeometry(), lampMaterial());
    list.forEach((a, i) => body.setColorAt(i, new THREE.Color(a.tail)));
    const m = LAMPS.length, colour = new Float32Array(n * m * 3), how = new Float32Array(n * m * 3); list.forEach((a, i) => LAMPS.forEach((l, j) => { colour.set(l.colour, (i * m + j) * 3); how.set([l.power, l.kind, a.seed], (i * m + j) * 3); }));
    lights.geometry.setAttribute('position', new THREE.BufferAttribute(new Float32Array(n * m * 3), 3)); lights.geometry.setAttribute('colour', new THREE.BufferAttribute(colour, 3)); lights.geometry.setAttribute('how', new THREE.BufferAttribute(how, 3));
    for (const o of [body, trail, lights]) o.frustumCulled = false; trail.renderOrder = -40; lights.renderOrder = -39; if (under) { under.frustumCulled = false; under.renderOrder = -40; under.material.uniforms.dot1 = trail.material.uniforms.dot1!; } lights.visible = real;
    return { body, trail, under, lights, at: list.map(() => new THREE.Vector3()), since: 0, shown: -1, dark: false };
  }, [list, real]);
  useEffect(() => () => { for (const o of [kit.body, kit.trail, kit.lights]) { o.geometry.dispose(); (o.material as THREE.Material).dispose(); } kit.under?.material.dispose(); kit.body.dispose(); }, [kit]);
  const plate = useRef<THREE.Group>(null), words = useRef<HTMLDivElement>(null), tmp = useMemo(() => ({ m: new THREE.Matrix4(), v: new THREE.Vector3(), look: new THREE.Vector3(), full: new THREE.Vector2() }), []);
  useFrame(({ camera, gl, size }, delta) => {
    kit.since += Math.min(delta, 0.1);
    const head = kit.trail.geometry.getAttribute('head') as THREE.InstancedBufferAttribute, way = kit.trail.geometry.getAttribute('way') as THREE.InstancedBufferAttribute, spots = kit.lights.geometry.getAttribute('position') as THREE.BufferAttribute;
    list.forEach((a, i) => {
      const { s, seen } = along(a, kit.since), p = kit.at[i]!.set(a.x + a.dx * s, a.y, a.z + a.dz * s);
      // nose along the route, level; the right wing is where forward and up put it
      tmp.m.set(a.dx, 0, -a.dz, p.x, 0, 1, 0, p.y, a.dz, 0, a.dx, p.z, 0, 0, 0, 1); kit.body.setMatrixAt(i, tmp.m);
      head.setXYZW(i, p.x, p.y, p.z, a.trail); way.setXYZW(i, a.dx, a.dz, a.thick * seen, a.seed);
      LAMPS.forEach((l, j) => { tmp.v.set(...l.at).applyMatrix4(tmp.m); spots.setXYZ(i * LAMPS.length + j, tmp.v.x, tmp.v.y, tmp.v.z); });
    });
    kit.body.instanceMatrix.needsUpdate = head.needsUpdate = way.needsUpdate = spots.needsUpdate = true;
    const lens = camera as THREE.PerspectiveCamera; (kit.trail.material as THREE.ShaderMaterial).uniforms.dot1!.value = Math.tan((lens.fov * Math.PI) / 360) / Math.max(size.height / 2, 1);
    (kit.lights.material as THREE.ShaderMaterial).uniforms.dots!.value = Math.max(gl.getPixelRatio(), 1);
    /* the name of the one in the middle of the picture */
    let best = -1; if (name && !(under !== null && camera.position.y < under)) { camera.getWorldDirection(tmp.look); let c = Math.cos(0.1); kit.at.forEach((p, i) => { const k = tmp.v.copy(p).sub(camera.position).normalize().dot(tmp.look); if (k > c) { c = k; best = i; } }); }
    if (best >= 0) plate.current?.position.copy(kit.at[best]!);
    if (words.current && best !== kit.shown) {
      kit.shown = best; words.current.style.opacity = best < 0 ? '0' : '1';
      if (best >= 0) { const m = list[best]!.sea; words.current.textContent = `Airliner, ${metric ? `${(Math.round(m / 100) / 10).toFixed(1)} km` : `${(Math.round((m * 3.28084) / 100) * 100).toLocaleString('en-US')} ft`} up`; }
    }
  });
  return <>
    <primitive object={kit.body} /><primitive object={kit.trail} />{kit.under && <primitive object={kit.under} />}<primitive object={kit.lights} />
    <group ref={plate}><Html center zIndexRange={[3, 0]} style={{ pointerEvents: 'none' }}><div ref={words} className="scene-label plane-label" style={{ opacity: 0 }} /></Html></group>
  </>;
}
