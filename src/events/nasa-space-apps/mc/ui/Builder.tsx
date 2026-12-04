import { useDeferredValue, useMemo, useState } from 'react';
import { azAllowed, azimuthFor, getSite, inclinationFor, spinBoost, BODIES } from '../data/bodies';
import { ENGINES, getEngine, PROP_NAME, type Engine } from '../data/engines';
import { getMission as missionOf } from '../data/missions';
import { TEMPLATES } from '../data/templates';
import { FIXES, requiredDv } from '../sim/advice';
import { tuneAscent, type Ascent } from '../sim/flight';
import { GRADES, type Grade, type RocketSpec } from '../sim/rocket';
import { prepare, flySetup, runMission } from '../sim/run';
import { emptySat } from '../sim/satellite';
import { goalText } from '../sim/score';
import { defaultAz, DEFAULT_ASCENT, isEngineOpen, starterRocket, useMC } from '../state';
import { Field, Meter, fmt, kn, km, mass, money } from './common';
import { RocketSvg } from './RocketSvg';

const MAX_STAGES = 4;
const toPos = (kg: number) => Math.round(((Math.log10(Math.max(kg, 10)) - 1) / 5.5) * 1000);
const fromPos = (p: number) => Math.round(Math.pow(10, 1 + (p / 1000) * 5.5));
const rnd = (kg: number) => (kg >= 100_000 ? Math.round(kg / 1000) * 1000 : kg >= 10_000 ? Math.round(kg / 100) * 100 : kg >= 1000 ? Math.round(kg / 10) * 10 : Math.round(kg));

function EngineSelect({ value, onChange, openFn, filter }: { value: string; onChange: (id: string) => void; openFn: (id: string) => boolean; filter?: (e: Engine) => boolean }) {
  const list = ENGINES.filter((e) => (filter ? filter(e) : true) || e.id === value);
  return (
    <select value={value} onChange={(e) => onChange(e.target.value)} aria-label="Engine">
      {list.map((e) => <option key={e.id} value={e.id} disabled={!openFn(e.id) && e.id !== value}>{e.name} · {kn(e.thrustVac)} · {e.ispVac} s{openFn(e.id) ? '' : `  🔒 after mission ${e.unlock}`}</option>)}
    </select>
  );
}

function Stepper({ v, min, max, onChange, label }: { v: number; min: number; max: number; onChange: (n: number) => void; label: string }) {
  return <span className="msn-stepper" role="group" aria-label={label}><button onClick={() => onChange(Math.max(min, v - 1))} disabled={v <= min} aria-label={`fewer ${label}`}>−</button><span>{v}</span><button onClick={() => onChange(Math.min(max, v + 1))} disabled={v >= max} aria-label={`more ${label}`}>+</button></span>;
}

/** The rocket workshop: stages, engines, propellant, boosters, launch site and steering, with the rocket equation and a live flight check as you go. */
export function Builder() {
  const id = useMC((s) => s.missionId), done = useMC((s) => s.done), sandbox = useMC((s) => s.sandbox);
  return <BuilderFor id={id} done={done} sandbox={sandbox} />;
}

