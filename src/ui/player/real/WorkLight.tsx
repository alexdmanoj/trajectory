import { useFrame } from '@react-three/fiber';
import { useEffect, useMemo, useRef } from 'react';
import * as THREE from 'three';
import { drawnGround } from '../Land';
import { lamp } from './light';

const COLOUR = [1, 0.84, 0.62] as const;
/** A work light on a tripod beside the pad, which is on when it is dark. */
export function WorkLight({ size }: { /** the rocket's length, m */ size: number }) {
  const group = useRef<THREE.Group>(null), light = useRef<THREE.PointLight>(null), glass = useRef<THREE.MeshBasicMaterial>(null);
  const k = Math.min(Math.max(size, 1), 4), at = useMemo(() => new THREE.Vector3(-2.7 * k, 1.35 + 0.75 * k, 2.4 * k), [k]);
  useEffect(() => { lamp.postAt.value.copy(at); return () => { lamp.postCol.value.set(0, 0, 0); }; }, [at]);
  useFrame(() => {
    const on = lamp.night.value, y = drawnGround.at(at.x, at.z), power = on * at.lengthSq() * 3.4;
    lamp.postAt.value.set(at.x, at.y + y, at.z); lamp.postCol.value.set(COLOUR[0] * power, COLOUR[1] * power, COLOUR[2] * power);
    if (group.current) { group.current.position.set(at.x, y, at.z); group.current.visible = on > 0.02; }
    if (light.current) light.current.intensity = power;
    glass.current?.color.setRGB(COLOUR[0] * 9 * on, COLOUR[1] * 9 * on, COLOUR[2] * 9 * on);
  });
  const aim = Math.atan2(-at.x, -at.z), steel = <meshStandardMaterial color="#2a2d33" roughness={0.6} metalness={0.4} />;
  return (
    <group ref={group} visible={false}>
      <pointLight ref={light} position={[0, at.y, 0]} color={new THREE.Color(...COLOUR)} decay={2} distance={400} intensity={0} />
      {[0, 1, 2].map((i) => <group key={i} rotation={[0, (i * 2 * Math.PI) / 3, 0]}><mesh position={[0.19, 0.42, 0]} rotation={[0, 0, 0.42]}><cylinderGeometry args={[0.012, 0.012, 0.94, 6]} />{steel}</mesh></group>)}
      <mesh position={[0, (at.y + 0.7) / 2, 0]}><cylinderGeometry args={[0.016, 0.02, at.y - 0.7, 8]} />{steel}</mesh>
      <group position={[0, at.y + 0.1, 0]} rotation={[0.25, aim, 0, 'YXZ']}>
        <mesh><boxGeometry args={[0.42, 0.24, 0.07]} />{steel}</mesh>
        <mesh position={[0, 0, 0.037]}><planeGeometry args={[0.38, 0.2]} /><meshBasicMaterial ref={glass} /></mesh>
      </group>
    </group>
  );
}
