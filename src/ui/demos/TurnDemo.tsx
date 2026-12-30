import { OrbitControls } from '@react-three/drei';
import { Canvas, useFrame } from '@react-three/fiber';
import { useMemo, useRef, useState } from 'react';
import type { Group } from 'three';
import { analyze } from '../../engine/analysis';
import type { Rocket } from '../../engine/model';
import { RocketModel } from '../RocketModel';
import { RocketSilhouette } from '../Silhouette';
import { classic, hasWebGL, useLive } from './live';

/** Tips the rocket gently toward and away from the viewer while the demo plays, so the nose and tail get seen too. */
function Rocking({ rocket, playing, markers }: { rocket: Rocket; playing: boolean; markers: boolean }) {
  const group = useRef<Group>(null);
  const clock = useRef(0);
  useFrame((_, dt) => {
    if (!group.current) return;
    if (playing) clock.current += Math.min(dt, 0.1);
    const want = Math.sin(clock.current * 0.55) * 0.5;
    group.current.rotation.x += (want - group.current.rotation.x) * Math.min(1, dt * 3);
  });
  return <group ref={group}><RocketModel rocket={rocket} showMarkers={markers} /></group>;
}

export default function TurnDemo() {
  const box = useRef<HTMLDivElement>(null);
  const live = useLive(box, 4000);
  const rocket = useMemo(classic, []);
  const length = useMemo(() => analyze(rocket).length, [rocket]);
  const [markers, setMarkers] = useState(true);
  const webgl = useMemo(hasWebGL, []);

  return (
    <div className="demo demo-turn sky" ref={box} data-playing={live.playing}>
      {webgl ? (
        <Canvas resize={{ offsetSize: true }}
          frameloop={live.seen ? 'always' : 'never'}
          camera={{ position: [length * 1.5, length * 0.25, length * 1.9], fov: 30, near: 0.01, far: 20 }}
          dpr={[1, 1.75]}
          gl={{ alpha: true, antialias: true }}
          // a sideways drag turns the rocket; an up and down swipe still scrolls the page
          onCreated={({ gl }) => requestAnimationFrame(() => { gl.domElement.style.touchAction = 'pan-y'; })}
          aria-label="The rocket in 3D. Drag to turn it."
        >
          <ambientLight intensity={1} />
          <directionalLight position={[2, 3, 4]} intensity={1.6} />
          <directionalLight position={[-3, -1, -2]} intensity={0.5} color="#bcd8ff" />
          <Rocking rocket={rocket} playing={live.playing} markers={markers} />
          <OrbitControls enableZoom={false} enablePan={false} autoRotate={live.playing} autoRotateSpeed={4} target={[0, 0, 0]} onStart={live.use} onEnd={live.use} />
        </Canvas>
      ) : <div className="demo-flat"><RocketSilhouette rocket={rocket} /></div>}
      <p className="demo-hint">Drag to turn it</p>
      <div className="demo-float">
        <button type="button" className="demo-chip" aria-pressed={markers} onClick={() => setMarkers((v) => !v)}>Balance points</button>
        {markers && <span className="demo-key"><i className="cg" />Weight <i className="cp" />Air</span>}
      </div>
      {!live.allowed && <button type="button" className="demo-play" onClick={live.play}>▶ Play</button>}
    </div>
  );
}
