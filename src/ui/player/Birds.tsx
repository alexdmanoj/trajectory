import { useFrame } from '@react-three/fiber';
import { useMemo, useRef } from 'react';
import * as THREE from 'three';

/** A few simple low-poly birds circling over the launch field. Each is a four-sided body and two flat triangle wings that flap. */
const COLORS = ['#f2efe6', '#e5604d', '#f0b53c', '#5f93d8', '#4fae7e', '#8a6fd1'];
/** One bird every 60 degrees round the field, each on its own circle, so they are spread out and never bunched. */
const BIRDS = COLORS.map((color, i) => ({ color, radius: [1100, 1600, 850, 1900, 1350, 1000][i]!, height: [520, 700, 450, 800, 610, 740][i]!, speed: (i % 2 ? -1 : 1) * (0.011 + (i % 3) * 0.004), size: 3 + (i % 3) * 0.5, phase: (i / COLORS.length) * Math.PI * 2, flap: 5 + (i % 3) * 0.7 }));

function wingGeometry(): THREE.BufferGeometry {
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(new Float32Array([0, 0, 0.35, 0, 0, -0.3, 1.5, 0, -0.35]), 3));
  g.computeVertexNormals();
  return g;
}

export function Birds() {
  const { body, wing, mats } = useMemo(() => {
    const body = new THREE.ConeGeometry(0.17, 1, 4); body.rotateX(Math.PI / 2);
    const mats = BIRDS.map((b) => ({
      body: new THREE.MeshStandardMaterial({ color: b.color, flatShading: true }),
      wing: new THREE.MeshStandardMaterial({ color: new THREE.Color(b.color).lerp(new THREE.Color('#ffffff'), 0.35), flatShading: true, side: THREE.DoubleSide }),
    }));
    return { body, wing: wingGeometry(), mats };
  }, []);
  const birds = BIRDS;
  const groups = useRef<Array<THREE.Group | null>>([]);
  const lefts = useRef<Array<THREE.Mesh | null>>([]);
  const rights = useRef<Array<THREE.Mesh | null>>([]);

  useFrame((state) => {
    const t = state.clock.elapsedTime;
    birds.forEach((b, i) => {
      const g = groups.current[i];
      if (!g) return;
      const a = b.phase + t * b.speed;
      g.position.set(Math.cos(a) * b.radius, b.height + Math.sin(t * 0.6 + b.phase * 3) * 14, Math.sin(a) * b.radius);
      const dir = Math.sign(b.speed);
      g.rotation.y = Math.atan2(-Math.sin(a) * dir, Math.cos(a) * dir);
      g.rotation.z = -dir * 0.22; // lean into the turn
      const flap = Math.sin(t * b.flap + b.phase * 5) * 0.55;
      if (lefts.current[i]) lefts.current[i]!.rotation.z = flap;
      if (rights.current[i]) rights.current[i]!.rotation.z = -flap;
    });
  });

  return (
    <group>
      {birds.map((b, i) => (
        <group key={i} ref={(el) => { groups.current[i] = el; }} scale={b.size}>
          <mesh geometry={body} material={mats[i]!.body} />
          <mesh ref={(el) => { rights.current[i] = el; }} geometry={wing} material={mats[i]!.wing} />
          <mesh ref={(el) => { lefts.current[i] = el; }} geometry={wing} material={mats[i]!.wing} scale={[-1, 1, 1]} />
        </group>
      ))}
    </group>
  );
}
