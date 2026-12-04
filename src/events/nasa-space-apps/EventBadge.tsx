import './event.css';
import { useNasa } from './store';
import { useTutorial } from './tutorial';

/** The small switch in the top bar: standard designer or NASA Mission Mode. It can be folded away to a single chip. */
export default function EventBadge() {
  const { mode, badgeOpen, setMode, setBadgeOpen } = useNasa();
  if (!badgeOpen) {
    return <button className="nasa-chip" onClick={() => setBadgeOpen(true)} title="NASA Space Apps 2026 mission event: click to bring the switch back">🚀 NASA{mode === 'control' ? ' · mission control' : mode === 'mission' ? ' · model rockets' : ''}</button>;
  }
  return (
    <div className="nasa-badge" role="group" aria-label="NASA Space Apps 2026 mission event">
      <span className="nasa-mark" title="A limited-time event for the 2026 NASA Space Apps Challenge">NASA Space Apps 2026</span>
      <div className="seg" role="group" aria-label="Designer mode">
        <button aria-pressed={mode === 'standard'} onClick={() => setMode('standard')} title="The plain rocket designer: no missions, no budget, Earth air">Standard Designer</button>
        <button aria-pressed={mode === 'control'} onClick={() => setMode('control')} title="The full game: design real rockets and CubeSats and fly twelve NASA-inspired missions">Mission Control</button>
        <button aria-pressed={mode === 'mission'} onClick={() => setMode('mission')} title="Hobby-rocket missions in the 3D designer, with a budget and a target height">Model rockets</button>
      </div>
      {mode === 'mission' && <button className="nasa-help" onClick={() => useTutorial.getState().start()} title="How to play: a short guided tour">How to play</button>}
      <button className="nasa-x" onClick={() => setBadgeOpen(false)} aria-label="Hide the event switch" title="Hide this (the mode stays as it is)">×</button>
    </div>
  );
}
