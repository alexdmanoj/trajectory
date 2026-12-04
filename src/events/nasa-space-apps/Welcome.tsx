import { useUI } from '../../store/ui';
import { BODIES } from './mc/data/bodies';
import { MISSIONS as MCM } from './mc/data/missions';
import { useNasa } from './store';

/** Shown once, the first time someone opens the app during the event. */
export function Welcome() {
  const welcomed = useNasa((s) => s.welcomed);
  const route = useUI((s) => s.route);
  const welcome = useNasa((s) => s.welcome);
  if (welcomed || route === 'intro') return null;
  return (
    <div className="modal-back nasa-welcome-back">
      <div className="nasa-welcome" role="dialog" aria-modal="true" aria-label="NASA Space Apps 2026 mission event">
        <div className="nasa-kicker">NASA Space Apps Challenge 2026</div>
        <h2>Mission Control</h2>
        <p>Design a real rocket from real engines and a CubeSat of your own, then fly twelve missions modelled on NASA flights: a sounding rocket, Explorer 1, the Space Station’s orbit, geostationary transfer, the Moon and Mars. Earn stars and unlock bigger engines.</p>
        <ul className="nasa-missions" style={{ display: 'flex', flexWrap: 'wrap', gap: 6, padding: 0, listStyle: 'none' }}>
          {MCM.map((m) => <li key={m.id} title={`${BODIES[m.body].name}: ${m.inspired}`} style={{ border: '1px solid var(--line, #d7dce8)', borderRadius: 999, padding: '3px 10px', fontSize: 12.5 }}><strong style={{ fontWeight: 600 }}>{m.id}. {m.short}</strong></li>)}
        </ul>
        <div className="nasa-welcome-actions">
          <button className="btn primary big" onClick={() => welcome('control')} autoFocus>Enter Mission Control</button>
          <button className="btn big" onClick={() => welcome('standard')}>Continue to Standard Designer</button>
        </div>
        <p className="muted small">You can switch any time with the NASA badge at the top. The earlier hobby-rocket missions are still there under “Model rockets”. Standard Designer is the plain rocket designer with nothing extra.</p>
      </div>
    </div>
  );
}
