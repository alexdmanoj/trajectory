/** "What you'll be working with": four small live pieces of the app that play on their own and can be taken over. */
import { Component, lazy, memo, Suspense, type ReactNode } from 'react';
import { EditDemo } from './EditDemo';
import { MotorDemo } from './MotorDemo';
import './demos.css';

// the 3D library is fetched after the page is up
const TurnDemo = lazy(() => import('./TurnDemo'));
const FlightDemo = lazy(() => import('./FlightDemo'));

const Waiting = () => <div className="demo demo-wait" aria-busy="true" />;

/** If one demo can't run (no 3D, a failed download), only its own card says so. */
class Guard extends Component<{ children: ReactNode }, { failed: boolean }> {
  state = { failed: false };
  static getDerivedStateFromError() { return { failed: true }; }
  render() {
    return this.state.failed ? <div className="demo demo-failed"><p>This demo couldn&rsquo;t load. Reload the page to try again.</p></div> : this.props.children;
  }
}

const CARDS: Array<[string, string, string, ReactNode]> = [
  ['edit', 'Click a part to change it', 'Pick a part, then drag its handle or the slider. The numbers update as you go.', <EditDemo key="e" />],
  ['turn', 'Check it from every side', 'Drag to turn it around. The two dots show where its weight and the air forces act.', <Suspense key="t" fallback={<Waiting />}><TurnDemo /></Suspense>],
  ['motors', 'Find a motor that fits', 'Pick a motor to see its thrust curve and how high it would take this rocket.', <MotorDemo key="m" />],
  ['flight', 'Fly it on screen first', 'The app’s 3D flight view, playing the predicted launch. Drag to look around.', <Suspense key="f" fallback={<Waiting />}><FlightDemo /></Suspense>],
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
