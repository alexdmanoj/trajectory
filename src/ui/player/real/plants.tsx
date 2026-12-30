import { useThree } from '@react-three/fiber';
import { useEffect, useLayoutEffect, useMemo, useRef } from 'react';
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { seeded } from '../../../engine/land';
import { lamp, litMaterial } from './light';
import { useCaster } from './shadows';

/** A tree on the ground: metres in the scene's own directions, half its width and about its height. */
export interface Stand { x: number; y: number; z: number; wide: number; tall: number; turn: number; colour: THREE.Color; /** 0 and 1 leafy, 2 a fir */ kind: number }

/** Leaves are cut out dot by dot. What they cover is marked as fully covered, however thin the cut (see OPEN in RealView). */
const CUT = { alphaToCoverage: true, blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.ZeroFactor, blendSrcAlpha: THREE.ZeroFactor, blendDstAlpha: THREE.ZeroFactor } as const;

type V = THREE.Vector3;
const vec = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);

/** Left half: a spray of leaves. Right half: a fir branch with its needles. Drawn once; grey, because every tree brings its own colour. */
let sprays: THREE.CanvasTexture | null = null;
function sprayTexture(): THREE.CanvasTexture {
  if (sprays) return sprays;
  const N = 512, c = document.createElement('canvas'); c.width = N * 2; c.height = N;
  const g = c.getContext('2d')!, r = seeded(404);
  g.lineCap = 'round';
  const grey = (v: number) => { const k = Math.round(Math.min(v, 1) * 255); return `rgb(${k},${k},${k})`; };
  for (let i = 0; i < 9; i++) { const a = (i / 9) * 6.28 + r(); g.strokeStyle = grey(0.22); g.lineWidth = 3; g.beginPath(); g.moveTo(N / 2, N / 2); g.quadraticCurveTo(N / 2 + Math.cos(a + 0.4) * 90, N / 2 + Math.sin(a + 0.4) * 90, N / 2 + Math.cos(a) * 190, N / 2 + Math.sin(a) * 190); g.stroke(); }
  const LEAVES = 330;
  for (let i = 0; i < LEAVES; i++) { // those behind are darker
    const front = i / LEAVES, a = r() * 6.28, d = Math.sqrt(r()) * (218 + 22 * Math.sin(a * 5 + 1) + 14 * Math.sin(a * 9)), x = N / 2 + Math.cos(a) * d, y = N / 2 + Math.sin(a) * d, l = 15 + r() * 13, w = l * (0.42 + r() * 0.18), t = a + (r() - 0.5) * 2.2, v = 0.34 + 0.42 * front + r() * 0.2;
    g.save(); g.translate(x, y); g.rotate(t); g.fillStyle = grey(v); g.beginPath(); g.moveTo(-l, 0); g.quadraticCurveTo(-l * 0.2, -w * 1.25, l, 0); g.quadraticCurveTo(-l * 0.2, w * 1.25, -l, 0); g.fill();
    g.fillStyle = grey(v * 0.82); g.beginPath(); g.moveTo(-l, 0); g.quadraticCurveTo(-l * 0.2, w * 1.25, l, 0); g.fill(); g.restore();
  }
  // the branch grows from the left edge to the right
  const twig = (x: number, y: number, a: number, len: number, deep: number) => {
    const n = Math.round(len / 4.6);
    for (let i = 0; i < n; i++) { const f = i / n, px = x + Math.cos(a) * len * f, py = y + Math.sin(a) * len * f, nl = (deep ? 15 - 5 * f : 21 - 8 * f) * (0.7 + r() * 0.6); for (const s of [-1, 1]) { const b = a + s * (0.75 + r() * 0.35); g.strokeStyle = grey(0.36 + r() * 0.5); g.lineWidth = 2.3; g.beginPath(); g.moveTo(px, py); g.lineTo(px + Math.cos(b) * nl, py + Math.sin(b) * nl); g.stroke(); } }
    g.strokeStyle = grey(0.25); g.lineWidth = 4 - deep; g.beginPath(); g.moveTo(x, y); g.lineTo(x + Math.cos(a) * len, y + Math.sin(a) * len); g.stroke();
  };
  twig(N + 8, N / 2, 0, 470, 0);
  for (let i = 0; i < 11; i++) { const f = i / 11, x = N + 34 + f * 405; for (const s of [-1, 1]) twig(x + s * 9, N / 2, s * (0.66 + r() * 0.26), ((1 - f) * 190 + 30) * (0.72 + r() * 0.42), 1.4); }
  sprays = new THREE.CanvasTexture(c); sprays.premultiplyAlpha = true; sprays.anisotropy = 4;
  return sprays;
}

