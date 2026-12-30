import { useEffect, useMemo, useRef, useState } from 'react';
import { DESKTOP } from '../../desktop';
import { bearingOf, coordText, IMAGERY_LIMIT, parseCoords, searchPlaces, type Place } from '../../engine/geo';
import { clockThere } from '../../engine/heavens';
import type { SimResult } from '../../engine/sim';
import { compassName, hourLabel, suitability } from '../../engine/weather';
import { windAtHeight } from '../../engine/windprofile';
import { formatWithUnit } from '../../engine/units';
import { usePlayer } from '../../store/player';
import { retryForecast, useRealSite, validSite } from '../../store/realsite';
import { useMC } from '../../store/montecarlo';
import { useSettings } from '../../store/settings';
import { useSite, type Site } from '../../store/site';
import { facing } from './facing';
import { currentHourIndex, useWeather } from '../../store/weather';
import { PlainNumber } from '../fields';
import { Select } from '../Select';
import { flightLanding } from './SatelliteGround';
import { clockWords } from './SkyClock';
import { imageryStatus, useImagery } from './imagery';

const BLOCKED = DESKTOP ? "Location is turned off. Allow it in your computer's privacy settings, or search for a place instead." : 'Location is blocked for this page. Allow it in the browser, or search for a place instead.';
const refly = () => void usePlayer.getState().refly();

/** Three ways to say where the pad is: this device's own position, a name, or coordinates. */
function Chooser({ onDone, canCancel }: { onDone: () => void; canCancel: boolean }) {
  const { site } = useSite();
  const [q, setQ] = useState('');
  const [found, setFound] = useState<Place[] | null>(null);
  const [busy, setBusy] = useState<'gps' | 'search' | null>(null);
  const [msg, setMsg] = useState<string | null>(null);
  const [own, setOwn] = useState<Site>(site);
  const job = useRef<AbortController | null>(null);
  useEffect(() => () => job.current?.abort(), []);

  const go = (s: Site, name: string | null) => { useRealSite.getState().choose(s, name); onDone(); refly(); };
  const locate = () => {
    setMsg(null);
    if (!navigator.geolocation) { setMsg('This browser cannot find your location. Search for a place instead.'); return; }
    setBusy('gps');
    navigator.geolocation.getCurrentPosition(
      (p) => go({ lat: +p.coords.latitude.toFixed(5), lon: +p.coords.longitude.toFixed(5) }, 'Your location'),
      (e) => { setBusy(null); setMsg(e.code === 1 ? BLOCKED : 'Could not find your location. Search for a place instead.'); },
      { timeout: 12000, enableHighAccuracy: true, maximumAge: 60000 },
    );
  };
  const search = async (e: React.FormEvent) => {
    e.preventDefault();
    if (q.trim().length < 2) return;
    const at = parseCoords(q);
    if (at) { go({ lat: +at.lat.toFixed(6), lon: +at.lon.toFixed(6) }, null); return; }
    if (/^[+-]?\d+(\.\d+)?\s*[,;\s]\s*[+-]?\d+(\.\d+)?$/.test(q.trim())) { setFound(null); setMsg('Those coordinates are not on the globe. Give latitude (up to 90) first, then longitude (up to 180), such as 30.87, -96.62.'); return; }
    job.current?.abort();
    const mine = (job.current = new AbortController());
    setBusy('search'); setMsg(null); setFound(null);
    try { const r = await searchPlaces(q, fetch, mine.signal); if (!mine.signal.aborted) { setFound(r); if (!r.length) setMsg('No place with that name. Try the nearest town.'); } }
    catch (err) { if (!mine.signal.aborted) setMsg(err instanceof TypeError ? 'Could not reach the place search. Check your internet connection.' : (err as Error).message); }
    finally { if (!mine.signal.aborted) setBusy(null); }
  };
  return (
    <div className="site-choose">
      <button className="btn" onClick={locate} disabled={busy === 'gps'}>{busy === 'gps' ? 'Finding you…' : 'Use my location'}</button>
      <form onSubmit={(e) => void search(e)} role="search">
        <input type="search" value={q} onChange={(e) => setQ(e.target.value)} onKeyDown={(e) => e.stopPropagation()} placeholder="Town, airfield or coordinates" aria-label="Search for a place" maxLength={80} />
        <button className="btn" disabled={busy === 'search'}>{busy === 'search' ? '…' : 'Find'}</button>
      </form>
      {found && found.length > 0 && <ul>{found.map((p) => <li key={p.id}><button onClick={() => go({ lat: p.lat, lon: p.lon }, p.name)}><strong>{p.name}</strong> <span>{p.area}</span></button></li>)}</ul>}
      {msg && <p className="site-msg" role="alert">{msg}</p>}
      <details>
        <summary>Enter coordinates</summary>
        <PlainNumber label="Latitude" tip="Where the pad is, in degrees. North is positive." value={own.lat} step={0.001} min={-90} max={90} onChange={(lat) => setOwn({ ...own, lat })} />
        <PlainNumber label="Longitude" tip="Where the pad is, in degrees. East is positive, so the Americas are negative." value={own.lon} step={0.001} min={-180} max={180} onChange={(lon) => setOwn({ ...own, lon })} />
        <button className="btn" onClick={() => go(own, null)} disabled={!validSite(own)}>Use these</button>
      </details>
      {canCancel && <button className="link small" onClick={onDone}>Cancel</button>}
    </div>
  );
}

