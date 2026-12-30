import { lazy, Suspense, useEffect, useState } from 'react';
import { narMinimumSite } from '../../engine/montecarlo';
import { useMC } from '../../store/montecarlo';
import { useSite } from '../../store/site';
import { useWeather } from '../../store/weather';
import { useSettings } from '../../store/settings';
import { InfoTip, Label, NumberField, PlainNumber, SelectField } from '../fields';
import { MAX_TILT } from '../../engine/flight';
import { TiltDirection } from '../TiltDial';
import { MapSkeleton, ResultsSkeleton } from '../Skeleton';
import { useTumbles } from '../useTumbles';
import { ScatterPlot } from './ScatterPlot';
import type { BaseLayer } from './MapView';

const MapView = lazy(() => import('./MapView').then((m) => ({ default: m.MapView })));

const COMPASS = ['north', 'north-east', 'east', 'south-east', 'south', 'south-west', 'west', 'north-west'];
const compass = (deg: number) => COMPASS[Math.round((((deg % 360) + 360) % 360) / 45) % 8]!;
const bearing = (east: number, north: number) => (Math.atan2(east, north) * 180) / Math.PI;

export default function MonteCarloDialog() {
  const mc = useMC();
  const units = useSettings((s) => s.units);
  const [view, setView] = useState<'map' | 'plot'>('map');
  const [layer, setLayer] = useState<BaseLayer>('streets');
  const s = mc.settings;
  const { site, setSite } = useSite();
  const applied = useWeather((w) => w.applied);
  const tumbles = useTumbles();

  useEffect(() => {
    if (!mc.open) return;
    const k = (e: KeyboardEvent) => e.key === 'Escape' && mc.closeDialog();
    window.addEventListener('keydown', k);
    return () => window.removeEventListener('keydown', k);
  }, [mc.open, mc]);

  if (!mc.open) return null;
  const sum = mc.summary;
  const dist = (m: number) => (units === 'metric' ? `${m < 1000 ? Math.round(m) : (m / 1000).toFixed(2)} ${m < 1000 ? 'm' : 'km'}` : `${Math.round(m * 3.28084).toLocaleString()} ft`);
  const nar = narMinimumSite(mc.totalImpulse);

  return (
    <div className="modal-back" onClick={mc.closeDialog}>
      <div className="modal mc-modal" role="dialog" aria-modal="true" aria-label="Landing zone analysis" onClick={(e) => e.stopPropagation()}>
        <header className="modal-head">
          <div><h2>Landing zone</h2><div className="muted small">Fly the rocket many times with wind, launch angle and motor varying a little each time, and see where it lands.</div></div>
          <button className="btn" onClick={mc.closeDialog}>Close</button>
        </header>
        <div className="mc-body">
          <aside className="mc-settings">
            <SelectField label="Number of flights" tip="More flights give a smoother picture but take longer. 300 flights take about 10 seconds." value={String(s.runs)} options={[100, 300, 1000].map((n) => ({ value: String(n), label: String(n) }))} onChange={(v) => mc.set({ runs: Number(v) })} />
            <h3 className="sub">Wind</h3>
            <NumberField label="Average speed" tip="Typical wind speed on launch day, measured at 10 m (33 ft)." kind="wind" value={s.windMean} max={25} onChange={(v) => mc.set({ windMean: v })} />
            <NumberField label="Gustiness (±)" tip="How much the speed changes from flight to flight (one standard deviation). 25 to 40% of the average is common." kind="wind" value={s.windSd} max={15} onChange={(v) => mc.set({ windSd: v })} />
            <PlainNumber label="Blowing from (°)" tip="Compass direction the wind comes from: 0 = north, 90 = east, 180 = south, 270 = west." value={s.windFromDeg} min={0} max={360} step={5} onChange={(v) => mc.set({ windFromDeg: v })} />
            <PlainNumber label="Direction swing (±°)" tip="How much the wind direction wanders between flights. 10 to 20° is typical." value={s.windDirSd} min={0} max={90} step={5} onChange={(v) => mc.set({ windDirSd: v })} />
            <h3 className="sub">Launch</h3>
            <NumberField label="Launch tilt" tip="Average tilt of the launch rod, in degrees from vertical." kind="angle" value={s.tiltMean} max={MAX_TILT} onChange={(v) => mc.set({ tiltMean: v })} />
            <div className="field mc-lean"><Label text="Leans" tip="Which way the rod points, seen from above with north at the top. Leaning into the wind usually brings the rocket down closest to the pad." /><TiltDirection value={s.tiltDir} onChange={(v) => mc.set({ tiltDir: v })} tilt={s.tiltMean} toward={(s.windFromDeg + 180) % 360} /></div>
            <NumberField label="Tilt wobble (±)" tip="How accurately the rod is set. A hand-set rod is off by 1 to 2 degrees." kind="angle" value={s.tiltSd} max={10} onChange={(v) => mc.set({ tiltSd: v })} />
            <PlainNumber label="Direction wobble (±°)" tip="How far the lean can swing away from the direction you aimed for. This is what scatters landings sideways." value={s.tiltAzSd} min={0} max={90} step={5} onChange={(v) => mc.set({ tiltAzSd: v })} />
            <h3 className="sub">Equipment</h3>
            <PlainNumber label="Motor strength (±%)" tip="Motor-to-motor variation in thrust. 3 to 5% is typical." value={Math.round(s.thrustSd * 1000) / 10} min={0} max={20} step={0.5} onChange={(v) => mc.set({ thrustSd: v / 100 })} />
            <PlainNumber label="Ejection delay (±s)" tip="Variation in when the ejection charge fires after burnout." value={s.delaySd} min={0} max={3} step={0.1} onChange={(v) => mc.set({ delaySd: v })} />
            <PlainNumber label="Parachute drag (±%)" tip="Variation in how well the parachute catches air (packing, wear)." value={Math.round(s.chuteCdSd * 1000) / 10} min={0} max={30} step={1} onChange={(v) => mc.set({ chuteCdSd: v / 100 })} />
            <div className="mc-actions">
              {mc.status === 'running'
                ? <button className="btn" onClick={mc.cancel}>Stop</button>
                : <button className="btn primary" disabled={tumbles} onClick={mc.run}>Run {s.runs} flights</button>}
              <button className="btn small" onClick={mc.useLaunchConditions} title="Copy the wind and tilt from the main screen">Use my launch conditions</button>
              {applied && <button className="btn small" onClick={() => mc.set({ windMean: applied.hour.windSpeed, windSd: Math.max((applied.hour.gust - applied.hour.windSpeed) / 2, applied.hour.windSpeed * 0.15), windFromDeg: applied.hour.windFromDeg })} title="Use the wind from the forecast you applied: average speed, gusts and direction">Use forecast winds</button>}
            </div>
            {mc.status === 'running' && <div className="progress" role="progressbar" aria-valuenow={mc.done} aria-valuemax={s.runs}><i style={{ width: `${(mc.done / s.runs) * 100}%` }} /><span>{mc.done} / {s.runs}</span></div>}
            {mc.status === 'error' && <p className="issue-inline warn" role="alert">{mc.error}</p>}
            <p className="muted small">Seed {s.seed}. <button className="link small" onClick={mc.reroll}>Roll new random numbers</button></p>
          </aside>

          <section className="mc-results" aria-live="polite">
            {tumbles ? (
              <div className="mc-empty">
                <p><strong>No landing zone for this rocket</strong></p>
                <p className="muted">It is unstable and would tumble, so where it lands and how big a field it needs can’t be predicted. Make it stable first.</p>
              </div>
            ) : mc.status === 'running' && !mc.result ? <ResultsSkeleton /> : !sum || !mc.result ? (
              <div className="mc-empty">
                <p><strong>Where will it land?</strong></p>
                <p className="muted">Set the conditions on the left and press “Run”. You will get a map of landing spots with 50%, 90% and 99% zones and a suggested size for the launch field.</p>
              </div>
            ) : (
              <>
                <p className="mc-summary">
                  In {sum.n} flights, half landed within <strong>{dist(sum.distance.p50)}</strong> of the pad and 90% within <strong>{dist(sum.distance.p90)}</strong>; the farthest was {dist(sum.distance.max)}.
                  On average it lands about {dist(Math.hypot(sum.centroid.east, sum.centroid.north))} to the {compass(bearing(sum.centroid.east, sum.centroid.north))}.
                  Peak height is {dist(sum.apogee.mean)} ± {dist(sum.apogee.sd)}.
                  The 99% landing zone is about {dist(sum.ellipses.p99.a * 2)} by {dist(sum.ellipses.p99.b * 2)}, centred {dist(Math.hypot(sum.ellipses.p99.cx, sum.ellipses.p99.cy))} to the {compass(bearing(sum.ellipses.p99.cx, sum.ellipses.p99.cy))} of the pad: if the field is large enough only downwind, it does not have to surround the pad.
                </p>
                <div className="mc-field">
                  <div className="mc-field-num">{dist(sum.fieldRadius * 2)}</div>
                  <div>
                    <strong>Suggested launch field: at least {dist(sum.fieldRadius * 2)} across</strong>
                    <p className="small">Pad in the middle, clear of people, roads, power lines and trees out to {dist(sum.fieldRadius)} in every direction (the 99% zone plus a 15% margin).
                      {nar ? ` The NAR Model Rocket Safety Code asks for at least ${dist(nar)} for this motor size.` : ' For high-power motors, follow the NAR / TRA high-power code and your launch site’s rules for the minimum field.'}</p>
                  </div>
                </div>

                <div className="mc-viewbar">
                  <div className="seg" role="group" aria-label="View">
                    <button aria-pressed={view === 'map'} onClick={() => setView('map')}>Map</button>
                    <button aria-pressed={view === 'plot'} onClick={() => setView('plot')}>Plot (no internet needed)</button>
                  </div>
                  {view === 'map' && (
                    <>
                      <div className="seg" role="group" aria-label="Map type">
                        <button aria-pressed={layer === 'streets'} onClick={() => setLayer('streets')}>Streets</button>
                        <button aria-pressed={layer === 'satellite'} onClick={() => setLayer('satellite')}>Satellite</button>
                      </div>
                      <PlainNumber label="Latitude" tip="Where the pad is. You can also click the map to move it." value={site.lat} step={0.001} onChange={(v) => setSite({ ...site, lat: v })} />
                      <PlainNumber label="Longitude" tip="Where the pad is. You can also click the map to move it." value={site.lon} step={0.001} onChange={(v) => setSite({ ...site, lon: v })} />
                    </>
                  )}
                  <span className="mc-legend"><i style={{ background: '#1f7a4d' }} />50%<i style={{ background: '#d98a00' }} />90%<i style={{ background: '#c4281c' }} />99%<i className="dash" />field</span>
                </div>
                <div className="mc-viz">
                  {view === 'map'
                    ? <Suspense fallback={<MapSkeleton />}><MapView site={site} result={mc.result} summary={sum} layer={layer} onPick={(lat, lon) => setSite({ lat, lon })} /></Suspense>
                    : <ScatterPlot result={mc.result} summary={sum} units={units} />}
                </div>
                <dl className="readout mc-stats">
                  <div><dt>Landing speed, including sideways motion (average / worst)</dt><dd>{units === 'metric' ? `${sum.landingSpeed.mean.toFixed(1)} / ${sum.landingSpeed.max.toFixed(1)} m/s` : `${(sum.landingSpeed.mean * 3.28084).toFixed(0)} / ${(sum.landingSpeed.max * 3.28084).toFixed(0)} ft/s`}</dd></div>
                  <div><dt>Landings faster than 6.5 m/s (21 ft/s) in total</dt><dd>{(sum.landingSpeed.fractionFast * 100).toFixed(0)}%</dd></div>
                  {sum.landed !== undefined
                    ? <div><dt>Landed upright on its propellers (experimental)</dt><dd>{(sum.landed * 100).toFixed(0)}%</dd></div>
                    : sum.glided !== undefined ? <div><dt>Came down in a glide</dt><dd>{(sum.glided * 100).toFixed(0)}%</dd></div>
                    : <div><dt>Parachute never opened</dt><dd>{sum.noChute} of {sum.n}</dd></div>}
                  <div><dt>Flight time (average)</dt><dd>{sum.flightTime.mean.toFixed(0)} s</dd></div>
                  {mc.result.failed > 0 && <div><dt>Flights that did not lift off</dt><dd>{mc.result.failed}</dd></div>}
                </dl>
                <p className="muted small mc-safe">
                  <InfoTip>These are statistics of a simplified model: constant wind per flight, no gusts during the flight, wind direction assumed to stay the same with height. Real landings can fall outside the 99% zone.</InfoTip>{' '}
                  Estimates only. Follow the NAR / TRA safety codes: keep spectators at the safe distance for your motor, launch only in suitable weather, and never aim a rocket at people or buildings.
                </p>
              </>
            )}
          </section>
        </div>
      </div>
    </div>
  );
}
