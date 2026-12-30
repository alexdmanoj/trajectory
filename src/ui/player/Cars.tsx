import { useFrame } from '@react-three/fiber';
import { useEffect, useMemo } from 'react';
import * as THREE from 'three';
import { inUS, type LatLon, type PlacedTile } from '../../engine/geo';
import type { Pt } from '../../engine/land';
import { drivesLeft, FLEET, Traffic, type Network } from '../../engine/roads';
import { LOG, OUT, plainLight } from './Airliners';
import { LAMPS, vehicle } from './carModels';
import { segmentsOf, type Relief } from './Land';
import type { Detail } from './real/detail';
import { lamp, SHADE, SKY_AT } from './real/light';

/** The height of the ground as it is drawn, m: flat triangles between the corners of each tile's grid, and not the smooth hills those stand for. */
export function drawnHeight(tiles: PlacedTile[], relief: Relief): (east: number, north: number) => number {
  let last: PlacedTile | undefined; const segs = new Map<PlacedTile, number>(), has = (t: PlacedTile, e: number, n: number) => e >= t.west && e <= t.east && n >= t.south && n <= t.north;
  return (e, n) => {
    if (!last || !has(last, e, n)) last = tiles.find((t) => has(t, e, n)) ?? last;
    if (!last || !has(last, e, n)) return relief(e, n);
    const t = last; let seg = segs.get(t); if (!seg) segs.set(t, (seg = segmentsOf(t, relief)));
    const w = (t.east - t.west) / seg, h = (t.north - t.south) / seg, i = Math.min(Math.floor((e - t.west) / w), seg - 1), j = Math.min(Math.floor((t.north - n) / h), seg - 1), u = (e - t.west) / w - i, v = (t.north - n) / h - j;
    const x0 = t.west + i * w, y0 = t.north - j * h, nw = relief(x0, y0), se = relief(x0 + w, y0 - h);
    if (v >= u) { const sw = relief(x0, y0 - h); return nw + v * (sw - nw) + u * (se - sw); }
    const ne = relief(x0 + w, y0); return nw + u * (ne - nw) + v * (se - ne);
  };
}

const SUNNY = /* glsl */ `uniform vec3 sunDir, sunCol, skyUp, skyDown; uniform float night;`;
const lights = (real: boolean) => (real ? { ...lamp } : { ...plainLight(), skyUp: { value: new THREE.Vector3(0.75, 0.95, 1.25) } });
const SPIN = '6.2831853 * fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715))))';

/** Paint under clear lacquer, dark glass, rubber and lamps. */
const bodyMaterial = (real: boolean) => new THREE.ShaderMaterial({
  uniforms: lights(real),
  vertexShader: `${LOG[0]}attribute vec4 part, tint; varying vec4 vPart; varying vec3 vTint, vN, vAt; varying float vBrake;
    void main() { vPart = part; vTint = tint.rgb; vBrake = tint.a; mat4 m = modelMatrix * instanceMatrix; vN = mat3(m) * normal; vec4 at = m * vec4(position, 1.0); vAt = at.xyz; vec4 mvPosition = viewMatrix * at; gl_Position = projectionMatrix * mvPosition;${LOG[1]}}`,
  fragmentShader: `${LOG[2]}${SUNNY} varying vec4 vPart; varying vec3 vTint, vN, vAt; varying float vBrake; ${real ? SKY_AT + SHADE(SPIN) : ''}
    void main() {${LOG[3]} vec3 n = normalize(vN), eye = normalize(cameraPosition - vAt), r = reflect(-eye, n); if (dot(n, eye) < 0.0) r = reflect(r, n);
      float of = floor(vPart.a + 0.5), paint = of == 1.0 ? 1.0 : 0.0, glass = of == 2.0 ? 1.0 : 0.0, sunny = ${real ? 'sunlight(vAt, n, 0.35)' : '1.0'}; vec3 c = mix(vPart.rgb, vTint, paint);
      float shine = max(paint, glass) * (0.04 + 0.7 * pow(1.0 - max(dot(n, eye), 0.0), 5.0)) + glass * 0.05, low = 0.62 + 0.38 * smoothstep(-0.7, 0.5, n.y);
      vec3 lit = c * 0.3183 * (sunCol * max(dot(n, sunDir), 0.0) * sunny + mix(skyDown, skyUp, 0.5 + 0.5 * n.y) * low), sky = ${real ? 'skyAt(vec3(r.x, abs(r.y), r.z)) * (r.y > 0.0 ? 1.0 : 0.35)' : 'mix(skyDown, skyUp, 0.5 + 0.5 * r.y) * 0.4'};
      lit += sky * shine + sunCol * sunny * max(paint, glass) * (0.9 * pow(max(dot(r, sunDir), 0.0), 220.0) + 0.05 * pow(max(dot(r, sunDir), 0.0), 18.0));
      if (of == 3.0) lit += vec3(1.0, 0.93, 0.8) * night * 5.0; if (of == 4.0) lit += vec3(1.0, 0.03, 0.015) * (night * 0.5 + vBrake * mix(0.55, 1.3, night));
      gl_FragColor = vec4(lit, 1.0);${OUT}}`,
});

