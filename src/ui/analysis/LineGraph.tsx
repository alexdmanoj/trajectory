import { useId, useState } from 'react';

export interface GraphSeries { label: string; color: string; unit: string; digits: number; points: { x: number; y: number }[]; dashed?: boolean; right?: boolean }
export interface GraphMark { x: number; label: string }

const W = 640, H = 240, L = 52, R = 52, T = 14, B = 30;

/** Round numbers for an axis: about `n` of them between lo and hi. */
function niceTicks(lo: number, hi: number, n = 5): number[] {
  if (!(hi > lo)) return [lo];
  const raw = (hi - lo) / n, p = Math.pow(10, Math.floor(Math.log10(raw))), f = raw / p;
  const step = (f < 1.5 ? 1 : f < 3 ? 2 : f < 7 ? 5 : 10) * p;
  const out: number[] = [];
  for (let v = Math.ceil(lo / step) * step; v <= hi + step * 1e-6; v += step) out.push(Math.abs(v) < step * 1e-9 ? 0 : v);
  return out;
}
const tickText = (v: number) => (Math.abs(v) >= 1000 ? v.toFixed(0) : Math.abs(v) >= 10 ? +v.toFixed(1) : +v.toFixed(2)).toString();

/** A plain line graph with up to two vertical scales (left and right), event markers and a hover readout. */
export function LineGraph({ series, xLabel, marks = [], xDigits = 1 }: { series: GraphSeries[]; xLabel: string; marks?: GraphMark[]; xDigits?: number }) {
  const id = useId();
  const [hover, setHover] = useState<number | null>(null);
  const all = series.flatMap((s) => s.points);
  if (all.length < 2) return <p className="muted small">Nothing to draw yet.</p>;
  const x0 = Math.min(...all.map((p) => p.x)), x1 = Math.max(...all.map((p) => p.x));
  const range = (right: boolean) => {
    const ys = series.filter((s) => !!s.right === right).flatMap((s) => s.points.map((p) => p.y));
    if (!ys.length) return null;
    let lo = Math.min(0, ...ys), hi = Math.max(...ys);
    if (hi - lo < 1e-9) hi = lo + 1;
    const ticks = niceTicks(lo, hi); lo = Math.min(lo, ticks[0]!); hi = Math.max(hi, ticks[ticks.length - 1]!);
    return { lo, hi, ticks };
  };
  const left = range(false), right = range(true);
  const px = (x: number) => L + ((x - x0) / (x1 - x0 || 1)) * (W - L - R);
  const py = (y: number, r: { lo: number; hi: number }) => H - B - ((y - r.lo) / (r.hi - r.lo || 1)) * (H - T - B);
  const rangeOf = (s: GraphSeries) => (s.right ? right : left)!;
  const xTicks = niceTicks(x0, x1, 6);
  const at = (x: number, s: GraphSeries) => {
    let lo = 0, hi = s.points.length - 1;
    while (hi - lo > 1) { const mid = (lo + hi) >> 1; if (s.points[mid]!.x <= x) lo = mid; else hi = mid; }
    return Math.abs(s.points[lo]!.x - x) <= Math.abs(s.points[hi]!.x - x) ? s.points[lo]! : s.points[hi]!;
  };
  const onMove = (e: React.PointerEvent<SVGSVGElement>) => {
    const b = e.currentTarget.getBoundingClientRect();
    const sx = ((e.clientX - b.left) / b.width) * W;
    setHover(Math.min(Math.max(x0 + ((sx - L) / (W - L - R)) * (x1 - x0), x0), x1));
  };
  const hx = hover === null ? null : hover;
  return (
    <figure className="graph">
      <div className="graph-legend">
        {series.map((s) => <span key={s.label}><i style={{ background: s.color }} className={s.dashed ? 'dashed' : undefined} />{s.label}{s.unit ? ` (${s.unit})` : ''}</span>)}
        {hx !== null && <span className="graph-read" aria-live="off"><b>{xLabel} {hx.toFixed(xDigits)}</b>{series.map((s) => <em key={s.label} style={{ color: s.color }}>{at(hx, s).y.toFixed(s.digits)}</em>)}</span>}
      </div>
      <svg viewBox={`0 0 ${W} ${H}`} role="img" aria-label={`Graph of ${series.map((s) => s.label).join(' and ')} against ${xLabel}`} onPointerMove={onMove} onPointerLeave={() => setHover(null)}>
        <defs><clipPath id={id}><rect x={L} y={T} width={W - L - R} height={H - T - B} /></clipPath></defs>
        {left?.ticks.map((t) => <g key={`l${t}`}><line className="gl" x1={L} x2={W - R} y1={py(t, left)} y2={py(t, left)} /><text className="gt" x={L - 6} y={py(t, left) + 3} textAnchor="end">{tickText(t)}</text></g>)}
        {right?.ticks.map((t) => <text key={`r${t}`} className="gt" x={W - R + 6} y={py(t, right) + 3}>{tickText(t)}</text>)}
        {xTicks.map((t) => <g key={`x${t}`}><line className="gl v" x1={px(t)} x2={px(t)} y1={T} y2={H - B} /><text className="gt" x={px(t)} y={H - B + 14} textAnchor="middle">{tickText(t)}</text></g>)}
        <text className="gt" x={(L + W - R) / 2} y={H - 4} textAnchor="middle">{xLabel}</text>
        {marks.map((m) => <g key={m.label}><line className="gm" x1={px(m.x)} x2={px(m.x)} y1={T} y2={H - B} /><text className="gt mk" x={px(m.x) + 3} y={T + 9}>{m.label}</text></g>)}
        <g clipPath={`url(#${id})`}>
          {series.map((s) => <polyline key={s.label} className={`gline${s.dashed ? ' dashed' : ''}`} stroke={s.color} points={s.points.map((p) => `${px(p.x).toFixed(1)},${py(p.y, rangeOf(s)).toFixed(1)}`).join(' ')} />)}
        </g>
        {hx !== null && <g><line className="gm hov" x1={px(hx)} x2={px(hx)} y1={T} y2={H - B} />{series.map((s) => <circle key={s.label} cx={px(hx)} cy={py(at(hx, s).y, rangeOf(s))} r={3.5} fill={s.color} />)}</g>}
      </svg>
    </figure>
  );
}
