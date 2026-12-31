/** "What you'll be working with": four small live pieces of the app that play on their own and can be taken over. */
import { Component, lazy, memo, Suspense, useEffect, useRef, useState, type ReactNode } from 'react';
import { EditDemo } from './EditDemo';
import { MotorDemo } from './MotorDemo';
import { whenStill } from './still';
import './demos.css';

// the 3D library is fetched after the page is up
const TurnDemo = lazy(() => import('./TurnDemo'));
const FlightDemo = lazy(() => import('./FlightDemo'));

const Waiting = () => <div className="demo demo-wait" aria-busy="true" />;

/** Holds a demo's place until it is about to be seen and the page has stopped moving, so starting one never holds up scrolling. */
function Soon({ children }: { children: ReactNode }) {
  const place = useRef<HTMLDivElement>(null);
  const [up, setUp] = useState(false);
  useEffect(() => {
    const el = place.current;
    if (up || !el) return;
    if (!('IntersectionObserver' in window)) { setUp(true); return; }
    let leave: (() => void) | null = null;
    const watch = new IntersectionObserver((es) => {
      const near = es[es.length - 1]!.isIntersecting;
      if (near && !leave) leave = whenStill(() => setUp(true)); else if (!near && leave) { leave(); leave = null; }
    }, { rootMargin: '30% 0px' });
    watch.observe(el);
    return () => { watch.disconnect(); leave?.(); };
  }, [up]);
  return up ? <>{children}</> : <div className="demo demo-wait" aria-busy="true" ref={place} />;
}

/** The 3D flight is by far the heaviest thing on the page: a still picture stands in for it until someone presses play. */
function FlightCard() {
  const [state, setState] = useState<'still' | 'loading' | 'up'>('still');
  // the button says "Loading" on screen before the work starts
  useEffect(() => { if (state !== 'loading') return; const t = window.setTimeout(() => setState('up'), 60); return () => window.clearTimeout(t); }, [state]);
  const cover = (
    <div className="demo-still">
      <img src="shots/fly.webp" alt="The Classic sport rocket climbing on its motor in the 3D flight view" width={1280} height={800} loading="lazy" decoding="async" />
      <button type="button" className="demo-play" disabled={state !== 'still'} onClick={() => setState('loading')}>{state === 'still' ? 'Play the launch' : 'Loading…'}</button>
    </div>
  );
  const still = <div className="demo demo-fly">{cover}</div>;
  return state === 'up' ? <Suspense fallback={still}><FlightDemo cover={cover} /></Suspense> : still;
}

/** If one demo can't run (no 3D, a failed download), only its own card says so. */
class Guard extends Component<{ children: ReactNode }, { failed: boolean }> {
  state = { failed: false };
  static getDerivedStateFromError() { return { failed: true }; }
  render() {
    return this.state.failed ? <div className="demo demo-failed"><p>This demo couldn&rsquo;t load. Reload the page to try again.</p></div> : this.props.children;
  }
}

const CARDS: Array<[string, string, string, ReactNode]> = [
  ['edit', 'Click a part to change it', 'Pick a part, then drag its handle or the slider. The numbers update as you go.', <Soon key="e"><EditDemo /></Soon>],
  ['turn', 'Check it from every side', 'Drag to turn it around. The two dots show where its weight and the air forces act.', <Soon key="t"><Suspense fallback={<Waiting />}><TurnDemo /></Suspense></Soon>],
  ['motors', 'Find a motor that fits', 'Pick a motor to see its thrust curve and how high it would take this rocket.', <Soon key="m"><MotorDemo /></Soon>],
  ['flight', 'Fly it on screen first', 'Press play to watch the predicted launch in the app’s 3D view, then drag to look around.', <FlightCard key="f" />],
];

export const LiveDemos = memo(function LiveDemos() {
  return (
    <section id="inside" className="shots">
      <h2>What you&rsquo;ll be working with</h2>
      <p className="muted">Not recordings: these run the app&rsquo;s own maths on the Classic sport rocket. Click or drag any of them.</p>
      <div className="shot-grid">
        {CARDS.map(([id, title, text, demo]) => (
          <figure key={id} className="shot live">
            <div className="shot-frame">
              <div className="shot-bar" aria-hidden="true"><i /><i /><i /></div>
              <Guard>{demo}</Guard>
            </div>
            <figcaption><strong>{title}</strong><span>{text}</span></figcaption>
          </figure>
        ))}
      </div>
    </section>
  );
});
