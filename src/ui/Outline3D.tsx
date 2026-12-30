import { useThree } from '@react-three/fiber';
import { useEffect, useLayoutEffect, useMemo, useRef, type ReactNode } from 'react';
import * as THREE from 'three';

/** A line of the same width on the screen at any distance: the shape once more, seen from its inside, with every point moved a little outwards. */
function lineMaterial(): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    side: THREE.BackSide, toneMapped: false, uniforms: { colour: { value: new THREE.Color() }, step: { value: new THREE.Vector2() } },
    vertexShader: `uniform vec2 step; void main(){
      vec4 p = projectionMatrix * modelViewMatrix * vec4(position, 1.0); vec3 n = normalize(normalMatrix * normal);
      vec2 d = (projectionMatrix * vec4(n, 0.0)).xy; float l = length(d); if (l > 1e-5) p.xy += d / l * step * p.w;
      p.z += 0.0004 * p.w; gl_Position = p; }`,
    fragmentShader: 'uniform vec3 colour; void main(){ gl_FragColor = vec4(colour, 1.0);\n#include <colorspace_fragment>\n}',
  });
}

/** Draws a line round the part `id` of the rocket inside it. A glass body has no line: it would fill the whole body with its colour. */
export function Outline({ id, colour, through, redo, children }: { id: string | null; colour: string; through: boolean; redo: unknown; children: ReactNode }) {
  const root = useRef<THREE.Group>(null), mat = useMemo(lineMaterial, []), { size } = useThree();
  useEffect(() => () => mat.dispose(), [mat]);
  useLayoutEffect(() => { (mat.uniforms.colour!.value as THREE.Color).set(colour); (mat.uniforms.step!.value as THREE.Vector2).set(5 / size.width, 5 / size.height); }, [mat, colour, size.width, size.height]);
  useLayoutEffect(() => {
    if (!id || !root.current) return;
    const lines: THREE.Mesh[] = [], walk = (o: THREE.Object3D, mine: boolean) => {
      const own = o.userData.part ? o.userData.part === id && !(through && o.userData.body) : mine;
      if (own && o instanceof THREE.Mesh && o.visible) lines.push(o);
      for (const c of o.children) walk(c, own);
    };
    walk(root.current, false);
    const added = lines.map((m) => { const l = new THREE.Mesh(m.geometry as THREE.BufferGeometry, mat); l.raycast = () => {}; m.add(l); return l; });
    return () => added.forEach((l) => l.removeFromParent());
  }, [id, through, redo, mat]);
  return <group ref={root}>{children}</group>;
}
