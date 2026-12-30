import { useFrame } from '@react-three/fiber';
import { useEffect, useMemo, useRef } from 'react';
import * as THREE from 'three';
import { planetSpots } from '../../../engine/heavens';
import { starAt, stars } from '../../../engine/stars';
import { lamp } from './light';
import type { SkyNow } from './now';

const LOG = ['#include <common>\n#include <logdepthbuf_pars_vertex>\n', '\n#include <logdepthbuf_vertex>\n', '#include <logdepthbuf_pars_fragment>\n', '\n#include <logdepthbuf_fragment>\n'];
/** Stars and planets as points of light, far behind everything. `expo` is how wide the eye is open: by day they are there too, but far too faint. */
export function Stars({ now, expo, faint }: { now: SkyNow; expo: { value: number }; faint: number }) {
  const ref = useRef<THREE.Points>(null);
  const geo = useMemo(() => {
    const all = stars(faint), n = all.length + 4, pos = new Float32Array(n * 3), col = new Float32Array(n * 3), mag = new Float32Array(n);
    all.forEach((s, i) => { pos.set([s.x, s.y, s.z], i * 3); col.set([s.r, s.g, s.b], i * 3); mag[i] = s.mag; });
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(pos, 3)); g.setAttribute('color', new THREE.BufferAttribute(col, 3)); g.setAttribute('mag', new THREE.BufferAttribute(mag, 1));
    return g;
  }, [faint]);
  const mat = useMemo(() => new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneFactor, blendSrcAlpha: THREE.ZeroFactor, blendDstAlpha: THREE.OneFactor,
    uniforms: { expo, night: lamp.night, time: lamp.time, dots: { value: 1 }, turn: { value: new THREE.Matrix3() } },
    vertexShader: `${LOG[0]}attribute float mag; attribute vec3 color; varying vec3 vCol; uniform float expo, time, dots, night; uniform mat3 turn;
      void main() { vec3 d = turn * position; float light = clamp(projectionMatrix[1][1] / 2.2, 1.0, 9.0) * expo * night * night * 0.06 * pow(10.0, -0.4 * mag), low = clamp(1.0 - d.y * 2.2, 0.0, 1.0), wink = 1.0 + (0.12 + 0.4 * low) * sin(time * (5.0 + fract(mag * 91.7) * 9.0) + mag * 700.0);
        float size = clamp(1.9 + 0.9 * log(max(light, 0.02) * 6.0), 1.9, 6.5); vCol = mix(color, vec3(1.0), 0.15) * light * wink * 5.5 / (size * size); gl_PointSize = light < 0.012 || d.y < -0.12 ? 0.0 : size * dots;
        vec4 mvPosition = viewMatrix * vec4(cameraPosition + d * 210000.0, 1.0); gl_Position = projectionMatrix * mvPosition;${LOG[1]}}`,
    fragmentShader: `${LOG[2]}varying vec3 vCol; void main() {${LOG[3]} vec2 q = gl_PointCoord * 2.0 - 1.0; float r = dot(q, q); if (r > 1.0) discard; float soft = 1.0 - r; gl_FragColor = vec4(vCol * exp(-r * 3.2) * soft * soft * 3.0, 0.0); }` /* fades out to nothing: the brightest would be hard discs */,
  }), [expo]);
  useEffect(() => () => geo.dispose(), [geo]);
  useEffect(() => () => mat.dispose(), [mat]);
  useEffect(() => {
    mat.uniforms.turn!.value.copy(now.stars);
    const p = geo.getAttribute('position') as THREE.BufferAttribute, c = geo.getAttribute('color') as THREE.BufferAttribute, m = geo.getAttribute('mag') as THREE.BufferAttribute;
    planetSpots(now.ms).forEach((s, i) => { const k = p.count - 4 + i; p.setXYZ(k, ...starAt(s.ra, s.dec)); c.setXYZ(k, ...s.colour); m.setX(k, s.mag); });
    p.needsUpdate = c.needsUpdate = m.needsUpdate = true;
  }, [now, geo, mat]);
  useFrame(({ gl }) => { if (ref.current) ref.current.visible = expo.value > 4; mat.uniforms.dots!.value = Math.max(gl.getPixelRatio(), 1); });
  return <points ref={ref} geometry={geo} material={mat} frustumCulled={false} renderOrder={-50} />;
}

