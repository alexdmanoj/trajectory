import { useEffect, useMemo } from 'react';
import { buildGuide, CAD_APPS, tableCsv, type GuidePart } from '../../engine/guide';
import { useDesign } from '../../store/design';
import { useGuide, type Show } from '../../store/guide';
import { PrintHead } from '../PrintHead';

function printOnly() {
  document.body.classList.add('print-doc');
  window.print();
  setTimeout(() => document.body.classList.remove('print-doc'), 500);
}

function download(name: string, text: string, type: string) {
  const url = URL.createObjectURL(new Blob([text], { type }));
  const a = document.createElement('a');
  a.href = url; a.download = name; a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

const safe = (s: string) => s.replace(/[\\/:*?"<>|]+/g, '-');
const csvCell = (v: string) => `"${v.replace(/"/g, '""')}"`;

function Steps({ title, steps, tone }: { title: string; steps: string[]; tone: 'real' | 'cad' }) {
  return (
    <div className={`gd-steps ${tone}`}>
      <h4>{title}</h4>
      <ol>{steps.map((t, i) => <li key={i}>{t}</li>)}</ol>
    </div>
  );
}

function PartCard({ p, show, app }: { p: GuidePart; show: Show; app: string }) {
  return (
    <article className="gd-card print-sheet" id={`gd-${p.id}`}>
      <header>
        <div><span className="gd-kind">{p.kind}</span><h3>{p.title}</h3></div>
        <span className="gd-qty">{p.qty > 1 ? `make ${p.qty}` : 'make 1'}</span>
      </header>
      <p className="gd-summary">{p.summary}</p>
      <div className="gd-figs" dangerouslySetInnerHTML={{ __html: p.svg }} />
      <table className="gd-dims"><tbody>{p.dims.map((d) => <tr key={d.label}><th>{d.label}</th><td>{d.value}</td></tr>)}</tbody></table>
      {(p.table || p.dxf) && (
        <div className="gd-files mc-actions">
          {p.dxf && <button className="btn small" onClick={() => download(safe(p.dxf!.name), p.dxf!.text, 'application/dxf')}>Download outline (.dxf)</button>}
          {p.table && <button className="btn small" onClick={() => download(safe(p.table!.csvName), tableCsv(p.table!), 'text/csv')}>Download points (.csv)</button>}
        </div>
      )}
      {p.table && (
        <details className="gd-points">
          <summary>{p.table.title}</summary>
          <table className="compare-table"><thead><tr>{p.table.head.map((h) => <th key={h}>{h}</th>)}</tr></thead><tbody>{p.table.rows.map((r, i) => <tr key={i}>{r.map((c, j) => <td key={j} className="num">{c}</td>)}</tr>)}</tbody></table>
        </details>
      )}
      <div className={`gd-both ${show}`}>
        {show !== 'cad' && <Steps title="Build it for real" steps={p.real} tone="real" />}
        {show !== 'real' && <Steps title={`Model it in ${app}`} steps={p.cad} tone="cad" />}
      </div>
    </article>
  );
}

export default function GuideDialog() {
  const { open, tab, app: appId, show, setTab, setApp, setShow, closeDialog } = useGuide();
  const rocket = useDesign((s) => s.rocket);
  useEffect(() => { if (!open) return; const k = (e: KeyboardEvent) => e.key === 'Escape' && closeDialog(); window.addEventListener('keydown', k); return () => window.removeEventListener('keydown', k); }, [open, closeDialog]);
  const guide = useMemo(() => (open ? buildGuide(rocket, appId) : null), [open, rocket, appId]);
  if (!open || !guide) return null;

  const groups: Array<{ name: string; parts: GuidePart[] }> = [];
  for (const p of guide.parts) { const g = groups.find((x) => x.name === p.group); if (g) g.parts.push(p); else groups.push({ name: p.group, parts: [p] }); }
  const allCsv = () => {
    const rows = [['Part', 'Type', 'Make', 'Measurement', 'Value'].map(csvCell).join(',')];
    for (const p of guide.parts) for (const d of p.dims) rows.push([p.title, p.kind, String(p.qty), d.label, d.value].map(csvCell).join(','));
    download(`${safe(rocket.name || 'rocket')} measurements.csv`, rows.join('\r\n'), 'text/csv');
  };

  return (
    <div className="modal-back" onClick={closeDialog}>
      <div className="modal build-modal guide-modal" role="dialog" aria-modal="true" aria-label="Modelling guide" onClick={(e) => e.stopPropagation()}>
        <header className="modal-head">
          <div><h2>How to build and model it</h2><div className="muted small">{rocket.name}: every size, part by part, to build it for real and to model it in 3D.</div></div>
          <button className="btn" onClick={closeDialog}>Close</button>
        </header>
        <div className="tabs" role="tablist">
          {([['overview', 'Overview'], ['parts', 'Part by part'], ['start', 'Before you start']] as const).map(([id, label]) => <button key={id} role="tab" aria-selected={tab === id} onClick={() => setTab(id)}>{label}</button>)}
        </div>
        <div className="gd-controls">
          <label>3D program
            <select value={appId} onChange={(e) => setApp(e.target.value as typeof appId)}>{CAD_APPS.map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}</select>
          </label>
          <div className="seg" role="group" aria-label="What to show">
            {([['both', 'Both'], ['real', 'Real life'], ['cad', '3D model']] as const).map(([id, label]) => <button key={id} aria-pressed={show === id} className={show === id ? 'on' : ''} onClick={() => setShow(id)}>{label}</button>)}
          </div>
          <span className="spacer" />
          <button className="btn small" onClick={printOnly}>Print or save as PDF</button>
          <button className="btn small" onClick={allCsv}>All measurements (.csv)</button>
        </div>
        <div className="modal-body gd-body">
          <PrintHead what="Modelling guide" />
          {tab === 'overview' && (
            <>
              <section className="gd-card">
                <h3>The whole rocket</h3>
                <p className="gd-summary">{guide.total.parts} items to make. Overall length {guide.total.length}, widest part {guide.total.diameter}.</p>
                <div className="gd-figs" dangerouslySetInnerHTML={{ __html: guide.overviewSvg }} />
              </section>
              <section className="gd-card">
                <h3>Where each body part sits</h3>
                <p className="gd-summary">Measured in millimetres from the nose tip (the front of the rocket). Strap-on sets are measured from the front of the set.</p>
                <table className="compare-table gd-stations"><thead><tr><th>Part</th><th>Type</th><th className="num">Starts (mm)</th><th className="num">Ends (mm)</th><th className="num">Length (mm)</th></tr></thead>
                  <tbody>{guide.stations.map((s, i) => <tr key={i}><td><strong>{s.name}</strong></td><td>{s.kind}</td><td className="num">{s.from}</td><td className="num">{s.to}</td><td className="num">{s.length}</td></tr>)}</tbody></table>
                <p className="muted small">Next: open “Before you start” for tools and the build order, then “Part by part”, where each part has its drawing, every size and the steps.</p>
              </section>
            </>
          )}
          {tab === 'start' && (
            <section className="gd-card">
              <div className={`gd-both ${show}`}>
                {show !== 'cad' && <Steps title="Building it for real" steps={guide.setup.real} tone="real" />}
                {show !== 'real' && <Steps title={`Setting up ${guide.app.name}`} steps={guide.setup.cad} tone="cad" />}
              </div>
              <p className="muted small">These sizes come straight from your design. Check the first part you make against a ruler or calipers. The DXF outlines are plain millimetre line files, but I could not open them in every 3D program, so check the first import in yours.</p>
            </section>
          )}
          {tab === 'parts' && groups.map((g) => (
            <div key={g.name}>
              {groups.length > 1 && <h2 className="gd-group">{g.name}</h2>}
              {g.parts.map((p) => <PartCard key={p.id} p={p} show={show} app={guide.app.name} />)}
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
