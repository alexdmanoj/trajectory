import { useEffect, useMemo, useState } from 'react';
import { analyze } from '../../engine/analysis';
import { makeFmt } from '../../engine/fmt';
import { motorMounts, type MotorMount } from '../../engine/model';
import { bodyDiameter, scaleRocket, totalLength } from '../../engine/scale';
import { useDesign } from '../../store/design';
import { useScale } from '../../store/scale';
import { useSettings } from '../../store/settings';
import { useToast } from '../../store/toast';
import { NumberField } from '../fields';

export default function ScaleDialog() {
  const close = useScale((s) => s.closeDialog);
  const rocket = useDesign((s) => s.rocket);
  const update = useDesign((s) => s.update);
  const units = useSettings((s) => s.units);
  const f = makeFmt(units);
  const d0 = bodyDiameter(rocket);
  const [d, setD] = useState(d0 ?? 0.04);
  useEffect(() => { const k = (e: KeyboardEvent) => e.key === 'Escape' && close(); window.addEventListener('keydown', k); return () => window.removeEventListener('keydown', k); }, [close]);
  const k = d0 ? d / d0 : 1;
  const preview = useMemo(() => {
    const s = structuredClone(rocket); scaleRocket(s, k);
    const a = analyze(s), b = analyze(rocket);
    const mount = s.stages.flatMap((st) => st.components.flatMap((p) => p.children)).find((c): c is MotorMount => c.type === 'motor');
    const tube = s.stages.flatMap((st) => st.components).find((p) => p.type === 'tube');
    const fits = !mount || !tube || tube.type !== 'tube' || mount.motorDiameter <= tube.outerDiameter - 2 * tube.thickness + 1e-6;
    return { a, b, length: totalLength(s), fits };
  }, [rocket, k]);
  if (d0 === null) return null;
  const same = Math.abs(k - 1) < 1e-6;
  return (
    <div className="modal-back" onClick={close}>
      <div className="modal scale-modal" role="dialog" aria-modal="true" aria-label="Resize the whole rocket" onClick={(e) => e.stopPropagation()}>
        <header className="modal-head"><div><h2>Resize the whole rocket</h2><div className="muted small">{rocket.name}</div></div><button className="btn" onClick={close}>Close</button></header>
        <div className="modal-body">
          <p className="muted small">Every length and width is multiplied by the same number, so the shape stays the same. The motor keeps its real size, so check it still fits and re-check the stability.</p>
          <NumberField label="New body diameter" tip="The outside width of the main body tube. Everything else grows or shrinks with it." kind="length" value={d} min={0.01} max={0.6} onChange={setD} />
          <dl className="readout">
            <div><dt>Scale</dt><dd>{k.toFixed(2)}×</dd></div>
            <div><dt>Length</dt><dd>{f.size(totalLength(rocket))} → {f.size(preview.length)}</dd></div>
            <div><dt>Weight without motor</dt><dd>{f.mass(preview.b.mass - motorMass(rocket))} → {f.mass(preview.a.mass - motorMass(rocket))}</dd></div>
            <div><dt>Stability</dt><dd className={preview.a.margin < 1 ? 'bad' : undefined}>{preview.b.margin.toFixed(2)} → {preview.a.margin.toFixed(2)} cal</dd></div>
          </dl>
          {!preview.fits && <p className="warn">The motor is now wider than the inside of the body tube. Choose a smaller motor afterwards, or a larger diameter.</p>}
          <div className="mc-actions">
            <button className="btn primary" disabled={same} onClick={() => { update((r) => scaleRocket(r, k)); useToast.getState().show(`Resized to ${k.toFixed(2)}×. Undo (Ctrl+Z) takes it back.`); close(); }}>Resize</button>
            <button className="btn" onClick={() => setD(d0)}>Start again</button>
          </div>
        </div>
      </div>
    </div>
  );
}

/** The loaded weight of the motor, which does not scale. */
function motorMass(r: ReturnType<typeof useDesign.getState>['rocket']): number {
  const m = r.stages.flatMap((s) => s.components.flatMap((p) => p.children)).find((c): c is MotorMount => c.type === 'motor') ?? motorMounts(r)[0]?.mount;
  return m?.loadedMass ?? 0;
}
