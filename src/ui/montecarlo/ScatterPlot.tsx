import { ellipsePoints, type MCResult, type MCSummary } from '../../engine/montecarlo';

const COLORS = { p50: '#1f7a4d', p90: '#d98a00', p99: '#c4281c' };

/** Landing positions on a plain north-up plot (works offline). */
export function ScatterPlot({ result, summary, units }: { result: MCResult; summary: MCSummary; units: 'metric' | 'imperial' }) {
  const ext = Math.max(summary.fieldRadius * 1.05, ...result.runs.map((r) => Math.hypot(r.east, r.north)), 20);
  const S = 100; // viewBox half-size
  const k = S / ext;
  const X = (e: number) => S + e * k, Y = (n: number) => S - n * k;
  const nice = [10, 25, 50, 100, 200, 250, 500, 1000, 2000, 5000].find((v) => v >= ext / 3) ?? 5000;
  const label = (m: number) => (units === 'metric' ? (m >= 1000 ? `${m / 1000} km` : `${m} m`) : `${Math.round(m * 3.28084)} ft`);
  const windTo = result.runs.length ? result.runs.reduce((s, r) => s + r.windToDeg, 0) / result.runs.length : 0;
  const wx = Math.sin((windTo * Math.PI) / 180), wy = Math.cos((windTo * Math.PI) / 180);
  return (
    <svg className="scatter" viewBox={`0 0 ${2 * S} ${2 * S}`} role="img" aria-label="Plot of predicted landing positions around the launch pad, north is up">
      <rect x={0} y={0} width={2 * S} height={2 * S} className="scatter-bg" />
      {[1, 2, 3].map((i) => <circle key={i} cx={S} cy={S} r={nice * i * k} className="scatter-ring" />)}
      <line x1={S} x2={S} y1={0} y2={2 * S} className="scatter-axis" /><line x1={0} x2={2 * S} y1={S} y2={S} className="scatter-axis" />
      {[1, 2, 3].map((i) => <text key={i} x={S + 1.5} y={S - nice * i * k - 1} className="scatter-tick">{label(nice * i)}</text>)}
      <circle cx={S} cy={S} r={summary.fieldRadius * k} className="scatter-field" />
      {(['p99', 'p90', 'p50'] as const).map((p) => (
        <polygon key={p} points={ellipsePoints(summary.ellipses[p]).map(([x, y]) => `${X(x).toFixed(2)},${Y(y).toFixed(2)}`).join(' ')} fill={COLORS[p]} fillOpacity={0.08} stroke={COLORS[p]} strokeWidth={0.9} />
      ))}
      {result.runs.map((r, i) => <circle key={i} cx={X(r.east)} cy={Y(r.north)} r={0.9} className="scatter-dot" />)}
      <circle cx={S} cy={S} r={2.6} className="scatter-pad" />
      <g transform={`translate(${S * 0.25} ${S * 1.75})`}>
        <line x1={0} y1={0} x2={wx * 16} y2={-wy * 16} stroke="#e8590c" strokeWidth={1.6} /><circle cx={wx * 16} cy={-wy * 16} r={2} fill="#e8590c" />
        <text x={0} y={9} className="scatter-tick">wind blows this way</text>
      </g>
      <text x={S} y={7} textAnchor="middle" className="scatter-tick">N</text>
    </svg>
  );
}