/** The launch site part of the panel beside the flight: the real place, its wind now, and where the rocket comes down. */
export function SitePanel({ result, tumbles }: { result: SimResult | null; tumbles: boolean }) {
  const r = useRealSite();
  const { site, chosen: given } = useSite();
  const units = useSettings((s) => s.units);
  const limit = useSettings((s) => s.thresholds.windLimit);
  const w = useWeather();
  const flown = usePlayer((s) => s.flown), loading = usePlayer((s) => s.loading), camera = usePlayer((s) => s.camera);
  const ownFrom = useMC((s) => s.settings.windFromDeg);
  const [choosing, setChoosing] = useState(false);
  const [copied, setCopied] = useState(false);
  const land = useMemo(() => (result && flown?.site && !tumbles ? flightLanding(result, flown) : null), [result, flown, tumbles]);
  const chosen = given && validSite(site);
  const spd = (v: number) => formatWithUnit(v, 'wind', units);
  const far = (m: number) => (units === 'metric' ? `${m.toFixed(0)} m` : `${(m * 3.28084).toFixed(0)} ft`);

  if (!r.on) return (
    <div className="site-panel">
      <div className="env-title">Launch site</div>
      <p className="muted small">See this flight over your real launch field, in the wind forecast there.</p>
      <button className="btn" onClick={() => { r.set({ on: true }); if (chosen) refly(); }}>Fly at a real place</button>
    </div>
  );
  const wx = flown?.forecast ?? null, hour = wx?.hour;
  const f = w.forecast, now = f ? currentHourIndex(f) : -1;
  const hours = f && now >= 0 ? f.hours.slice(now, now + 36) : [];
  // the wind half way up is what carries the rocket most, and it can blow another way than the wind at the ground
  const mid = (result?.apogee ?? 0) / 2, up = hour && mid > 30 ? windAtHeight(hour.profile, mid) : null;
  const verdict = hour ? suitability(hour, limit) : null;
  const name = r.name && r.nameFor && Math.hypot(r.nameFor.lat - site.lat, r.nameFor.lon - site.lon) < 0.03 ? r.name : null;
  const off = () => { r.set({ on: false, placing: false }); if (usePlayer.getState().camera === 'map') usePlayer.getState().setCamera('chase'); refly(); };

  return (
    <div className="site-panel">
      <div className="env-title">Launch site<button className="link small" onClick={off}>Turn off</button></div>
      {!chosen || choosing ? <Chooser onDone={() => setChoosing(false)} canCancel={chosen} /> : (
        <>
          <div className="site-place"><strong>{name ?? coordText(site)}</strong>{name && <span>{coordText(site)}</span>}</div>
          <div className="site-links">
            <button className="link small" onClick={() => setChoosing(true)}>Change place</button>
            <button className="link small" aria-pressed={r.placing} onClick={() => { const on = !r.placing; r.set({ placing: on }); if (on) usePlayer.getState().setCamera('map'); }}>{r.placing ? 'Stop moving the pad' : 'Move the pad'}</button>
          </div>
          {!loading && r.problem && <p className="site-msg" role="alert">{r.problem} <button className="link small" onClick={() => { retryForecast(); refly(); }}>Try again</button></p>}
          {hour && verdict && (
            <dl className="site-facts">
              <div><dt>Ground wind</dt><dd>{spd(hour.windSpeed)} from {compassName(hour.windFromDeg)}</dd></div>
              {up && <div><dt>Wind at {far(mid)}</dt><dd>{spd(Math.hypot(up.e, up.n))} from {compassName(bearingOf(-up.e, -up.n))}</dd></div>}
              <div><dt>Gusts</dt><dd>{spd(hour.gust)}</dd></div>
              {verdict.level !== 'good' && <div className={`site-verdict ${verdict.level}`}><dt>{verdict.level === 'poor' ? 'Not a day to launch' : 'Take care'}</dt><dd>{verdict.reasons[0]}</dd></div>}
            </dl>
          )}
          {hour && hours.length > 0 && (
            <label className="site-hour"><span>Launch at</span>
              <Select value={hour.time} aria-label="Hour of the forecast" onChange={(e) => { const i = f!.hours.findIndex((h) => h.time === e.target.value); if (i >= 0) { w.select(i); w.apply(); refly(); } }}>
                {hours.map((h, i) => <option key={h.time} value={h.time}>{i === 0 ? `Now, ${clockWords(clockThere(Date.now(), f!.timezone || undefined, site.lon))}` : hourLabel(h.time)}</option>)}
              </Select>
            </label>
          )}
          {hour && <button className="link small" onClick={() => { r.set({ wind: 'own' }); w.clear(); refly(); }}>Use my own wind instead</button>}
          {!hour && !loading && (
            <>
              <label className="slider"><span>Wind comes from <strong>{compassName(ownFrom)}, {Math.round(ownFrom)}°</strong></span>
                <input type="range" min={0} max={355} step={5} value={ownFrom} onChange={(e) => useMC.getState().set({ windFromDeg: Number(e.target.value) })} onPointerUp={refly} onKeyUp={(e) => { if (e.key.startsWith('Arrow')) refly(); }} aria-label="Compass direction the wind comes from" /></label>
              {r.wind === 'own' && <button className="link small" onClick={() => { r.set({ wind: 'forecast' }); refly(); }}>Use the forecast here</button>}
            </>
          )}
          {land && (
            <div className="site-land">
              <div className="site-land-head"><span>Lands</span><strong>{far(land.distance)} {land.distance >= 1 ? compassName(land.bearing) : ''} of the pad</strong></div>
              <div className="site-coord"><span>{coordText(land)}</span><button className="link small" onClick={() => { void navigator.clipboard?.writeText(coordText(land)).then(() => { setCopied(true); setTimeout(() => setCopied(false), 1600); }).catch(() => undefined); }}>{copied ? 'Copied' : 'Copy'}</button></div>
              {camera !== 'map' && <button className="btn" onClick={() => usePlayer.getState().setCamera('map')}>Show on the map</button>}
              <p className="muted small">{flown?.terrain && result?.landingHeight !== undefined ? `Comes down on the real ground${Math.abs(result.landingHeight) >= 5 ? `, ${far(Math.abs(result.landingHeight))} ${result.landingHeight < 0 ? 'lower' : 'higher'} than the pad` : ''}.` : 'A prediction over flat ground.'} A real flight can land hundreds of feet away, so check the wind at the field.</p>
            </div>
          )}
        </>
      )}
    </div>
  );
}

