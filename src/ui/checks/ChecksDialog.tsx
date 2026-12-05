import { useEffect, useMemo } from 'react';
import { buildChecklist } from '../../engine/checklist';
import { certificationFor, finStrengthCheck, flutterCheck, shockLoad, thicknessForFlutter } from '../../engine/checks';
import { useDesign } from '../../store/design';
import { useFlight } from '../../store/flight';
import { useChecks } from '../../store/checks';
import { useSettings } from '../../store/settings';
import { useSite } from '../../store/site';
import { useMC } from '../../store/montecarlo';
import { useWeather } from '../../store/weather';
import { hourLabel } from '../../engine/weather';
import { makeFmt } from '../../engine/fmt';
import { PrintHead } from '../PrintHead';
import { InfoTip } from '../fields';
import { ChartSkeleton } from '../Skeleton';

const NONE: string[] = [];
const PILL = { ok: 'Good', warn: 'Check', danger: 'Risk' } as const;

function DesignChecks() {
  const rocket = useDesign((s) => s.rocket);
  const flight = useFlight((s) => s.result);
  const update = useDesign((s) => s.update);
  const units = useSettings((s) => s.units);
  const checks = useMemo(() => {
    if (!flight || !flight.ok) return null;
    return { flutter: flutterCheck(rocket, flight), strength: finStrengthCheck(rocket, flight), shock: shockLoad(rocket, flight) };
  }, [rocket, flight]);

  if (!flight) return <ChartSkeleton />;
  if (!flight.ok || !checks) return <p className="muted">Choose a motor first: these checks need a flight to look at.</p>;
  const spd = (v: number) => makeFmt(units).speed(v);
  const alt = (v: number) => (units === 'metric' ? `${v.toFixed(0)} m` : `${(v * 3.28084).toFixed(0)} ft`);
  const force = (n: number) => { const v = units === 'metric' ? n : n * 0.224809; return `${v < 10 ? v.toFixed(1) : v.toFixed(0)} ${units === 'metric' ? 'N' : 'lbf'}`; };
  const fins = rocket.stages.flatMap((s) => s.components.flatMap((p) => p.children)).filter((c) => c.type === 'fins');

  return (
    <>
      <h3 className="sub">Fin flutter <InfoTip>Flutter is a fast shaking of a fin that can tear it off. It starts above a certain speed that depends on how stiff and thick the fin is. The check compares that speed with the speed your rocket really reaches, at every point of the flight.</InfoTip></h3>
      {checks.flutter.length === 0 && <p className="muted">No fins to check.</p>}
      {checks.flutter.map((f, i) => {
        const level = f.minMargin < 1.1 ? 'danger' : f.minMargin < 1.5 ? 'warn' : 'ok';
        const fin = fins[i];
        const fix = fin && level !== 'ok' ? thicknessForFlutter(rocket, fin.id, flight, 1.6) : null;
        return (
          <div key={fin?.id ?? i} className={`chk-row ${level}`}>
            <div className="chk-head"><strong>{f.finName}</strong><span className={`wx-verdict ${level === 'ok' ? 'good' : level === 'warn' ? 'marginal' : 'poor'}`}>{PILL[level]}</span></div>
            <p>Flutter speed is <strong>{f.minMargin.toFixed(1)}×</strong> the rocket’s speed at the tightest moment ({spd(f.speedThen)} at {alt(f.atAltitude)}, {f.atTime.toFixed(1)} s; flutter starts near {spd(f.flutterThen)}). Aim for at least 1.5×.{f.note ? ` Material: ${f.material} (${f.note}).` : ` Material: ${f.material}.`}</p>
            {fin && fin.type === 'fins' && level !== 'ok' && (
              fix ? <button className="btn small" onClick={() => update((d) => { const x = d.stages.flatMap((s) => s.components.flatMap((p) => p.children)).find((c) => c.id === fin.id); if (x && x.type === 'fins') x.thickness = fix; })}>Make the fins {(fix * 1000).toFixed(1)} mm thick</button>
                : <p className="small muted">Thicker fins alone will not fix this. Use a stiffer material (fiberglass or carbon), shorten the span, or lower the speed with a smaller motor.</p>
            )}
          </div>
        );
      })}

      <h3 className="sub">Fin strength <InfoTip>Bending at the root of each fin from the air load at the fastest point, assuming the rocket is 6° off its path (wind or a gust). The glue joint is often weaker than the fin itself: use fillets or a through-the-wall design on fast rockets.</InfoTip></h3>
      {checks.strength.map((s) => (
        <div key={s.finName} className={`chk-row ${s.level}`}>
          <div className="chk-head"><strong>{s.finName}</strong><span className={`wx-verdict ${s.level === 'ok' ? 'good' : s.level === 'warn' ? 'marginal' : 'poor'}`}>{PILL[s.level]}</span></div>
          <p>Safety factor <strong>{s.safetyFactor.toFixed(1)}</strong> (the material could take {s.safetyFactor.toFixed(1)}× the estimated bending). Each fin carries about {force(s.load)} at the highest air pressure. Aim for 3 or more.</p>
        </div>
      ))}

      <h3 className="sub">Parachute opening load <InfoTip>The pull on the shock cord and its attachments when the parachute snaps open. It grows with the square of the speed at that moment.</InfoTip></h3>
      {checks.shock
        ? <div className="chk-row ok"><p>The parachute opens at about <strong>{spd(checks.shock.speed)}</strong>{checks.shock.force < 10 ? <>: that is slow, so the opening jerk is small (under {force(10)}). </> : <>, pulling about <strong>{force(checks.shock.force)}</strong>. </>}{checks.shock.force >= 10 && checks.shock.note} Use a cord and anchors rated for at least <strong>{force(checks.shock.recommended)}</strong> anyway: a gust, a late ejection or a tangled chute can pull much harder.</p></div>
        : <p className="muted">No parachute opening in this flight.</p>}

      <h3 className="sub">Acceleration</h3>
      <p>Peak acceleration is about <strong>{(flight.maxAccel / 9.80665).toFixed(0)} g</strong>. Everything inside (motor mount, centering rings, bulkheads) must be glued well enough to carry that many times its own weight.</p>
      <p className="muted small">These are estimates from published formulas and typical material values (see About in Settings). They do not replace test flights, careful building or the safety codes.</p>
    </>
  );
}

