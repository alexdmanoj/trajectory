import { useEffect, useMemo, useState } from 'react';
import { compassName, hourLabel, suitability, type HourForecast } from '../../engine/weather';
import { formatWithUnit } from '../../engine/units';
import { useSettings } from '../../store/settings';
import { useSite } from '../../store/site';
import { nextHourIndex, useWeather } from '../../store/weather';
import { PlainNumber } from '../fields';
import { Skel } from '../Skeleton';

const VERDICT = { good: 'Good', marginal: 'Breezy', poor: 'Poor' } as const;

function Profile({ hour, units }: { hour: HourForecast; units: 'metric' | 'imperial' }) {
  const spd = (v: number) => (units === 'metric' ? `${v.toFixed(1)} m/s` : `${(v * 2.23694).toFixed(0)} mph`);
  const levels = hour.profile.filter((l) => l.z <= 3500);
  const top = Math.max(...levels.map((l) => l.z), 300);
  const vmax = Math.max(...levels.map((l) => l.speed), 5);
  const W = 260, H = 170, padL = 34, padB = 16;
  const X = (v: number) => padL + (v / vmax) * (W - padL - 8);
  const Y = (z: number) => H - padB - (z / top) * (H - padB - 8);
  const pts = levels.map((l) => `${X(l.speed).toFixed(1)},${Y(l.z).toFixed(1)}`).join(' ');
  return (
    <div className="wx-profile">
      <svg viewBox={`0 0 ${W} ${H}`} role="img" aria-label="Wind speed against height">
        <line x1={padL} x2={padL} y1={4} y2={H - padB} className="wx-axis" /><line x1={padL} x2={W - 4} y1={H - padB} y2={H - padB} className="wx-axis" />
        <polyline points={pts} fill="none" className="wx-line" />
        {levels.map((l) => (
          <g key={l.z} transform={`translate(${X(l.speed)} ${Y(l.z)}) rotate(${l.toDeg})`}>
            <path d="M0,-6 L3.5,3 L0,1 L-3.5,3 Z" className="wx-arrow" />
          </g>
        ))}
        <text x={padL - 4} y={Y(0) + 3} textAnchor="end" className="wx-tick">0</text>
        <text x={padL - 4} y={Y(top) + 8} textAnchor="end" className="wx-tick">{units === 'metric' ? `${Math.round(top)} m` : `${Math.round(top * 3.28)} ft`}</text>
        <text x={W - 4} y={H - 3} textAnchor="end" className="wx-tick">{spd(vmax)}</text>
      </svg>
      <table className="wx-levels">
        <thead><tr><th>Height</th><th>Wind</th><th>From</th></tr></thead>
        <tbody>{hour.profile.filter((l) => l.z <= 3500).map((l) => (
          <tr key={l.z}><td>{units === 'metric' ? `${Math.round(l.z)} m` : `${Math.round(l.z * 3.28084)} ft`}</td><td>{spd(l.speed)}</td><td>{compassName((l.toDeg + 180) % 360)} ({Math.round((l.toDeg + 180) % 360)}°)</td></tr>
        ))}</tbody>
      </table>
    </div>
  );
}

