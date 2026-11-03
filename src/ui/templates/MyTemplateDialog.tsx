import { useEffect, useState } from 'react';
import { formatWithUnit } from '../../engine/units';
import { useSettings } from '../../store/settings';
import { useTemplates, type UserTemplate } from '../../store/templates';
import { RocketSilhouette } from '../Silhouette';

/** The details of one of the person's own templates: its numbers, a new name or tags, and open or delete. */
export function MyTemplateDialog({ t, onClose }: { t: UserTemplate; onClose: () => void }) {
  const units = useSettings((s) => s.units);
  const { openTemplate, updateUser, removeUser } = useTemplates();
  const [name, setName] = useState(t.name);
  const [tags, setTags] = useState(t.tags.join(', '));
  useEffect(() => { const k = (e: KeyboardEvent) => e.key === 'Escape' && onClose(); window.addEventListener('keydown', k); return () => window.removeEventListener('keydown', k); }, [onClose]);
  const m = t.metrics;
  const alt = (v: number) => (units === 'metric' ? `${Math.round(v)} m` : `${Math.round(v * 3.28084)} ft`);
  const spd = (v: number) => (units === 'metric' ? `${v.toFixed(1)} m/s` : `${(v * 3.28084).toFixed(0)} ft/s`);
  const commit = () => updateUser(t.id, { name: name.trim() || t.name, tags: tags.split(',').map((x) => x.trim()).filter(Boolean) });
  return (
    <div className="modal-back" onClick={onClose}>
      <div className="modal small-modal" role="dialog" aria-modal="true" aria-label={`Details of ${t.name}`} onClick={(e) => e.stopPropagation()}>
        <header className="modal-head"><h2>{t.name}</h2><button className="btn" onClick={onClose}>Close</button></header>
        <div className="modal-body">
          <div style={{ width: 90, height: 160, float: 'right', marginLeft: 12 }}><RocketSilhouette rocket={t.rocket} /></div>
          {m ? (
            <dl className="readout">
              <div><dt>Predicted height (calm air)</dt><dd>{alt(m.apogee)}</dd></div>
              <div><dt>Stability</dt><dd>{m.margin.toFixed(2)} cal</dd></div>
              <div><dt>Speed off the rail</dt><dd>{spd(m.rail)}</dd></div>
              <div><dt>Thrust-to-weight</dt><dd>{m.twr.toFixed(1)} : 1</dd></div>
              <div><dt>Launch weight</dt><dd>{formatWithUnit(m.mass, 'mass', units)}</dd></div>
              <div><dt>Landing speed</dt><dd>{Number.isFinite(m.descent) ? spd(m.descent) : '–'}</dd></div>
              <div><dt>Build cost (rough)</dt><dd>${m.cost.toFixed(0)}</dd></div>
            </dl>
          ) : <p className="muted">No numbers yet: this design has no motor.</p>}
          <label className="field"><span className="lbl">Name</span><span className="input-wrap"><input value={name} onChange={(e) => setName(e.target.value)} onBlur={commit} /></span></label>
          <label className="field"><span className="lbl">Tags</span><span className="input-wrap"><input value={tags} placeholder="tags, separated by commas" onChange={(e) => setTags(e.target.value)} onBlur={commit} /></span></label>
          <div className="mc-actions">
            <button className="btn primary" onClick={() => { commit(); openTemplate(name.trim() || t.name, t.rocket, undefined, undefined); onClose(); }}>Open this template</button>
            <button className="btn" onClick={() => { if (window.confirm(`Delete “${t.name}”? This cannot be undone.`)) { removeUser(t.id); onClose(); } }}>Delete</button>
          </div>
          <p className="muted small">Saving a template with the same name replaces this one.</p>
        </div>
      </div>
    </div>
  );
}
