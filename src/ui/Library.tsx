import { useEffect, useMemo, useState } from 'react';
import { CATALOG_NOTE, CHUTES, FINS, LUGS, NOSES, TUBES } from '../data/parts';
import { parseEng } from '../engine/io/eng';
import { addCustomMotors, applyMotor, MOTORS, MOTOR_SOURCE, removeCustomMotor, type Motor } from '../engine/motors';
import { useToast } from '../store/toast';
import { makeComponent, motorMounts, type BodyTube, type FinSet, type LaunchLug, type MotorMount, type NoseCone, type Parachute, type Rocket } from '../engine/model';
import { simulateAscent } from '../engine/flight';
import { flightOptions, useLaunch } from '../store/launch';
import { formatWithUnit } from '../engine/units';
import { useDesign } from '../store/design';
import { Skel } from './Skeleton';
import { useSettings } from '../store/settings';
import { useUI, type LibraryTab } from '../store/ui';
import { Select } from './Select';

const TABS: Array<{ id: LibraryTab; label: string }> = [
  { id: 'motors', label: 'Motors' }, { id: 'tubes', label: 'Body tubes' }, { id: 'noses', label: 'Nose cones' },
  { id: 'fins', label: 'Fins' }, { id: 'recovery', label: 'Parachutes & lugs' },
];

const edit = (fn: (r: Rocket) => void) => useDesign.getState().update(fn);
const firstOf = <T extends { type: string }>(r: Rocket, type: T['type']): T | undefined =>
  r.stages.flatMap((s) => s.components.flatMap((p) => [p, ...p.children])).find((c) => c.type === type) as T | undefined;
const mainTube = (r: Rocket): BodyTube | undefined => r.stages.flatMap((s) => s.components).find((p): p is BodyTube => p.type === 'tube');

export function Library() {
  const { libraryOpen, libraryTab, closeLibrary, openLibrary } = useUI();
  useEffect(() => {
    if (!libraryOpen) return;
    const k = (e: KeyboardEvent) => e.key === 'Escape' && closeLibrary();
    window.addEventListener('keydown', k);
    return () => window.removeEventListener('keydown', k);
  }, [libraryOpen, closeLibrary]);
  if (!libraryOpen) return null;
  return (
    <div className="modal-back" onClick={closeLibrary}>
      <div className="modal" role="dialog" aria-modal="true" aria-label="Parts and motors library" onClick={(e) => e.stopPropagation()} data-tour="library">
        <header className="modal-head">
          <h2>Parts &amp; motors library</h2>
          <button className="btn" onClick={closeLibrary}>Close</button>
        </header>
        <div className="tabs" role="tablist">
          {TABS.map((t) => (
            <button key={t.id} role="tab" aria-selected={libraryTab === t.id} onClick={() => openLibrary(t.id)}>{t.label}</button>
          ))}
        </div>
        <div className="modal-body">
          {libraryTab === 'motors' && <MotorsTab />}
          {libraryTab === 'tubes' && <TubesTab />}
          {libraryTab === 'noses' && <NosesTab />}
          {libraryTab === 'fins' && <FinsTab />}
          {libraryTab === 'recovery' && <RecoveryTab />}
        </div>
      </div>
    </div>
  );
}

function Card({ title, sub, meta, onAdd, label = 'Use' }: { title: string; sub: string; meta?: string; onAdd: () => void; label?: string }) {
  const [done, setDone] = useState(false);
  const browse = useUI((s) => s.route === 'home'); // opened from the home page: there is no rocket to put it on
  return (
    <div className="card">
      <div><div className="card-title">{title}</div><div className="muted small">{sub}</div>{meta && <div className="small meta">{meta}</div>}</div>
      {!browse && <button className="btn small" onClick={() => { onAdd(); setDone(true); setTimeout(() => setDone(false), 1200); }}>{done ? 'Applied ✓' : label}</button>}
    </div>
  );
}

function Intro({ children }: { children: string }) { return <p className="muted small intro">{children} {CATALOG_NOTE}</p>; }

function TubesTab() {
  const units = useSettings((s) => s.units);
  return (
    <>
      <Intro>Pick a tube size and the whole rocket resizes to match it (nose cone and tubes).</Intro>
      <div className="grid">
        {TUBES.map((t) => (
          <Card key={t.id} title={`${t.brand} ${t.name}`} sub={`${t.note} · motors: ${t.motor}`} meta={`Outer diameter ${formatWithUnit(t.od, 'length', units)}`}
            onAdd={() => edit((r) => {
              for (const s of r.stages) for (const p of s.components) {
                if (p.type === 'tube') { p.outerDiameter = t.od; p.thickness = t.wall; p.material = t.material; }
                if (p.type === 'nose') p.baseDiameter = t.od;
              }
            })} />
        ))}
      </div>
    </>
  );
}

