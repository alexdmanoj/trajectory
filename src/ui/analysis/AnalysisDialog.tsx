import { useEffect, useMemo, useState } from 'react';
import { componentAnalysis, dragCurve } from '../../engine/componentAnalysis';
import { FLIGHT_VARS, flightCsv, tabulate, type FlightRow } from '../../engine/flightData';
import { makeFmt } from '../../engine/fmt';
import { timelineEvents } from '../../engine/playback';
import type { SimResult } from '../../engine/sim';
import { useAnalysis, type AnalysisTab } from '../../store/analysis';
import { useDesign } from '../../store/design';
import { useFlight, runTrackedFlight } from '../../store/flight';
import { useSettings } from '../../store/settings';
import { useToast } from '../../store/toast';
import { InfoTip } from '../fields';
import { PrintHead } from '../PrintHead';
import { ChartSkeleton } from '../Skeleton';
import { LineGraph, type GraphSeries } from './LineGraph';
import { Select } from '../Select';
import { useTerm } from '../terms';
import { useTumbles } from '../useTumbles';

const MACHS = [0.1, 0.3, 0.6, 0.9, 1.2, 2];
const INK = '#1f2937', ACCENT = '#d9480f', BLUE = '#3b82c4';

function Parts() {
  const term = useTerm();
  const rocket = useDesign((s) => s.rocket);
  const units = useSettings((s) => s.units);
  const { mach, set } = useAnalysis();
  const f = makeFmt(units);
  const a = useMemo(() => componentAnalysis(rocket, mach), [rocket, mach]);
  const share = (cd: number) => (a.total.cd > 0 ? `${((cd / a.total.cd) * 100).toFixed(0)}%` : '');
  return (
    <>
      <div className="an-bar">
        <span className="small muted">Speed to analyse at</span>
        <div className="seg" role="group" aria-label="Speed in Mach">
          {MACHS.map((m) => <button key={m} aria-pressed={mach === m} onClick={() => set({ mach: m })}>Mach {m}</button>)}
        </div>
        <InfoTip>Mach 1 is the speed of sound (about 340 m/s or 760 mph near the ground). Drag changes a lot near Mach 1, so look at the speed your rocket really reaches.</InfoTip>
      </div>
      <div className="table-scroll">
        <table className="compare-table an-table">
          <thead><tr><th>Part</th><th className="num">Weight</th><th className="num">{term('Balance point')}</th><th className="num">Lift slope</th><th className="num">{term('Air pressure point')}</th><th className="num">Drag</th></tr></thead>
          <tbody>
            {a.rows.map((r) => (
              <tr key={r.id}>
                <td>{r.name}</td>
                <td className="num">{f.mass(r.mass)}</td>
                <td className="num">{f.small(r.cg)}</td>
                <td className="num">{r.cnAlpha > 1e-6 ? r.cnAlpha.toFixed(2) : '–'}</td>
                <td className="num">{r.cnAlpha > 1e-6 ? f.small(r.cp) : '–'}</td>
                <td className="num">{r.cd > 1e-6 ? `${r.cd.toFixed(3)} · ${share(r.cd)}` : '–'}</td>
              </tr>
            ))}
            <tr className="total">
              <td>Whole rocket</td>
              <td className="num">{f.mass(a.total.mass)}</td>
              <td className="num">{f.small(a.total.cg)}</td>
              <td className="num">{a.total.cnAlpha.toFixed(2)}</td>
              <td className="num">{f.small(a.total.cp)}</td>
              <td className="num">{a.total.cd.toFixed(3)}</td>
            </tr>
          </tbody>
        </table>
      </div>
      <p className="small muted">
        Distances are from the tip of the nose. <strong>Lift slope</strong> is how hard each part pushes the rocket back straight when it tilts (the sum is the rocket’s). <strong>Drag</strong> is each part’s share of the total drag coefficient, {a.total.friction.toFixed(3)} from air friction and {a.total.pressure.toFixed(3)} from pressure (nose, base, fin edges, hardware). Stability is {a.total.margin.toFixed(2)} calibres at this speed.
      </p>
    </>
  );
}