interface Build { pos: number[]; nor: number[]; uv: number[]; part: number[] }
/** One flat card with a piece of the picture. `part` is 1 on leaves, with how much light reaches in there. */
function card(b: Build, at: V, right: V, up: V, u0: number, u1: number, normal: (p: V) => V, light: (p: V) => number) {
  const corners: Array<[number, number]> = [[-1, -1], [1, -1], [1, 1], [-1, -1], [1, 1], [-1, 1]];
  for (const [i, j] of corners) { const p = at.clone().addScaledVector(right, i).addScaledVector(up, j), n = normal(p); b.pos.push(p.x, p.y, p.z); b.nor.push(n.x, n.y, n.z); b.uv.push(u0 + (u1 - u0) * (i * 0.5 + 0.5), j * 0.5 + 0.5); b.part.push(1, light(p)); }
}
function wood(b: Build, from: V, to: V, r0: number, r1: number, sides: number) {
  const g = new THREE.CylinderGeometry(r1, r0, from.distanceTo(to), sides, 1, true).toNonIndexed(), q = new THREE.Quaternion().setFromUnitVectors(vec(0, 1, 0), to.clone().sub(from).normalize()), mid = from.clone().add(to).multiplyScalar(0.5), p = g.getAttribute('position'), n = g.getAttribute('normal'), v = vec(0, 0, 0);
  for (let i = 0; i < p.count; i++) { v.fromBufferAttribute(p, i).applyQuaternion(q).add(mid); b.pos.push(v.x, v.y, v.z); v.fromBufferAttribute(n, i).applyQuaternion(q); b.nor.push(v.x, v.y, v.z); b.uv.push(0, 0); b.part.push(0, 0.75); }
  g.dispose();
}
const finish = (b: Build, wide: number, tall: number): THREE.BufferGeometry => {
  const g = new THREE.BufferGeometry(), pos = b.pos.map((v, i) => v / (i % 3 === 1 ? tall : wide)), nor = b.nor;
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(b.uv, 2)); g.setAttribute('part', new THREE.Float32BufferAttribute(b.part, 2));
  return g;
};

