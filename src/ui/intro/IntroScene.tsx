import { useEffect, useMemo, useRef } from 'react';
import { Canvas, useFrame, useThree } from '@react-three/fiber';
import { Environment, Html, Lightformer, Stars } from '@react-three/drei';
import * as THREE from 'three';
import type { Rocket } from '../../engine/model';
import { useSettings } from '../../store/settings';
import { Hardware, useRocketGeometry } from '../RocketModel';
import { live } from './shared';
import { clamp01, frameAt, smooth } from './timeline';

/** A soft round spot of light, drawn once, used for glows and puffs of smoke. */
function useSpotTexture(): THREE.CanvasTexture {
  const tex = useMemo(() => {
    const c = document.createElement('canvas');
    c.width = c.height = 128;
    const g = c.getContext('2d')!;
    const grad = g.createRadialGradient(64, 64, 0, 64, 64, 64);
    grad.addColorStop(0, 'rgba(255,255,255,1)');
    grad.addColorStop(0.35, 'rgba(255,255,255,.45)');
    grad.addColorStop(1, 'rgba(255,255,255,0)');
    g.fillStyle = grad;
    g.fillRect(0, 0, 128, 128);
    const t = new THREE.CanvasTexture(c);
    t.colorSpace = THREE.SRGBColorSpace;
    return t;
  }, []);
  useEffect(() => () => tex.dispose(), [tex]);
  return tex;
}

/** A square-ruled print bed, drawn once. */
function useBedTexture(day: boolean): THREE.CanvasTexture {
  const tex = useMemo(() => {
    const c = document.createElement('canvas');
    c.width = c.height = 128;
    const g = c.getContext('2d')!;
    g.clearRect(0, 0, 128, 128);
    g.strokeStyle = day ? 'rgba(10,35,71,.9)' : 'rgba(150,185,255,.9)';
    g.lineWidth = 2;
    g.strokeRect(1, 1, 126, 126);
    const t = new THREE.CanvasTexture(c);
    t.wrapS = t.wrapT = THREE.RepeatWrapping;
    t.repeat.set(12, 7);
    t.colorSpace = THREE.SRGBColorSpace;
    return t;
  }, [day]);
  useEffect(() => () => tex.dispose(), [tex]);
  return tex;
}

const PUFFS = 18;
const STREAKS = 34;
/** Seeded, so every visit draws the same wind and the same smoke. */
const rnd = (i: number, k: number) => { const x = Math.sin(i * 127.1 + k * 311.7) * 43758.5453; return x - Math.floor(x); };