function Drag() {
  const rocket = useDesign((s) => s.rocket);
  const flight = useFlight((s) => s.result);
  const curve = useMemo(() => dragCurve(rocket, 0, 0.02, 3, 150), [rocket]);
  const peak = curve.reduce((b, p) => (p.cd > b.cd ? p : b));
  const series: GraphSeries[] = [
    { label: 'Total drag', color: ACCENT, unit: '', digits: 3, points: curve.map((p) => ({ x: p.mach, y: p.cd })) },
    { label: 'Air friction', color: BLUE, unit: '', digits: 3, dashed: true, points: curve.map((p) => ({ x: p.mach, y: p.friction })) },
    { label: 'Pressure', color: INK, unit: '', digits: 3, dashed: true, points: curve.map((p) => ({ x: p.mach, y: p.pressure })) },
  ];
  const marks = flight && flight.ok && flight.maxMach > 0.02 ? [{ x: Math.min(flight.maxMach, 3), label: 'Fastest point' }] : [];
  return (
    <>
      <LineGraph series={series} xLabel="Mach number" marks={marks} xDigits={2} />
      <p className="small muted">
        The drag coefficient of this rocket at sea level, from still air up to Mach 3 (it is highest near {peak.mach.toFixed(2)}). {flight && flight.ok ? `This flight tops out at Mach ${flight.maxMach.toFixed(2)}. ` : ''}Lower is better: a lower line means a higher peak for the same motor. Friction depends on the surface finish; pressure drag on the nose shape, the fin edges and anything sticking out.
      </p>
    </>
  );
}

const IMPERIAL: Record<string, { f: number; unit: string }> = { m: { f: 3.28084, unit: 'ft' }, 'm/s': { f: 3.28084, unit: 'ft/s' } };