/** A leafy tree: a trunk that forks into its crown, and sprays of leaves all over the outside of it. */
function leafy(seed: number, tallness: number): THREE.BufferGeometry {
  const r = seeded(seed), b: Build = { pos: [], nor: [], uv: [], part: [] }, blobs: Array<[V, number]> = [[vec(0, 5.6 * tallness, 0), 2.5]], heart = vec(0, 4.4 * tallness, 0);
  const n = 6 + Math.floor(r() * 2);
  for (let i = 0; i < n; i++) { const a = (i / n) * 6.28 + r() * 0.6, d = 1.75 + r() * 0.8; blobs.push([vec(Math.cos(a) * d, (3.7 + r() * 2.4) * tallness, Math.sin(a) * d), 1.35 + r() * 0.65]); }
  blobs.push([vec((r() - 0.5) * 1.2, 7.5 * tallness, (r() - 0.5) * 1.2), 1.5]);
  const fork = vec((r() - 0.5) * 0.3, 2.5 * tallness, (r() - 0.5) * 0.3);
  wood(b, vec(0, -0.4, 0), fork, 0.24, 0.17, 7);
  for (const [c, k] of blobs) wood(b, fork.clone().add(vec(0, r() * 0.7, 0)), c.clone().lerp(fork, 0.12), 0.1, 0.03 + k * 0.004, 4);
  const light = (p: V) => { let deep = 0; for (const [c, k] of blobs) deep = Math.max(deep, 1 - p.distanceTo(c) / k); return Math.min(Math.max(0.42 + 0.6 * (1 - deep * 1.5) * (0.55 + 0.45 * Math.min(Math.max((p.y / tallness - 2) / 5, 0), 1)), 0.2), 1); };
  for (const [c, k] of blobs) {
    const m = Math.round(k * k * 5.2);
    for (let i = 0; i < m; i++) {
      const y = 1 - (2 * (i + 0.5)) / m, a = i * 2.39996 + r(), s = Math.sqrt(1 - y * y), out = vec(Math.cos(a) * s, y, Math.sin(a) * s), at = c.clone().addScaledVector(out, k * (0.72 + r() * 0.22));
      if (blobs.some(([o, q]) => o !== c && at.distanceTo(o) < q * 0.62)) continue; // hidden inside
      const face = out.clone().add(vec(r() - 0.5, r() - 0.5, r() - 0.5).multiplyScalar(1.5)).normalize(), right = vec(0, 1, 0).cross(face).normalize(), up = face.clone().cross(right), size = 0.78 + r() * 0.32;
      card(b, at, right.multiplyScalar(size), up.multiplyScalar(size), 0.004, 0.496, (p) => p.clone().sub(heart).normalize().multiplyScalar(0.8).addScaledVector(p.clone().sub(c).normalize(), 0.65).normalize(), light);
    }
  }
  return finish(b, 4.3, 8.1 * tallness);
}

/** A fir: branches in rings, longer towards the ground, hanging a little. */
function fir(seed: number): THREE.BufferGeometry {
  const r = seeded(seed), b: Build = { pos: [], nor: [], uv: [], part: [] }, H = 11.5;
  wood(b, vec(0, -0.4, 0), vec(0, H * 0.97, 0), 0.2, 0.03, 7);
  for (let i = 0; i < 25; i++) {
    const f = i / 24, y = 0.9 + f ** 0.92 * (H - 1.35), len = (2.7 * (1 - f) ** 0.9 + 0.26) * (0.8 + r() * 0.34), n = f > 0.85 ? 4 : f > 0.5 ? 6 : 7;
    for (let k = 0; k < n; k++) {
      const a = ((k + (i % 2) / 2) / n) * 6.28 + r() * 0.35, droop = -0.36 + 0.62 * f + (r() - 0.5) * 0.34, out = vec(Math.cos(a), 0, Math.sin(a)), way = out.clone().multiplyScalar(Math.cos(droop)).add(vec(0, Math.sin(droop), 0)), side = vec(-Math.sin(a), 0, Math.cos(a)), tilt = (r() - 0.5) * 1.1 + (k % 2 ? 0.55 : -0.55);
      const flat = side.clone().multiplyScalar(Math.cos(tilt)).addScaledVector(way.clone().cross(side), Math.sin(tilt)), at = vec(0, y, 0).addScaledVector(way, len * 0.5);
      card(b, at, way.clone().multiplyScalar(len * 0.53), flat.multiplyScalar(len * 0.42 + 0.08), 0.504, 0.996, (p) => vec(p.x, 0, p.z).normalize().multiplyScalar(0.75).add(vec(0, 0.55, 0)).normalize(), (p) => Math.min(0.35 + 0.65 * (Math.hypot(p.x, p.z) / (len + 0.01)) * (0.7 + 0.3 * f), 1));
    }
  }
  return finish(b, 4.3, 8.1);
}

/** The middle and the size of the ball that every tree fits in, in its own measure (half a width across, one height up). */
const CY = 0.64, RAD = 1.12, VIEWS = 8, KINDS = 3, CELL = 160;

