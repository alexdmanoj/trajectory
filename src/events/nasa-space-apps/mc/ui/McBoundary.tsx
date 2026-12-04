import { Component, type ReactNode } from 'react';
import { useMC } from '../state';

interface State { failed: boolean; final: boolean }

/**
 * Keeps a bad saved design from ever showing the app-wide error page. If a Mission Control screen fails to draw,
 * the saved designs for this game are cleared (progress and stars are kept) and the mission map opens again.
 * Only if that fails twice within a few seconds does it show a small in-game panel with a manual way out.
 */
export class McBoundary extends Component<{ children: ReactNode; onExit: () => void }, State> {
  state: State = { failed: false, final: false };
  private last = 0;
  static getDerivedStateFromError(): Partial<State> { return { failed: true }; }
  componentDidCatch(error: Error) {
    console.error('Mission Control recovered from a failed screen:', error);
    const now = Date.now();
    if (now - this.last < 5000) { this.setState({ final: true }); return; }
    this.last = now;
    useMC.setState({ rockets: {}, sats: {}, ascents: {}, flight: null, tab: 'campaign' });
    this.setState({ failed: false, final: false });
  }

  render() {
    if (this.state.failed && !this.state.final) return null;
    if (!this.state.failed) return this.props.children;
    return (
      <div className="msn" role="alert" style={{ display: 'grid', placeItems: 'center' }}>
        <div className="msn-card" style={{ maxWidth: 420, display: 'grid', gap: 12, padding: 24 }}>
          <h2 style={{ margin: 0 }}>Mission Control needs a fresh start</h2>
          <p style={{ margin: 0 }}>A saved design could not be read. Your stars and finished missions are kept.</p>
          <button className="msn-btn primary" onClick={() => { useMC.setState({ rockets: {}, sats: {}, ascents: {}, flight: null, tab: 'campaign' }); this.setState({ failed: false, final: false }); }}>Clear my designs and continue</button>
          <button className="msn-ghost" onClick={this.props.onExit}>Back to the plain designer</button>
        </div>
      </div>
    );
  }
}
