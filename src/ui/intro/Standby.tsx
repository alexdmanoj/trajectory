import { Component, lazy, Suspense, useEffect, useMemo, useState, type ReactNode } from 'react';
import { RocketSilhouette } from '../Silhouette';
import { heroRocket } from './hero';
import { hasWebGL, isCalm, live } from './shared';

const IntroScene = lazy(() => import('./IntroScene'));

class SceneGuard extends Component<{ fallback: ReactNode; children: ReactNode }, { failed: boolean }> {
  state = { failed: false };
  static getDerivedStateFromError() { return { failed: true }; }
  render() { return this.state.failed ? this.props.fallback : this.props.children; }
}

/** The standby screen: the introduction's opening picture, the big rocket turning slowly. Any touch of the page brings the app back. */
export default function Standby({ onWake }: { onWake: () => void }) {
  const rocket = useMemo(heroRocket, []);
  const [up, setUp] = useState(false);
  const narrow = window.matchMedia('(max-width: 760px), (max-aspect-ratio: 4/5)').matches;

  useEffect(() => {
    live.target = 0; live.eased = 0; live.launchedAt = 0; live.px = 0; live.py = 0; live.calm = isCalm();
    let x = -1, y = -1;
    const born = performance.now();
    const move = (e: PointerEvent) => {
      if (performance.now() - born < 600) return;
      if (x < 0) { x = e.clientX; y = e.clientY; return; }
      if (Math.hypot(e.clientX - x, e.clientY - y) > 14) onWake(); // a real movement, not a nudge of the desk
    };
    const wake = (e: Event) => { e.preventDefault(); e.stopPropagation(); onWake(); };
    window.addEventListener('pointermove', move, { passive: true });
    window.addEventListener('pointerdown', wake, true);
    window.addEventListener('keydown', wake, true);
    window.addEventListener('wheel', wake, { capture: true, passive: false });
    window.addEventListener('touchstart', wake, { capture: true, passive: false });
    return () => {
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerdown', wake, true);
      window.removeEventListener('keydown', wake, true);
      window.removeEventListener('wheel', wake, true);
      window.removeEventListener('touchstart', wake, true);
    };
  }, [onWake]);

  return (
    <div className={`scrollintro standby${up ? ' up' : ''}`} role="img" aria-label="Standby screen. Touch the page to carry on.">
      <div className="intro-stage">
        <div className="intro-sky" aria-hidden="true" />
        <div className="intro-word" aria-hidden="true">TRAJECTORY</div>
        {hasWebGL() ? (
          <SceneGuard fallback={<div className="intro-fallback" aria-hidden="true"><RocketSilhouette rocket={rocket} /></div>}>
            <Suspense fallback={null}><IntroScene rocket={rocket} narrow={narrow} onReady={() => setUp(true)} /></Suspense>
          </SceneGuard>
        ) : <div className="intro-fallback" aria-hidden="true"><RocketSilhouette rocket={rocket} /></div>}
        <p className="standby-hint" aria-hidden="true">Touch anything to carry on</p>
      </div>
    </div>
  );
}
