import type { CSSProperties } from 'react';

/** A grey shimmering placeholder block. Decorative: wrap groups in <Busy> to tell screen readers what is loading. */
export function Skel({ w, h = 14, r, style, className = '' }: { w?: number | string; h?: number | string; r?: number | string; style?: CSSProperties; className?: string }) {
  return <span className={`skel ${className}`} aria-hidden="true" style={{ width: w, height: h, borderRadius: r, ...style }} />;
}

/** Wraps skeleton content so assistive tech hears one "Loading …" message instead of nothing. */
export function Busy({ label, children, className = '' }: { label: string; children: React.ReactNode; className?: string }) {
  return <div className={className} role="status" aria-busy="true" aria-live="polite"><span className="sr-only">{label}</span>{children}</div>;
}

/** Placeholder for the rocket viewport while 3D code loads: a drafting-style outline of a rocket that a light runs round. */
export function ViewSkeleton({ label = 'Loading the 3D view' }: { label?: string }) {
  const outline = 'M60 12 C50 38 45.5 66 45.5 96 L45.5 196 L74.5 196 L74.5 96 C74.5 66 70 38 60 12 Z M45.5 150 L24 198 L24 214 L45.5 196 M74.5 150 L96 198 L96 214 L74.5 196 M52 196 L52 206 L68 206 L68 196 M45.5 96 L74.5 96';
  return (
    <Busy label={label} className="skel-view">
      <div className="skel-stage">
        <svg viewBox="0 0 120 240" className="skel-blueprint" aria-hidden="true">
          <line x1="60" y1="0" x2="60" y2="240" className="skel-axis" />
          <path d={outline} className="skel-base" />
          <path d={outline} className="skel-trace" pathLength={1} />
        </svg>
        <div className="skel-caption" aria-hidden="true">{label.replace(/^Loading /, 'Preparing ')}</div>
        <div className="skel-bar" aria-hidden="true"><i /></div>
      </div>
    </Busy>
  );
}

/** Placeholder for a stats-bar value. */
export function StatSkeleton({ sub = true }: { sub?: boolean }) {
  return <><Skel w={72} h={22} style={{ display: 'block', margin: '3px 0 5px' }} />{sub && <Skel w={96} h={11} style={{ display: 'block' }} />}</>;
}

/** Placeholder for the flight graph. */
export function ChartSkeleton() {
  return (
    <Busy label="Calculating the predicted flight" className="skel-chart">
      <div className="skel-legend"><Skel w={150} h={10} /><Skel w={120} h={10} /><Skel w={140} h={10} /></div>
      <svg viewBox="0 0 600 90" preserveAspectRatio="none" className="skel-curve" aria-hidden="true"><path d="M0 88 C 40 10, 90 8, 150 14 S 450 70, 600 86" /></svg>
    </Busy>
  );
}

/** Placeholder for a map. */
export function MapSkeleton() {
  return (
    <Busy label="Loading the map" className="skel-map">
      {[12, 34, 58, 80].map((t) => <Skel key={t} w="100%" h={2} style={{ position: 'absolute', top: `${t}%`, left: 0 }} />)}
      {[18, 44, 70].map((l) => <Skel key={l} w={2} h="100%" style={{ position: 'absolute', left: `${l}%`, top: 0 }} />)}
      <Skel w={18} h={18} r="50%" style={{ position: 'absolute', left: '44%', top: '46%' }} />
    </Busy>
  );
}

/** Placeholder for the landing-zone results while flights run. */
export function ResultsSkeleton() {
  return (
    <Busy label="Running the flights" className="skel-results">
      <Skel w="92%" h={14} style={{ display: 'block', marginBottom: 8 }} /><Skel w="78%" h={14} style={{ display: 'block', marginBottom: 8 }} /><Skel w="60%" h={14} style={{ display: 'block', marginBottom: 16 }} />
      <Skel w="100%" h={64} r={8} style={{ display: 'block', marginBottom: 12 }} />
      <Skel w="100%" h={300} r={10} style={{ display: 'block' }} />
    </Busy>
  );
}

/** Placeholder for the playback HUD, graph and controls while the flight is computed. */
export function PlayerSkeleton() {
  return (
    <Busy label="Preparing the flight playback" className="player-skel">
      <div className="hud skel-hud">{Array.from({ length: 9 }, (_, i) => <div key={i} className="skel-row"><Skel w={70} h={11} /><Skel w={54} h={11} /></div>)}</div>
      <div className="live-graph skel-graph"><Skel w="100%" h={90} r={6} /></div>
      <div className="skel-timeline"><Skel w="100%" h={8} r={4} /></div>
    </Busy>
  );
}

/** Placeholder starter card, laid out like the real one (art on the left, text lines on the right). */
export function StarterCardSkeleton() {
  return (
    <div className="starter skel-starter" aria-hidden="true">
      <div className="starter-art"><Skel w="100%" h="100%" r={8} style={{ display: 'block' }} /></div>
      <div className="starter-info">
        <div className="starter-top"><Skel w="55%" h={16} /><Skel w={62} h={18} r={9} /></div>
        <Skel w="92%" h={11} style={{ display: 'block' }} /><Skel w="70%" h={11} style={{ display: 'block' }} />
        <div className="mini-stats">{Array.from({ length: 4 }, (_, i) => <div key={i}><Skel w={48} h={9} style={{ display: 'block', marginBottom: 5 }} /><Skel w={64} h={13} style={{ display: 'block' }} /></div>)}</div>
      </div>
    </div>
  );
}

/** The editor's layout as grey blocks: stats strip, parts list, rocket view with graph strip, properties form. */
export function EditorSkeleton() {
  return (
    <Busy label="Loading the editor" className="skel-editor">
      <div className="skel-stats">{Array.from({ length: 6 }, (_, i) => <div key={i} className="skel-stat"><Skel w={80} h={10} style={{ display: 'block', marginBottom: 8 }} /><Skel w={i === 0 ? 150 : 70} h={22} style={{ display: 'block' }} /></div>)}</div>
      <div className="skel-work">
        <div className="skel-left">{Array.from({ length: 8 }, (_, i) => <div key={i} className="skel-line" style={{ paddingLeft: i % 3 === 1 ? 18 : 0 }}><Skel w={64} h={9} /><Skel w={`${45 + ((i * 17) % 35)}%`} h={13} /></div>)}</div>
        <div className="skel-center">
          <div className="skel-toolbar"><Skel w={150} h={28} r={8} /></div>
          <div className="skel-canvas"><Skel w="86%" h={46} r={23} style={{ display: 'block' }} /></div>
          <div className="skel-strip"><Skel w="40%" h={12} style={{ display: 'block', marginBottom: 10 }} /><Skel w="100%" h={70} r={8} style={{ display: 'block' }} /></div>
        </div>
        <div className="skel-right">{Array.from({ length: 7 }, (_, i) => <div key={i} className="skel-field"><Skel w={`${30 + ((i * 13) % 30)}%`} h={12} /><Skel w={110} h={28} r={8} /></div>)}</div>
      </div>
    </Busy>
  );
}
