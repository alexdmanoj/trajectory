import { useEffect, useMemo, useRef } from 'react';
import { analyze, stabilityVerdict } from '../engine/analysis';
import { applyConfig } from '../engine/io/ork';
import { formatWithUnit } from '../engine/units';
import { offerLogFile } from '../store/flightlog';
import { offerFile, useImport } from '../store/importer';
import { useSettings } from '../store/settings';
import { Select } from './Select';

/** Button that opens a file picker for an OpenRocket (.ork) design. */
export function ImportButton({ className = 'btn', label = 'Import OpenRocket file' }: { className?: string; label?: string }) {
  const ref = useRef<HTMLInputElement>(null);
  return (
    <>
      <button className={className} onClick={() => ref.current?.click()} title="Open a design saved from OpenRocket (.ork). You can also drop the file anywhere on this page.">{label}</button>
      <input ref={ref} type="file" accept=".ork,.xml" hidden aria-label="Choose an OpenRocket file" onChange={(e) => { offerFile(e.target.files?.[0]); e.target.value = ''; }} />
    </>
  );
}

/** Lets the user drop a .ork file anywhere on the page. */
export function useFileDrop() {
  useEffect(() => {
    const over = (e: DragEvent) => { if (e.dataTransfer?.types.includes('Files')) e.preventDefault(); };
    const drop = (e: DragEvent) => {
      const f = e.dataTransfer?.files?.[0];
      if (f && (/\.(ork|xml)$/i.test(f.name) || /\.(csv|txt|tsv)$/i.test(f.name))) { e.preventDefault(); if (!offerFile(f) && location.hash === '#/editor') offerLogFile(f); }
    };
    window.addEventListener('dragover', over);
    window.addEventListener('drop', drop);
    return () => { window.removeEventListener('dragover', over); window.removeEventListener('drop', drop); };
  }, []);
}

export function ImportDialog() {
  const { imp, error, fileName, configId, useFileLaunch, setConfig, setUseFileLaunch, confirm, close } = useImport();
  const units = useSettings((s) => s.units);

  useEffect(() => {
    if (!imp && !error) return;
    const k = (e: KeyboardEvent) => e.key === 'Escape' && close();
    window.addEventListener('keydown', k);
    return () => window.removeEventListener('keydown', k);
  }, [imp, error, close]);

  const info = useMemo(() => {
    if (!imp) return null;
    const r = structuredClone(imp.rocket);
    const motorOk = imp.mountConfigs.length > 0 && applyConfig(r, imp, configId);
    const a = analyze(r);
    const parts = r.stages.flatMap((s) => s.components.flatMap((p) => [p, ...p.children]));
    return { a, parts: parts.length, motorOk, verdict: stabilityVerdict(a.margin, undefined, !!a.glider) };
  }, [imp, configId]);

  if (error) {
    return (
      <div className="modal-back" onClick={close}>
        <div className="modal small-modal" role="alertdialog" aria-label="Import problem" onClick={(e) => e.stopPropagation()}>
          <header className="modal-head"><h2>Could not import {fileName}</h2></header>
          <div className="modal-body"><p>{error}</p></div>
          <footer className="modal-foot"><button className="btn primary" onClick={close}>OK</button></footer>
        </div>
      </div>
    );
  }
  if (!imp || !info) return null;
  const configs = imp.configList;
  const problems = imp.problems;
  const notes = imp.warnings;

  return (
    <div className="modal-back" onClick={close}>
      <div className="modal small-modal" role="dialog" aria-modal="true" aria-label="Import OpenRocket design" onClick={(e) => e.stopPropagation()}>
        <header className="modal-head">
          <div><h2>Import “{imp.designName}”</h2><div className="muted small">{fileName}</div></div>
          <button className="btn" onClick={close}>Cancel</button>
        </header>
        <div className="modal-body">
          <dl className="readout import-sum">
            <div><dt>Parts imported</dt><dd>{info.parts}</dd></div>
            <div><dt>Launch weight</dt><dd>{formatWithUnit(info.a.mass, 'mass', units)}</dd></div>
            <div><dt>Stability</dt>{imp.problems.length > 0 ? <dd className="tone-yellow">{info.a.margin.toFixed(2)} cal · not reliable (parts missing)</dd> : <dd className={`tone-${info.verdict.color}`}>{info.a.margin.toFixed(2)} cal · {info.verdict.title}</dd>}</div>
          </dl>

          {configs.length > 0 && (
            <label className="field import-field">
              <span className="lbl">Motor setup</span>
              <span className="input-wrap">
                <Select value={configId} onChange={(e) => setConfig(e.target.value)}>
                  {configs.map((c) => (
                    <option key={c.id} value={c.id}>{c.label}{c.inCatalog ? '' : ' (not in motor library)'}</option>
                  ))}
                </Select>
              </span>
            </label>
          )}
          {!info.motorOk && <p className="issue-inline warn">That motor is not in Trajectory’s library, so you will need to choose one before the flight can be simulated.</p>}
          {imp.sims.length > 0 && (
            <label className="check import-check">
              <input type="checkbox" checked={useFileLaunch} onChange={(e) => setUseFileLaunch(e.target.checked)} />
              <span>Use the wind, launch tilt and rail length saved in the file</span>
            </label>
          )}

          {problems.length > 0 && (
            <div className="import-box error" role="alert">
              <strong>This design cannot be reproduced exactly</strong>
              <ul>{problems.map((w) => <li key={w}>{w}</li>)}</ul>
              <p className="small">You can still open it to edit, but do not trust the stability or flight numbers until the missing parts are added.</p>
            </div>
          )}
          {notes.length > 0 && (
            <div className="import-box">
              <strong>Notes</strong>
              <ul>{notes.map((w) => <li key={w}>{w}</li>)}</ul>
            </div>
          )}
          {problems.length === 0 && notes.length === 0 && <p className="muted small">Everything in this design was imported.</p>}
        </div>
        <footer className="modal-foot">
          <button className="btn" onClick={close}>Cancel</button>
          <button className={`btn primary${imp.supported ? '' : ' caution'}`} onClick={confirm}>{imp.supported ? 'Open in editor' : 'Open anyway'}</button>
        </footer>
      </div>
    </div>
  );
}
