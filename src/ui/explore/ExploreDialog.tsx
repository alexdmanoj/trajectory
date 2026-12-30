import { useEffect, useMemo, useRef, useState } from 'react';
import { willTumble } from '../../engine/analysis';
import { simulateFlight } from '../../engine/flight';
import { applyMotor, motorLabel } from '../../engine/motors';
import {
  availableParams, bestPoint, defaultRange, evaluateMotor, evaluatePoint, isAcceptable, isUsable, mountOf, motorsThatFit, rankForApogee,
  type MotorRow, type SweepGoal, type SweepParam, type SweepPoint,
} from '../../engine/sweep';
import { formatWithUnit, unitSymbol } from '../../engine/units';
import { useDesign } from '../../store/design';
import { useExplore } from '../../store/explore';
import { useFlight } from '../../store/flight';
import { flightOptions } from '../../store/launch';
import { useSettings } from '../../store/settings';
import { NumberField, PlainNumber, SelectField } from '../fields';
import { ChartSkeleton, Skel } from '../Skeleton';
import { useTerm } from '../terms';
import { Optimize } from './Optimize';

const W = 620, H = 240, PL = 46, PR = 14, PT = 12, PB = 30;

function SweepChart({ points, param, current, best, selected, onSelect }: {
  points: SweepPoint[]; param: SweepParam; current: number; best: number; selected: number; onSelect: (i: number) => void;
}) {
  const units = useSettings((s) => s.units);
  const th = useSettings((s) => s.thresholds);
  // a tumbling rocket has no height to plot
  const hasHeight = (p: SweepPoint) => p.ok && !willTumble(p.margin, th);
  const xs = points.map((p) => p.value);
  const x0 = Math.min(...xs), x1 = Math.max(...xs);
  const ys = points.filter(hasHeight).map((p) => p.apogee);
  const y1 = Math.max(10, ...ys) * 1.08, y0 = Math.min(...ys, y1) * 0.9;
  const X = (v: number) => PL + ((v - x0) / (x1 - x0 || 1)) * (W - PL - PR);
  const Y = (v: number) => H - PB - ((v - y0) / (y1 - y0 || 1)) * (H - PT - PB);
  const dh = (m: number) => (units === 'metric' ? `${m.toFixed(0)} m` : `${(m * 3.28084).toFixed(0)} ft`);
  const line = points.filter(hasHeight).map((p, i) => `${i ? 'L' : 'M'}${X(p.value).toFixed(1)},${Y(p.apogee).toFixed(1)}`).join(' ');
  const bands: Array<[number, number]> = [];
  points.forEach((p, i) => {
    if (!isAcceptable(p)) return;
    const a = i === 0 ? p.value : (points[i - 1]!.value + p.value) / 2, b = i === points.length - 1 ? p.value : (points[i + 1]!.value + p.value) / 2;
    const last = bands[bands.length - 1];
    if (last && Math.abs(last[1] - a) < 1e-9) last[1] = b; else bands.push([a, b]);
  });
  const ref = useRef<SVGSVGElement>(null);
  const pick = (e: React.PointerEvent) => {
    const r = ref.current!.getBoundingClientRect();
    const v = x0 + (((e.clientX - r.left) / r.width) * W - PL) / (W - PL - PR) * (x1 - x0);
    let bi = 0; points.forEach((p, i) => { if (Math.abs(p.value - v) < Math.abs(points[bi]!.value - v)) bi = i; });
    onSelect(bi);
  };
  const sel = points[selected];
  const ticks = 5;
  return (
    <svg ref={ref} viewBox={`0 0 ${W} ${H}`} className="sweep-chart" role="img" aria-label={`Height against ${param.label}`} onPointerDown={pick} onPointerMove={(e) => e.buttons === 1 && pick(e)}>
      {bands.map(([a, b], i) => <rect key={i} x={X(a)} y={PT} width={Math.max(1, X(b) - X(a))} height={H - PT - PB} className="sweep-band" />)}
      {Array.from({ length: 4 }, (_, i) => y0 + ((y1 - y0) * i) / 3).map((v) => <g key={v}><line x1={PL} x2={W - PR} y1={Y(v)} y2={Y(v)} className="sweep-grid" /><text x={PL - 6} y={Y(v) + 3} textAnchor="end" className="sweep-tick">{dh(v)}</text></g>)}
      {Array.from({ length: ticks }, (_, i) => x0 + ((x1 - x0) * i) / (ticks - 1)).map((v) => <text key={v} x={X(v)} y={H - 10} textAnchor="middle" className="sweep-tick">{formatWithUnit(v, param.kind ?? 'length', units)}</text>)}
      <line x1={X(current)} x2={X(current)} y1={PT} y2={H - PB} className="sweep-current" /><text x={X(current)} y={PT + 9} textAnchor="middle" className="sweep-label">now</text>
      <path d={line} className="sweep-line" fill="none" />
      {points.map((p, i) => hasHeight(p) && <circle key={i} cx={X(p.value)} cy={Y(p.apogee)} r={i === selected ? 5 : 2.5} className={i === selected ? 'sweep-dot sel' : 'sweep-dot'} />)}
      {best >= 0 && <path d={`M${X(points[best]!.value)},${Y(points[best]!.apogee) - 12} l4,-8 l-8,0 z`} className="sweep-best" />}
      {sel && hasHeight(sel) && <line x1={X(sel.value)} x2={X(sel.value)} y1={PT} y2={H - PB} className="sweep-sel" />}
    </svg>
  );
}