function NosesTab() {
  return (
    <>
      <Intro>Swaps your nose cone. Length is set from the shape's length-to-width ratio.</Intro>
      <div className="grid">
        {NOSES.map((n) => (
          <Card key={n.id} title={n.name} sub={n.note}
            onAdd={() => edit((r) => {
              const nose = firstOf<NoseCone>(r, 'nose');
              if (!nose) return;
              nose.shape = n.shape; nose.length = n.ratio * nose.baseDiameter;
              nose.param = n.shape === 'haack' ? 0 : 0.5;
            })} />
        ))}
      </div>
    </>
  );
}

function FinsTab() {
  return (
    <>
      <Intro>Replaces the fin shape on your rocket. Sizes scale with the body width. Check the stability readout afterwards.</Intro>
      <div className="grid">
        {FINS.map((f) => (
          <Card key={f.id} title={f.name} sub={f.note} meta={`${f.count} fins`}
            onAdd={() => edit((r) => {
              const tube = mainTube(r);
              if (!tube) return;
              let fin = tube.children.find((c): c is FinSet => c.type === 'fins');
              if (!fin) { fin = makeComponent('fins') as FinSet; tube.children.push(fin); }
              const d = tube.outerDiameter;
              Object.assign(fin, { count: f.count, rootChord: f.root * d, tipChord: f.tip * d, span: f.span * d, sweep: f.sweep * d, shape: 'trapezoid', points: undefined });
            })} />
        ))}
      </div>
    </>
  );
}

function RecoveryTab() {
  const units = useSettings((s) => s.units);
  return (
    <>
      <Intro>The parachute slows the rocket on the way down. Bigger rockets need bigger chutes.</Intro>
      <h3 className="sub">Parachutes</h3>
      <div className="grid">
        {CHUTES.map((c) => (
          <Card key={c.id} title={c.name} sub={c.note} meta={`Diameter ${formatWithUnit(c.diameter, 'length', units)}`}
            onAdd={() => edit((r) => {
              const tube = mainTube(r);
              if (!tube) return;
              let ch = tube.children.find((x): x is Parachute => x.type === 'parachute');
              if (!ch) { ch = makeComponent('parachute') as Parachute; tube.children.push(ch); }
              ch.diameter = c.diameter;
            })} />
        ))}
      </div>
      <h3 className="sub">Launch lugs</h3>
      <div className="grid">
        {LUGS.map((l) => (
          <Card key={l.id} title={l.name} sub={l.note}
            onAdd={() => edit((r) => {
              const tube = mainTube(r);
              if (!tube) return;
              let lug = tube.children.find((x): x is LaunchLug => x.type === 'lug');
              if (!lug) { lug = makeComponent('lug') as LaunchLug; tube.children.push(lug); }
              lug.outerDiameter = l.od;
            })} />
        ))}
      </div>
    </>
  );
}

const CLASSES = ['1/8A', '1/4A', '1/2A', 'A', 'B', 'C', 'D', 'E', 'F', 'G', 'H', 'I', 'J', 'K', 'L', 'M', 'N', 'O'];
const MAKER_NAMES: Record<string, string> = { Estes: 'Estes', Quest: 'Quest', AeroTech: 'AeroTech', Cesaroni: 'Cesaroni (Pro)', Loki: 'Loki Research', Apogee: 'Apogee', Custom: 'Your own (.eng)' };

function CurvePreview({ m }: { m: Motor }) {
  const w = 260, h = 90, pad = 6;
  const tMax = m.curve[m.curve.length - 1]![0] || 1;
  const fMax = Math.max(...m.curve.map((p) => p[1])) || 1;
  const pts = m.curve.map(([t, f]) => `${pad + (t / tMax) * (w - pad * 2)},${h - pad - (f / fMax) * (h - pad * 2)}`).join(' ');
  return (
    <svg viewBox={`0 0 ${w} ${h}`} className="curve" role="img" aria-label={`Thrust curve for ${m.name}`}>
      <line x1={pad} y1={h - pad} x2={w - pad} y2={h - pad} className="axis" />
      <polyline points={pts} fill="none" />
      <text x={w - pad} y={12} textAnchor="end">{fMax.toFixed(0)} N peak · {tMax.toFixed(2)} s</text>
    </svg>
  );
}