const OCT = /* glsl */ `
  vec3 viewDir(vec2 e) { vec3 v = vec3(e.x + e.y, 0.0, e.x - e.y) * 0.5; v.y = 1.0 - abs(v.x) - abs(v.z); return normalize(v); }
  vec2 viewCell(vec3 d) { d.y = max(d.y, 0.0); d /= abs(d.x) + abs(d.y) + abs(d.z); return vec2(d.x + d.z, d.x - d.z); }`;

/** Every kind of tree photographed from 64 sides, with the way its leaves face, so that a whole forest is only one small card per tree. */
function photograph(gl: THREE.WebGLRenderer, kinds: THREE.BufferGeometry[]): THREE.WebGLRenderTarget {
  const t = new THREE.WebGLRenderTarget(CELL * VIEWS * KINDS, CELL * VIEWS, { count: 2, generateMipmaps: false, minFilter: THREE.LinearMipmapLinearFilter, magFilter: THREE.LinearFilter });
  const mat = new THREE.ShaderMaterial({
    glslVersion: THREE.GLSL3, side: THREE.DoubleSide, uniforms: { map: { value: sprayTexture() } },
    vertexShader: 'in vec2 part; out vec2 vPart; out vec2 vUv; out vec3 vN; void main(){ vPart = part; vUv = uv; vN = normal; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
    fragmentShader: 'layout(location = 0) out vec4 a; layout(location = 1) out vec4 b; in vec2 vPart; in vec2 vUv; in vec3 vN; uniform sampler2D map; void main(){ float l = 0.5; if (vPart.x > 0.5) { vec4 t = texture(map, vUv); if (t.a < 0.45) discard; l = t.r / t.a; } a = vec4(l, 1.0 - step(0.5, vPart.x), vPart.y, 1.0); b = vec4(normalize(vN) * 0.5 + 0.5, 1.0); }',
  });
  const scene = new THREE.Scene(), mesh = new THREE.Mesh(kinds[0], mat), cam = new THREE.OrthographicCamera(-RAD, RAD, RAD, -RAD, 0.01, 6), auto = gl.autoClear, alpha = gl.getClearAlpha(), colour = gl.getClearColor(new THREE.Color());
  scene.add(mesh); gl.setClearColor(0, 0); gl.setRenderTarget(t); gl.clear(); gl.autoClear = false;
  for (let k = 0; k < KINDS; k++) for (let j = 0; j < VIEWS; j++) for (let i = 0; i < VIEWS; i++) {
    mesh.geometry = kinds[k]!;
    const x = ((i + 0.5) / VIEWS) * 2 - 1, y = ((j + 0.5) / VIEWS) * 2 - 1, d = vec((x + y) / 2, 0, (x - y) / 2); d.y = 1 - Math.abs(d.x) - Math.abs(d.z); d.normalize();
    cam.position.set(0, CY, 0).addScaledVector(d, 3); cam.lookAt(0, CY, 0);
    t.viewport.set((k * VIEWS + i) * CELL, j * CELL, CELL, CELL); gl.setRenderTarget(t);
    if (k === KINDS - 1 && i === VIEWS - 1 && j === VIEWS - 1) for (const q of t.textures) q.generateMipmaps = true; // once, at the end
    gl.render(scene, cam);
  }
  gl.setRenderTarget(null); gl.autoClear = auto; gl.setClearColor(colour, alpha); mat.dispose();
  return t;
}

/** What a leaf's own grey and the tree's colour make together; bark keeps its own colour. */
const TINT = /* glsl */ `
  vec3 leafTint(float l, float bark, vec3 c) { return mix(c * (0.38 + 1.35 * l), vec3(0.085, 0.066, 0.05) * (0.7 + 0.6 * l), bark); }`;