/** Height in metres or feet, whichever the user chose. */
function TargetField({ value, onChange, label }: { value: number; onChange: (m: number) => void; label: string }) {
  const units = useSettings((s) => s.units);
  const f = units === 'metric' ? 1 : 3.28084;
  return <PlainNumber label={`${label} (${units === 'metric' ? 'm' : 'ft'})`} tip="The height you would like to reach. Heights come from a full simulated flight of your rocket, using your wind setting." value={Math.round(value * f)} min={10} step={units === 'metric' ? 10 : 50} integer onChange={(v) => onChange(v / f)} />;
}

function Sweep() {
  const rocket = useDesign((s) => s.rocket);
  const update = useDesign((s) => s.update);
  const units = useSettings((s) => s.units);
  const flight = useFlight((s) => s.result);
  const th = useSettings((s) => s.thresholds);
  const params = useMemo(() => availableParams(rocket), [rocket]);
  const [pid, setPid] = useState(params[0]?.id ?? '');
  const param = params.find((p) => p.id === pid) ?? params[0];
  const current = param?.get(rocket) ?? 0;
  const [range, setRange] = useState<{ min: number; max: number } | null>(null);
  const [goalKind, setGoalKind] = useState<'max-apogee' | 'target-apogee' | 'soft-landing'>('max-apogee');
  const [target, setTarget] = useState(() => Math.round((flight?.apogee ?? 300) / 10) * 10 || 300);
  const [points, setPoints] = useState<SweepPoint[] | null>(null);
  const [selected, setSelected] = useState(0);
  const rangeNow = useMemo(() => (range && param && range.min < range.max ? range : param ? defaultRange(current, rocket, param) : { min: 0, max: 1 }), [range, param, current, rocket]);

  // A new parameter starts from its own default range.
  useEffect(() => { setRange(null); setPoints(null); }, [pid]);

  useEffect(() => {
    if (!param) return;
    setPoints(null);
    const id = setTimeout(() => {
      const opt = flightOptions();
      const out: SweepPoint[] = [];
      const n = 17;
      for (let i = 0; i < n; i++) out.push(evaluatePoint(rocket, param, rangeNow.min + ((rangeNow.max - rangeNow.min) * i) / (n - 1), opt));
      setPoints(out);
      let k = 0; out.forEach((p, i) => { if (Math.abs(p.value - current) < Math.abs(out[k]!.value - current)) k = i; });
      setSelected(k);
    }, 40);
    return () => clearTimeout(id);
  }, [rocket, param, rangeNow.min, rangeNow.max, current]);

  if (!param) return <p className="muted">This design has no parts to vary yet.</p>;
  const goal: SweepGoal = goalKind === 'max-apogee' ? { kind: 'max-apogee' } : goalKind === 'target-apogee' ? { kind: 'target-apogee', metres: target } : { kind: 'soft-landing', metresPerSecond: 5 };
  const best = points ? bestPoint(points, goal) : -1;
  const sel = points?.[selected];
  const selTumbles = !!sel && willTumble(sel.margin, th);
  const apply = (v: number) => update((d) => param.set(d, v), `sweep-${param.id}`);
  const h = (m: number) => formatWithUnit(m, param.kind ?? 'length', units);
  const sp = (v: number) => formatWithUnit(v, 'velocity', units);
  const isChute = param.id === 'chute-diameter';

  return (
    <div className="explore-grid">
      <aside className="explore-side">
        <SelectField label="Change" tip="Pick one thing to vary. Everything else stays as it is now. Each point on the chart is a full simulated flight." value={param.id} options={params.map((p) => ({ value: p.id, label: p.label }))} onChange={setPid} />
        <p className="muted small">{param.tip}</p>
        <NumberField label="From" tip="The smallest value to try." kind={param.kind ?? 'length'} value={rangeNow.min} min={param.kind === 'mass' ? 0 : 0.001} onChange={(v) => setRange({ min: v, max: rangeNow.max })} />
        <NumberField label="To" tip="The largest value to try." kind={param.kind ?? 'length'} value={rangeNow.max} min={param.kind === 'mass' ? 0.001 : 0.002} onChange={(v) => setRange({ min: rangeNow.min, max: v })} />
        <SelectField label="Goal" tip="What “best” means. The best value is always chosen from the stable, flutter-safe part of the range (the green band)." value={goalKind} options={[{ value: 'max-apogee', label: 'Fly as high as possible' }, { value: 'target-apogee', label: 'Reach a target height' }, ...(isChute ? [{ value: 'soft-landing', label: 'Land at about 5 m/s' }] : [])]} onChange={(v) => setGoalKind(v as typeof goalKind)} />
        {goalKind === 'target-apogee' && <TargetField value={target} onChange={setTarget} label="Target height" />}
        <p className="muted small">Uses your current wind and launch settings{flight?.ok ? '' : '; choose a motor first'}.</p>
      </aside>
      <section className="explore-main" aria-live="polite">
        {!points ? <><ChartSkeleton /><Skel w="60%" h={14} style={{ marginTop: 12 }} /></> : (
          <>
            {points.every((p) => willTumble(p.margin, th)) ? (
              <p className="muted">Every value in this range leaves the rocket unstable, so there are no heights to plot. Widen the range, or change something else, such as the fins.</p>
            ) : (
              <>
                <SweepChart points={points} param={param} current={current} best={best} selected={selected} onSelect={setSelected} />
                <p className="muted small legend"><span className="sw sw-band" /> stable and safe (1 to 2.5 calibers, no flutter risk) <span className="sw sw-line" /> predicted height <span className="sw sw-now" /> your current value</p>
              </>
            )}
            {sel && (
              <dl className="readout sweep-readout">
                <div><dt>{param.label}</dt><dd>{h(sel.value)}</dd></div>
                <div><dt>Height</dt><dd>{!sel.ok ? 'cannot fly' : selTumbles ? 'would tumble' : altText(sel.apogee, units)}</dd></div>
                <div><dt>Stability</dt><dd className={sel.margin < 1 ? 'bad' : sel.margin > 2.5 ? 'mid' : 'good'}>{sel.margin.toFixed(2)} cal</dd></div>
                <div><dt>Top speed</dt><dd>{sel.ok ? sp(sel.maxVelocity) : '–'}</dd></div>
                <div><dt>Comes down at</dt><dd>{sel.ok ? sp(sel.descentSpeed) : '–'}</dd></div>
                <div><dt>Fin flutter margin</dt><dd className={sel.flutterMargin !== null && sel.flutterMargin < 1.5 ? 'bad' : undefined}>{sel.flutterMargin === null ? '–' : `${sel.flutterMargin.toFixed(1)}×`}</dd></div>
              </dl>
            )}
            <div className="mc-actions">
              {best >= 0
                ? <button className="btn primary" onClick={() => apply(points[best]!.value)}>Use the best: {h(points[best]!.value)} → {altText(points[best]!.apogee, units)}</button>
                : <span className="issue-inline warn">No value in this range is both stable and flutter-safe. Try a different range.</span>}
              {sel && <button className="btn" onClick={() => apply(sel.value)}>Use {h(sel.value)}</button>}
            </div>
            {!points.every((p) => willTumble(p.margin, th)) && <p className="muted small">Click or drag on the chart to inspect a value. The unit is {unitSymbol(param.kind ?? 'length', units)}. The sweep changes this one number only: mass and balance still update as the part grows.</p>}
          </>
        )}
      </section>
    </div>
  );
}