function Data() {
  const rocket = useDesign((s) => s.rocket);
  const units = useSettings((s) => s.units);
  const { first, second, set } = useAnalysis();
  const [res, setRes] = useState<SimResult | null>(null);
  const [error, setError] = useState('');
  const [table, setTable] = useState(false);
  const tumbles = useTumbles();
  useEffect(() => {
    let live = true; setRes(null); setError('');
    runTrackedFlight().then((r) => { if (live) setRes(r); }).catch((e: Error) => { if (live) setError(e.message); });
    return () => { live = false; };
  }, [rocket]);
  const rows = useMemo<FlightRow[]>(() => (res && res.ok ? tabulate(res, 0.1) : []), [res]);
  const conv = (id: string) => { const v = FLIGHT_VARS.find((x) => x.id === id)!; const c = units === 'imperial' ? IMPERIAL[v.unit] : undefined; return { v, k: c?.f ?? 1, unit: c?.unit ?? v.unit }; };
  const series: GraphSeries[] = useMemo(() => {
    const out: GraphSeries[] = [];
    [[first, ACCENT, false], [second, INK, true]].forEach(([id, color, right]) => {
      if (!id) return;
      const { v, k, unit } = conv(id as string); const i = FLIGHT_VARS.indexOf(v);
      out.push({ label: v.label, color: color as string, unit, digits: v.digits, right: right as boolean, points: rows.map((r) => ({ x: r.t, y: r.values[i]! * k })) });
    });
    return out;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [rows, first, second, units]);
  const marks = res && res.ok ? timelineEvents(res).filter((e) => e.label !== 'Ignition' && e.label !== 'Rail clear').map((e) => ({ x: e.t, label: e.label })) : [];

  if (error) return <p className="muted">Could not run the flight: {error}</p>;
  if (!res) return <ChartSkeleton />;
  if (!res.ok) return <p className="muted">{res.reason ?? 'Choose a motor first: there is no flight to look at.'}</p>;

  if (tumbles) return <p className="muted">No flight data: this rocket is unstable and would tumble, so there are no heights or speeds worth graphing or downloading. Make it stable first.</p>;

  const download = () => {
    const url = URL.createObjectURL(new Blob([flightCsv(rows)], { type: 'text/csv' }));
    const a = document.createElement('a'); a.href = url; a.download = `${rocket.name.replace(/[^a-z0-9]+/gi, '-').toLowerCase() || 'rocket'}-flight.csv`; a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
    useToast.getState().show('Saved. The file opens in Excel, Numbers or Google Sheets.');
  };
  const select = (value: string, on: (v: string) => void, none: boolean, label: string) => (
    <label className="an-pick"><span className="small muted">{label}</span>
      <Select value={value} onChange={(e) => on(e.target.value)}>
        {none && <option value="">Nothing</option>}
        {FLIGHT_VARS.map((v) => <option key={v.id} value={v.id}>{v.label}</option>)}
      </Select>
    </label>
  );
  const shown = [first, second].filter(Boolean).map((id) => FLIGHT_VARS.find((v) => v.id === id)!);
  const tableRows = rows.filter((_, i) => i % 5 === 0);
  return (
    <>
      <div className="an-bar">
        {select(first, (v) => set({ first: v }), false, 'Left scale')}
        {select(second, (v) => set({ second: v }), true, 'Right scale')}
        <span className="spacer" />
        <button className="btn small" onClick={() => setTable(!table)} aria-pressed={table}>{table ? 'Hide numbers' : 'Show numbers'}</button>
        <button className="btn small primary" onClick={download}>Download all as a spreadsheet</button>
      </div>
      <LineGraph series={series} xLabel="Time (s)" marks={marks} />
      <p className="small muted">Move the pointer over the graph to read exact values. The spreadsheet has every variable ({FLIGHT_VARS.length} columns) every tenth of a second, always in metric units.</p>
      {table && (
        <div className="table-scroll an-data">
          <table className="compare-table">
            <thead><tr><th className="num">Time (s)</th>{shown.map((v) => { const c = conv(v.id); return <th className="num" key={v.id}>{v.label}{c.unit ? ` (${c.unit})` : ''}</th>; })}</tr></thead>
            <tbody>{tableRows.map((r) => <tr key={r.t}><td className="num">{r.t.toFixed(1)}</td>{shown.map((v) => { const c = conv(v.id); return <td className="num" key={v.id}>{(r.values[FLIGHT_VARS.indexOf(v)]! * c.k).toFixed(v.digits)}</td>; })}</tr>)}</tbody>
          </table>
        </div>
      )}
    </>
  );
}

const TABS: [AnalysisTab, string][] = [['parts', 'Parts'], ['drag', 'Drag'], ['data', 'Flight data']];

export default function AnalysisDialog() {
  const { open, tab, set, closeDialog } = useAnalysis();
  const name = useDesign((s) => s.rocket.name);
  useEffect(() => { if (!open) return; const k = (e: KeyboardEvent) => e.key === 'Escape' && closeDialog(); window.addEventListener('keydown', k); return () => window.removeEventListener('keydown', k); }, [open, closeDialog]);
  if (!open) return null;
  return (
    <div className="modal-back" onClick={closeDialog}>
      <div className="modal checks-modal" role="dialog" aria-modal="true" aria-label="Analyze" onClick={(e) => e.stopPropagation()}>
        <header className="modal-head"><div><h2>Analyze</h2><div className="muted small">{name}</div></div><button className="btn" onClick={closeDialog}>Close</button></header>
        <div className="tabs" role="tablist">
          {TABS.map(([id, label]) => <button key={id} role="tab" aria-selected={tab === id} onClick={() => set({ tab: id })}>{label}</button>)}
        </div>
        <div className="modal-body"><PrintHead what="Analysis" />{tab === 'parts' ? <Parts /> : tab === 'drag' ? <Drag /> : <Data />}</div>
      </div>
    </div>
  );
}
