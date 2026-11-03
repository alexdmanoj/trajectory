import { OrbitControls } from '@react-three/drei';
import { Canvas } from '@react-three/fiber';
import { analyze } from '../engine/analysis';
import { useDesign } from '../store/design';
import { useSettings } from '../store/settings';
import { RocketModel } from './RocketModel';

export default function Viewport3D() {
  const dark = useSettings((s) => s.dark);
  const showMarkers = useSettings((s) => s.showMarkers3D);
  const quality = useSettings((s) => s.quality);
  const rocket = useDesign((s) => s.rocket);
  const a = analyze(useDesign.getState().rocket);
  const d = Math.max(a.length * 1.6, 0.3);
  return (
    <div className="sky">
      <Canvas camera={{ position: [d * 0.7, 0, d], fov: 35, near: 0.01, far: 50 }} dpr={quality === 'low' ? 1 : quality === 'high' ? [1.5, 3] : [1, 2]} gl={{ alpha: true, antialias: quality !== 'low' }}>
        <ambientLight intensity={dark ? 0.8 : 1.0} />
        <directionalLight position={[2, 3, 4]} intensity={1.6} />
        <directionalLight position={[-3, -1, -2]} intensity={0.5} color="#bcd8ff" />
        <RocketModel rocket={rocket} showMarkers={showMarkers} />
        <OrbitControls enablePan={false} target={[0, 0, 0]} minDistance={Math.max(a.refDiameter * 1.5, 0.03)} maxDistance={d * 6} zoomSpeed={1.4} />
      </Canvas>
    </div>
  );
}
