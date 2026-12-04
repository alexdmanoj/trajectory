import { useMemo } from 'react';
import * as THREE from 'three';
import type { SceneTheme } from '../../store/extensions';
import type { PlanetId } from './missions';

/** A sky full of stars: the Moon has no air to scatter the sunlight, so the sky is black all day. */
function Stars() {
  const geo = useMemo(() => {
    const n = 1400, pos = new Float32Array(n * 3);
    let seed = 7;
    const rnd = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };
    for (let i = 0; i < n; i++) {
      const a = rnd() * Math.PI * 2, y = 0.02 + rnd() * 0.98, r = Math.sqrt(1 - y * y), R = 22000;
      pos[i * 3] = Math.cos(a) * r * R; pos[i * 3 + 1] = y * R; pos[i * 3 + 2] = Math.sin(a) * r * R;
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    return g;
  }, []);
  return <points geometry={geo} frustumCulled={false} renderOrder={-10}><pointsMaterial color="#ffffff" size={1.7} sizeAttenuation={false} fog={false} transparent opacity={0.9} depthWrite={false} /></points>;
}

/** Ground and sky colours for the 3D flight on each world. Earth keeps the app's own scene, so it has none. */
export const SCENES: Record<PlanetId, SceneTheme | null> = {
  earth: null,
  mars: {
    ground: '#b4562f', grid: ['#97431f', '#a54c26'], fog: '#d8a07a',
    sky: 'linear-gradient(180deg, #6d4332 0%, #b97a58 42%, #e0a97f 76%, #f1cba5 100%)',
    ambient: 0.8, sun: 1.35, bare: true,
  },
  moon: {
    ground: '#8d8d90', grid: ['#717174', '#7c7c80'], fog: '#050507',
    sky: 'linear-gradient(180deg, #000000 0%, #02030a 60%, #0a0b14 100%)',
    ambient: 0.28, sun: 2.3, bare: true, Extra: Stars,
  },
};
