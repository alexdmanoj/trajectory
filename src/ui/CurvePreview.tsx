import type { Motor } from '../engine/motors';

/** A motor's thrust over time, with its peak and burn time. */
export function CurvePreview({ m }: { m: Pick<Motor, 'curve' | 'name'> }) {
  const w = 260, h = 90, pad = 6, top = 18; // the space above the line is for the label
  const tMax = m.curve[m.curve.length - 1]![0] || 1;
  const fMax = Math.max(...m.curve.map((p) => p[1])) || 1;
  const pts = m.curve.map(([t, f]) => `${pad + (t / tMax) * (w - pad * 2)},${h - pad - (f / fMax) * (h - pad - top)}`).join(' ');
  return (
    <svg viewBox={`0 0 ${w} ${h}`} className="curve" role="img" aria-label={`Thrust curve for ${m.name}`}>
      <line x1={pad} y1={h - pad} x2={w - pad} y2={h - pad} className="axis" />
      <polyline points={pts} fill="none" />
      <text x={w - pad} y={12} textAnchor="end">{fMax.toFixed(0)} N peak · {tMax.toFixed(2)} s</text>
    </svg>
  );
}
