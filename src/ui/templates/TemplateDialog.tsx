import { useEffect, useMemo, useState } from 'react';
import { getMotor } from '../../engine/motors';
import { difficultyLabel } from '../../engine/templates/genome';
import { DEFAULT_CONSTRAINTS, MODES, rocketFromTemplate, type Constraints, type Mode, type Template } from '../../engine/templates/optimizer';
import { formatWithUnit } from '../../engine/units';
import { useSettings } from '../../store/settings';
import { motorOf, useTemplates } from '../../store/templates';
import { NumberField, PlainNumber, SelectField } from '../fields';
import { RocketSilhouette } from '../Silhouette';
import { SAFETY_NOTE } from './safety';

function Summary({ t, title }: { t: Template; title: string }) {
  const units = useSettings((s) => s.units);
  const m = t.metrics;
  const alt = (v: number) => (units === 'metric' ? `${Math.round(v)} m` : `${Math.round(v * 3.28084)} ft`);
  const spd = (v: number) => (units === 'metric' ? `${v.toFixed(1)} m/s` : `${(v * 3.28084).toFixed(0)} ft/s`);
  return (
    <>
      <h3 className="sub">{title}</h3>
      <dl className="readout">
        <div><dt>Predicted height (calm air)</dt><dd>{alt(m.apogee)}</dd></div>
        <div><dt>Stability</dt><dd>{m.margin.toFixed(2)} cal</dd></div>
        <div><dt>Speed off the rail</dt><dd>{spd(m.rail)}</dd></div>
        <div><dt>Thrust-to-weight</dt><dd>{m.twr.toFixed(1)} : 1</dd></div>
        <div><dt>Launch weight</dt><dd>{formatWithUnit(m.mass, 'mass', units)}</dd></div>
        <div><dt>Landing speed on the parachute</dt><dd>{spd(m.descent)}</dd></div>
        <div><dt>Ejection delay to choose</dt><dd>{m.delay} s</dd></div>
        <div><dt>Build cost (rough)</dt><dd>${m.cost.toFixed(0)}</dd></div>
        <div><dt>Build difficulty</dt><dd>{difficultyLabel(m.difficulty)} ({m.difficulty}/100)</dd></div>
      </dl>
      {m.violations.length > 0 && <div className="import-box error" role="note"><strong>Does not meet every rule</strong><ul>{m.violations.map((v) => <li key={v}>{v}</li>)}</ul><p className="small">Try the optimizer below with a longer launch rail or a lower minimum speed, and check the flight yourself.</p></div>}
    </>
  );
}

