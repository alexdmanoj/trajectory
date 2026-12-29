import { useMemo, useState } from 'react';
import { compareWithSim } from '../engine/io/altimeter';
import { useFlight } from '../store/flight';
import { useFlightLog } from '../store/flightlog';
import { useLaunch } from '../store/launch';
import { useWeather } from '../store/weather';
import { compassName, hourLabel } from '../engine/weather';
import { useExtensions } from '../store/extensions';
import { useSettings } from '../store/settings';
import { NumberField } from './fields';
import { MAX_TILT } from '../engine/flight';
import { TiltDirection, TiltNote, useWindToward } from './TiltDial';
import { LogImportButton } from './FlightLogDialog';
import { ChartSkeleton } from './Skeleton';
import { useTerm } from './terms';
import { useTumbles } from './useTumbles';

function Conditions() {
  const { windSpeed, launchAngle, launchDirection, railLength, windShear, set } = useLaunch();
  const applied = useWeather((w) => w.applied);
  const openWeather = useWeather((w) => w.openDialog);
  const clearWeather = useWeather((w) => w.clear);
  // on a world with no air (the Moon) there is no wind to set and no forecast to fetch
  const noAir = useExtensions((e) => e.flightPatch?.planet?.surfaceAirDensity === 0);
  const toward = useWindToward();
  const world = useExtensions((e) => e.flightPatch?.planet?.name ?? 'this world');
  return (
    <div className="conditions" data-tour="conditions">
      <span className="conditions-title">Launch conditions</span>
      {!noAir && <>
      <button className="btn small" onClick={openWeather} title="Get the real forecast, with winds at every height, for your launch site">Weather forecast</button>
      {applied && <span className="wx-chip" role="status">Forecast: {hourLabel(applied.hour.time)} · {(applied.hour.windSpeed).toFixed(1)} m/s from {compassName(applied.hour.windFromDeg)} <button className="link small" onClick={clearWeather}>Remove</button></span>}
      <span className={applied ? 'wx-off' : undefined} title={applied ? 'The forecast sets the wind. Remove it to use your own.' : undefined}>
      <NumberField label="Wind" tip="Wind speed at 10 m (33 ft) above the ground, blowing from the left. It gets stronger with height. 0 is calm; 5 m/s (11 mph) is a light breeze; many clubs stop flying above 8 m/s (18 mph)." kind="wind" value={windSpeed} max={25} onChange={(v) => set({ windSpeed: v })} />
      </span>
      </>}
      {noAir && <span className="muted small" role="status">No air on {world}: no wind, no drag, no weather.</span>}
      <NumberField label="Tilt" tip="Launch tilt: the angle of the launch rod from straight up. Tilting a few degrees into the wind reduces how far the rocket drifts. You can try anything up to 85° here; for real launches the NAR safety codes stop at 30°, or 20° for high-power rockets." kind="angle" value={launchAngle} max={MAX_TILT} onChange={(v) => set({ launchAngle: v })} />
      <TiltDirection value={launchDirection} onChange={(v) => set({ launchDirection: v })} tilt={launchAngle} toward={toward} calm={noAir} />
      <TiltNote tilt={launchAngle} />
      <NumberField label="Rail" tip="Rail length: how long the launch rod or rail is. The rocket must reach a safe speed (about 15 m/s) before leaving it. Typical: 1 m (3 ft) for small rockets, 2 to 3 m for large ones." kind="length" value={railLength} min={0.2} max={6} onChange={(v) => set({ railLength: v })} />
      {!noAir && <label className={`check small${applied ? ' wx-off' : ''}`} title="On open ground the wind is stronger higher up. Turn this off to use the same wind speed at every height, as OpenRocket does by default."><input type="checkbox" checked={windShear} onChange={(e) => set({ windShear: e.target.checked })} /> Stronger wind higher up</label>}
    </div>
  );
}

const signed = (v: number, d = 1) => `${v >= 0 ? '+' : ''}${v.toFixed(d)}`;