// ---------- motors ----------
const altText = (m: number, units: 'metric' | 'imperial') => (units === 'metric' ? `${m.toFixed(0)} m` : `${(m * 3.28084).toFixed(0)} ft`);
const COLORS = ['#2563eb', '#dc2626', '#16a34a', '#d97706', '#7c3aed'];

function OverlayChart({ rows, rocket }: { rows: MotorRow[]; rocket: ReturnType<typeof useDesign.getState>['rocket'] }) {
  const units = useSettings((s) => s.units);
  const curves = useMemo(() => rows.map((row) => {
    const probe = structuredClone(rocket); const m = mountOf(probe); if (m) applyMotor(m, row.motor);
    const f = simulateFlight(probe, { ...flightOptions(), apogeeOnly: true });
    return { row, t: f.t, alt: f.alt };
  }), [rows, rocket]);
  const tMax = Math.max(1, ...curves.map((c) => c.t[c.t.length - 1] ?? 0));
  const aMax = Math.max(10, ...curves.flatMap((c) => c.alt)) * 1.05;
  const X = (t: number) => PL + (t / tMax) * (W - PL - PR), Y = (a: number) => H - PB - (a / aMax) * (H - PT - PB);
  const dh = (m: number) => (units === 'metric' ? `${m.toFixed(0)} m` : `${(m * 3.28084).toFixed(0)} ft`);
  return (
    <svg viewBox={`0 0 ${W} ${H}`} className="sweep-chart" role="img" aria-label="Height against time for the chosen motors">
      {[0, 1, 2, 3].map((i) => { const v = (aMax * i) / 3; return <g key={i}><line x1={PL} x2={W - PR} y1={Y(v)} y2={Y(v)} className="sweep-grid" /><text x={PL - 6} y={Y(v) + 3} textAnchor="end" className="sweep-tick">{dh(v)}</text></g>; })}
      {[0, 1, 2, 3, 4].map((i) => <text key={i} x={X((tMax * i) / 4)} y={H - 10} textAnchor="middle" className="sweep-tick">{((tMax * i) / 4).toFixed(0)} s</text>)}
      {curves.map((c, i) => <path key={c.row.motor.id} d={c.t.map((t, k) => `${k ? 'L' : 'M'}${X(t).toFixed(1)},${Y(c.alt[k]!).toFixed(1)}`).join(' ')} fill="none" stroke={COLORS[i % COLORS.length]} strokeWidth={2} />)}
    </svg>
  );
}

