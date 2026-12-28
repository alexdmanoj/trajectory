import { useFrame } from '@react-three/fiber';
import { useEffect, useMemo, useRef } from 'react';
import * as THREE from 'three';
import { sampleTrack } from '../../engine/playback';
import type { SimResult } from '../../engine/sim';
import { useExtensions } from '../../store/extensions';
import { useIss } from '../../store/iss';
import { useSceneClock } from './sceneInput';

/** The cloud deck: its underside, and the height above which the sky is clear (the International Space Station can be seen from there). */
export const CLOUD_BASE = 900;
export const CLOUD_TOP = 1400;

const rng = (seed: number) => () => { seed = (seed + 0x6d2b79f5) | 0; let t = Math.imul(seed ^ (seed >>> 15), 1 | seed); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };

/** A soft white puff, drawn once on a canvas. */
function puffTexture(): THREE.CanvasTexture {
  const c = document.createElement('canvas'); c.width = c.height = 128;
  const g = c.getContext('2d')!;
  const r = rng(7);
  for (let i = 0; i < 9; i++) {
    const x = 28 + r() * 72, y = 44 + r() * 40, rad = 22 + r() * 22;
    const grad = g.createRadialGradient(x, y, 0, x, y, rad);
    grad.addColorStop(0, 'rgba(255,255,255,0.55)'); grad.addColorStop(0.6, 'rgba(255,255,255,0.22)'); grad.addColorStop(1, 'rgba(255,255,255,0)');
    g.fillStyle = grad; g.fillRect(0, 0, 128, 128);
  }
  const tex = new THREE.CanvasTexture(c); tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function glowTexture(): THREE.CanvasTexture {
  const c = document.createElement('canvas'); c.width = c.height = 64;
  const g = c.getContext('2d')!;
  const grad = g.createRadialGradient(32, 32, 0, 32, 32, 32);
  grad.addColorStop(0, 'rgba(255,255,255,1)'); grad.addColorStop(0.25, 'rgba(255,244,214,0.55)'); grad.addColorStop(1, 'rgba(255,244,214,0)');
  g.fillStyle = grad; g.fillRect(0, 0, 64, 64);
  return new THREE.CanvasTexture(c);
}

/** A deck of clouds at about 900 to 1400 m. Rockets that climb past it come out into clear sky. `cover` (0 to 1) is how much of the sky they fill. */
function Clouds({ cover }: { cover: number }) {
  const group = useMemo(() => {
    const tex = puffTexture();
    const mat = new THREE.SpriteMaterial({ map: tex, transparent: true, opacity: 0.92, depthWrite: false, fog: false });
    const g = new THREE.Group();
    const r = rng(2024);
    for (let i = 0; i < 120; i++) {
      const a = r() * Math.PI * 2, d = Math.sqrt(r()) * 15000;
      const cx = Math.cos(a) * d, cz = Math.sin(a) * d;
      const n = 4 + Math.floor(r() * 4);
      for (let k = 0; k < n; k++) {
        const s = new THREE.Sprite(mat);
        const w = 700 + r() * 900;
        s.scale.set(w, w * 0.55, 1);
        s.position.set(cx + (r() - 0.5) * 900, CLOUD_BASE + 60 + r() * 380, cz + (r() - 0.5) * 900);
        g.add(s);
      }
    }
    return g;
  }, []);
  useEffect(() => () => { group.children.forEach((c) => { const m = (c as THREE.Sprite).material; m.map?.dispose(); m.dispose(); }); }, [group]);
  useEffect(() => { const n = group.children.length; group.children.forEach((c, i) => { c.visible = i < n * cover; }); }, [group, cover]);
  return <primitive object={group} />;
}

/** The International Space Station, modelled loosely: the long truss, the big solar wings, the modules and the radiators. */
function buildStation(): THREE.Group {
  const g = new THREE.Group();
  const metal = new THREE.MeshStandardMaterial({ color: '#c9ccd2', metalness: 0.7, roughness: 0.35, fog: false });
  const gold = new THREE.MeshStandardMaterial({ color: '#d9a441', metalness: 0.6, roughness: 0.4, fog: false });
  const panel = new THREE.MeshStandardMaterial({ color: '#1c2f73', metalness: 0.5, roughness: 0.3, emissive: '#0c1a4d', emissiveIntensity: 0.5, side: THREE.DoubleSide, fog: false });
  const white = new THREE.MeshStandardMaterial({ color: '#f1f2f4', metalness: 0.3, roughness: 0.5, side: THREE.DoubleSide, fog: false });
  const box = (w: number, h: number, d: number, m: THREE.Material, x = 0, y = 0, z = 0) => { const o = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), m); o.position.set(x, y, z); g.add(o); return o; };
  box(108, 1.8, 1.8, metal); // the truss
  for (const x of [-49, -31, 31, 49]) for (const sz of [-1, 1]) box(11, 0.25, 33, panel, x, 0, sz * 18.5); // eight solar wings
  for (const x of [-49, -31, 31, 49]) box(2.4, 2.4, 2.4, gold, x, 0, 0); // their rotating joints
  for (const x of [-14, 14]) for (const sz of [-1, 1]) box(8, 0.2, 14, white, x, 0, sz * 8); // radiators
  const tube = (r: number, len: number, x: number, z: number, along: 'z' | 'x', m = white) => {
    const o = new THREE.Mesh(new THREE.CylinderGeometry(r, r, len, 20), m);
    o.rotation.set(along === 'z' ? Math.PI / 2 : 0, 0, along === 'x' ? Math.PI / 2 : 0); o.position.set(x, 0, z); g.add(o);
  };
  tube(2.4, 30, 0, 4, 'z'); // the main modules
  tube(2.1, 12, 0, -14, 'z', gold);
  tube(1.9, 14, 7, 4, 'x'); tube(1.9, 14, -7, 4, 'x');
  return g;
}