function Rig({ rocket, narrow, day }: { rocket: Rocket; narrow: boolean; day: boolean }) {
  const { a, bodies, fins, hardware } = useRocketGeometry(rocket);
  const { viewport, camera } = useThree();
  const spot = useSpotTexture();
  const bed = useBedTexture(day);
  // light added to a bright sky only washes it out: by day the fire is painted on instead
  const fire = day ? THREE.NormalBlending : THREE.AdditiveBlending;
  const plateG = useRef<THREE.Mesh>(null);
  const plateMat = useRef<THREE.MeshBasicMaterial>(null);
  const L = a.length;
  const yc = -L / 2;

  // Where each piece sits along the rocket, so pulling the rocket apart moves every piece by its own distance from the middle.
  const cys = useMemo(() => {
    const spans = bodies.map((b) => { b.geo.computeBoundingBox(); const bb = b.geo.boundingBox!; return { lo: bb.min.y, hi: bb.max.y, c: (bb.min.y + bb.max.y) / 2 }; });
    const owner = (y: number) => {
      let best = 0, bd = Infinity;
      spans.forEach((s, i) => { const d = Math.abs(y - s.c) - (y >= s.lo - 1e-6 && y <= s.hi + 1e-6 ? 1e3 : 0); if (d < bd) { bd = d; best = i; } });
      return spans[best]?.c ?? yc;
    };
    const finCy = fins.map((f) => { f.geo.computeBoundingBox(); const bb = f.geo.boundingBox!; return owner((bb.min.y + bb.max.y) / 2); });
    return [...spans.map((s) => s.c), ...finCy, ...hardware.map((h) => owner(h.y))];
  }, [bodies, fins, hardware, yc]);
  // fins and the launch lug also slide straight out from the body, along the direction they point
  const dirs = useMemo<Array<[number, number] | null>>(() => [
    ...bodies.map(() => null),
    ...fins.map((fn) => [Math.cos(fn.angle), -Math.sin(fn.angle)] as [number, number]),
    ...hardware.map((h) => [Math.cos(h.angle), -Math.sin(h.angle)] as [number, number]),
  ], [bodies, fins, hardware]);
  const pieceRefs = useRef<Array<THREE.Group | null>>([]);

  const root = useRef<THREE.Group>(null);
  const spinG = useRef<THREE.Group>(null);
  const markersG = useRef<THREE.Group>(null);
  const cgMat = useRef<THREE.MeshBasicMaterial>(null);
  const cpMat = useRef<THREE.MeshBasicMaterial>(null);
  const cgTag = useRef<HTMLDivElement>(null);
  const cpTag = useRef<HTMLDivElement>(null);
  const flameG = useRef<THREE.Group>(null);
  const flameMats = useRef<Array<THREE.MeshBasicMaterial | null>>([]);
  const flameLight = useRef<THREE.PointLight>(null);
  const windG = useRef<THREE.Group>(null);
  const windMats = useRef<Array<THREE.MeshBasicMaterial | null>>([]);
  const windMeshes = useRef<Array<THREE.Mesh | null>>([]);
  const padG = useRef<THREE.Group>(null);
  const padGlow = useRef<THREE.Sprite>(null);
  const puffs = useRef<Array<THREE.Sprite | null>>([]);
  const stars = useRef<THREE.Group>(null);
  const idle = useRef(0);
  const padPos = useRef(new THREE.Vector3());

  const markerR = a.refDiameter * 0.42;
  const flameR = a.refDiameter * 0.55, flameH = L * 0.5;

  useFrame((state, dtRaw) => {
    const dt = Math.min(dtRaw, 0.05);
    const f = frameAt(live.eased, narrow);
    const vw = viewport.width, vh = viewport.height;
    const t = state.clock.elapsedTime;

    // gentle parallax from the pointer
    camera.position.x += ((live.px * 0.22) - camera.position.x) * Math.min(1, dt * 3);
    camera.position.y += ((-live.py * 0.12) - camera.position.y) * Math.min(1, dt * 3);
    camera.lookAt(0, 0, 0);

    if (!live.calm) idle.current += dt * 0.4;
    const spin = (live.calm ? f.spin * 0.12 : f.spin) + idle.current;

    // size: the pulled-apart rocket is longer, and the laid-down one has to fit the width of the screen
    const horiz = Math.sin(f.tilt) ** 2;
    const span = 1 + f.explode;
    let worldLen = f.size * vh;
    worldLen += (Math.min(worldLen, vw * 0.84) - worldLen) * horiz;
    const s = worldLen / (L * span);

    // launch
    const lt = live.launchedAt ? (performance.now() - live.launchedAt) / 1000 : -1;
    const burn = lt < 0 ? 0 : smooth(0, 0.7, lt);
    const rise = !live.calm && lt > 1 ? 0.5 * 0.55 * vh * (lt - 1) ** 2 : 0;
    const shake = !live.calm && lt > 0 && lt < 3.4 ? (1 - clamp01((lt - 1) / 2.2) * 0.7) * 0.0016 * vh : 0;

    const g = root.current;
    if (g) {
      g.position.set(f.x * vw + Math.sin(t * 37) * shake, f.y * vh + rise + Math.sin(t * 43 + 1) * shake, 0);
      g.rotation.z = f.tilt;
      g.scale.setScalar(s);
    }
    if (spinG.current) spinG.current.rotation.y = spin;

    // pieces
    const out = f.explode * a.refDiameter * 2.6;
    for (let i = 0; i < cys.length; i++) {
      const pg = pieceRefs.current[i];
      if (!pg) continue;
      const d = dirs[i];
      pg.position.set(d ? d[0] * out : 0, (cys[i]! - yc) * f.explode, d ? d[1] * out : 0);
    }

    // balance and pressure dots
    if (markersG.current) markersG.current.visible = f.markers > 0.01;
    if (cgMat.current) cgMat.current.opacity = f.markers;
    if (cpMat.current) cpMat.current.opacity = f.markers;
    if (cgTag.current) cgTag.current.style.opacity = String(f.markers);
    if (cpTag.current) cpTag.current.style.opacity = String(f.markers);

    // flame, only once lit
    if (flameG.current) {
      flameG.current.visible = burn > 0.01;
      const flick = 0.93 + 0.07 * Math.sin(t * 31) + 0.04 * Math.sin(t * 57 + 2);
      flameG.current.scale.set(1 + 0.025 * Math.sin(t * 47), burn * flick * (1 + (lt > 1 ? 0.7 : 0)), 1 + 0.025 * Math.sin(t * 53 + 1));
    }
    if (flameLight.current) flameLight.current.intensity = burn * 5;

    // wind streaks, drawn across the whole screen in the world, not on the rocket
    if (windG.current) {
      windG.current.visible = f.wind > 0.01;
      for (let i = 0; i < STREAKS; i++) {
        const m = windMeshes.current[i], mat = windMats.current[i];
        if (!m || !mat) continue;
        const depth = rnd(i, 1);
        const speed = (live.calm ? 0.2 : 1) * (0.55 + depth * 1.1) * vw * 0.34;
        const len = (0.25 + rnd(i, 2) * 0.55) * vw * 0.22;
        const x = (((rnd(i, 3) * vw * 1.5 + t * speed) % (vw * 1.5)) - vw * 0.75);
        m.position.set(x, (rnd(i, 4) - 0.5) * vh * 0.92, -1.5 + depth * 2.4);
        m.scale.set(len, 1, 1);
        mat.opacity = f.wind * (0.05 + depth * 0.2) * (day ? 3.4 : 1) * smooth(-0.75 * vw, -0.5 * vw, x) * (1 - smooth(0.5 * vw, 0.75 * vw, x));
      }
    }

    // launch pad light and smoke stay where the rocket stood
    if (lt <= 0) padPos.current.set(f.x * vw, f.y * vh - worldLen / 2, -0.4);
    if (padG.current) {
      padG.current.position.copy(padPos.current);
      const fade = lt < 0 ? 1 : 1 - clamp01((lt - 1.4) / 1.8);
      if (padGlow.current) {
        padGlow.current.visible = f.pad > 0.01;
        const w = worldLen * (0.55 + burn * 0.5);
        padGlow.current.scale.set(w * 1.8, w * 0.9, 1);
        (padGlow.current.material as THREE.SpriteMaterial).opacity = (day ? burn * 0.35 : f.pad * 0.5 + burn * 0.5) * fade;
      }
      for (let i = 0; i < PUFFS; i++) {
        const sp = puffs.current[i];
        if (!sp) continue;
        const age = live.calm ? -1 : lt - (0.55 + i * 0.085);
        sp.visible = age > 0;
        if (age <= 0) continue;
        const side = (rnd(i, 5) - 0.5) * 2;
        const k = Math.min(age, 3);
        sp.position.set(side * (0.25 + k * 0.45) * worldLen * 0.34, (rnd(i, 6) * 0.1 + k * 0.05) * worldLen, (rnd(i, 7) - 0.5) * 0.6);
        const sz = (0.16 + k * 0.34) * worldLen * (0.7 + rnd(i, 8) * 0.6);
        sp.scale.set(sz, sz, 1);
        (sp.material as THREE.SpriteMaterial).opacity = (day ? 0.9 : 0.5) * (1 - clamp01(age / 3)) * Math.min(1, age * 4);
      }
    }

    // the print bed under the laid-down rocket
    if (plateG.current && plateMat.current) {
      plateG.current.visible = f.plate > 0.01;
      // under the laid-down rocket it sits just below it; under the standing rocket it drops to its tail, so the rocket stands on it
      const upright = 1 - Math.min(1, Math.abs(f.tilt) / (Math.PI / 2));
      plateG.current.position.set(f.x * vw, f.y * vh - vh * (0.13 + (f.size / 2 - 0.13) * upright), -0.3);
      plateG.current.scale.set(vw * 0.74, vh * 0.52, 1);
      plateMat.current.opacity = f.plate * 0.38;
    }

    if (stars.current) stars.current.rotation.y = live.eased * 0.6 + t * 0.004;
  });

  const body = (color: string, rough: number) => <meshStandardMaterial color={color} roughness={rough} metalness={0.08} side={THREE.DoubleSide} envMapIntensity={1.1} />;

  return (
    <>
      {!day && <group ref={stars}><Stars radius={32} depth={26} count={1600} factor={3.2} saturation={0} fade speed={0.3} /></group>}

      <mesh ref={plateG} rotation={[-1.16, 0, 0]} visible={false}>
        <planeGeometry args={[1, 1]} />
        <meshBasicMaterial ref={plateMat} map={bed} transparent opacity={0} depthWrite={false} toneMapped={false} side={THREE.DoubleSide} />
      </mesh>

      <group ref={windG} visible={false}>
        {Array.from({ length: STREAKS }, (_, i) => (
          <mesh key={i} ref={(m) => { windMeshes.current[i] = m; }}>
            <planeGeometry args={[1, 0.012]} />
            <meshBasicMaterial ref={(m) => { windMats.current[i] = m; }} color={day ? '#ffffff' : '#cfe0ff'} transparent opacity={0} depthWrite={false} toneMapped={false} />
          </mesh>
        ))}
      </group>

      <group ref={padG}>
        <sprite ref={padGlow} visible={false}><spriteMaterial map={spot} color="#ff8a3a" transparent opacity={0} depthWrite={false} blending={fire} /></sprite>
        {Array.from({ length: PUFFS }, (_, i) => (
          <sprite key={i} ref={(sp) => { puffs.current[i] = sp; }} visible={false}><spriteMaterial map={spot} color={day ? '#ffffff' : '#c9ced8'} transparent opacity={0} depthWrite={false} toneMapped={false} /></sprite>
        ))}
      </group>

      <group ref={root}>
        <group ref={spinG}>
          <group position={[0, -yc, 0]}>
            {bodies.map((b, i) => <group key={b.id} ref={(pg) => { pieceRefs.current[i] = pg; }}><mesh geometry={b.geo}>{body(b.color, 0.3)}</mesh></group>)}
            {fins.map((fn, i) => <group key={fn.key} ref={(pg) => { pieceRefs.current[bodies.length + i] = pg; }}><mesh geometry={fn.geo} rotation={[0, fn.angle, 0]}>{body(fn.color, 0.42)}</mesh></group>)}
            {hardware.map((h, i) => <group key={h.key} ref={(pg) => { pieceRefs.current[bodies.length + fins.length + i] = pg; }}><Hardware h={h} /></group>)}
          </group>
        </group>

        {/* these sit on the rocket's axis, so they do not turn with it */}
        <group position={[0, -yc, 0]}>
          <group ref={markersG} visible={false}>
            <mesh position={[0, -a.cg, 0]} renderOrder={20}><sphereGeometry args={[markerR, 28, 20]} /><meshBasicMaterial ref={cgMat} color={day ? '#12408a' : '#ffffff'} transparent opacity={0} depthTest={false} toneMapped={false} /></mesh>
            <mesh position={[0, -a.cp, 0]} renderOrder={20}><sphereGeometry args={[markerR, 28, 20]} /><meshBasicMaterial ref={cpMat} color="#ff6a2b" transparent opacity={0} depthTest={false} toneMapped={false} /></mesh>
            <Html position={[markerR * 1.4, -a.cg, 0]} style={{ pointerEvents: 'none' }} zIndexRange={[6, 0]}><div ref={cgTag} className="intro-tag"><b>Balance point</b><span>where it would hang level</span></div></Html>
            <Html position={[markerR * 1.4, -a.cp, 0]} style={{ pointerEvents: 'none' }} zIndexRange={[6, 0]}><div ref={cpTag} className="intro-tag hot"><b>Pressure point</b><span>where the air pushes</span></div></Html>
          </group>

          <group position={[0, -L, 0]}>
            <group ref={flameG} visible={false}>
              {[
                { r: 1.25, h: 1.0, c: '#ff4a12', o: day ? 0.7 : 0.35 },
                { r: 0.9, h: 0.78, c: '#ff8a2a', o: day ? 0.95 : 0.6 },
                { r: 0.5, h: 0.52, c: day ? '#fff3c4' : '#ffe9a8', o: day ? 1 : 0.9 },
              ].map((c, i) => (
                <mesh key={i} position={[0, -(flameH * c.h) / 2, 0]} rotation={[0, 0, Math.PI]}>
                  <coneGeometry args={[flameR * c.r, flameH * c.h, 28, 1, true]} />
                  <meshBasicMaterial ref={(m) => { flameMats.current[i] = m; }} color={c.c} transparent opacity={c.o} depthWrite={false} toneMapped={!day} blending={fire} side={THREE.DoubleSide} />
                </mesh>
              ))}
            </group>
            <pointLight ref={flameLight} position={[0, -flameH * 0.3, 0]} color="#ff8a3a" intensity={0} decay={0} />
          </group>
        </group>
      </group>
    </>
  );
}

