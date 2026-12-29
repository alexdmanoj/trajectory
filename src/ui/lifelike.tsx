import { useThree } from '@react-three/fiber';
import { useEffect } from 'react';
import * as THREE from 'three';

/** The way to the sun in the flight: from the left of the usual cameras, so the rocket has a lit and a shaded side and its shadow can be seen. */
export const SUN = new THREE.Vector3(-62, 92, 78).normalize();

/** A small outdoor world, only ever seen as reflections: blue sky, a pale horizon, grass and the sun. */
function reflections(gl: THREE.WebGLRenderer): THREE.WebGLRenderTarget {
  const world = new THREE.Scene();
  const mat = new THREE.ShaderMaterial({
    side: THREE.BackSide, depthWrite: false, uniforms: { sun: { value: SUN } },
    vertexShader: 'varying vec3 d; void main(){ d = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
    fragmentShader: `varying vec3 d; uniform vec3 sun; void main(){
      vec3 n = normalize(d); float h = n.y;
      vec3 sky = mix(vec3(0.86, 0.93, 1.0), vec3(0.16, 0.36, 0.78), pow(clamp(h, 0.0, 1.0), 0.55));
      vec3 land = mix(vec3(0.34, 0.38, 0.27), vec3(0.16, 0.2, 0.11), clamp(-h * 2.0, 0.0, 1.0));
      vec3 c = mix(land, sky, smoothstep(-0.03, 0.03, h));
      float s = max(dot(n, sun), 0.0);
      c += vec3(1.0, 0.95, 0.85) * (pow(s, 700.0) * 26.0 + pow(s, 24.0) * 0.5);
      gl_FragColor = vec4(c, 1.0); }`,
  });
  const ball = new THREE.SphereGeometry(10, 48, 32);
  world.add(new THREE.Mesh(ball, mat));
  const make = new THREE.PMREMGenerator(gl);
  const out = make.fromScene(world, 0.01, 0.1, 50);
  make.dispose(); ball.dispose(); mat.dispose();
  return out;
}

/** Gives shiny surfaces a sky and ground to reflect. */
export function Reflections({ strength = 0.7 }: { strength?: number }) {
  const { gl, scene } = useThree();
  useEffect(() => {
    const made = reflections(gl);
    scene.environment = made.texture;
    return () => { scene.environment = null; made.dispose(); };
  }, [gl, scene]);
  useEffect(() => { scene.environmentIntensity = strength; }, [scene, strength]);
  return null;
}

let grain: THREE.DataTexture | null = null;
/** Very faint unevenness, so a painted surface doesn't look like plastic. */
function grainMap(): THREE.DataTexture {
  if (grain) return grain;
  const n = 128, d = new Uint8Array(n * n * 4);
  let s = 9;
  const r = () => { s = (s * 1664525 + 1013904223) >>> 0; return s / 4294967296; };
  for (let i = 0; i < n * n; i++) { const v = 205 + Math.floor(r() * 50); d[i * 4] = d[i * 4 + 1] = d[i * 4 + 2] = v; d[i * 4 + 3] = 255; }
  grain = new THREE.DataTexture(d, n, n);
  grain.wrapS = grain.wrapT = THREE.RepeatWrapping; grain.repeat.set(3, 6); grain.magFilter = THREE.LinearFilter; grain.minFilter = THREE.LinearMipmapLinearFilter; grain.generateMipmaps = true; grain.needsUpdate = true;
  return grain;
}

/** Gloss paint over a smooth surface: colour underneath, a clear coat that catches the sky on top. */
export function Paint({ color }: { color: string }) {
  return <meshPhysicalMaterial color={color} roughness={0.52} roughnessMap={grainMap()} clearcoat={0.55} clearcoatRoughness={0.16} side={THREE.DoubleSide} />;
}