interface Kit { shapes: THREE.BufferGeometry[]; photo: THREE.WebGLRenderTarget; near: THREE.Material; far: THREE.Material; nearShade: THREE.Material; farShade: THREE.Material; users: number }
const kits = new WeakMap<THREE.WebGLRenderer, Kit>();
const FAR_TOP = /* glsl */ `attribute float kind; varying vec2 vCell; flat varying vec3 vAx, vAz; ${OCT}`;
const FAR_PLACE = /* glsl */ `
  mat3 imT = mat3(modelMatrix) * mat3(instanceMatrix); vec3 sc = vec3(length(imT[0]), length(imT[1]), length(imT[2])), seat = (modelMatrix * instanceMatrix * vec4(0.0, ${CY.toFixed(2)}, 0.0, 1.0)).xyz;
  vec3 towards = isOrthographic ? sunDir * 1e4 : cameraPosition - seat, own = normalize(transpose(imT) * towards / (sc * sc));
  float luck = fract(sin(dot(seat.xz, vec2(12.9898, 78.233))) * 43758.5453) - 0.5;
  vec2 cell = clamp(floor((viewCell(own) * 0.5 + 0.5) * ${VIEWS.toFixed(1)} + luck * 0.5), 0.0, ${(VIEWS - 1).toFixed(1)});
  vec3 f = viewDir((cell + 0.5) / ${VIEWS.toFixed(1)} * 2.0 - 1.0), rt = normalize(cross(vec3(0.0, 1.0, 0.0), f)), upw = cross(f, rt);
  transformed = vec3(0.0, ${CY.toFixed(2)}, 0.0) + (rt * position.x + upw * position.y) * ${RAD.toFixed(2)};
  vCell = vec2((kind * ${VIEWS.toFixed(1)} + cell.x + position.x * 0.495 + 0.5) / ${(VIEWS * KINDS).toFixed(1)}, (cell.y + position.y * 0.495 + 0.5) / ${VIEWS.toFixed(1)}); vAx = imT[0] / sc.x; vAz = imT[2] / sc.z;`;