export default function IntroScene({ rocket, narrow, day = false, onReady }: { rocket: Rocket; narrow: boolean; day?: boolean; onReady: () => void }) {
  const quality = useSettings((s) => s.quality);
  return (
    <Canvas
      className="intro-canvas"
      camera={{ position: [0, 0, 7], fov: 35, near: 0.1, far: 80 }}
      dpr={quality === 'low' ? 1 : quality === 'high' ? [1.5, 2.5] : [1, 2]}
      gl={{ alpha: true, antialias: quality !== 'low', powerPreference: 'high-performance' }}
      onCreated={onReady}
    >
      <Environment resolution={256} frames={1}>
        <Lightformer form="rect" intensity={5} position={[3.5, 4, 5]} scale={[7, 3.5, 1]} color="#fff3e2" />
        <Lightformer form="rect" intensity={3} position={[-6, 1, -2]} scale={[1.6, 9, 1]} color="#8db0ff" />
        <Lightformer form="rect" intensity={1.6} position={[0, -5, 3]} scale={[8, 2, 1]} color="#ff9a5a" />
        <Lightformer form="ring" intensity={1.2} position={[0, 6, -4]} scale={4} color="#ffffff" />
      </Environment>
      <ambientLight intensity={0.25} />
      <directionalLight position={[3, 4, 5]} intensity={2.1} color="#fff1de" />
      <directionalLight position={[-4, 1, -3]} intensity={1.4} color="#9fbfff" />
      <Rig rocket={rocket} narrow={narrow} day={day} />
    </Canvas>
  );
}
