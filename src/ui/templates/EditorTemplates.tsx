import { useEffect, useMemo, useState } from 'react';
import { createPortal } from 'react-dom';
import { useLaunch } from '../../store/launch';
import { SAFETY_NOTE } from './safety';
import { useSaveTemplate } from '../../store/saveTemplate';
import { measure, type Measured } from '../../engine/templates/optimizer';
import { formatWithUnit } from '../../engine/units';
import { useDesign } from '../../store/design';
import { useSettings } from '../../store/settings';
import { useTemplates } from '../../store/templates';
import { useUI } from '../../store/ui';

const SUGGESTED = ['my favorite', "kids' first rocket", 'L1 cert', 'low-power', 'mid-power', 'high-power', 'altitude', 'beginner'];

/** Banner shown while the design is one that was opened from a template. */
export function OriginBar() {
  const origin = useTemplates((s) => s.origin);
  const reset = useTemplates((s) => s.resetToTemplate);
  const detach = useTemplates((s) => s.detach);
  const [compare, setCompare] = useState(false);
  if (!origin) return null;
  return (
    <>
      <div className="origin-bar reveal quick" role="region" aria-label="Template">
        <span>Started from the template <strong>{origin.name}</strong>.</span>
        <span className="spacer" />
        <button className="btn small" onClick={() => setCompare(true)}>Compare to template</button>
        <button className="btn small" onClick={reset} title="Put the design back exactly as the template was">Reset to template</button>
        <button className="link small" onClick={detach} aria-label="Hide this banner">✕</button>
      </div>
      {compare && <CompareDialog onClose={() => setCompare(false)} />}
    </>
  );
}

const ROWS: Array<{ key: keyof Measured; label: string; better: 1 | -1 | 0; fmt: (v: number, u: 'metric' | 'imperial') => string }> = [
  { key: 'apogee', label: 'Predicted height', better: 1, fmt: (v, u) => (u === 'metric' ? `${Math.round(v)} m` : `${Math.round(v * 3.28084)} ft`) },
  { key: 'margin', label: 'Stability', better: 0, fmt: (v) => `${v.toFixed(2)} cal` },
  { key: 'rail', label: 'Speed off the rail', better: 1, fmt: (v, u) => (u === 'metric' ? `${v.toFixed(1)} m/s` : `${(v * 3.28084).toFixed(0)} ft/s`) },
  { key: 'twr', label: 'Thrust-to-weight', better: 1, fmt: (v) => `${v.toFixed(1)} : 1` },
  { key: 'mass', label: 'Launch weight', better: -1, fmt: (v, u) => formatWithUnit(v, 'mass', u) },
  { key: 'descent', label: 'Landing speed', better: 0, fmt: (v, u) => (u === 'metric' ? `${v.toFixed(1)} m/s` : `${(v * 3.28084).toFixed(0)} ft/s`) },
  { key: 'cost', label: 'Build cost (rough)', better: -1, fmt: (v) => `$${v.toFixed(0)}` },
];

function CompareDialog({ onClose }: { onClose: () => void }) {
  const origin = useTemplates((s) => s.origin);
  const rocket = useDesign((s) => s.rocket);
  const units = useSettings((s) => s.units);
  const rail = useLaunch((l) => l.railLength);
  const mine = useMemo(() => measure(rocket, rail), [rocket, rail]);
  useEffect(() => { const k = (e: KeyboardEvent) => e.key === 'Escape' && onClose(); window.addEventListener('keydown', k); return () => window.removeEventListener('keydown', k); }, [onClose]);
  if (!origin) return null;
  const tpl = origin.metrics;
  return (
    <div className="modal-back" onClick={onClose}>
      <div className="modal small-modal" role="dialog" aria-modal="true" aria-label="Compare to template" onClick={(e) => e.stopPropagation()}>
        <header className="modal-head"><div><h2>Your design vs the template</h2><div className="muted small">Both in calm air on a 1 m rail, so the comparison is fair.</div></div><button className="btn" onClick={onClose}>Close</button></header>
        <div className="modal-body">
          {!tpl || !mine ? <p className="muted">Choose a motor to compare.</p> : (
            <table className="compare-table">
              <thead><tr><th /><th>Template</th><th>Yours</th><th>Change</th></tr></thead>
              <tbody>
                {ROWS.map((r) => {
                  const a = tpl[r.key], b = mine[r.key];
                  if (!Number.isFinite(a) || !Number.isFinite(b)) return null;
                  const d = a ? ((b - a) / Math.abs(a)) * 100 : 0;
                  const cls = r.better === 0 ? '' : (d * r.better > 1 ? 'good' : d * r.better < -1 ? 'bad' : '');
                  return <tr key={r.key}><td>{r.label}</td><td>{r.fmt(a, units)}</td><td>{r.fmt(b, units)}</td><td className={cls}>{d >= 0 ? '+' : ''}{d.toFixed(1)}%</td></tr>;
                })}
              </tbody>
            </table>
          )}
          <p className="muted small" style={{ marginTop: 10 }}>Green means better for that row (higher, lighter or cheaper). Stability and landing speed have no “better” direction: keep stability between 1.5 and 2.5 cal and landing speed between 4 and 6 m/s. {SAFETY_NOTE}</p>
        </div>
      </div>
    </div>
  );
}