/** How long the motor burns, from its thrust curve (the same curve that is drawn and flown). */
const burnOf = (m: Motor): number => m.curve[m.curve.length - 1]?.[0] ?? m.burn;

/** Fields of the motor mount: they change when a motor is chosen, and do not matter for the table's predictions (each row brings its own motor). */
const MOTOR_FIELDS = new Set(['motorId', 'designation', 'motorDiameter', 'motorLength', 'loadedMass', 'propellantMass', 'delay']);

function MotorsTab() {
  const rocket = useDesign((s) => s.rocket);
  const units = useSettings((s) => s.units);
  const [q, setQ] = useState('');
  const [maker, setMaker] = useState('');
  const [cls, setCls] = useState('');
  const [dia, setDia] = useState('');
  const browse = useUI((s) => s.route === 'home'); // opened from the home page: just a catalogue, with no rocket to fit or fly
  const [fit, setFit] = useState(!browse);
  const [oop, setOop] = useState(true);
  const [limit, setLimit] = useState(40);
  const [sel, setSel] = useState<Motor | null>(null);
  const [version, setVersion] = useState(0); // bumps when motors are imported or removed

  const wind = useLaunch((s) => s.windSpeed);
  const angle = useLaunch((s) => s.launchAngle);
  // the motor mount being changed: the selected one (or the mount of the selected tube or stage), else the first
  const selectedId = useDesign((s) => s.selectedId);
  const target = useMemo(() => {
    const all = motorMounts(rocket);
    return all.find((m) => m.mount.id === selectedId) ?? all.find((m) => m.host.id === selectedId) ?? all.find((m) => rocket.stages[m.stageIndex]?.id === selectedId) ?? all[0];
  }, [rocket, selectedId]);
  const mount = target?.mount;
  const mountId = mount?.id;
  const tube = target?.host.type === 'tube' ? target.host : mainTube(rocket);
  const innerDia = tube ? (tube.outerDiameter - 2 * tube.thickness) * 1000 : 1000;
  const diameters = useMemo(() => [...new Set(MOTORS.map((m) => m.dia))].sort((a, b) => a - b), [version]); // eslint-disable-line react-hooks/exhaustive-deps

  const list = useMemo(() => MOTORS.filter((m) =>
    (!maker || m.maker === maker) && (!cls || m.cls === cls) && (!dia || m.dia === Number(dia)) &&
    (!fit || browse || m.dia <= innerDia + 0.01) && (!oop || !m.oop) &&
    (!q || `${m.maker} ${m.name}`.toLowerCase().includes(q.toLowerCase())),
  ), [q, maker, cls, dia, fit, oop, innerDia, version]); // eslint-disable-line react-hooks/exhaustive-deps

  const rows = list.slice(0, limit);
  const hiddenByFit = useMemo(() => MOTORS.filter((m) => (!maker || m.maker === maker) && (!cls || m.cls === cls) && (!dia || m.dia === Number(dia)) && (!oop || !m.oop) && (!q || `${m.maker} ${m.name}`.toLowerCase().includes(q.toLowerCase())) && m.dia > innerDia + 0.01).length, [q, maker, cls, dia, oop, innerDia, version]); // eslint-disable-line react-hooks/exhaustive-deps
  // Predicted apogees are computed a few at a time after the table appears, so the list never waits on them. The rocket is compared without
  // its motor, so choosing a motor does not restart the work, and the table is redrawn at most a few times a second so clicks stay responsive.
  const rowKey = rows.map((m) => m.id).join(',');
  const rocketKey = JSON.stringify(rocket, (k, v) => (MOTOR_FIELDS.has(k) ? undefined : v));
  const th = useSettings((st) => st.thresholds);
  const [apogees, setApogees] = useState<Map<string, { h: number; flag: string }>>(new Map());
  useEffect(() => {
    let cancelled = false;
    const todo = browse ? [] : rows.slice();
    const out = new Map<string, { h: number; flag: string }>();
    setApogees(new Map());
    let lastPaint = 0;
    const step = () => {
      if (cancelled) return;
      const t0 = performance.now();
      // one motor at least, then stop as soon as 8 ms are used: a heavy rocket takes tens of milliseconds per flight
      do {
        const m = todo.shift();
        if (!m) break;
        const r = structuredClone(rocket);
        const mm = motorMounts(r).find((x) => x.mount.id === mountId)?.mount ?? firstOf<MotorMount>(r, 'motor');
        if (!mm) { todo.length = 0; break; }
        applyMotor(mm, m);
        const res = simulateAscent(r, flightOptions({ apogeeOnly: true, fast: true }));
        const flag = !res.ok ? 'Too weak to lift this rocket' : res.railExitSpeed < th.railMin ? `Leaves the rail slowly (${res.railExitSpeed.toFixed(0)} m/s): too little thrust for this weight` : res.thrustToWeight < th.twrMin ? `Thrust-to-weight only ${res.thrustToWeight.toFixed(1)} to 1` : '';
        out.set(m.id, { h: res.ok ? res.apogee : 0, flag });
      } while (todo.length && performance.now() - t0 < 8);
      if (!todo.length || performance.now() - lastPaint > 250) { setApogees(new Map(out)); lastPaint = performance.now(); }
      if (todo.length) setTimeout(step, 16); // leave a frame for clicks and typing
    };
    const id = setTimeout(step, 30);
    return () => { cancelled = true; clearTimeout(id); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [rowKey, rocketKey, mountId, wind, angle, th.railMin, th.twrMin]);

  const importEng = () => {
    const input = document.createElement('input');
    input.type = 'file'; input.accept = '.eng,.txt,text/plain';
    input.onchange = async () => {
      const f = input.files?.[0];
      if (!f) return;
      const { motors, skipped } = parseEng(await f.text());
      const added = addCustomMotors(motors);
      setVersion((v) => v + 1);
      if (motors.length) { setMaker('Custom'); setSel(motors[0]!); }
      const toast = useToast.getState();
      if (!motors.length) toast.show(skipped[0] ? `Could not read that file: ${skipped[0]}.` : 'That does not look like a motor (.eng) file.', 'warn', 7000);
      else toast.show(`Added ${added || motors.length} motor${motors.length === 1 ? '' : 's'}${skipped.length ? ` (${skipped.length} skipped: ${skipped[0]})` : ''}. They stay in this browser.`, skipped.length ? 'warn' : 'ok', 6000);
    };
    input.click();
  };
  const choose = (m: Motor) => { edit((r) => { const mm = motorMounts(r).find((x) => x.mount.id === mountId)?.mount ?? firstOf<MotorMount>(r, 'motor'); if (mm) applyMotor(mm, m); }); useUI.getState().closeLibrary(); };
  const active = sel ?? (browse ? list[0] ?? null : MOTORS.find((m) => m.id === mount?.motorId) ?? null);

  return (
    <div className="motors">
      <div className="motor-list">
        <p className="muted small intro">{MOTORS.length} motors from {Object.keys(MAKER_NAMES).length} makers with published thrust curves (ThrustCurve.org, fetched {MOTOR_SOURCE.fetched}). {browse ? 'Open or start a rocket to use one.' : 'The apogee column predicts a flight with your current rocket.'}</p>
        <div className="filters">
          <input placeholder="Search (e.g. C6, F15)" value={q} onChange={(e) => { setQ(e.target.value); setLimit(40); }} aria-label="Search motors" />
          <Select value={maker} onChange={(e) => { setMaker(e.target.value); setLimit(40); }} aria-label="Maker">
            <option value="">All makers</option>
            {Object.entries(MAKER_NAMES).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
          </Select>
          <Select value={cls} onChange={(e) => { setCls(e.target.value); setLimit(40); }} aria-label="Power class">
            <option value="">All classes</option>
            {CLASSES.map((c) => <option key={c}>{c}</option>)}
          </Select>
          <Select value={dia} onChange={(e) => { setDia(e.target.value); setLimit(40); }} aria-label="Diameter">
            <option value="">Any diameter</option>
            {diameters.map((d) => <option key={d} value={d}>{d} mm</option>)}
          </Select>
        </div>
        <div className="filters checks">
          <button className="btn small" onClick={importEng} title="Add a motor from a RASP .eng file, the format ThrustCurve.org and manufacturers publish">Add a motor from a file</button>
          {!browse && <label className="check"><input type="checkbox" checked={fit} onChange={(e) => setFit(e.target.checked)} /> Only motors that fit my tube ({innerDia.toFixed(1)} mm inside)</label>}
          <label className="check"><input type="checkbox" checked={oop} onChange={(e) => setOop(e.target.checked)} /> Hide discontinued</label>
        </div>
        <div className="table-wrap">
          <table className="motor-table">
            <thead><tr><th>Motor</th><th>Size</th><th>Impulse</th><th>Avg thrust</th><th>Burn</th>{!browse && <th>Apogee</th>}{!browse && <th />}</tr></thead>
            <tbody>
              {rows.map((m) => (
                <tr key={m.id} className={active?.id === m.id ? 'on' : ''} onClick={() => setSel(m)} onDoubleClick={() => { if (!browse) { choose(m); setSel(m); } }} title={browse ? 'Click to see the details' : 'Click to see the details, double-click to use this motor'}>
                  <td><strong>{MAKER_NAMES[m.maker]?.split(' ')[0]} {m.name}</strong></td>
                  <td>{units === 'imperial' ? `${(m.dia / 25.4).toFixed(2)}×${(m.len / 25.4).toFixed(1)} in` : `${m.dia}×${Math.round(m.len)} mm`}</td>
                  <td>{m.impNs.toFixed(0)} N·s</td>
                  <td>{m.avgN.toFixed(0)} N</td>
                  <td>{burnOf(m).toFixed(1)} s</td>
                  {!browse && <td>{apogees.has(m.id) ? (apogees.get(m.id)!.h ? fmtAlt(apogees.get(m.id)!.h, units) : '—') : <Skel w={46} h={12} />}{apogees.get(m.id)?.flag ? <span className="row-flag" title={apogees.get(m.id)!.flag} role="img" aria-label={apogees.get(m.id)!.flag}> ⚠</span> : null}</td>}
                  {!browse && <td><button className="btn small" onClick={(e) => { e.stopPropagation(); choose(m); setSel(m); }}>{mount?.motorId === m.id ? 'In use ✓' : 'Use'}</button></td>}
                </tr>
              ))}
              {rows.length === 0 && <tr><td colSpan={browse ? 5 : 7} className="muted pad">No motors match.{fit && hiddenByFit > 0 ? ` ${hiddenByFit} motors are hidden because they are wider than the inside of your body tube (${innerDia.toFixed(1)} mm). Untick “Only motors that fit my tube” to see them, or use a wider tube.` : ' Try a different search or filter.'}</td></tr>}
            </tbody>
          </table>
        </div>
        {list.length > limit && <button className="btn small" onClick={() => setLimit(limit + 60)}>Show more ({list.length - limit} left)</button>}
      </div>
      <aside className="motor-detail">
        {active ? (
          <>
            <h3>{active.maker} {active.name}</h3>
            <CurvePreview m={active} />
            <dl className="readout">
              <div><dt>Power class</dt><dd>{active.cls}</dd></div>
              <div><dt>Total impulse</dt><dd>{active.impNs.toFixed(1)} N·s</dd></div>
              <div><dt>Average / peak thrust</dt><dd>{active.avgN.toFixed(1)} / {active.maxN.toFixed(1)} N</dd></div>
              <div><dt>Burn time</dt><dd>{burnOf(active).toFixed(2)} s</dd></div>
              <div><dt>Launch weight</dt><dd>{active.totG ? `${active.totG.toFixed(0)} g` : '—'}</dd></div>
              <div><dt>Propellant</dt><dd>{active.propG ? `${active.propG.toFixed(0)} g` : '—'} {active.prop && `(${active.prop})`}</dd></div>
              <div><dt>Delay options (s)</dt><dd>{active.delays || '—'}</dd></div>
              <div><dt>Certification</dt><dd>{active.cert || '—'}</dd></div>
            </dl>
            {!browse && active.dia > innerDia + 0.01 && <p className="warn">This motor is wider than the inside of your body tube.</p>}
            {!browse && <button className="btn primary" onClick={() => choose(active)}>Use this motor</button>}
            {active.maker === 'Custom' && <button className="btn small" onClick={() => { removeCustomMotor(active.id); setSel(null); setVersion((v) => v + 1); }}>Remove from my list</button>}
          </>
        ) : <p className="muted">Click a motor to see its thrust curve and details. {browse ? '' : 'Double-click, or press Use, to put it in your rocket.'}</p>}
      </aside>
    </div>
  );
}

function fmtAlt(m: number, units: 'metric' | 'imperial'): string {
  return units === 'metric' ? `${m.toFixed(0)} m` : `${(m * 3.28084).toFixed(0)} ft`;
}
