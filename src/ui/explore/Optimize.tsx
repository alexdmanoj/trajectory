import { isGlider } from '../../engine/glider';
import { useEffect, useMemo, useRef, useState } from 'react';
import { limitsFrom, goalValue, optVars, type DesignResult, type OptGoal, type OptVar } from '../../engine/designOptimizer';
import { customMotors } from '../../engine/motors';
import type { Rocket } from '../../engine/model';
import { formatWithUnit, type UnitSystem } from '../../engine/units';
import { useDesign } from '../../store/design';
import { useFlight } from '../../store/flight';
import { flightOptions } from '../../store/launch';
import { useSettings } from '../../store/settings';
import { useToast } from '../../store/toast';
import { PlainNumber, SelectField } from '../fields';
import { silhouetteShapes } from '../Silhouette';

const GOALS: Array<{ value: OptGoal['kind']; label: string }> = [
  { value: 'height', label: 'Highest' }, { value: 'target', label: 'Set height' }, { value: 'speed', label: 'Fastest' },
  { value: 'light', label: 'Lightest' }, { value: 'near', label: 'Lands closest' },
];
const EFFORT = { quick: 350, normal: 900, thorough: 2500 } as const;
const GROUPS: OptVar['group'][] = ['Fins', 'Nose', 'Body', 'Recovery'];
const alt = (m: number, u: UnitSystem) => (u === 'metric' ? `${m.toFixed(0)} m` : `${(m * 3.28084).toFixed(0)} ft`);
const show = (v: OptVar, x: number, u: UnitSystem) => (v.options ? v.options[Math.round(x)] ?? '–' : formatWithUnit(x, v.kind!, u));

/** The old outline (dashed) under the new one, both to the same scale. */
function Overlay({ before, after }: { before: Rocket; after: Rocket }) {
  const a = useMemo(() => silhouetteShapes(before), [before]), b = useMemo(() => silhouetteShapes(after), [after]);
  const boxes = [a.vb, b.vb].map((s) => s.split(' ').map(Number) as [number, number, number, number]);
  const x0 = Math.min(...boxes.map((q) => q[0])), y0 = Math.min(...boxes.map((q) => q[1])), x1 = Math.max(...boxes.map((q) => q[0] + q[2])), y1 = Math.max(...boxes.map((q) => q[1] + q[3]));
  return (
    <svg viewBox={`${x0} ${y0} ${x1 - x0} ${y1 - y0}`} className="opt-overlay" role="img" aria-label="The new shape drawn over the old one">
      {b.shapes.map((s, i) => <path key={`b${i}`} d={s.d} className="opt-new" />)}
      {a.shapes.map((s, i) => <path key={`a${i}`} d={s.d} className="opt-old" />)}
    </svg>
  );
}

/** The best so far, drawn as the search goes. */
function Climb({ points }: { points: number[] }) {
  if (points.length < 2) return <svg viewBox="0 0 100 30" className="opt-climb" aria-hidden="true" />;
  const lo = Math.min(...points), hi = Math.max(...points), y = (v: number) => 27 - ((v - lo) / (hi - lo || 1)) * 24;
  return <svg viewBox="0 0 100 30" preserveAspectRatio="none" className="opt-climb" aria-hidden="true"><path d={points.map((v, i) => `${i ? 'L' : 'M'}${((i / (points.length - 1)) * 100).toFixed(2)},${y(v).toFixed(2)}`).join('')} vectorEffect="non-scaling-stroke" /></svg>;
}