/** Top-bar button that saves the current design as one of the user's own templates. */
/** The "Save as template" window. It has no button of its own: Tools → "Save as a template" opens it. */
export function SaveTemplateDialog() {
  const rocketName = useDesign((s) => s.rocket.name);
  const save = useTemplates((s) => s.saveUser);
  const go = useUI((s) => s.go);
  const open = useSaveTemplate((s) => s.open);
  const setOpen = useSaveTemplate((s) => s.setOpen);
  const [name, setName] = useState('');
  const [tags, setTags] = useState<string[]>([]);
  const [custom, setCustom] = useState('');
  const [done, setDone] = useState<false | 'saved' | 'replaced'>(false);
  useEffect(() => { if (open) { setName(rocketName); setTags([]); setCustom(''); setDone(false); } }, [open, rocketName]);
  useEffect(() => { if (!open) return; const k = (e: KeyboardEvent) => e.key === 'Escape' && setOpen(false); window.addEventListener('keydown', k); return () => window.removeEventListener('keydown', k); }, [open]);
  const toggle = (t: string) => setTags((x) => (x.includes(t) ? x.filter((y) => y !== t) : [...x, t]));
  const all = [...new Set([...SUGGESTED, ...tags])];
  return (
    <>
      {open && createPortal(
        <div className="modal-back" onClick={() => setOpen(false)}>
          <div className="modal small-modal" role="dialog" aria-modal="true" aria-label="Save as template" onClick={(e) => e.stopPropagation()}>
            <header className="modal-head"><h2>Save as template</h2><button className="btn" onClick={() => setOpen(false)}>Close</button></header>
            <div className="modal-body">
              {done ? (
                <p>{done === 'replaced' ? 'Replaced your earlier template with the same name.' : 'Saved.'} Find it under <strong>My templates</strong> on the Templates page.</p>
              ) : (
                <>
                  <label className="field"><span className="lbl">Name</span><span className="input-wrap"><input value={name} onChange={(e) => setName(e.target.value)} /></span></label>
                  <h3 className="sub">Tags</h3>
                  <div className="tpl-tags">{all.map((t) => <button key={t} className={`tag pick${tags.includes(t) ? ' on' : ''}`} aria-pressed={tags.includes(t)} onClick={() => toggle(t)}>{t}</button>)}</div>
                  <label className="field" style={{ marginTop: 10 }}><span className="lbl">Add your own tag</span><span className="input-wrap"><input value={custom} placeholder="press Enter" onChange={(e) => setCustom(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter' && custom.trim()) { toggle(custom.trim()); setCustom(''); } }} /></span></label>
                </>
              )}
            </div>
            <footer className="modal-foot">
              {done ? <><button className="btn" onClick={() => setOpen(false)}>Done</button><button className="btn primary" onClick={() => { setOpen(false); go('templates'); }}>Open Templates</button></>
                : <><button className="btn" onClick={() => setOpen(false)}>Cancel</button><button className="btn primary" disabled={!name.trim()} onClick={() => { setDone(save(name.trim(), tags) ? 'replaced' : 'saved'); }}>Save</button></>}
            </footer>
          </div>
        </div>,
        document.body,
      )}
    </>
  );
}