export function TemplateDialog({ template, onClose }: { template: Template; onClose: () => void }) {
  const { running, progress, optError, optResult, runOptimizer, cancelOptimizer, clearResult, openTemplate } = useTemplates();
  const motor = motorOf(template.motorId);
  const [mode, setMode] = useState<Mode>('altitude');
  const [c, setC] = useState<Constraints>({ ...DEFAULT_CONSTRAINTS });
  const rocket = useMemo(() => rocketFromTemplate(template), [template]);

  useEffect(() => { clearResult(); return () => { cancelOptimizer(); clearResult(); }; }, [template, cancelOptimizer, clearResult]);
  useEffect(() => {
    const k = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', k);
    return () => window.removeEventListener('keydown', k);
  }, [onClose]);

  if (!motor || !rocket) return null;
  const set = (p: Partial<Constraints>) => setC((x) => ({ ...x, ...p }));
  const delays = getMotor(motor.id)?.delays;

  return (
    <div className="modal-back" onClick={onClose}>
      <div className="modal mc-modal" role="dialog" aria-modal="true" aria-label={`Template for ${motor.maker} ${motor.name}`} onClick={(e) => e.stopPropagation()}>
        <header className="modal-head">
          <div><h2>{motor.maker} {motor.name}</h2><div className="muted small">{motor.dia} × {motor.len} mm · {motor.impNs.toFixed(motor.impNs < 10 ? 1 : 0)} N·s · class {motor.cls}{delays ? ` · delays ${delays}` : ''}</div></div>
          <button className="btn" onClick={onClose}>Close</button>
        </header>
        <div className="mc-body">
          <aside className="mc-settings">
            <div className="tpl-dialog-art"><RocketSilhouette rocket={rocket} /></div>
            <button className="btn primary" style={{ width: '100%' }} onClick={() => { openTemplate(template.name, rocket, template.mode, template.metrics.railLength); onClose(); }}>Open this template</button>
            <p className="muted small">{SAFETY_NOTE}</p>
            <div className="tpl-tags">{template.tags.map((t) => <span key={t} className={`tag${t === 'needs review' ? ' warn' : ''}`}>{t}</span>)}</div>
          </aside>
          <section className="mc-results">
            <Summary t={template} title="Library design (Max altitude)" />

            <h3 className="sub">Search again for a different goal</h3>
            <div className="tpl-opt">
              <SelectField label="Goal" tip="What the search should favour. Every goal still has to pass the safety rules below." value={mode} options={MODES.map((m) => ({ value: m.id, label: m.label }))} onChange={(v) => setMode(v as Mode)} />
              <p className="muted small">{MODES.find((m) => m.id === mode)?.blurb}</p>
              {mode === 'target' && <NumberField label="Target height" tip="The height you want to reach." kind="length" value={c.targetAltitude} min={20} max={20000} onChange={(v) => set({ targetAltitude: v })} />}
              <NumberField label="Min speed off the rail" tip="Fins need airflow to steer. 15 m/s (50 ft/s) is a common minimum." kind="velocity" value={c.minRail} min={5} max={60} onChange={(v) => set({ minRail: v })} />
              <NumberField label="Launch rail length" tip="The shortest rail to try. A heavy rocket on a gentle motor gets a longer one automatically (up to 3.5 m) so it is at a safe speed when it leaves the rail." kind="length" value={c.railLength} min={0.5} max={6} onChange={(v) => set({ railLength: v })} />
              <PlainNumber label="Min thrust-to-weight" tip="Average thrust divided by launch weight. 5 to 1 is the usual minimum." value={c.minTWR} min={2} max={20} step={0.5} onChange={(v) => set({ minTWR: v })} />
              <PlainNumber label="Stability: lowest (cal)" tip="Lowest allowed stability margin in calibers." value={c.minMargin} min={0.8} max={2.5} step={0.1} onChange={(v) => set({ minMargin: v })} />
              <PlainNumber label="Stability: highest (cal)" tip="Highest allowed stability margin in calibers." value={c.maxMargin} min={1.5} max={4} step={0.1} onChange={(v) => set({ maxMargin: v })} />
              <div className="mc-actions">
                {running ? <button className="btn" onClick={cancelOptimizer}>Stop</button> : <button className="btn primary" onClick={() => runOptimizer(template.motorId, mode, c)}>Run the optimizer</button>}
                <button className="btn small" onClick={() => setC({ ...DEFAULT_CONSTRAINTS })}>Reset rules</button>
              </div>
              {running && <div className="progress" role="progressbar" aria-valuenow={Math.round(progress * 100)} aria-valuemax={100}><i style={{ width: `${progress * 100}%` }} /><span>{Math.round(progress * 100)}%</span></div>}
              {optError && <p className="issue-inline warn" role="alert">{optError}</p>}
            </div>

            {optResult && (
              <>
                <Summary t={optResult.template} title={`New design (${MODES.find((m) => m.id === optResult.template.mode)?.label})`} />
                <div className="tpl-result-art"><RocketSilhouette rocket={optResult.rocket} /></div>
                <button className="btn primary" onClick={() => { openTemplate(optResult.template.name, optResult.rocket, optResult.template.mode, optResult.template.metrics.railLength); onClose(); }}>Open the new design</button>
              </>
            )}
          </section>
        </div>
      </div>
    </div>
  );
}