function makeKit(gl: THREE.WebGLRenderer): Kit {
  const shapes = [leafy(11, 1), leafy(29, 1.12), fir(47)], photo = photograph(gl, shapes), map = sprayTexture();
  const near = litMaterial('tree', { side: THREE.DoubleSide, map, ...CUT }, {
    vertexTop: 'attribute vec2 part; varying vec2 vPart;', leaf: true, small: true, lift: 0.7,
    vertex: 'vPart = part; { float s = sin(time * 1.7 + instanceMatrix[3].x * 0.31 + position.y * 2.0) + 0.5 * sin(time * 4.1 + position.x * 5.0 + instanceMatrix[3].z); transformed.xz += s * 0.004 * position.y * position.y * min(length(wind.xz) * 0.5, 4.0) * part.x; }',
    top: `varying vec2 vPart; ${TINT}`,
    albedo: 'vec4 t = texture2D(map, vMapUv); float a = vPart.x < 0.5 ? 1.0 : clamp((t.a - 0.42) / max(fwidth(t.a), 1e-3) + 0.5, 0.0, 1.0); if (a < 0.05) discard;\n#ifdef USE_INSTANCING_COLOR\n diffuseColor.rgb = leafTint(vPart.x < 0.5 ? 0.5 : t.r / max(t.a, 0.05), 1.0 - vPart.x, vColor);\n#endif\n diffuseColor.a = a;',
    normal: 'shade = vPart.y;',
  });
  const uniforms = { photo: { value: photo.textures[0]! }, faces: { value: photo.textures[1]! } };
  const far = litMaterial('far-tree', { ...CUT }, {
    vertexTop: FAR_TOP, vertex: FAR_PLACE, leaf: true, coarse: true, small: true, lift: 4, uniforms, top: `varying vec2 vCell; flat varying vec3 vAx, vAz; uniform sampler2D photo, faces; ${TINT}`,
    albedo: `vec4 t = texture2D(photo, vCell); vec2 px = fwidth(vCell) * vec2(${(CELL * VIEWS * KINDS).toFixed(1)}, ${(CELL * VIEWS).toFixed(1)}); float small = max(log2(max(px.x, px.y)), 0.0), a = clamp((t.a * (1.0 + small * 0.22) - 0.42) / max(fwidth(t.a), 0.12) + 0.5, 0.0, 1.0); if (a < 0.05) discard; t /= max(t.a, 0.05);\n#ifdef USE_INSTANCING_COLOR\n diffuseColor.rgb = leafTint(t.r, t.g, vColor);\n#endif\n diffuseColor.a = a;`,
    normal: 'vec4 fn = texture2D(faces, vCell); vec3 ln = fn.xyz / max(fn.a, 0.05) * 2.0 - 1.0; N = normalize(vAx * ln.x + vec3(0.0, ln.y, 0.0) + vAz * ln.z); shade = t.b;',
  });
  const LOG = ['#include <common>\n#include <logdepthbuf_pars_vertex>\n', '\n#include <logdepthbuf_vertex>\n', '#include <logdepthbuf_pars_fragment>\n', '\n#include <logdepthbuf_fragment>\n'];
  const nearShade = new THREE.ShaderMaterial({ side: THREE.DoubleSide, colorWrite: false, uniforms: { map: { value: map } }, vertexShader: `${LOG[0]}attribute vec2 part; varying vec2 vPart; varying vec2 vUv; void main(){ vPart = part; vUv = uv; vec4 mvPosition = modelViewMatrix * instanceMatrix * vec4(position, 1.0); gl_Position = projectionMatrix * mvPosition;${LOG[1]}}`, fragmentShader: `${LOG[2]}varying vec2 vPart; varying vec2 vUv; uniform sampler2D map; void main(){${LOG[3]} if (vPart.x > 0.5 && texture2D(map, vUv).a < 0.4) discard; gl_FragColor = vec4(1.0); }` });
  const farShade = new THREE.ShaderMaterial({ side: THREE.DoubleSide, colorWrite: false, uniforms: { ...uniforms, sunDir: lamp.sunDir }, vertexShader: `${LOG[0]}uniform vec3 sunDir; ${FAR_TOP} void main(){ vec3 transformed;${FAR_PLACE} vec4 mvPosition = modelViewMatrix * instanceMatrix * vec4(transformed, 1.0); gl_Position = projectionMatrix * mvPosition;${LOG[1]}}`, fragmentShader: `${LOG[2]}varying vec2 vCell; uniform sampler2D photo; void main(){${LOG[3]} if (texture2D(photo, vCell).a < 0.4) discard; gl_FragColor = vec4(1.0); }` });
  return { shapes, photo, near, far, nearShade, farShade, users: 0 };
}
function useKit(): Kit {
  const gl = useThree((s) => s.gl);
  const kit = useMemo(() => { let k = kits.get(gl); if (!k) { k = makeKit(gl); kits.set(gl, k); } return k; }, [gl]);
  useEffect(() => {
    kit.users++;
    return () => { if (--kit.users) return; setTimeout(() => { if (kit.users) return; kits.delete(gl); kit.shapes.forEach((s) => s.dispose()); kit.photo.dispose(); for (const m of [kit.near, kit.far, kit.nearShade, kit.farShade]) m.dispose(); }, 0); };
  }, [kit, gl]);
  return kit;
}