export default function WeatherDialog() {
  const w = useWeather();
  const { site, setSite } = useSite();
  const units = useSettings((s) => s.units);
  const tempUnit = useSettings((s) => s.tempUnit);
  const windLimit = useSettings((s) => s.thresholds.windLimit);
  const [geoErr, setGeoErr] = useState<string | null>(null);

  useEffect(() => {
    if (!w.dialogOpen) return;
    const k = (e: KeyboardEvent) => e.key === 'Escape' && w.closeDialog();
    window.addEventListener('keydown', k);
    return () => window.removeEventListener('keydown', k);
  }, [w.dialogOpen, w]);

  const f = w.forecast;
  const hour = f?.hours[w.selected];
  const verdict = useMemo(() => (hour ? suitability(hour, windLimit) : null), [hour, windLimit]);
  const firstShown = f ? Math.max(0, nextHourIndex(f) - 1) : 0; // hours already gone are not worth showing
  useEffect(() => { if (w.dialogOpen && f) setTimeout(() => document.querySelector('.wx-hour.on')?.scrollIntoView({ block: 'nearest' }), 60); }, [w.dialogOpen, f, w.selected]);
  if (!w.dialogOpen) return null;
  const spd = (v: number) => formatWithUnit(v, 'wind', units);
  const temp = (c: number) => (tempUnit === 'c' ? `${c.toFixed(0)} °C` : `${((c * 9) / 5 + 32).toFixed(0)} °F`);
  const near = hour ? hour.profile.find((l) => l.z >= 300) ?? hour.profile[hour.profile.length - 1]! : null;
  const turn = hour && near ? Math.abs(((((near.toDeg - (hour.windFromDeg + 180)) % 360) + 540) % 360) - 180) : 0;
  const appliedHere = w.applied && hour && w.applied.hour.time === hour.time && w.applied.lat === f?.lat;

  const locate = () => {
    setGeoErr(null);
    if (!navigator.geolocation) { setGeoErr('This browser cannot find your location.'); return; }
    navigator.geolocation.getCurrentPosition((p) => setSite({ lat: +p.coords.latitude.toFixed(4), lon: +p.coords.longitude.toFixed(4) }), () => setGeoErr('Could not get your location. Type the coordinates instead.'), { timeout: 8000 });
  };

  return (
    <div className="modal-back" onClick={w.closeDialog}>
      <div className="modal mc-modal" role="dialog" aria-modal="true" aria-label="Weather forecast" onClick={(e) => e.stopPropagation()}>
        <header className="modal-head">
          <div><h2>Weather at your launch site</h2><div className="muted small">Forecast winds near the ground and aloft, ready to use in the simulation.</div></div>
          <button className="btn" onClick={w.closeDialog}>Close</button>
        </header>
        <div className="mc-body">
          <aside className="mc-settings">
            <PlainNumber label="Latitude" tip="Where the pad is, in degrees. North is positive. You can also click the map in the Landing zone window." value={site.lat} step={0.01} onChange={(v) => setSite({ ...site, lat: v })} />
            <PlainNumber label="Longitude" tip="Where the pad is, in degrees. East is positive, so the Americas are negative." value={site.lon} step={0.01} onChange={(v) => setSite({ ...site, lon: v })} />
            <div className="mc-actions">
              <button className="btn primary" disabled={w.status === 'loading'} onClick={() => void w.load(site.lat, site.lon)}>{w.status === 'loading' ? 'Getting forecast…' : 'Get forecast'}</button>
              <button className="btn small" onClick={locate} title="Ask the browser for your current position">Use my location</button>
            </div>
            {geoErr && <p className="issue-inline warn" role="alert">{geoErr}</p>}
            {w.status === 'error' && <p className="issue-inline warn" role="alert">{w.error}{w.forecast ? ' Showing the last saved forecast.' : ''}</p>}
            {f && <p className="muted small">Forecast for {f.lat.toFixed(2)}, {f.lon.toFixed(2)} (ground {Math.round(f.elevation)} m), {f.timezone}.{w.fromCache ? ` Saved ${new Date(f.fetched).toLocaleString()}.` : ''}</p>}
            <p className="muted small">Weather data by <a href="https://open-meteo.com/" target="_blank" rel="noreferrer">Open-Meteo.com</a> (CC BY 4.0). These are computer-model forecasts for a grid several kilometres wide, not measurements at your pad. Always check the wind at the field and follow your club’s and the NAR / TRA weather limits.</p>
          </aside>

          <section className="mc-results" aria-live="polite">
            {w.status === 'loading' && !f && <div className="wx-skel">{Array.from({ length: 8 }, (_, i) => <div key={i} className="skel-line"><Skel w={90} h={12} /><Skel w="60%" h={12} /></div>)}</div>}
            {!f && w.status !== 'loading' && <div className="mc-empty"><p><strong>How windy will it be?</strong></p><p className="muted">Enter your launch site and press “Get forecast”. Pick an hour, then use it in the simulation: the flight, the 3D playback and the landing zone will all use that day’s wind at every height, and the air temperature and pressure.</p></div>}
            {f && hour && verdict && (
              <div className="wx-grid">
                <div className="wx-hours" role="listbox" aria-label="Forecast hours">
                  <div className="wx-hours-head"><span>Time</span><span>Wind</span><span>Gusts</span><span>Temp</span><span>Rain</span><span /></div>
                  {f.hours.map((h, i) => {
                    if (i < firstShown && i !== w.selected) return null;
                    const v = suitability(h, windLimit);
                    return (
                      <button key={h.time} role="option" aria-selected={i === w.selected} className={`wx-hour${i === w.selected ? ' on' : ''}`} onClick={() => w.select(i)}>
                        <span>{hourLabel(h.time)}</span>
                        <span>{spd(h.windSpeed)} {compassName(h.windFromDeg)}</span>
                        <span>{spd(h.gust)}</span><span>{temp(h.temperature)}</span><span>{Math.round(h.rain)}%</span>
                        <span className={`wx-verdict ${v.level}`}>{VERDICT[v.level]}</span>
                      </button>
                    );
                  })}
                </div>
                <div className="wx-detail">
                  <h3>{hourLabel(hour.time)}</h3>
                  <p className={`wx-summary ${verdict.level}`}><strong>{VERDICT[verdict.level]} for launching.</strong> {verdict.reasons.join('. ')}{verdict.reasons.length ? '.' : ''}</p>
                  <dl className="readout">
                    <div><dt>Wind at the ground</dt><dd>{spd(hour.windSpeed)} from {compassName(hour.windFromDeg)} ({Math.round(hour.windFromDeg)}°)</dd></div>
                    <div><dt>Gusts</dt><dd>{spd(hour.gust)}</dd></div>
                    {near && <div><dt>Wind at {Math.round(near.z)} m</dt><dd>{spd(near.speed)} from {compassName((near.toDeg + 180) % 360)}{turn > 20 ? `, turned ${Math.round(turn)}° from the ground wind` : ''}</dd></div>}
                    <div><dt>Air at the pad</dt><dd>{temp(hour.temperature)}, {hour.pressure.toFixed(0)} hPa</dd></div>
                    <div><dt>Cloud / rain chance</dt><dd>{Math.round(hour.cloud)}% / {Math.round(hour.rain)}%</dd></div>
                  </dl>
                  <Profile hour={hour} units={units} />
                  <div className="mc-actions wx-apply">
                    <button className="btn primary" disabled={!!appliedHere} onClick={w.apply}>{appliedHere ? 'In use ✓' : 'Use this forecast in the simulation'}</button>
                    {w.applied && <button className="btn small" onClick={w.clear}>Stop using a forecast</button>}
                  </div>
                  <p className="muted small">When applied, the wind speed and direction at each height, plus the temperature and pressure, replace your wind setting. Launch tilt and rail length still come from your settings.</p>
                </div>
              </div>
            )}
          </section>
        </div>
      </div>
    </div>
  );
}