/** The shadow a car throws, as long as the sun is low, and the dark under it. It is laid over the ground, whatever that looks like. */
const shadowMaterial = (real: boolean) => new THREE.ShaderMaterial({
  transparent: true, depthWrite: false, blending: THREE.CustomBlending, blendSrc: THREE.ZeroFactor, blendDst: THREE.SrcColorFactor, blendSrcAlpha: THREE.ZeroFactor, blendDstAlpha: THREE.OneFactor, uniforms: lights(real),
  vertexShader: `${LOG[0]}uniform vec3 sunDir; attribute vec4 dims; varying vec2 vP, vCast; varying vec3 vAt, vHalf;
    void main() { mat4 m = modelMatrix * instanceMatrix; vec3 f = normalize(m[0].xyz), r = normalize(m[2].xyz); vHalf = vec3(dims.x, dims.y, dims.z);
      vCast = -vec2(dot(sunDir, f), dot(sunDir, r)) / max(sunDir.y, 0.16) * dims.z; vec2 a = min(-dims.xy, -dims.xy + vCast) - 0.7, b = max(dims.xy, dims.xy + vCast) + 0.7; vP = mix(a, b, position.xy + 0.5);
      vec4 at = m * vec4(vP.x + dims.w, 0.07, vP.y, 1.0); vAt = at.xyz; vec4 mvPosition = viewMatrix * at; gl_Position = projectionMatrix * mvPosition;${LOG[1]}}`,
  fragmentShader: `${LOG[2]}${SUNNY} varying vec2 vP, vCast; varying vec3 vAt, vHalf; ${real ? SHADE(SPIN) : ''}
    float away(vec2 p, vec2 h) { vec2 q = abs(p) - h; return length(max(q, 0.0)) + min(max(q.x, q.y), 0.0); }
    void main() {${LOG[3]} // a box drawn out along the light leaves a shape with six sides
      vec2 h = vHalf.xy * vec2(0.97, 0.94), q = abs(vP - vCast * 0.5) - h - abs(vCast) * 0.5, n = vec2(-vCast.y, vCast.x) / max(length(vCast), 1e-3); float t = clamp(dot(vP, vCast) / max(dot(vCast, vCast), 1e-3), 0.0, 1.0);
      float shade = 1.0 - smoothstep(-0.12 - 0.2 * t, 0.06 + 0.3 * t, max(max(q.x, q.y), abs(dot(vP, n)) - dot(h, abs(n))));
      float under = 1.0 - smoothstep(-0.75, 0.45, away(vP, vHalf.xy)), sun = ${real ? 'dot(sunCol, vec3(0.3, 0.6, 0.1)) * max(sunDir.y, 0.0) * sunlight(vAt, vec3(0.0, 1.0, 0.0), 0.6)' : '1.3'}, sky = ${real ? 'dot(skyUp, vec3(0.3, 0.6, 0.1))' : '1.6'};
      gl_FragColor = vec4(vec3((1.0 - shade * sun / (sun + sky)) * (1.0 - 0.62 * under)), 1.0); }`,
});
/** The light of the headlamps on the road. */
const beamMaterial = () => new THREE.ShaderMaterial({
  transparent: true, depthWrite: false, blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneFactor, blendSrcAlpha: THREE.ZeroFactor, blendDstAlpha: THREE.OneFactor, uniforms: { night: lamp.night },
  vertexShader: `${LOG[0]}attribute vec4 dims; varying vec2 vP; void main() { vP = vec2(position.x + 0.5, position.y * 2.0); vec4 mvPosition = modelViewMatrix * instanceMatrix * vec4(dims.x + dims.w + vP.x * 30.0, 0.16, vP.y * 6.5, 1.0); gl_Position = projectionMatrix * mvPosition;${LOG[1]}}`,
  fragmentShader: `${LOG[2]}uniform float night; varying vec2 vP; void main() {${LOG[3]} float x = vP.x * 30.0, z = vP.y * 6.5, wide = 0.9 + x * 0.12; float a = exp(-pow((abs(z) - 0.55) / wide, 2.0) * 1.2) * smoothstep(0.0, 3.5, x) * exp(-x / 9.0) * smoothstep(30.0, 20.0, x); gl_FragColor = vec4(vec3(1.0, 0.9, 0.72) * (0.55 * a * night), 0.0);${OUT}}`,
});
/** Lamps seen from far away: white from the front, red from behind. */
const lampMaterial = () => new THREE.ShaderMaterial({
  transparent: true, depthWrite: false, blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneFactor, blendSrcAlpha: THREE.ZeroFactor, blendDstAlpha: THREE.OneFactor, uniforms: { night: lamp.night, dots: { value: 1 } },
  vertexShader: `${LOG[0]}attribute vec4 way; uniform float night, dots; varying vec3 vCol;
    void main() { vec4 at = modelMatrix * vec4(position, 1.0); vec3 to = cameraPosition - at.xyz; float d = length(to), face = dot(to / d, mat3(modelMatrix) * vec3(way.x, 0.0, way.y)), front = way.z;
      float light = front > 0.0 ? clamp(1.1e6 / (d * d), 0.0, 9.0) * (0.05 + pow(max(face, 0.0), 3.0)) : clamp(2.2e5 / (d * d), 0.0, 1.6) * smoothstep(-0.1, 0.5, face) * (0.6 + 1.6 * way.w); light *= night * abs(front);
      vCol = (front > 0.0 ? vec3(1.0, 0.92, 0.78) : vec3(1.0, 0.04, 0.02)) * min(light, 6.0); gl_PointSize = light < 0.01 ? 0.0 : clamp(1.7 + 0.9 * log(max(light, 1.0)) + (front > 0.0 ? 60.0 : 25.0) / d, 1.6, 9.0) * dots;
      vec4 mvPosition = viewMatrix * at; gl_Position = projectionMatrix * mvPosition;${LOG[1]}}`,
  fragmentShader: `${LOG[2]}varying vec3 vCol; void main() {${LOG[3]} vec2 q = gl_PointCoord * 2.0 - 1.0; float r = dot(q, q); if (r > 1.0) discard; gl_FragColor = vec4(vCol * exp(-r * 2.6) * (1.0 - r), 0.0); }`,
});