const setAll = (mesh: THREE.InstancedMesh, items: Stand[]) => {
  const o = new THREE.Object3D();
  items.forEach((t, i) => { o.position.set(t.x, t.y, t.z); o.rotation.y = t.turn; o.scale.set(t.wide, t.tall, t.wide); o.updateMatrix(); mesh.setMatrixAt(i, o.matrix); mesh.setColorAt(i, t.colour); });
  mesh.instanceMatrix.needsUpdate = true; if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
};
function Near({ items, geometry, kit }: { items: Stand[]; geometry: THREE.BufferGeometry; kit: Kit }) {
  const ref = useRef<THREE.InstancedMesh>(null);
  useLayoutEffect(() => { if (ref.current) { setAll(ref.current, items); ref.current.computeBoundingSphere(); } }, [items]);
  useCaster(ref, items, kit.nearShade);
  return items.length ? <instancedMesh key={items.length} ref={ref} args={[geometry, kit.near, items.length]} /> : null;
}
const quad = () => { const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute([-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0], 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute([0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 1, 0], 3)); g.setIndex([0, 1, 2, 0, 2, 3]); return g; };
function Far({ items, kit }: { items: Stand[]; kit: Kit }) {
  const ref = useRef<THREE.InstancedMesh>(null);
  const geo = useMemo(() => { const g = quad(); g.setAttribute('kind', new THREE.InstancedBufferAttribute(Float32Array.from(items, (t) => t.kind), 1)); return g; }, [items]);
  useEffect(() => () => geo.dispose(), [geo]);
  useLayoutEffect(() => { if (ref.current) setAll(ref.current, items); }, [items, geo]);
  useCaster(ref, items, kit.farShade);
  return items.length ? <instancedMesh key={items.length} ref={ref} args={[geo, kit.far, items.length]} frustumCulled={false} /> : null;
}

/** Trees: whole ones where the camera comes close (`close` says so), photographs of the same trees everywhere else. */
export function Trees({ items, close, most }: { items: Stand[]; close: (t: Stand) => boolean; /** how many may be whole */ most: number }) {
  const kit = useKit();
  const { near, far } = useMemo(() => {
    const near: Stand[][] = [[], [], []], far: Stand[] = []; let n = 0;
    for (const t of items) if (n < most && close(t)) { near[t.kind]!.push(t); n++; } else far.push(t);
    return { near, far };
  }, [items, close, most]);
  return <>{near.map((list, k) => <Near key={k} items={list} geometry={kit.shapes[k]!} kit={kit} />)}<Far items={far} kit={kit} /></>;
}

/* ---------- grass ---------- */