export function Optimize() {
  const rocket = useDesign((s) => s.rocket), units = useSettings((s) => s.units), th = useSettings((s) => s.thresholds), flight = useFlight((s) => s.result);
  const key = useMemo(() => JSON.stringify(rocket.stages), [rocket]);
  const vars = useMemo(() => optVars(rocket), [rocket]);
  const [picked, setPicked] = useState<Set<string>>(() => new Set(vars.filter((v) => v.usual).map((v) => v.id)));
  const [kind, setKind] = useState<OptGoal['kind']>('height');
  const [target, setTarget] = useState(() => Math.round((flight?.apogee ?? 300) / 10) * 10 || 300);
  const [effort, setEffort] = useState<keyof typeof EFFORT>('normal');
  const [run, setRun] = useState<{ flights: number; budget: number; trail: number[]; ok: boolean } | null>(null);
  const [res, setRes] = useState<{ r: DesignResult; from: Rocket; goal: OptGoal; vars: OptVar[]; key: string } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const worker = useRef<Worker | null>(null);
  const goal: OptGoal = kind === 'target' ? { kind, metres: target } : { kind };
  const limits = limitsFrom(th), sp = (v: number) => formatWithUnit(v, 'velocity', units);
  const stop = () => { worker.current?.terminate(); worker.current = null; setRun(null); };
  useEffect(() => stop, []);
  // a result belongs to the design it was found for
  useEffect(() => { stop(); setError(null); setRes((q) => (q && q.key !== key ? null : q)); }, [key]);

  const chosen = vars.filter((v) => picked.has(v.id));
  const start = () => {
    stop(); setRes(null); setError(null);
    const w = new Worker(new URL('../../workers/design.worker.ts', import.meta.url), { type: 'module' }), budget = EFFORT[effort], trail: number[] = [];
    worker.current = w; setRun({ flights: 0, budget, trail: [], ok: false });
    w.onmessage = (e: MessageEvent<{ type: string; flights: number; budget: number; best: number; ok: boolean; result?: DesignResult; message?: string }>) => {
      const m = e.data;
      if (m.type === 'progress') { if (m.ok) trail.push(m.best); setRun({ flights: m.flights, budget: m.budget, trail: [...trail], ok: m.ok }); return; }
      stop();
      if (m.type === 'done' && m.result) setRes({ r: m.result, from: rocket, goal, vars: chosen, key }); else setError(m.message ?? 'The search stopped with an error.');
    };
    w.onerror = (e) => { stop(); setError(e.message || 'The search could not start.'); };
    w.postMessage({ job: { rocket, vars: chosen.map((v) => v.id), goal, limits, flight: flightOptions(), budget }, motors: customMotors() });
  };
  const use = () => {
    if (!res) return;
    useDesign.getState().update((d) => { d.stages = structuredClone(res.r.rocket.stages); }, 'optimize');
    useToast.getState().show('Your design now has the new sizes. Undo (Ctrl+Z) brings the old ones back.', 'ok', 6000);
  };
  const toggle = (id: string) => setPicked((p) => { const n = new Set(p); if (n.has(id)) n.delete(id); else n.add(id); return n; });

  const num = (n: DesignResult['before'], g: OptGoal) => (g.kind === 'speed' ? sp(goalValue(n, g)) : g.kind === 'light' ? formatWithUnit(goalValue(n, g), 'mass', units) : alt(goalValue(n, g), units));
  const rows = res && ([
    ['Height', alt(res.r.before.apogee, units), alt(res.r.after.apogee, units)],
    ['Top speed', sp(res.r.before.maxVelocity), sp(res.r.after.maxVelocity)],
    ['Weight with motor', formatWithUnit(res.r.before.mass, 'mass', units), formatWithUnit(res.r.after.mass, 'mass', units)],
    ['Stability', `${res.r.before.margin.toFixed(2)} cal`, `${res.r.after.margin.toFixed(2)} cal`],
    ['Fin flutter margin', res.r.before.flutter === null ? '–' : `${res.r.before.flutter.toFixed(1)}×`, res.r.after.flutter === null ? '–' : `${res.r.after.flutter.toFixed(1)}×`],
    ['Speed off the rail', sp(res.r.before.rail), sp(res.r.after.rail)],
    ['Comes down at', res.r.before.descent === null ? '–' : sp(res.r.before.descent), res.r.after.descent === null ? '–' : sp(res.r.after.descent)],
    ['Lands from the pad', res.r.before.drift === null ? '–' : alt(res.r.before.drift, units), res.r.after.drift === null ? '–' : alt(res.r.after.drift, units)],
    ['Burnout to the top', `${res.r.before.coast.toFixed(1)} s`, `${res.r.after.coast.toFixed(1)} s`],
  ] as Array<[string, string, string]>);

  if (isGlider(rocket)) return <p className="muted">The search is for rockets that come down on a parachute or streamer. On a glider every change to the wing or tail has to be trimmed again, so change it by hand and press “Trim the glider”.</p>;

  return (
    <div className="explore-grid">
      <aside className="explore-side">
        <SelectField label="Goal" tip="What the search goes for: the highest flight, a height you set, the top speed, the least weight, or the landing closest to the pad. It always stays inside the limits below." value={kind} options={GOALS} onChange={(v) => setKind(v as OptGoal['kind'])} />
        {kind === 'target' && <PlainNumber label={`Target height (${units === 'metric' ? 'm' : 'ft'})`} tip="The height you would like to reach." value={Math.round(target * (units === 'metric' ? 1 : 3.28084))} min={10} step={units === 'metric' ? 10 : 50} integer onChange={(v) => setTarget(v / (units === 'metric' ? 1 : 3.28084))} />}
        <SelectField label="Search" tip={`How many flights to simulate: up to ${EFFORT.quick}, ${EFFORT.normal} or ${EFFORT.thorough}. More flights find a slightly better answer when many things may change.`} value={effort} options={[{ value: 'quick', label: 'Quick' }, { value: 'normal', label: 'Normal' }, { value: 'thorough', label: 'Thorough' }]} onChange={(v) => setEffort(v as keyof typeof EFFORT)} />
        <fieldset className="opt-vars" disabled={!!run}>
          <legend>What may change</legend>
          {GROUPS.map((g) => { const list = vars.filter((v) => v.group === g); return list.length ? <div key={g}><h4>{g}</h4>{list.map((v) => <label key={v.id} className="check small" title={v.tip}><input type="checkbox" checked={picked.has(v.id)} onChange={() => toggle(v.id)} /> <span>{v.label}</span><span className="muted opt-now">{show(v, v.get(rocket), units)}</span></label>)}</div> : null; })}
        </fieldset>
        <p className="muted small">Limits: stability {limits.minMargin} to {limits.maxMargin} calibers, fin flutter margin {limits.minFlutter}×, {sp(limits.minRail)} off the rail, {sp(limits.maxDescent)} at landing. You can change them in Settings.</p>
      </aside>
      <section className="explore-main" aria-live="polite">
        <div className="mc-actions opt-go">
          {run ? <button className="btn" onClick={stop}>Stop</button> : <button className={res?.r.better ? 'btn' : 'btn primary'} disabled={!chosen.length || !flight?.ok} onClick={start}>{res ? 'Search again' : 'Find the best design'}</button>}
          {!run && <span className="muted small">{!flight?.ok ? 'Choose a motor first: every try is a simulated flight.' : !chosen.length ? 'Tick at least one thing that may change.' : `${chosen.length} thing${chosen.length > 1 ? 's' : ''} may change. Your design stays as it is until you press “Use this design”.`}</span>}
        </div>
        {error && <p className="issue-inline warn">{error}</p>}
        {run && (
          <div className="opt-run">
            <div className="chk-progress" role="progressbar" aria-valuenow={run.flights} aria-valuemax={run.budget}><i style={{ width: `${Math.min((run.flights / run.budget) * 100, 100)}%` }} /><span>{run.flights} flights</span></div>
            <Climb points={run.trail} />
            <p className="muted small">{run.ok && run.trail.length ? <>Best so far: <strong>{num({ apogee: run.trail.at(-1)!, maxVelocity: run.trail.at(-1)!, mass: run.trail.at(-1)!, drift: run.trail.at(-1)! } as DesignResult['before'], goal)}</strong></> : 'Looking for a design that keeps to every limit…'}</p>
          </div>
        )}
        {res && rows && (
          <>
            <p className="opt-verdict">{res.r.after.breaks.length ? 'No design within these ranges keeps to every limit. The closest one still has a problem:' : !res.r.better ? 'Your design is already the best this search could find. Let more things change to go further.' : res.r.before.breaks.length ? <>This one keeps to every limit, which your design did not. {res.goal.kind === 'light' ? 'Weight' : res.goal.kind === 'speed' ? 'Top speed' : res.goal.kind === 'near' ? 'Landing distance' : 'Height'}: <strong>{num(res.r.after, res.goal)}</strong>.</> : <><strong>{num(res.r.before, res.goal)}</strong> becomes <strong>{num(res.r.after, res.goal)}</strong>, within every limit.</>}</p>
            {res.r.after.breaks.map((b) => <p key={b} className="issue-inline warn">{b}</p>)}
            {res.r.better && (
              <>
                <Overlay before={res.from} after={res.r.rocket} />
                <p className="muted small legend"><span className="opt-key"><span className="sw opt-sw-old" />now</span><span className="opt-key"><span className="sw opt-sw-new" />new</span></p>
                <div className="opt-tables">
                  <table className="compare-table"><thead><tr><th>Change</th><th className="num">Now</th><th className="num">New</th></tr></thead><tbody>{res.r.changes.map((c) => { const v = res.vars.find((q) => q.id === c.id)!; return <tr key={c.id}><td>{v.group === 'Fins' ? (v.label.includes(':') ? v.label : `Fin ${v.label.toLowerCase()}`) : v.group === 'Nose' && v.id !== 'ballast' ? `Nose ${v.label.toLowerCase()}` : v.label}</td><td className="num muted">{show(v, c.from, units)}</td><td className="num"><strong>{show(v, c.to, units)}</strong></td></tr>; })}</tbody></table>
                  <table className="compare-table"><thead><tr><th>Result</th><th className="num">Now</th><th className="num">New</th></tr></thead><tbody>{rows.map(([n, a, b]) => <tr key={n}><td>{n}</td><td className="num muted">{a}</td><td className="num"><strong>{b}</strong></td></tr>)}</tbody></table>
                </div>
                <div className="mc-actions"><button className="btn primary" onClick={use}>Use this design</button></div>
                <p className="muted small opt-foot">{res.r.flights} flights simulated with your launch and wind settings. “Burnout to the top” is the ejection delay that suits it: check that your motor comes with one close to it. The search sits right against the limits, so leave yourself room if your build tends to come out heavier than planned.</p>
              </>
            )}
          </>
        )}
        {!run && !res && !error && <p className="muted small">The search changes everything you tick at once, simulates a flight for each try and keeps what works. Sizes come out rounded to half a millimetre, so you can cut them.</p>}
      </section>
    </div>
  );
}