function Motors() {
  const term = useTerm();
  const rocket = useDesign((s) => s.rocket);
  const update = useDesign((s) => s.update);
  const units = useSettings((s) => s.units);
  const flight = useFlight((s) => s.result);
  const [target, setTarget] = useState(() => Math.round((flight?.apogee ?? 300) / 10) * 10 || 300);
  const [includeOld, setIncludeOld] = useState(false);
  const [rows, setRows] = useState<MotorRow[] | null>(null);
  const [progress, setProgress] = useState(0);
  const [picked, setPicked] = useState<string[]>([]);
  const mount = mountOf(rocket);
  const rocketKey = useMemo(() => JSON.stringify(rocket.stages), [rocket]);

  useEffect(() => {
    let cancelled = false;
    setRows(null); setProgress(0);
    const list = motorsThatFit(rocket, includeOld);
    const out: MotorRow[] = [];
    const opt = flightOptions();
    const step = () => {
      if (cancelled) return;
      const end = Math.min(list.length, out.length + 25);
      for (let i = out.length; i < end; i++) out.push(evaluateMotor(rocket, list[i]!, opt));
      setProgress(list.length ? out.length / list.length : 1);
      if (out.length < list.length) setTimeout(step, 0); else setRows(out);
    };
    setTimeout(step, 30);
    return () => { cancelled = true; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [rocketKey, includeOld]);

  const ranked = useMemo(() => (rows ? rankForApogee(rows, target) : null), [rows, target]);
  const shown = ranked?.filter(isUsable).slice(0, 14) ?? [];
  const sp = (v: number) => formatWithUnit(v, 'velocity', units);
  const pickedRows = useMemo(() => picked.map((id) => rows?.find((r) => r.motor.id === id)).filter((r): r is MotorRow => !!r), [picked, rows]);
  const toggle = (id: string) => setPicked((p) => (p.includes(id) ? p.filter((x) => x !== id) : p.length >= 5 ? p : [...p, id]));
  const use = (row: MotorRow) => update((d) => { const m = mountOf(d); if (m) { applyMotor(m, row.motor); if (row.delayFit) m.delay = row.delayFit; } }, 'motor-compare');
  const now = mount?.motorId;

  return (
    <div className="explore-grid">
      <aside className="explore-side">
        <TargetField value={target} onChange={setTarget} label="How high do you want to go?" />
        <label className="check small"><input type="checkbox" checked={includeOld} onChange={(e) => setIncludeOld(e.target.checked)} /> Include motors no longer made</label>
        <p className="muted small">Only motors that fit your body tube are tried. “Good” means stable (1 to 2.5 calibers), leaving the rail above 12 m/s ({sp(12)}) and at least 4:1 thrust to weight.</p>
        <p className="muted small">The best delay is the time from burnout to the highest point. Pick the offered delay closest to it: too short opens the parachute at speed; too long lets the rocket fall.</p>
      </aside>
      <section className="explore-main" aria-live="polite">
        {!ranked ? (
          <div><div className="chk-progress" role="progressbar" aria-valuenow={Math.round(progress * 100)} aria-valuemax={100}><i style={{ width: `${progress * 100}%` }} /><span>Trying motors… {Math.round(progress * 100)}%</span></div><ChartSkeleton /></div>
        ) : (
          <>
            {pickedRows.length > 0 && <><OverlayChart rows={pickedRows} rocket={rocket} /><p className="muted small legend">{pickedRows.map((r, i) => <span key={r.motor.id}><span className="sw" style={{ background: COLORS[i % COLORS.length] }} /> {motorLabel(r.motor)} </span>)}</p></>}
            {shown.length === 0 ? <p className="muted">{rows && rows.length > 0 && rows.every((r) => r.ok && r.margin > 2.5) ? `Every motor that fits leaves this rocket more stable than 2.5 calibers (${rows[0]!.margin.toFixed(1)}), which is too stable. Make the fins smaller or take out some nose weight, and the list will fill up.` : rows && rows.length > 0 && rows.every((r) => !r.ok) ? 'None of the motors that fit is strong enough to lift this rocket. Make it lighter or use a wider tube.' : 'No motor that fits this rocket is both stable and strong enough. Check the stability number and the weight, or try a different tube.'}</p> : (
              <table className="compare-table motor-table">
                <thead><tr><th /><th>Motor</th><th>{term('Height')}</th><th>{term('Top speed')}</th><th>Stability</th><th>{term('Best delay')}</th><th /></tr></thead>
                <tbody>
                  {shown.map((r) => (
                    <tr key={r.motor.id} className={r.motor.id === now ? 'here' : undefined}>
                      <td><input type="checkbox" aria-label={`Compare ${motorLabel(r.motor)}`} checked={picked.includes(r.motor.id)} onChange={() => toggle(r.motor.id)} /></td>
                      <td>{motorLabel(r.motor)}<small className="muted"> {r.motor.impNs.toFixed(0)} N·s</small></td>
                      <td className="num"><strong>{altText(r.apogee, units)}</strong><small className="muted"> {r.apogee >= target ? '+' : '−'}{altText(Math.abs(r.apogee - target), units)}</small></td>
                      <td className="num">{sp(r.maxVelocity)}</td>
                      <td className="num">{r.margin.toFixed(2)}</td>
                      <td className="num">{r.coastTime.toFixed(1)} s{r.delayFit ? <small className={Math.abs(r.delayFit - r.coastTime) > 1.5 ? 'delay-off' : 'muted'} title={Math.abs(r.delayFit - r.coastTime) > 1.5 ? 'The closest delay this motor comes with is a poor match: the parachute would open ' + (r.delayFit < r.coastTime ? 'early, while still climbing fast' : 'late, after the rocket starts to fall') : undefined}> use {r.delayFit}{Math.abs(r.delayFit - r.coastTime) > 1.5 ? ' ⚠' : ''}</small> : null}</td>
                      <td>{r.motor.id === now ? <span className="muted small">In use</span> : <button className="btn small" onClick={() => use(r)}>Use</button>}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
            <p className="muted small">Tick up to five motors to draw their flights together. Heights are predictions that have only been checked against OpenRocket, not real flights (see About in Settings). Motors above 160 N·s need a high-power certification.</p>
          </>
        )}
      </section>
    </div>
  );
}

export default function ExploreDialog() {
  const { open, tab, setTab, closeDialog } = useExplore();
  const name = useDesign((s) => s.rocket.name);
  useEffect(() => { if (!open) return; const k = (e: KeyboardEvent) => e.key === 'Escape' && closeDialog(); window.addEventListener('keydown', k); return () => window.removeEventListener('keydown', k); }, [open, closeDialog]);
  if (!open) return null;
  return (
    <div className="modal-back" onClick={closeDialog}>
      <div className="modal explore-modal" role="dialog" aria-modal="true" aria-label="Tune and compare" onClick={(e) => e.stopPropagation()}>
        <header className="modal-head"><div><h2>Tune and compare</h2><div className="muted small">{name}: try changes and motors without touching your design until you press “Use”.</div></div><button className="btn" onClick={closeDialog}>Close</button></header>
        <div className="tabs" role="tablist">
          {([['sweep', 'Try a change'], ['optimize', 'Optimize the design'], ['motors', 'Find a motor']] as const).map(([id, label]) => <button key={id} role="tab" aria-selected={tab === id} onClick={() => setTab(id)}>{label}</button>)}
        </div>
        <div className="modal-body">{tab === 'sweep' ? <Sweep /> : tab === 'optimize' ? <Optimize /> : <Motors />}</div>
      </div>
    </div>
  );
}