/**
 * Sky effects that depend on how high the rocket is: a cloud deck, a sky that darkens toward space, and, once the rocket is above
 * the clouds, a flyby of the International Space Station (an easter egg: it is really about 408 km up, far out of this picture's reach).
 */
export function SkyExtras({ result, cover = 1 }: { result: SimResult; cover?: number }) {
  const tr = result.track!;
  const station = useMemo(buildStation, []);
  const glow = useMemo(() => {
    const m = new THREE.SpriteMaterial({ map: glowTexture(), transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, fog: false, depthTest: false });
    const s = new THREE.Sprite(m); s.scale.set(260, 260, 1); return s;
  }, []);
  const bare = !!useExtensions((s) => s.scene)?.bare; // on a world with no air there are no clouds, and no station to wave at
  const holder = useRef<THREE.Group>(null);
  const shown = useRef(false);
  const clock = useSceneClock();
  const AZ0 = Math.atan2(-0.7, -1); // the direction the chase camera looks in, so the station crosses the usual view

  useFrame((state) => {
    const s = sampleTrack(tr, clock.t);
    const el = state.gl.domElement.closest('.player-sky') as HTMLElement | null;
    el?.style.setProperty('--space', (bare ? 0 : Math.min(Math.max((s.z - 3000) / 18000, 0), 1) * 0.72).toFixed(3));
    const f = Math.min(Math.max((s.z - CLOUD_TOP) / 500, 0), 1);
    const g = holder.current;
    if (g) {
      g.visible = f > 0.01 && !bare;
      if (g.visible) {
        const t = state.clock.elapsedTime;
        const az = AZ0 + 0.55 * Math.sin(t * 0.045), elev = 0.3 + 0.04 * Math.sin(t * 0.09);
        const dir = new THREE.Vector3(Math.sin(az) * Math.cos(elev), Math.sin(elev), Math.cos(az) * Math.cos(elev));
        g.position.copy(state.camera.position).addScaledVector(dir, 5500);
        g.lookAt(state.camera.position);
        g.rotateX(-1.0);
        g.rotateZ(0.25 * Math.sin(t * 0.2));
        g.scale.setScalar(3.4 * Math.sqrt(f));
        (glow.material as THREE.SpriteMaterial).opacity = 0.9 * f;
      }
    }
    const now = f > 0.3 && !bare;
    if (now !== shown.current) { shown.current = now; useIss.setState({ visible: now }); }
  });
  useEffect(() => () => { useIss.setState({ visible: false }); }, []);

  return (
    <>
      {!bare && <Clouds cover={cover} />}
      <group ref={holder} visible={false}>
        <primitive object={station} />
        <primitive object={glow} />
      </group>
    </>
  );
}