function Cert() {
  const rocket = useDesign((s) => s.rocket);
  const c = useMemo(() => certificationFor(rocket), [rocket]);
  if (!c) return <p className="muted">Choose a motor first.</p>;
  const label = c.uncertified ? 'What-if motor' : c.category === 'model' ? 'Model rocket' : c.category === 'high-power' ? `High-power, ${c.level}` : 'Beyond Level 3';
  return (
    <>
      <div className={`chk-big ${c.needsCertification || c.uncertified ? 'warn' : 'ok'}`}>
        <div className="chk-big-title">{label}</div>
        <div>{c.uncertified ? 'Not a certified motor: for study only' : c.needsCertification ? `Needs ${c.level} certification` : 'No certification needed'}</div>
      </div>
      <ul className="chk-list">{c.items.map((it) => <li key={it.text} className={it.status}>{it.text}</li>)}</ul>
      <table className="compare-table">
        <thead><tr><th>Category</th><th>Total impulse</th><th>Certification</th></tr></thead>
        <tbody>
          <tr className={!c.uncertified && c.level === 'none' ? 'here' : ''}><td>Model rocket (A to G)</td><td>up to 160 N·s</td><td>None</td></tr>
          <tr className={!c.uncertified && c.level === 'L1' ? 'here' : ''}><td>High-power Level 1 (H, I)</td><td>160 to 640 N·s</td><td>Level 1</td></tr>
          <tr className={!c.uncertified && c.level === 'L2' ? 'here' : ''}><td>Level 2 (J, K, L)</td><td>640 to 5,120 N·s</td><td>Level 2</td></tr>
          <tr className={!c.uncertified && c.level === 'L3' ? 'here' : ''}><td>Level 3 (M, N, O)</td><td>5,120 to 40,960 N·s</td><td>Level 3</td></tr>
        </tbody>
      </table>
      <p className="muted small">These are the commonly quoted thresholds. Rules differ by country and change: check the current NAR and Tripoli codes, your club and local law before you buy motors or fly.</p>
    </>
  );
}

