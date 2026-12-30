import { useDesign } from '../store/design';

/** What both views show for a design with nothing in it. */
export function EmptyRocket() {
  return (
    <div className="empty-view">
      <div className="empty-card">
        <strong>This rocket has no parts yet.</strong>
        <p className="muted">Start with a nose cone and a body tube, then add fins, a parachute and a motor.</p>
        <div className="mc-actions"><button className="btn primary" onClick={() => { useDesign.getState().add('nose'); useDesign.getState().add('tube'); }}>Add a nose cone and body tube</button></div>
      </div>
    </div>
  );
}