const moving = (n: number, size: number) => { const a = new THREE.InstancedBufferAttribute(new Float32Array(n * size), size); a.setUsage(THREE.DynamicDrawUsage); return a; };
/** Closer than this, for a lens of 45 degrees, a car is drawn with all its parts, m. */
const CLOSE = 95;

/** Cars on the real roads round a launch site. Where they go is made up; the roads, the junctions and the side they drive on are real. */
export function Cars({ net, site, land, tiles, relief, turn, detail }: { net: Network; site: LatLon; land: { east: number; north: number }; tiles: PlacedTile[]; relief: Relief; /** how far the ground is turned in the scene */ turn: number; detail: Detail }) {
  const real = detail.real;
  const traffic = useMemo(() => new Traffic(net, { most: detail.cars, end: [land.east, land.north] as Pt, left: drivesLeft(site), pickups: inUS(site) ? 0.19 : 0.04 }), [net, site, land, detail.cars]);
  const ground = useMemo(() => drawnHeight(tiles, relief), [tiles, relief]);
  const kit = useMemo(() => {
    const cars = traffic.cars, n = Math.max(cars.length, 1), most = FLEET.map((_, k) => n && (k === 6 ? cars.length : n)), paint = bodyMaterial(real), tints = cars.map((c) => new THREE.Color(c.paint));
    const mesh = (g: THREE.BufferGeometry, m: THREE.Material, count: number, extra: string) => { const o = new THREE.InstancedMesh(g, m, count); o.instanceMatrix.setUsage(THREE.DynamicDrawUsage); g.setAttribute(extra, moving(count, 4)); o.frustumCulled = false; o.count = 0; return o; };
    const fine = FLEET.map((_, k) => mesh(vehicle(k, true), paint, Math.min(most[k]!, 60) || 1, 'tint')), plain = FLEET.map((_, k) => mesh(vehicle(k, false), paint, most[k]! || 1, 'tint'));
    const shadow = mesh(new THREE.PlaneGeometry(1, 1), shadowMaterial(real), n * 2, 'dims'), beam = mesh(new THREE.PlaneGeometry(1, 1), beamMaterial(), n, 'dims'); (shadow.material as THREE.ShaderMaterial).side = (beam.material as THREE.ShaderMaterial).side = THREE.DoubleSide; shadow.renderOrder = -12; beam.renderOrder = -11;
    const spots = new THREE.BufferGeometry(); spots.setAttribute('position', new THREE.BufferAttribute(new Float32Array(n * 12), 3).setUsage(THREE.DynamicDrawUsage)); spots.setAttribute('way', new THREE.BufferAttribute(new Float32Array(n * 16), 4).setUsage(THREE.DynamicDrawUsage));
    const lamps = new THREE.Points(spots, lampMaterial()); lamps.frustumCulled = false; lamps.renderOrder = -10; lamps.visible = beam.visible = false;
    return { fine, plain, shadow, beam, lamps, tints, all: [...fine, ...plain, shadow, beam], /** heights of the two axles, kept for cars far away */ up: new Float32Array(n * 3).fill(NaN), tick: 0 };
  }, [traffic, real]);
  useEffect(() => () => { for (const o of kit.all) { o.geometry.dispose(); (o.material as THREE.Material).dispose(); o.dispose(); } kit.lamps.geometry.dispose(); (kit.lamps.material as THREE.Material).dispose(); }, [kit]);
  useEffect(() => { kit.up.fill(NaN); }, [ground, kit]);
  const tmp = useMemo(() => ({ view: new THREE.Frustum(), ball: new THREE.Sphere(), m: new THREE.Matrix4(), x: new THREE.Vector3(), y: new THREE.Vector3(), z: new THREE.Vector3() }), []);
  useFrame(({ camera, gl }, delta) => {
    const cars = traffic.cars; if (!cars.length) return;
    const c = Math.cos(turn), s = Math.sin(turn), p = camera.position, east = p.x * c - p.z * s, north = -(p.x * s + p.z * c), lens = Math.tan(((camera as THREE.PerspectiveCamera).fov * Math.PI) / 360) / 0.4142, dark = real ? lamp.night.value : 0;
    traffic.step(Math.min(delta, 0.05), [east, north], p.y); kit.tick++;
    const close = kit.fine.map(() => 0), wide = kit.plain.map(() => 0), { m, x, y, z, view, ball } = tmp; let shades = 0, beams = 0;
    camera.updateMatrixWorld(); view.setFromProjectionMatrix(m.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse));
    const place = kit.lamps.geometry.getAttribute('position') as THREE.BufferAttribute, way = kit.lamps.geometry.getAttribute('way') as THREE.BufferAttribute;
    // after dark fewer people are out
    const out = Math.ceil(cars.length * (1 - 0.5 * dark));
    /** Puts one body on its two axles and says how high it stands. */
    const stand = (kind: number, i: number, fx: number, fy: number, hf: number, rx: number, ry: number, hr: number, size: number, brake: boolean, near: boolean) => {
      x.set(fx - rx, hf - hr, ry - fy).normalize(); z.set(-x.z, 0, x.x).normalize(); y.crossVectors(z, x); // forward, right and up
      m.makeBasis(x, y, z); if (size < 1) m.scale(y.set(size, size, size)); m.setPosition((fx + rx) / 2, (hf + hr) / 2, -(fy + ry) / 2);
      const fine = near && close[kind]! < kit.fine[kind]!.instanceMatrix.count, set = fine ? kit.fine : kit.plain, list = fine ? close : wide, k = list[kind]!++, tint = kit.tints[i]!;
      set[kind]!.setMatrixAt(k, m); (set[kind]!.geometry.getAttribute('tint') as THREE.InstancedBufferAttribute).setXYZW(k, tint.r, tint.g, tint.b, brake ? 1 : 0);
      const f = FLEET[kind]!, shift = kind === 6 ? -0.5 : 0; kit.shadow.setMatrixAt(shades, m); (kit.shadow.geometry.getAttribute('dims') as THREE.InstancedBufferAttribute).setXYZW(shades, f.long / 2, f.wide / 2, f.high, shift); if (shadowed) shades++;
    };
    let shadowed = true;
    for (let i = 0; i < cars.length; i++) {
      const o = cars[i]!, gone = i >= out || o.hidden || o.size <= 0.01, d = Math.hypot(o.fx - east, o.fy - north, p.y) * lens;
      for (let k = 0; k < 4; k++) way.setXYZW(i * 4 + k, 0, 0, 0, 0);
      if (gone || d > 5000) continue;
      // with room for its shadow, its lights and what the camera does in the meantime
      ball.center.set(o.rx * c - o.ry * s, kit.up[i * 3 + 1]! > -1e5 ? kit.up[i * 3 + 1]! : 0, -o.rx * s - o.ry * c); ball.radius = (o.kind >= 4 ? 34 : 18) + 14 * dark + 0.04 * d; if (kit.up[i * 3 + 1]! > -1e5 && !view.intersectsSphere(ball)) continue;
      shadowed = d < 1600;
      const near = d < CLOSE, big = o.kind === 5, u = i * 3;
      if (d < 700 || !(kit.up[u]! > -1e5) || (i + kit.tick) % 5 === 0) { kit.up[u] = ground(o.fx, o.fy); kit.up[u + 1] = ground(o.rx, o.ry); if (big) kit.up[u + 2] = ground(o.tx, o.ty); }
      const hf = kit.up[u]!, hr = kit.up[u + 1]!; stand(o.kind, i, o.fx, o.fy, hf, o.rx, o.ry, hr, o.size, o.brake, near);
      if (dark > 0.02) {
        const l = LAMPS[o.kind]!, mx = (o.fx + o.rx) / 2, my = (o.fy + o.ry) / 2, base = FLEET[o.kind]!.base, up = (hf + hr) / 2, slope = (hf - hr) / base;
        kit.beam.setMatrixAt(beams, m); (kit.beam.geometry.getAttribute('dims') as THREE.InstancedBufferAttribute).setXYZW(beams++, l.front, 0, 0, 0);
        const t = big ? LAMPS[6]! : l, tl = Math.hypot(o.rx - o.tx, o.ry - o.ty) || 1, bx = big ? (o.rx - o.tx) / tl : o.hx, by = big ? (o.ry - o.ty) / tl : o.hy, cx = big ? (o.rx + o.tx) / 2 : mx, cy = big ? (o.ry + o.ty) / 2 : my, cu = big ? (hr + kit.up[u + 2]!) / 2 : up;
        for (const [k, e] of [[0, 1], [1, -1]] as const) {
          place.setXYZ(i * 4 + k, mx + o.hx * l.front + o.hy * e * l.wide, up + slope * l.front + l.high, -(my + o.hy * l.front - o.hx * e * l.wide)); way.setXYZW(i * 4 + k, o.hx, -o.hy, o.size, 0);
          place.setXYZ(i * 4 + 2 + k, cx + bx * t.back + by * e * t.wide, cu + (big ? 0 : slope * t.back) + t.low, -(cy + by * t.back - bx * e * t.wide)); way.setXYZW(i * 4 + 2 + k, -bx, by, -o.size, o.brake ? 1 : 0);
        }
      }
      if (big) stand(6, i, o.rx, o.ry, hr, o.tx, o.ty, kit.up[u + 2]!, o.size, o.brake, near);
    }
    const push = (o: THREE.InstancedMesh, k: number, extra: string) => {
      o.count = k; o.visible = k > 0; if (!k) return;
      for (const [a, size] of [[o.instanceMatrix, 16], [o.geometry.getAttribute(extra) as THREE.BufferAttribute, 4]] as const) { a.clearUpdateRanges(); a.addUpdateRange(0, k * size); a.needsUpdate = true; } // only what is in use goes to the graphics card
    };
    kit.fine.forEach((o, k) => push(o, close[k]!, 'tint')); kit.plain.forEach((o, k) => push(o, wide[k]!, 'tint')); push(kit.shadow, shades, 'dims'); push(kit.beam, beams, 'dims');
    kit.lamps.visible = dark > 0.02; if (kit.lamps.visible) { place.needsUpdate = way.needsUpdate = true; (kit.lamps.material as THREE.ShaderMaterial).uniforms.dots!.value = Math.max(gl.getPixelRatio(), 1); }
  });
  return <>{kit.all.map((o, i) => <primitive key={i} object={o} />)}<primitive object={kit.lamps} /></>;
}