function Checklist() {
  const rocket = useDesign((s) => s.rocket);
  const flight = useFlight((s) => s.result);
  const applied = useWeather((w) => w.applied);
  const mcSummary = useMC((m) => m.summary);
  const site = useSite((s) => s.site);
  const units = useSettings((s) => s.units);
  const th = useSettings((s) => s.thresholds);
  const stored = useChecks((s) => s.ticks[rocket.id]);
  const ticks = stored ?? NONE;
  const toggle = useChecks((s) => s.toggle);
  const reset = useChecks((s) => s.reset);
  void site;
  const sections = useMemo(() => buildChecklist(rocket, {
    units, windLimit: th.windLimit, windSpeed: applied?.hour.windSpeed, fieldRadius: mcSummary?.fieldRadius,
    flutter: flight && flight.ok ? flutterCheck(rocket, flight) : undefined, forecastLabel: applied ? hourLabel(applied.hour.time) : undefined,
  }), [rocket, applied, mcSummary, flight, units, th.windLimit]);
  const all = sections.flatMap((s) => s.items);
  const done = all.filter((i) => ticks.includes(i.id)).length;
  return (
    <>
      <div className="chk-progress" role="progressbar" aria-valuenow={done} aria-valuemax={all.length}><i style={{ width: `${(done / all.length) * 100}%` }} /><span>{done} of {all.length} done</span></div>
      <div className="mc-actions"><button className="btn small" onClick={() => { document.body.classList.add('print-doc'); window.print(); setTimeout(() => document.body.classList.remove('print-doc'), 500); }}>Print</button><button className="btn small" onClick={() => reset(rocket.id)}>Clear ticks</button></div>
      {sections.map((s) => (
        <section key={s.title} className="chk-section">
          <h3 className="sub">{s.title}</h3>
          <ul className="chk-items">
            {s.items.map((i) => (
              <li key={i.id}>
                <label className={`check${ticks.includes(i.id) ? ' done' : ''}`}>
                  <input type="checkbox" checked={ticks.includes(i.id)} onChange={() => toggle(rocket.id, i.id)} />
                  <span>{i.critical && <b className="crit" title="Safety critical">!</b>} {i.text}{i.hint && <small className="muted"> {i.hint}</small>}</span>
                </label>
              </li>
            ))}
          </ul>
        </section>
      ))}
      <p className="muted small">A starting point built from this design. Add the items your club or range requires, and follow the NAR / TRA safety codes.</p>
    </>
  );
}

export default function ChecksDialog() {
  const { open, tab, setTab, closeDialog } = useChecks();
  const name = useDesign((s) => s.rocket.name);
  useEffect(() => { if (!open) return; const k = (e: KeyboardEvent) => e.key === 'Escape' && closeDialog(); window.addEventListener('keydown', k); return () => window.removeEventListener('keydown', k); }, [open, closeDialog]);
  if (!open) return null;
  return (
    <div className="modal-back" onClick={closeDialog}>
      <div className="modal checks-modal" role="dialog" aria-modal="true" aria-label="Safety checks" onClick={(e) => e.stopPropagation()}>
        <header className="modal-head"><div><h2>Safety checks</h2><div className="muted small">{name}</div></div><button className="btn" onClick={closeDialog}>Close</button></header>
        <div className="tabs" role="tablist">
          {([['design', 'Design checks'], ['cert', 'Certification'], ['list', 'Launch checklist']] as const).map(([id, label]) => <button key={id} role="tab" aria-selected={tab === id} onClick={() => setTab(id)}>{label}</button>)}
        </div>
        <div className="modal-body"><PrintHead what="Safety checks" />{tab === 'design' ? <DesignChecks /> : tab === 'cert' ? <Cert /> : <Checklist />}</div>
      </div>
    </div>
  );
}