/** Altitude, speed and drift versus time for the predicted flight, with an optional real flight overlaid. */
export function FlightChart() {
  const term = useTerm();
  const f = useFlight((s) => s.result);
  const units = useSettings((s) => s.units);
  const wind = useLaunch((s) => s.windSpeed);
  const { log, name, clear } = useFlightLog();
  const [zoom, setZoom] = useState<'full' | 'climb'>('full');
  const [open, setOpen] = useState(() => window.innerWidth >= 1100);
  const tumbles = useTumbles();
  const cmp = useMemo(() => (log && f && !tumbles ? compareWithSim(log, f) : null), [log, f, tumbles]);

  const alt = (m: number) => (units === 'metric' ? `${m.toFixed(0)} m` : `${(m * 3.28084).toFixed(0)} ft`);
  const spd = (v: number) => (units === 'metric' ? `${v.toFixed(1)} m/s` : `${(v * 3.28084).toFixed(1)} ft/s`);

  const actions = (
    <div className="chart-actions">
      <LogImportButton label={log ? 'Replace real flight' : 'Compare real flight'} />
      <button className="btn small" onClick={() => setOpen(!open)} aria-expanded={open}>{open ? 'Hide graph' : 'Show graph'}</button>
    </div>
  );
  const simOk = !!f && f.ok && f.t.length >= 2 && !tumbles;
  const drawable = simOk || !!log;

  const body = (() => {
    if (!simOk && !log) return f ? <p className="muted small chart-empty">{f.ok && tumbles ? 'No graph: this rocket is unstable and would tumble, so its height and path can’t be predicted.' : f.reason ?? 'No flight to draw yet.'}</p> : <ChartSkeleton />;
    const W = 600, H = 110, pad = 4;
    const simEnd = simOk ? f!.t[f!.t.length - 1]! : 0, logEnd = log ? log.t[log.t.length - 1]! : 0;
    const fullEnd = Math.max(simEnd, logEnd);
    const climbEnd = Math.max(simOk ? f!.apogeeTime : 0, log ? log.apogeeTime : 0) + 1;
    const tEnd = zoom === 'full' ? fullEnd : Math.min(climbEnd, fullEnd);
    const upTo = (ts: number[]) => ts.filter((t) => t <= tEnd).length;
    const nS = simOk ? upTo(f!.t) : 0, nL = log ? upTo(log.t) : 0;
    const T = simOk ? f!.t.slice(0, nS) : [], A = simOk ? f!.alt.slice(0, nS) : [], V = simOk ? f!.vel.slice(0, nS) : [], R = simOk ? f!.range.slice(0, nS) : [];
    const LT = log ? log.t.slice(0, nL) : [], LA = log ? log.alt.slice(0, nL) : [];
    const aMax = Math.max(1, ...A, ...LA), vMax = Math.max(1, ...V), rMax = Math.max(1, ...R.map(Math.abs));
    const x = (t: number) => pad + (t / tEnd) * (W - pad * 2);
    const y = (v: number, max: number) => H - pad - (Math.max(v, 0) / max) * (H - pad * 2 - 10);
    const pts = (ts: number[], vals: number[], max: number, abs = false) => vals.map((v, i) => `${x(ts[i]!).toFixed(1)},${y(abs ? Math.abs(v) : v, max).toFixed(1)}`).join(' ');
    const events = simOk ? f!.events.filter((e) => e.t <= tEnd && e.label !== 'Ignition' && e.label !== 'Leaves rail') : [];
    const showDrift = simOk && (wind > 0 || f!.drift > 2);
    return (
      <>
        <div className="flight-chart-head">
          {simOk && <span><i style={{ background: 'var(--accent)' }} />{term('Height')} (peak {alt(Math.max(...A))})</span>}
          {log && <span><i className="real" />Real flight (peak {alt(log.apogee)})</span>}
          {simOk && <span><i style={{ background: 'var(--ink-2)' }} />Speed (peak {spd(vMax)})</span>}
          {showDrift && <span><i style={{ background: '#3b82c4' }} />Downwind ({alt(f!.drift)})</span>}
          <span className="spacer" />
          <div className="seg" role="group" aria-label="Chart range">
            <button aria-pressed={zoom === 'full'} onClick={() => setZoom('full')}>Whole flight</button>
            <button aria-pressed={zoom === 'climb'} onClick={() => setZoom('climb')}>Climb</button>
          </div>
          {actions}
        </div>
        <svg viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="none" role="img" aria-label="Height, speed and drift over time">
          {[0.25, 0.5, 0.75].map((p) => <line key={p} className="grid-line" x1={0} x2={W} y1={H * p} y2={H * p} />)}
          {events.map((e) => <line key={e.label} className="grid-line" x1={x(e.t)} x2={x(e.t)} y1={0} y2={H} strokeDasharray="3 3" />)}
          {simOk && <polyline className="vel" points={pts(T, V, vMax)} />}
          {showDrift && <polyline className="drift" points={pts(T, R, rMax, true)} />}
          {simOk && <polyline className="alt" points={pts(T, A, aMax)} />}
          {log && <polyline className="real" points={pts(LT, LA, aMax)} />}
        </svg>
        <div className="event-row">
          {events.filter((e, i) => i === 0 || (x(e.t) - x(events[i - 1]!.t)) / W > 0.14).map((e) => <span key={e.label} style={{ left: `${Math.min(Math.max((x(e.t) / W) * 100, 6), 94)}%` }}>{e.label} · {e.t.toFixed(1)} s</span>)}
        </div>
      </>
    );
  })();

  return (
    <div className="flight-chart" aria-label="Predicted flight">
      <div className="chart-bar">
        <Conditions />
        {!(open && drawable) && actions}
      </div>
      {open && body}
      {open && log && (
        <div className="compare-box" data-tour="compare">
          <div className="compare-head"><strong>Prediction vs real flight</strong><span className="muted small">{name}</span><span className="spacer" /><button className="link small" onClick={clear}>Remove</button></div>
          {cmp ? (
            <>
              <table className="compare-table">
                <thead><tr><th /><th>Real</th><th>Predicted</th><th>Difference</th></tr></thead>
                <tbody>
                  <tr><td>Peak height</td><td>{alt(cmp.apogee.real)}</td><td>{alt(cmp.apogee.sim)}</td><td className={Math.abs(cmp.apogee.pct) <= 5 ? 'good' : Math.abs(cmp.apogee.pct) <= 15 ? 'mid' : 'bad'}>{signed(cmp.apogee.pct)}%</td></tr>
                  <tr><td>Time to peak</td><td>{cmp.apogeeTime.real.toFixed(1)} s</td><td>{cmp.apogeeTime.sim.toFixed(1)} s</td><td>{signed(cmp.apogeeTime.diff)} s</td></tr>
                  {cmp.flightTime && <tr><td>Flight time</td><td>{cmp.flightTime.real.toFixed(0)} s</td><td>{cmp.flightTime.sim.toFixed(0)} s</td><td>{signed(cmp.flightTime.pct)}%</td></tr>}
                  {cmp.descent && <tr><td>Descent speed</td><td>{spd(cmp.descent.real)}</td><td>{spd(cmp.descent.sim)}</td><td>{signed(cmp.descent.pct)}%</td></tr>}
                </tbody>
              </table>
              <p className="small compare-note">
                {Math.abs(cmp.apogee.pct) <= 5 ? 'The prediction matches this flight well.' : cmp.apogee.pct > 0 ? 'The prediction is higher than the real flight.' : 'The prediction is lower than the real flight.'}{' '}
                Real height ÷ predicted height = <strong>{cmp.correction.toFixed(2)}</strong>. After a few flights of the same rocket, that number is a personal correction factor. If the gap is large, check the weather, motor delay and weight you entered: one flight can also differ because of wind, motor-to-motor variation or a late parachute.
              </p>
            </>
          ) : <p className="muted small">{tumbles ? 'Make the rocket stable to compare this flight with a prediction.' : 'Choose a motor so a prediction can be drawn for comparison.'}</p>}
        </div>
      )}
    </div>
  );
}