function BuilderFor({ id, done, sandbox }: { id: number; done: Record<number, { stars: number; score: number }>; sandbox: boolean }) {
  const st = useMC();
  const mis = useMemo(() => missionOf(id), [id]);
  const m = mis;
  const openFn = (e: string) => isEngineOpen(e, done, sandbox);
  const spec = st.rockets[id] ?? starterRocket(m, openFn);
  const siteId = st.sites[id] ?? m.sites[0]!;
  const site = getSite(siteId);
  const az = st.azimuths[id] ?? defaultAz(m, siteId);
  const ascent = st.ascents[id] ?? DEFAULT_ASCENT;
  const sat = st.sats[id] ?? (m.payload.kind === 'cubesat' ? emptySat(m.payload.sizes[0]) : null);
  const body = BODIES[m.body];
  const set = (fn: (s: RocketSpec) => RocketSpec) => st.setRocket(id, fn(spec));
  const [showCost, setShowCost] = useState(false);
  const [busy, setBusy] = useState(false);
  const [copied, setCopied] = useState(false);
  // autopilot: before every flight the steering is tuned for this rocket (what a real flight-dynamics team does); switch it off to fly by hand
  const [auto, setAuto] = useState(true);

  // live preview: a flight at the current settings (slightly behind while a slider moves)
  const dSpec = useDeferredValue(spec), dAz = useDeferredValue(az), dAsc = useDeferredValue(ascent), dSat = useDeferredValue(sat), dSite = useDeferredValue(siteId);
  const live = useMemo(() => runMission(m, dSpec, dSat, dSite, dAz, dAsc, auto), [m, dSpec, dSat, dSite, dAz, dAsc, auto]);
  const eff = auto ? live.ascent : ascent;
  const manual = (a: Ascent) => { setAuto(false); st.setAscent(id, a); };
  const prep = useMemo(() => prepare(m, spec, sat), [m, spec, sat]);
  const plan = prep.plan;
  const need = useMemo(() => requiredDv(m, siteId, az), [m, siteId, az]);

  const inc = inclinationFor(site.lat, az);
  const needSat = m.payload.kind === 'cubesat';
  const satBad = needSat && (!prep.sat || prep.sat.invalid);
  const stageNote = (i: number) => plan.stages[i];
  const dvOk = plan.dvTotal >= need.dv;

  const launch = () => {
    setBusy(true);
    setTimeout(() => {
      const r = runMission(m, spec, sat, siteId, az, ascent, auto);
      if (r.result) { st.setFlight({ missionId: id, result: r.result, grade: r.grade, at: Date.now() }); }
      setBusy(false);
      st.setTab('launch');
    }, 30);
  };
  const optimize = () => {
    setBusy(true);
    setTimeout(() => { const t = tuneAscent(spec, prep.payload, flySetup(m, siteId, az, ascent)); st.setAscent(id, t.ascent); setAuto(false); setBusy(false); }, 20);
  };
  const share = () => {
    const lines = [`My ${m.title} rocket (NASA Space Apps Mission Control)`, `Payload ${mass(prep.payload)}, liftoff ${mass(plan.liftoffMass)}, ${money(plan.cost)}`, ...spec.stages.map((s, i) => `Stage ${i + 1}: ${s.count} × ${getEngine(s.engineId).name}, ${mass(s.propellantKg)}`), spec.boosters ? `Boosters: ${spec.boosters.boosters} × ${getEngine(spec.boosters.engineId).name}` : '', live.result ? `Result: ${live.result.reason}` : ''].filter(Boolean);
    void navigator.clipboard?.writeText(lines.join('\n')).then(() => { setCopied(true); setTimeout(() => setCopied(false), 1800); }).catch(() => undefined);
  };

  const open = (e: Engine) => openFn(e.id);
  const boosterOk = (e: Engine) => e.thrustSL > 0 || body.airTop === 0;

  const pred = live.result;
  const spend = plan.cost + (prep.sat?.cost ?? 0);
  const verdict: { tone: 'ok' | 'warn' | 'bad'; title: string; text: string } = !pred
    ? { tone: 'warn', title: needSat && satBad ? 'Finish the satellite first' : 'Cannot fly yet', text: satBad ? 'The satellite does not fit, or is missing a part. Open the Satellite tab.' : '' }
    : pred.success
      ? { tone: spend <= m.budget ? 'ok' : 'warn', title: '✓ Reaches the target', text: spend <= m.budget ? `${fmt(pred.leftoverDv)} m/s of speed to spare. Press Launch.` : `It reaches the target but costs ${money(spend - m.budget)} too much: you would lose a star. Press Launch to try anyway.` }
      : plan.liftoffTwr < 1.2 && pred.outcome !== 'overload'
        ? { tone: 'bad', title: '✕ Too weak to climb well', text: `The engines push ${plan.liftoffTwr.toFixed(2)}× the rocket’s weight. Real rockets need 1.2 to 1.6. Add engines to stage 1 or take off some fuel.` }
        : !dvOk
          ? { tone: 'bad', title: '✕ Not enough speed yet', text: `Your rocket can add ${fmt(plan.dvTotal)} m/s and this mission needs about ${fmt(need.dv)}. Add fuel, add a stage on top, or pick more efficient engines.` }
          : { tone: 'bad', title: '✕ Not there yet', text: `${pred.reason} ${FIXES[pred.outcome] ?? ''}` };

  return (
    <div>
      {/* ------------------------------------------------------------------ the bar: what you are doing, how it looks, and the button, always on screen */}
      <div className="msn-topbar" role="region" aria-label="Mission check and launch">
        <div className="who">
          <div className="k">Mission {id} · {m.short}</div>
          <div className="t">{goalText(m)[0]!.toUpperCase() + goalText(m).slice(1)}</div>
          <div className="small mute">{mass(prep.payload)} to carry · at most {m.gLimit} g{m.incl ? ` · orbit tilt ${m.incl.deg}°` : ''}</div>
        </div>
        <div className={`verdict ${verdict.tone}`} aria-live="polite">
          <div className="v">{verdict.title}</div>
          <div className="s">{verdict.text}</div>
        </div>
        <div className="spend">
          <div className="k">Cost</div>
          <div className={`v mono ${spend <= m.budget ? '' : 'over'}`}>{money(spend)} <span className="mute">of {money(m.budget)}</span></div>
          <Meter value={spend} max={m.budget * 1.2} tone={spend <= m.budget ? 'ok' : 'bad'} mark={m.budget} />
        </div>
        <button className="msn-btn go" onClick={launch} disabled={busy || plan.liftoffTwr < 1 || satBad} title={satBad ? 'Fix the satellite first' : plan.liftoffTwr < 1 ? 'The engines are too weak to lift this rocket: add engines' : 'Run the flight'}>{busy ? 'Igniting…' : 'Launch ▶'}</button>
      </div>

      {st.launches < 3 && (
        <ol className="msn-steps" aria-label="How to build">
          <li><b>1.</b> Choose engines and fuel on the left. Not sure? Pick “Start from a real rocket”.</li>
          <li><b>2.</b> Watch the check at the top: it says what to change.</li>
          <li><b>3.</b> Press Launch and watch the flight.</li>
        </ol>
      )}

      <div className="msn-build">
        {/* ---------------------------------------------------------------- left: the rocket */}
        <div className="msn-col">
          <div className="msn-card">
            <h3>Start</h3>
            <select aria-label="Start from a real rocket" value="" onChange={(e) => { const t = TEMPLATES.find((x) => x.id === e.target.value); if (t) st.setRocket(id, { ...t.spec }); }}>
              <option value="">Start from a real rocket…</option>
              {TEMPLATES.map((t) => { const ok = [...t.spec.stages.map((x) => x.engineId), ...(t.spec.boosters ? [t.spec.boosters.engineId] : [])].every(openFn); return <option key={t.id} value={t.id} disabled={!ok}>{t.name}{ok ? '' : ' 🔒'}</option>; })}
            </select>
            <div className="small mute" style={{ marginTop: 6 }}>Or build your own below. Every change is checked at once.</div>
          </div>

          {spec.stages.map((s, i) => {
            const e = getEngine(s.engineId), sp = stageNote(i);
            return (
              <div className="msn-stage" key={i}>
                <header><b>Stage {i + 1}{i === 0 ? ' · lifts off' : i === spec.stages.length - 1 ? ' · final' : ''}</b>{spec.stages.length > 1 && <button className="msn-btn sm" onClick={() => set((x) => ({ ...x, stages: x.stages.filter((_, j) => j !== i) }))} aria-label={`Remove stage ${i + 1}`}>Remove</button>}</header>
                <EngineSelect value={s.engineId} openFn={openFn} onChange={(id2) => set((x) => ({ ...x, stages: x.stages.map((y, j) => j === i ? { ...y, engineId: id2, count: getEngine(id2).solid ? 1 : y.count } : y) }))} />
                <div className="small mute">{e.maker} · {PROP_NAME[e.propellant]} · {e.flownOn}</div>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}><span className="small">{e.solid ? 'Motors' : 'Engines'}</span><Stepper v={s.count} min={1} max={e.solid ? 10 : 37} label="engines" onChange={(n) => set((x) => ({ ...x, stages: x.stages.map((y, j) => j === i ? { ...y, count: n } : y) }))} /></div>
                {!e.solid && <Field label="Fuel" value={mass(s.propellantKg)} hint="More fuel means more speed, but a heavier rocket."><input type="range" min={0} max={1000} value={toPos(s.propellantKg)} onChange={(ev) => set((x) => ({ ...x, stages: x.stages.map((y, j) => j === i ? { ...y, propellantKg: rnd(fromPos(Number(ev.target.value))) } : y) }))} aria-label={`Stage ${i + 1} fuel`} /></Field>}
                {sp && <div className="msn-chips">
                  <span className="msn-pill" title="How much faster this stage can make the rocket (delta-v)">adds {fmt(sp.dv)} m/s</span>
                  <span className="msn-pill" title="How long its fuel lasts">burns {fmt(sp.burn)} s</span>
                  <span className={`msn-pill ${sp.twr < 1 ? 'bad' : ''}`} title="Engine push divided by the weight it carries. Below 1 it cannot lift itself">pushes {sp.twr.toFixed(1)}× its weight</span>
                  <span className={`msn-pill ${sp.gEnd > m.gLimit * 1.03 ? 'warn' : ''}`} title={`The payload can take ${m.gLimit} g`}>{sp.gEnd.toFixed(1)} g at the end</span>
                </div>}
              </div>
            );
          })}
          {spec.stages.length < MAX_STAGES && <button className="msn-btn" onClick={() => set((x) => { const prev = x.stages[x.stages.length - 1]!; const eId = ENGINES.find((e) => open(e) && !e.solid && e.thrustVac < prev.count * getEngine(prev.engineId).thrustVac * 0.6)?.id ?? prev.engineId; return { ...x, stages: [...x.stages, { engineId: eId, count: 1, propellantKg: Math.max(rnd(prev.propellantKg / 5), 100) }] }; })}>+ Add a stage on top</button>}

          <details className="msn-card msn-more">
            <summary>Strong walls and width</summary>
            <Field label="Width" value={`${spec.diameter.toFixed(1)} m`} hint="Wider tanks make a shorter, stiffer rocket. Tall thin rockets bend and break in the strongest wind of the climb.">
              <input type="range" min={2} max={120} step={1} value={Math.round(spec.diameter * 10)} onChange={(e) => set((s) => ({ ...s, diameter: Number(e.target.value) / 10 }))} />
            </Field>
            <div style={{ marginTop: 8 }}>
              <div className="small mute" style={{ marginBottom: 4 }}>Tank walls</div>
              <div className="msn-seg" role="group" aria-label="Tank walls">{(Object.keys(GRADES) as Grade[]).map((g) => <button key={g} aria-pressed={spec.grade === g} onClick={() => set((s) => ({ ...s, grade: g }))} title={GRADES[g].blurb}>{GRADES[g].label}</button>)}</div>
              <div className="small mute" style={{ marginTop: 4 }}>{GRADES[spec.grade].blurb} Breaks at {fmt(plan.qLimit / 1000, 0)} kPa of air pressure.</div>
            </div>
          </details>

          <details className="msn-card msn-more" open={!!spec.boosters}>
            <summary>Strap-on boosters {spec.boosters ? `(${spec.boosters.boosters})` : ''}</summary>
            <label className="small" style={{ display: 'flex', gap: 6, alignItems: 'center', margin: '4px 0 8px' }}><input type="checkbox" checked={!!spec.boosters} onChange={(e) => set((s) => ({ ...s, boosters: e.target.checked ? { engineId: ENGINES.find((x) => openFn(x.id) && x.solid && boosterOk(x))?.id ?? 'merlin1d', boosters: 2, enginesEach: 1, propellantKg: 50_000 } : null }))} /> Use boosters</label>
            {spec.boosters ? (() => {
              const b = spec.boosters, be = getEngine(b.engineId);
              return (
                <div className="msn-stage">
                  <EngineSelect value={b.engineId} openFn={openFn} filter={boosterOk} onChange={(e2) => set((s) => ({ ...s, boosters: { ...b, engineId: e2 } }))} />
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}><span className="small">Boosters</span><Stepper v={b.boosters} min={1} max={6} label="boosters" onChange={(n) => set((s) => ({ ...s, boosters: { ...b, boosters: n } }))} /></div>
                  {!be.solid && <>
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}><span className="small">Engines each</span><Stepper v={b.enginesEach} min={1} max={9} label="engines each" onChange={(n) => set((s) => ({ ...s, boosters: { ...b, enginesEach: n } }))} /></div>
                    <Field label="Fuel each" value={mass(b.propellantKg)}><input type="range" min={0} max={1000} value={toPos(b.propellantKg)} onChange={(e) => set((s) => ({ ...s, boosters: { ...b, propellantKg: rnd(fromPos(Number(e.target.value))) } }))} /></Field>
                  </>}
                  <div className="small mute">They burn from liftoff beside the first stage and drop off when empty. Solid boosters cannot be turned down or shut off.</div>
                </div>
              );
            })() : <div className="small mute">Extra push at liftoff. Big rockets such as the Atlas V, Space Shuttle and Falcon Heavy all use them.</div>}
          </details>
        </div>

        {/* ---------------------------------------------------------------- middle: picture and speed budget */}
        <div className="msn-stage-view">
          <div className="msn-rocket-wrap"><RocketSvg spec={spec} plan={plan} /></div>
          <div className="msn-card msn-ledger">
            <h3>Is there enough speed?<span className={`msn-pill ${dvOk ? 'ok' : 'bad'}`}>{dvOk ? 'yes, on paper' : 'not yet'}</span></h3>
            <div className={`msn-gauge ${dvOk ? 'ok' : ''}`} role="img" aria-label={`Your rocket can add ${fmt(plan.dvTotal)} metres per second; the mission needs about ${fmt(need.dv)}`}>
              <i style={{ width: `${Math.min(plan.dvTotal / Math.max(need.dv * 1.4, plan.dvTotal), 1) * 100}%` }} />
              <b style={{ left: `${Math.min(need.dv / Math.max(need.dv * 1.4, plan.dvTotal), 1) * 100}%` }} />
              <span>{fmt(plan.dvTotal)} m/s of about {fmt(need.dv)} needed</span>
            </div>
            <div className="small mute" style={{ marginTop: 6 }}>The bar is how much your rocket can speed up (its “delta-v”). The white line is the speed this mission needs, made of:</div>
            {need.parts.map((p, i) => <div className="msn-kv" key={i}><span>{p.label}</span><b>{p.v >= 0 ? '+' : '−'}{fmt(Math.abs(p.v))}</b></div>)}
            {plan.warnings.map((w, i) => <div className="msn-note warn" key={i}>{w}</div>)}
          </div>
        </div>

        {/* ---------------------------------------------------------------- right: numbers and options */}
        <div className="msn-col right">
          <div className="msn-card">
            <h3>Your rocket<span className="msn-pill mono">{plan.stages.length} stage{plan.stages.length > 1 ? 's' : ''}</span></h3>
            <div className="msn-kv"><span>Weight at liftoff</span><b>{mass(plan.liftoffMass)}</b></div>
            <div className="msn-kv"><span>Push ÷ weight</span><b className={plan.liftoffTwr < 1.2 ? 'badtxt' : ''}>{plan.liftoffTwr.toFixed(2)} ×</b></div>
            <div className="msn-kv"><span>Height × width</span><b>{plan.height.toFixed(0)} × {spec.diameter.toFixed(1)} m</b></div>
            <div className="msn-kv"><span>Rocket cost</span><b>{money(plan.cost)}</b></div>
            {prep.sat && <div className="msn-kv"><span>Satellite cost</span><b>{money(prep.sat.cost)}</b></div>}
            <button className="msn-btn sm" style={{ marginTop: 8 }} onClick={() => setShowCost((v) => !v)} aria-expanded={showCost}>{showCost ? 'Hide' : 'Show'} what it costs</button>
            {showCost && <table className="msn-table" style={{ marginTop: 6 }}><tbody>{plan.costLines.map((l, i) => <tr key={i}><td>{l.what}</td><td className="n">{money(l.usd)}</td></tr>)}</tbody></table>}
          </div>

          <details className="msn-card msn-more" open={!!m.incl || m.sites.length > 1}>
            <summary>Where and which way to launch</summary>
            {m.sites.length > 1 ? <Field label="Launch site"><select value={siteId} onChange={(e) => { st.setSite(id, e.target.value); st.setAz(id, defaultAz(m, e.target.value)); }}>{m.sites.map((x) => <option key={x} value={x}>{getSite(x).name}</option>)}</select></Field> : <div className="small"><b>{site.name}</b></div>}
            <div className="small mute" style={{ margin: '4px 0 8px' }}>{site.note}</div>
            <Field label="Direction (compass)" value={`${Math.round(az)}°`} hint="0° is north, 90° is east. East uses the planet’s spin for free speed; other directions tilt the orbit.">
              <input type="range" min={0} max={360} value={Math.round(((az % 360) + 360) % 360)} onChange={(e) => st.setAz(id, Number(e.target.value))} aria-label="Launch direction" />
            </Field>
            <div className="msn-chips" style={{ marginTop: 4 }}>
              <span className="msn-pill">orbit tilt {inc.toFixed(1)}°</span>
              <span className="msn-pill">free speed from spin {fmt(spinBoost(body, site.lat, az))} m/s</span>
              {!azAllowed(site, az) && <span className="msn-pill bad">not allowed from this site</span>}
              {m.incl && Math.abs(inc - m.incl.deg) > m.incl.tol && <span className="msn-pill bad">this mission needs {m.incl.deg}°</span>}
            </div>
            {m.incl && <button className="msn-btn sm" style={{ marginTop: 8 }} onClick={() => { const a = azimuthFor(site.lat, m.incl!.deg); if (a !== null) st.setAz(id, Math.round(a)); }}>Aim for {m.incl.deg}° automatically</button>}
          </details>

          <details className="msn-card msn-more">
            <summary>Steering {auto ? '(autopilot is on)' : '(by hand)'}</summary>
            <label className="small" style={{ display: 'flex', gap: 6, alignItems: 'center', margin: '4px 0 8px' }} title="The flight computer tunes the climb for your rocket before every flight. Turn off to set it by hand."><input type="checkbox" checked={auto} onChange={(e) => { if (!e.target.checked) st.setAscent(id, live.ascent); setAuto(e.target.checked); }} /> Autopilot: tune the steering for me</label>
            <div style={{ display: 'grid', gap: 8 }}>
              <Field label="Start tipping over at" value={km(eff.kickAlt)} hint="The height where the rocket starts to lean sideways."><input type="range" min={50} max={2000} step={10} value={eff.kickAlt} onChange={(e) => manual({ ...eff, kickAlt: Number(e.target.value) })} /></Field>
              <Field label="How far it tips" value={`${eff.kickDeg.toFixed(1)}°`} hint="A small tip, then the rocket follows the air in a gentle curve (a gravity turn)."><input type="range" min={0} max={60} step={0.5} value={eff.kickDeg} onChange={(e) => manual({ ...eff, kickDeg: Number(e.target.value) })} /></Field>
              {body.airTop > 0 && <Field label="Throttle at the strongest wind" value={`${Math.round(eff.maxQThrottle * 100)}%`} hint="“Max-Q” is the moment the air pushes hardest on the rocket. Rockets turn their engines down there so they do not break."><input type="range" min={0.4} max={1} step={0.05} value={eff.maxQThrottle} onChange={(e) => manual({ ...eff, maxQThrottle: Number(e.target.value) })} /></Field>}
              <Field label="Climb before levelling off" value={eff.climb.toFixed(1)} hint="Higher: the upper stage climbs more steeply first. Lower: it flies flatter and builds sideways speed sooner."><input type="range" min={0.2} max={4.5} step={0.1} value={eff.climb} onChange={(e) => manual({ ...eff, climb: Number(e.target.value) } as Ascent)} /></Field>
            </div>
            {!auto && <p className="small mute" style={{ margin: '8px 0 0' }}>Flying by hand. <button className="msn-btn sm" onClick={optimize} disabled={busy}>{busy ? 'Working…' : 'Tune it for me'}</button></p>}
          </details>

          <div style={{ display: 'flex', gap: 8 }}>
            <button className="msn-btn sm" onClick={share} style={{ flex: 1 }}>{copied ? 'Copied ✓' : 'Copy design as text'}</button>
            <button className="msn-btn sm" onClick={() => st.setRocket(id, starterRocket(m, openFn))} style={{ flex: 1 }}>Start over</button>
          </div>
        </div>
      </div>
    </div>
  );
}
