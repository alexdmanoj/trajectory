import { Component, type ErrorInfo, type ReactNode } from 'react';
import { BrandMark } from './BrandMark';

interface State { error: Error | null; details: boolean }

/** Catches a crash while drawing any screen, so one bad value never leaves a blank white page. Offers a way out and keeps the saved design safe. */
export class ErrorBoundary extends Component<{ children: ReactNode }, State> {
  state: State = { error: null, details: false };
  static getDerivedStateFromError(error: Error): State { return { error, details: false }; }
  componentDidCatch(error: Error, info: ErrorInfo) { console.error('Trajectory crashed while drawing a screen:', error, info.componentStack); }

  render() {
    const { error, details } = this.state;
    if (!error) return this.props.children;
    return (
      <div className="crash" role="alert">
        <div className="crash-card">
          <BrandMark className="crash-mark" />
          <h1>Something went wrong</h1>
          <p>This screen hit a problem and could not be drawn. Your design is saved in this browser, so nothing is lost.</p>
          <div className="crash-actions">
            <button className="btn primary" onClick={() => this.setState({ error: null })}>Try again</button>
            <button className="btn" onClick={() => { location.hash = '#/'; this.setState({ error: null }); }}>Go to the home page</button>
            <button className="btn" onClick={() => location.reload()}>Reload the page</button>
          </div>
          <button className="link small" onClick={() => this.setState({ details: !details })} aria-expanded={details}>{details ? 'Hide' : 'Show'} the technical details</button>
          {details && <pre className="crash-details">{error.message}{'\n'}{(error.stack ?? '').split('\n').slice(1, 6).join('\n')}</pre>}
        </div>
      </div>
    );
  }
}