let blades: THREE.CanvasTexture | null = null;
/** A strip of meadow seen from the side: hundreds of thin blades, some dry, some with seeds. */
function bladeTexture(): THREE.CanvasTexture {
  if (blades) return blades;
  const W = 1024, H = 512, c = document.createElement('canvas'); c.width = W; c.height = H;
  const g = c.getContext('2d')!, r = seeded(88);
  g.lineCap = 'round';
  for (let i = 0; i < 330; i++) {
    const f = i / 330, x = 60 + r() * (W - 120), h = H * (0.28 + 0.66 * r() ** 1.3) * (0.75 + 0.25 * Math.sin((x / W) * Math.PI)), lean = (r() - 0.5) * 170, w = 3.4 + r() * 4.6, v = 0.42 + 0.4 * f + r() * 0.16, dry = r() < 0.17 ? 1 : 0, tip = x + lean, mid = x + lean * 0.28;
    const shade = g.createLinearGradient(0, H, 0, H - h), col = (k: number) => { const q = Math.min(v * k, 1) * 255; return `rgb(${Math.round(Math.min(q * (dry ? 1.18 : 0.92), 255))},${Math.round(q)},${Math.round(q * (dry ? 0.66 : 0.5))})`; };
    shade.addColorStop(0, col(0.45)); shade.addColorStop(0.45, col(0.95)); shade.addColorStop(1, col(1.18));
    g.fillStyle = shade; g.beginPath(); g.moveTo(x - w / 2, H); g.quadraticCurveTo(mid - w / 2, H - h * 0.55, tip, H - h); g.quadraticCurveTo(mid + w / 2, H - h * 0.55, x + w / 2, H); g.fill();
    if (dry && h > H * 0.6) for (let k = 0; k < 9; k++) { g.fillStyle = col(1.1); g.beginPath(); g.ellipse(tip - lean * 0.02 * k + (k % 2 ? 4 : -4), H - h + k * 8, 3, 6, lean * 0.004, 0, 6.3); g.fill(); }
  }
  blades = new THREE.CanvasTexture(c); blades.premultiplyAlpha = true; blades.anisotropy = 4;
  return blades;
}
export interface Tuft { x: number; y: number; z: number; k: number; colour: THREE.Color }
/** In the order in which a spectator at `eye` sees them, the closest first, so that they hide the others; and short where they would hide the pad at 0, 0. */
export function forEye(tufts: Tuft[], eye: readonly [number, number]): Tuft[] {
  const l = Math.hypot(eye[0], eye[1]) || 1, ex = eye[0] / l, ez = eye[1] / l;
  return tufts.map((t) => {
    const on = t.x * ex + t.z * ez, off = Math.abs(t.x * ez - t.z * ex);
    return { t: on > 0 && on < l && off < 1.6 + on * 0.05 ? { ...t, k: Math.min(t.k, 0.16 + on * 0.012) } : t, d: Math.hypot(t.x - eye[0], t.z - eye[1]) };
  }).sort((a, b) => a.d - b.d).map((q) => q.t);
}
/** Clumps of long grass that move in the wind. */
export function Meadow({ tufts }: { tufts: Tuft[] }) {
  const ref = useRef<THREE.InstancedMesh>(null);
  const { geo, mat } = useMemo(() => {
    const cards = [0, 1, 2].map((i) => { const g = new THREE.PlaneGeometry(0.62, 0.3, 1, 2); g.translate(0, 0.146, 0.03); g.rotateX(0.1); g.rotateY((i * Math.PI) / 3 + 0.2); const n = g.getAttribute('normal') as THREE.BufferAttribute; for (let k = 0; k < n.count; k++) n.setXYZ(k, 0, 1, 0); return g; }), geo = mergeGeometries(cards)!;
    cards.forEach((c) => c.dispose());
    const mat = litMaterial('meadow', { map: bladeTexture(), side: THREE.DoubleSide, ...CUT }, {
      leaf: true, coarse: true, small: true, vertexTop: 'varying float vRise;',
      vertex: 'vRise = uv.y; { float w = min(length(wind.xz), 12.0), q = instanceMatrix[3].x * 0.9 + instanceMatrix[3].z * 0.7; vec2 push = normalize(wind.xz + 1e-4) * (0.004 * w + 0.0045 * w * sin(time * 2.6 - q) + 0.002 * w * sin(time * 6.1 + q * 3.0)); transformed.x += push.x * uv.y * uv.y; transformed.z += push.y * uv.y * uv.y; }',
      top: 'varying float vRise;',
      albedo: 'vec4 t = texture2D(map, vMapUv); float a = clamp((t.a - 0.36) / max(fwidth(t.a), 1e-3) + 0.5, 0.0, 1.0); if (a < 0.05) discard; diffuseColor.rgb = t.rgb / max(t.a, 0.05) * vec3(1.16, 1.0, 1.55); diffuseColor.a = a;',
      normal: 'shade = 0.35 + 0.65 * vRise;',
    });
    return { geo, mat };
  }, []);
  useEffect(() => () => { geo.dispose(); mat.dispose(); }, [geo, mat]);
  useLayoutEffect(() => {
    const m = ref.current; if (!m) return;
    const o = new THREE.Object3D(), r = seeded(5);
    tufts.forEach((t, i) => { o.position.set(t.x, t.y - 0.01, t.z); o.rotation.y = r() * 6.28; o.scale.set(t.k * (0.8 + r() * 0.5), t.k * (0.6 + r() * 0.75), t.k * (0.8 + r() * 0.5)); o.updateMatrix(); m.setMatrixAt(i, o.matrix); m.setColorAt(i, t.colour); });
    m.instanceMatrix.needsUpdate = true; if (m.instanceColor) m.instanceColor.needsUpdate = true;
  }, [tufts]);
  return tufts.length ? <instancedMesh key={tufts.length} ref={ref} args={[geo, mat, tufts.length]} frustumCulled={false} /> : null;
}
