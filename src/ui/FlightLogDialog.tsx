import { useEffect, useMemo, useRef, useState } from 'react';
import { buildFlightLog, detectColumns, parseCsv, type AltUnit, type LogMapping, type TimeUnit } from '../engine/io/altimeter';
import { useFlightLog, offerLogFile } from '../store/flightlog';
import { useSettings } from '../store/settings';
import { InfoTip } from './fields';
import { Select } from './Select';

/** Button that opens a file picker for an altimeter CSV. */
export function LogImportButton({ label, className = 'btn small' }: { label: string; className?: string }) {
  const ref = useRef<HTMLInputElement>(null);
  return (
    <>
      <button className={className} onClick={() => ref.current?.click()} title="Load the data file from your altimeter (CSV). You can also drop the file on this page.">{label}</button>
      <input ref={ref} type="file" accept=".csv,.txt,.tsv" hidden aria-label="Choose an altimeter data file" onChange={(e) => { offerLogFile(e.target.files?.[0]); e.target.value = ''; }} />
    </>
  );
}

function Preview({ t, alt }: { t: number[]; alt: number[] }) {
  const W = 360, H = 90;
  const tMax = t[t.length - 1] || 1, aMax = Math.max(...alt) || 1;
  const pts = t.map((x, i) => `${((x / tMax) * (W - 8) + 4).toFixed(1)},${(H - 4 - (alt[i]! / aMax) * (H - 8)).toFixed(1)}`).join(' ');
  return (
    <svg className="curve" viewBox={`0 0 ${W} ${H}`} role="img" aria-label="Preview of the altitude curve">
      <polyline points={pts} fill="none" />
    </svg>
  );
}

export function FlightLogDialog() {
  const { pending, cancel, use } = useFlightLog();
  const units = useSettings((s) => s.units);
  const parsedState = useMemo(() => {
    if (!pending) return null;
    try { const p = parseCsv(pending.text); return { p, d: detectColumns(p), error: null as string | null }; }
    catch (e) { return { p: null, d: null, error: e instanceof Error ? e.message : String(e) }; }
  }, [pending]);
  const [map, setMap] = useState<LogMapping | null>(null);
  useEffect(() => { setMap(parsedState?.d?.mapping ?? null); }, [parsedState]);

  useEffect(() => {
    if (!pending) return;
    const k = (e: KeyboardEvent) => e.key === 'Escape' && cancel();
    window.addEventListener('keydown', k);
    return () => window.removeEventListener('keydown', k);
  }, [pending, cancel]);

  const built = useMemo(() => {
    if (!parsedState?.p || !map) return null;
    try { return { log: buildFlightLog(parsedState.p, map), error: null as string | null }; }
    catch (e) { return { log: null, error: e instanceof Error ? e.message : String(e) }; }
  }, [parsedState, map]);

  if (!pending || !parsedState) return null;
  const { p, d, error } = parsedState;
  const alt = (m: number) => (units === 'metric' ? `${m.toFixed(0)} m` : `${(m * 3.28084).toFixed(0)} ft`);
  const spd = (v: number) => (units === 'metric' ? `${v.toFixed(1)} m/s` : `${(v * 3.28084).toFixed(1)} ft/s`);

  if (error || !p || !d || !map) {
    return (
      <div className="modal-back" onClick={cancel}>
        <div className="modal small-modal" role="alertdialog" aria-label="Flight log problem" onClick={(e) => e.stopPropagation()}>
          <header className="modal-head"><h2>Could not read {pending.name}</h2></header>
          <div className="modal-body"><p>{error}</p></div>
          <footer className="modal-foot"><button className="btn primary" onClick={cancel}>OK</button></footer>
        </div>
      </div>
    );
  }

  const colOptions = p.headers.map((h, i) => <option key={i} value={i}>{h}</option>);
  return (
    <div className="modal-back" onClick={cancel}>
      <div className="modal small-modal" role="dialog" aria-modal="true" aria-label="Import a real flight" onClick={(e) => e.stopPropagation()}>
        <header className="modal-head">
          <div><h2>Compare with a real flight</h2><div className="muted small">{pending.name} · {p.rows.length} rows · looks like: {d.format}</div></div>
          <button className="btn" onClick={cancel}>Cancel</button>
        </header>
        <div className="modal-body">
          <p className="muted small intro">Check that Trajectory picked the right columns and units. Altitude is measured from the pad and time from liftoff automatically.</p>
          <label className="field"><span className="lbl">Altitude column</span><span className="input-wrap"><Select value={map.altCol} onChange={(e) => setMap({ ...map, altCol: Number(e.target.value) })}>{colOptions}</Select></span></label>
          <label className="field"><span className="lbl">Altitude unit {d.unitsGuessed && <InfoTip>The file does not say which unit it uses, so this is a guess. If the peak looks 3 times too high or too low, switch it.</InfoTip>}</span>
            <span className="input-wrap"><Select value={map.altUnit} onChange={(e) => setMap({ ...map, altUnit: e.target.value as AltUnit })}><option value="m">Metres</option><option value="ft">Feet</option></Select></span></label>
          <label className="field"><span className="lbl">Time column</span><span className="input-wrap"><Select value={map.timeCol} onChange={(e) => setMap({ ...map, timeCol: Number(e.target.value) })}><option value={-1}>None (use sample rate)</option>{colOptions}</Select></span></label>
          {map.timeCol >= 0 ? (
            <label className="field"><span className="lbl">Time unit</span><span className="input-wrap"><Select value={map.timeUnit} onChange={(e) => setMap({ ...map, timeUnit: e.target.value as TimeUnit })}><option value="s">Seconds</option><option value="ms">Milliseconds</option></Select></span></label>
          ) : (
            <label className="field"><span className="lbl">Samples per second</span><span className="input-wrap"><input type="number" min={1} max={1000} value={map.sampleRate} onChange={(e) => setMap({ ...map, sampleRate: Math.max(1, Number(e.target.value) || 20) })} /></span></label>
          )}

          {d.notes.length > 0 && <div className="import-box"><strong>Notes</strong><ul>{d.notes.map((n) => <li key={n}>{n}</li>)}</ul></div>}
          {built?.error && <div className="import-box error" role="alert"><strong>This does not look right yet</strong><p className="small">{built.error}</p></div>}
          {built?.log && (
            <>
              <Preview t={built.log.t} alt={built.log.alt} />
              <dl className="readout">
                <div><dt>Peak height</dt><dd>{alt(built.log.apogee)}</dd></div>
                <div><dt>Time to peak</dt><dd>{built.log.apogeeTime.toFixed(1)} s</dd></div>
                <div><dt>Flight time</dt><dd>{built.log.flightTime.toFixed(1)} s</dd></div>
                <div><dt>Fastest climb (estimated)</dt><dd>{spd(built.log.maxAscentSpeed)}</dd></div>
                <div><dt>Descent speed</dt><dd>{built.log.descentRate !== null ? spd(built.log.descentRate) : 'not measurable'}</dd></div>
              </dl>
            </>
          )}
        </div>
        <footer className="modal-foot">
          <button className="btn" onClick={cancel}>Cancel</button>
          <button className="btn primary" disabled={!built?.log} onClick={() => built?.log && use(built.log, pending.name)}>Show on the graph</button>
        </footer>
      </div>
    </div>
  );
}