const wayText = (deg: number) => { const d = Math.round(deg) % 360; return `${compassName(d)} ${d}°`; };

/** A compass that turns with the camera: which way you are looking, where north is, and which way the wind at the ground blows. */
export function WindCompass() {
  const flown = usePlayer((s) => s.flown);
  const units = useSettings((s) => s.units);
  const way = useRef<HTMLElement>(null);
  // the view turns many times a second, so the words are written straight to the page
  useEffect(() => {
    const tell = (deg: number) => { if (way.current) way.current.textContent = wayText(deg); };
    tell(facing.deg); facing.tell = tell;
    return () => { if (facing.tell === tell) facing.tell = null; };
  }, [flown]);
  if (!flown) return null;
  const blows = flown.windSpeed >= 0.05, wind = blows ? `Wind ${units === 'metric' ? `${flown.windSpeed.toFixed(1)} m/s` : `${(flown.windSpeed * 2.23694).toFixed(0)} mph`} from ${compassName(flown.windToDeg + 180)}` : 'No wind';
  return (
    <div className="wind-compass" role="img" aria-label={`Compass. ${wind}`} title={`The way you are looking${blows ? '. The orange arrow shows which way the wind blows' : ''}`}>
      <svg viewBox="-50 -50 100 100" aria-hidden="true">
        <circle r="46" className="wc-ring" />
        <g className="wc-turn">
          {Array.from({ length: 24 }, (_, i) => (i % 6 ? <line key={i} y1={-46} y2={-41} transform={`rotate(${i * 15})`} className="wc-tick" /> : null))}
          {['N', 'E', 'S', 'W'].map((c, i) => <g key={c} transform={`rotate(${i * 90}) translate(0 -31)`}><text className={i ? 'wc-letter' : 'wc-letter north'} style={{ transform: `rotate(calc(var(--heading, 0) * 1deg - ${i * 90}deg))` }}>{c}</text></g>)}
          {blows && <path d="M0,-19 L7,-6 L2,-8 L2,18 L-2,18 L-2,-8 L-7,-6 Z" transform={`rotate(${flown.windToDeg})`} className="wc-wind" />}
        </g>
        <path d="M0,-40 L-5.5,-50 L5.5,-50 Z" className="wc-here" />
      </svg>
      <div><strong ref={way} /><span>{wind}</span></div>
    </div>
  );
}

