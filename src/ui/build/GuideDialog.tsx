import { saveDrawingFile } from '../designIO';
import { useEffect, useMemo, useState } from 'react';
import { useSettings } from '../../store/settings';
import { printedInstructions } from '../../engine/assembly';
import { buildGuide, CAD_APPS, tableCsv, type GuidePart } from '../../engine/guide';
import { isGlider } from '../../engine/glider';
import { useDesign } from '../../store/design';
import { useGuide, type Show } from '../../store/guide';
import { PrintHead } from '../PrintHead';
import { Select } from '../Select';
import { download, downloadPrintFile, PRINT_KEYS, readPref } from './printDownload';

function printOnly() {
  document.body.classList.add('print-doc');
  window.print();
  setTimeout(() => document.body.classList.remove('print-doc'), 500);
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
          {p.outline && <button className="btn small" title="The outline at its true size, for a laser cutter, a craft cutting machine or a drawing program" onClick={() => download(safe(p.outline!.name), p.outline!.text, 'image/svg+xml')}>Download outline (.svg)</button>}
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
  const { open, tab: chosen, app: appId, show, setTab, setApp, setShow, closeDialog } = useGuide();
  const rocket = useDesign((s) => s.rocket), glider = isGlider(rocket), tab = glider && chosen === 'printed' ? 'overview' : chosen;
  const [bed, setBed] = useState(() => readPref(PRINT_KEYS.bed, '220'));
  const [text, setText] = useState(() => readPref(PRINT_KEYS.text, ''));
  const [textSize, setTextSize] = useState(() => readPref(PRINT_KEYS.size, '10'));
  const [reads, setReads] = useState(() => readPref(PRINT_KEYS.reads, 'up'));
  const [rod, setRod] = useState(() => readPref(PRINT_KEYS.rod, '3.2'));
  useEffect(() => { try { localStorage.setItem(PRINT_KEYS.text, text); localStorage.setItem(PRINT_KEYS.size, textSize); localStorage.setItem(PRINT_KEYS.reads, reads); localStorage.setItem(PRINT_KEYS.bed, bed); localStorage.setItem(PRINT_KEYS.rod, rod); } catch { /* ignore */ } }, [text, textSize, reads, bed, rod]);
  useEffect(() => { if (!open) return; const k = (e: KeyboardEvent) => e.key === 'Escape' && closeDialog(); window.addEventListener('keydown', k); return () => window.removeEventListener('keydown', k); }, [open, closeDialog]);
  const guide = useMemo(() => (open ? buildGuide(rocket, appId) : null), [open, rocket, appId]);
  const units = useSettings((st) => st.units);
  const printed = useMemo(() => (open && tab === 'printed' ? printedInstructions(rocket, units) : null), [open, tab, rocket, units]);
  if (!open || !guide) return null;

  const groups: Array<{ name: string; parts: GuidePart[] }> = [];
  for (const p of guide.parts) { const g = groups.find((x) => x.name === p.group); if (g) g.parts.push(p); else groups.push({ name: p.group, parts: [p] }); }
  const allCsv = () => {
    const rows = [['Part', 'Type', 'Make', 'Measurement', 'Value'].map(csvCell).join(',')];
    for (const p of guide.parts) for (const d of p.dims) rows.push([p.title, p.kind, String(p.qty), d.label, d.value].map(csvCell).join(','));
    download(`${safe(rocket.name || 'rocket')} measurements.csv`, rows.join('\r\n'), 'text/csv');
  };

  const printStl = (perPart = false) => downloadPrintFile(rocket, perPart, { bed, text, size: textSize, reads, rod });

  return (
    <div className="modal-back" onClick={closeDialog}>
      <div className="modal build-modal guide-modal" role="dialog" aria-modal="true" aria-label="Modelling guide" onClick={(e) => e.stopPropagation()}>
        <header className="modal-head">
          <div><h2>How to build and model it</h2><div className="muted small">{rocket.name}: every size, part by part, to build it for real and to model it in 3D.</div></div>
          <button className="btn" onClick={closeDialog}>Close</button>
        </header>
        <div className="tabs" role="tablist">
          {([['overview', 'Overview'], ['parts', 'Part by part'], ['start', 'Before you start'], ['printed', 'Printed rocket: assemble and launch']] as const).filter(([id]) => !glider || id !== 'printed').map(([id, label]) => <button key={id} role="tab" aria-selected={tab === id} onClick={() => setTab(id)}>{label}</button>)}
        </div>
        <div className="gd-controls">
          <div className="gd-row" role="group" aria-label="Instructions">
          <strong className="gd-row-name">Instructions</strong>
          <label>3D program
            <Select value={appId} onChange={(e) => setApp(e.target.value as typeof appId)}>{CAD_APPS.map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}</Select>
          </label>
          <div className="seg" role="group" aria-label="What to show">
            {([['both', 'Both'], ['real', 'Real life'], ['cad', '3D model']] as const).map(([id, label]) => <button key={id} aria-pressed={show === id} className={show === id ? 'on' : ''} onClick={() => setShow(id)}>{label}</button>)}
          </div>
          <span className="spacer" />
          <button className="btn small" onClick={printOnly}>Print or save as PDF</button>
          <button className="btn small" onClick={saveDrawingFile} title="The whole rocket on one A3 sheet, to scale, with every size">Design drawing (.svg)</button>
          <button className="btn small" onClick={allCsv}>All measurements (.csv)</button>
          </div>
          {glider ? <p className="gd-row muted small" style={{ margin: 0 }}>No 3D printing here: in solid plastic the wing would weigh about nine times what it does in light balsa, and it would not glide. The build sheet has full-size templates for cutting it out.</p> : <div className="gd-row" role="group" aria-label="3D printing">
          <strong className="gd-row-name">3D printing</strong>
          <label>Print bed
            <Select value={bed} onChange={(e) => setBed(e.target.value)} aria-label="Print bed size">
              <option value="180">Small (180 mm)</option><option value="220">Standard (220 mm)</option><option value="300">Large (300 mm)</option>
            </Select>
          </label>
          <label title="The hole in the launch lug is made to fit this rod, whatever size the lug is drawn at. Estes launch sets come with a 1/8 inch rod.">Launch rod
            <Select value={rod} onChange={(e) => setRod(e.target.value)} aria-label="Launch rod diameter">
              <option value="3.2">1/8 inch (3.2 mm)</option><option value="4.8">3/16 inch (4.8 mm)</option><option value="6.4">1/4 inch (6.4 mm)</option><option value="7.9">5/16 inch (7.9 mm)</option>
            </Select>
          </label>
          <label title="Raised lettering on the body tube, on the side opposite the launch lug. Leave empty for none.">Text on the rocket
            <input type="text" value={text} maxLength={40} placeholder="e.g. ASCENDER" onChange={(e) => setText(e.target.value)} aria-label="Text on the rocket" />
          </label>
          <label>Letter height
            <Select value={textSize} onChange={(e) => setTextSize(e.target.value)} aria-label="Letter height">
              <option value="6">Small letters (6 mm)</option><option value="10">Medium (10 mm)</option><option value="15">Large (15 mm)</option>
            </Select>
          </label>
          <label>Reads
            <Select value={reads} onChange={(e) => setReads(e.target.value)} aria-label="Which way the text reads">
              <option value="up">Up, tail to nose</option><option value="down">Down, nose to tail</option>
            </Select>
          </label>
          <span className="spacer" />
          <button className="btn small primary" onClick={() => printStl(false)} title="Every part in its printing position, laid out on the plate, as one STL: launch lug on the tube, joints that twist and lock, screw-in motor mount and cap, and your text">Print kit (.stl)</button>
          <button className="btn small" onClick={() => printStl(true)} title="The same parts, one STL file each in its printing position, in a zip">One file per part (.zip)</button>
          </div>}
        </div>
        <div className="modal-body gd-body">
          <PrintHead what="Modelling guide" />
          {tab === 'overview' && (
            <>
              <section className="gd-card">
                <h3>The whole {glider ? 'glider' : 'rocket'}</h3>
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
          {tab === 'printed' && printed && (
            <>
              <section className="gd-card">
                <h3>Printing, building and flying this rocket</h3>
                <p className="gd-summary">Written from your design, so it only mentions the parts this rocket has. Steps marked <strong>Important</strong> are about safety or about losing the rocket.</p>
                <table className="compare-table"><thead><tr><th>Printed part</th><th>What to know</th></tr></thead>
                  <tbody>{printed.pieces.map((p, i) => <tr key={i}><td><strong>{p.name}</strong></td><td>{p.note}</td></tr>)}</tbody></table>
              </section>
              {printed.sections.map((sec) => (
                <section className="gd-card" key={sec.id}>
                  <h3>{sec.title}</h3>
                  {sec.intro && <p className="gd-summary">{sec.intro}</p>}
                  <ol className="gd-steps-list">{sec.steps.map((st, i) => <li key={i}>{st.warn && <strong className="gd-warn">Important: </strong>}{st.text}</li>)}</ol>
                </section>
              ))}
              <p className="muted small">These are general guides for a hobby rocket. Print settings are starting points that were not tested on your printer. Follow your club’s safety code, and never fly a rocket you have not checked.</p>
            </>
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