/** Falling rain or snow round the camera: a box of it that is always where the camera is. */
export function Falling({ rain, snow, from }: { rain: number; snow: number; /** the height of the clouds it falls out of, m */ from: number }) {
  const ref = useRef<THREE.Mesh>(null); useFrame(({ camera }) => { if (ref.current) ref.current.visible = camera.position.y < from; });
  const n = Math.round(rain > 0 ? 900 + rain * 2600 : 1200 + snow * 2800);
  const geo = useMemo(() => { const g = new THREE.InstancedBufferGeometry(), at = new Float32Array(n * 3); let s = 7; const r = () => { s = (s * 1664525 + 1013904223) >>> 0; return s / 4294967296; }; for (let i = 0; i < at.length; i++) at[i] = r(); g.setAttribute('position', new THREE.Float32BufferAttribute([-1, 0, 0, 1, 0, 0, 1, 1, 0, -1, 1, 0], 3)); g.setIndex([0, 1, 2, 0, 2, 3]); g.setAttribute('at', new THREE.InstancedBufferAttribute(at, 3)); g.instanceCount = n; return g; }, [n]);
  const mat = useMemo(() => new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, side: THREE.DoubleSide, uniforms: { time: lamp.time, wind: lamp.wind, light: lamp.skyUp, flakes: { value: rain > 0 ? 0 : 1 } },
    vertexShader: `${LOG[0]}attribute vec3 at; varying vec2 q; varying float near; uniform float time, flakes; uniform vec3 wind;
      void main() { q = position.xy; float big = 16.0; vec3 fall = flakes > 0.5 ? vec3(wind.x + sin(time + at.x * 40.0) * 0.5, -1.4 - at.y * 0.8, wind.z + cos(time * 0.8 + at.z * 40.0) * 0.5) : vec3(wind.x, -8.5 - at.y * 2.0, wind.z);
        vec3 p = mod(at * big + fall * time - cameraPosition, big) - big * 0.5, way = flakes > 0.5 ? vec3(0.0, 1.0, 0.0) : normalize(fall), side = normalize(cross(way, p + 1e-3)); near = smoothstep(big * 0.5, big * 0.3, length(p)) * smoothstep(0.5, 1.5, length(p));
        p += side * position.x * (flakes > 0.5 ? 0.008 : 0.0016 + 0.0006 * length(p)) - way * position.y * (flakes > 0.5 ? 0.016 : 0.34); vec4 mvPosition = viewMatrix * vec4(cameraPosition + p, 1.0); gl_Position = projectionMatrix * mvPosition;${LOG[1]}}`,
    fragmentShader: `${LOG[2]}varying vec2 q; varying float near; uniform vec3 light; uniform float flakes; void main() {${LOG[3]} float a = flakes > 0.5 ? smoothstep(1.0, 0.3, length(vec2(q.x, q.y * 2.0 - 1.0))) * 0.9 : (1.0 - abs(q.x)) * 0.3 * smoothstep(0.0, 0.3, q.y) * smoothstep(1.0, 0.7, q.y); gl_FragColor = vec4(light * (flakes > 0.5 ? 0.42 : 0.5), a * near); }`,
  }), [rain > 0]);
  useEffect(() => () => geo.dispose(), [geo]);
  useEffect(() => () => mat.dispose(), [mat]);
  return <mesh ref={ref} geometry={geo} material={mat} frustumCulled={false} renderOrder={8} />;
}