/** Whose pictures and forecast are on the screen. */
export function SiteCredits() {
  const flown = usePlayer((s) => s.flown);
  const { loading, allMissing, used } = imageryStatus(useImagery((s) => s.tiles));
  const also = useImagery((s) => s.also);
  if (!flown?.site) return null;
  return (
    <div className="site-credits">
      {loading && <span>Loading the ground… </span>}
      {Math.abs(flown.site.lat) > IMAGERY_LIMIT && <span>There are no pictures this close to the pole. The distances are still right. </span>}
      {allMissing && <span>The pictures of the ground could not be loaded. The distances are still right. </span>}
      {used.length > 0 && <span>Pictures: {used.map((s, i) => <span key={s.id}>{i > 0 && '; '}<a href={s.link} target="_blank" rel="noreferrer">{s.credit}</a></span>)}. </span>}
      {also.includes('buildings') && <span>Buildings: <a href="https://openfreemap.org" target="_blank" rel="noreferrer">OpenFreeMap</a> <a href="https://www.openmaptiles.org/" target="_blank" rel="noreferrer">© OpenMapTiles</a>, data from <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noreferrer">OpenStreetMap</a>. </span>}
      {also.includes('heights') && <span>Hills: <a href="https://github.com/tilezen/joerd/blob/master/docs/attribution.md" target="_blank" rel="noreferrer">Terrain Tiles</a>. </span>}
      {flown.forecast && <span>Forecast: <a href="https://open-meteo.com/" target="_blank" rel="noreferrer">Open-Meteo.com</a>.</span>}
    </div>
  );
}
