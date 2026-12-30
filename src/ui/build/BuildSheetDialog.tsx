import { useEffect, useMemo } from 'react';
import { finTemplate, markingStrip, pagesNeeded, partsList, suppliesFor, toCsv, totalCost, type Priced } from '../../engine/buildsheet';
import { isGlider } from '../../engine/glider';
import type { BodyTube, FinSet } from '../../engine/model';
import { useBuild } from '../../store/build';
import { useDesign } from '../../store/design';
import { PrintHead } from '../PrintHead';
import { useSettings } from '../../store/settings';

const NONE: Record<string, Priced> = {};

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

function Parts() {
  const rocket = useDesign((s) => s.rocket);
  const units = useSettings((s) => s.units);
  const stored = useBuild((s) => s.info[rocket.id]);
  const info = stored ?? NONE;
  const setInfo = useBuild((s) => s.setInfo);
  const rows = useMemo(() => partsList(rocket, units), [rocket, units]);
  const supplies = useMemo(() => suppliesFor(rocket, units), [rocket, units]);
  const total = totalCost(rows, supplies, info);
  const mass = rows.reduce((s, r) => s + r.massG * (r.kind === 'Fins' ? r.qty : 1), 0);
  const priceInput = (key: string) => (
    <input className="price" type="number" min={0} step={0.01} inputMode="decimal" placeholder="0.00" aria-label="Price" value={info[key]?.price ?? ''}
      onChange={(e) => setInfo(rocket.id, key, { price: e.target.value === '' ? undefined : Math.max(0, parseFloat(e.target.value) || 0) })} />
  );
  const supplier = (key: string) => <input className="supplier" placeholder="Shop or link" aria-label="Supplier" value={info[key]?.supplier ?? ''} onChange={(e) => setInfo(rocket.id, key, { supplier: e.target.value })} />;
  return (
    <>
      <div className="mc-actions">
        <button className="btn small" onClick={printOnly}>Print</button>
        <button className="btn small" onClick={() => download(`${rocket.name || 'rocket'} parts.csv`, toCsv(rows, supplies, info), 'text/csv')}>Download CSV</button>
      </div>
      <table className="compare-table bom">
        <thead><tr><th>Part</th><th>Qty</th><th>Size</th><th>Material</th><th className="num">Mass</th><th>Price</th><th>Supplier</th></tr></thead>
        <tbody>
          {rows.map((r) => (
            <tr key={r.key}>
              <td><strong>{r.name}</strong>{r.name.toLowerCase() !== r.kind.toLowerCase() && <small className="muted"> {r.kind}</small>}</td><td>{r.qty}</td><td>{r.size}</td><td>{r.material}</td>
              <td className="num">{units === 'imperial' ? `${(r.massG * (r.kind === 'Fins' ? r.qty : 1) / 28.3495).toFixed(2)} oz` : `${(r.massG * (r.kind === 'Fins' ? r.qty : 1)).toFixed(1)} g`}</td><td>{priceInput(r.key)}</td><td>{supplier(r.key)}</td>
            </tr>
          ))}
        </tbody>
        <tfoot><tr><td colSpan={4}>Rocket without supplies</td><td className="num">{units === 'imperial' ? `${(mass / 28.3495).toFixed(1)} oz` : `${mass.toFixed(0)} g`}</td><td colSpan={2} /></tr></tfoot>
      </table>
      <h3 className="sub">Also needed</h3>
      <table className="compare-table bom">
        <thead><tr><th>Item</th><th>How much</th><th>Notes</th><th>Price</th><th>Supplier</th></tr></thead>
        <tbody>{supplies.map((s) => <tr key={s.key}><td>{s.name}</td><td>{s.qty}</td><td className="muted small">{s.note}</td><td>{priceInput(s.key)}</td><td>{supplier(s.key)}</td></tr>)}</tbody>
      </table>
      <p className="bom-total">Total of the prices you entered: <strong>{total.toFixed(2)}</strong> <span className="muted small">(each price is for the whole row, in your own currency)</span></p>
      <p className="muted small">Prices and shops are yours to fill in: this app does not know current prices. Masses are calculated from the design and material densities, so a real part can differ.</p>
    </>
  );
}

function Fins() {
  const rocket = useDesign((s) => s.rocket);
  const units = useSettings((s) => s.units);
  const fins = rocket.stages.flatMap((s) => s.components.flatMap((p) => p.children)).filter((c): c is FinSet => c.type === 'fins');
  if (!fins.length) return <p className="muted">This design has no fins yet.</p>;
  return (
    <>
      <div className="mc-actions"><button className="btn small" onClick={printOnly}>Print at 100%</button></div>
      <p className="muted small">Print at <strong>actual size (100%)</strong>, not “fit to page”. Check that the bar measures 50 mm, then cut the paper out and trace it onto your fin material. {isGlider(rocket) ? 'Each sheet is one half: turn the paper over for the other side. The grain runs from the body to the tip.' : 'Lay out the grain along the root edge where you can.'}</p>
      {fins.map((f) => {
        const d = finTemplate(f, units);
        const pages = pagesNeeded(d);
        return (
          <section key={f.id} className="print-sheet">
            {pages > 1 && <p className="issue-inline warn">This fin does not fit one page at full size (about {pages} pages). Tape the pages together, or draw it from the dimensions.</p>}
            <div className="fin-drawing" dangerouslySetInnerHTML={{ __html: d.svg }} />
          </section>
        );
      })}
    </>
  );
}

function Marking() {
  const rocket = useDesign((s) => s.rocket);
  const tube = rocket.stages.flatMap((s) => s.components).find((c): c is BodyTube => c.type === 'tube' && c.children.some((k) => k.type === 'fins'));
  const fins = tube?.children.find((c): c is FinSet => c.type === 'fins');
  if (isGlider(rocket)) return <p className="muted">A glider needs no marking strip: its wing, tailplane and fin go straight on the fuselage. “How to build and model it” has the distances from the nose.</p>;
  if (!tube || !fins) return <p className="muted">The marking strip needs a body tube with fins on it.</p>;
  const lug = tube.children.some((c) => c.type === 'lug');
  const d = markingStrip(tube.outerDiameter, fins.count, lug);
  const pages = pagesNeeded(d);
  return (
    <>
      <div className="mc-actions"><button className="btn small" onClick={printOnly}>Print at 100%</button></div>
      <p className="muted small">Print at <strong>actual size (100%)</strong>, cut the strip out, wrap it around the tube with the edges meeting, and mark each line on the tube. Then use a straight edge (a door frame or an angle) to draw lines along the tube, and glue the fins on them.</p>
      {pages > 1 && <p className="issue-inline warn">This strip is wider than one page. Use a long strip of paper and measure {(Math.PI * tube.outerDiameter * 1000).toFixed(1)} mm instead.</p>}
      <section className="print-sheet"><div className="fin-drawing" dangerouslySetInnerHTML={{ __html: d.svg }} /></section>
    </>
  );
}

export default function BuildSheetDialog() {
  const { open, tab, setTab, closeDialog } = useBuild();
  const name = useDesign((s) => s.rocket.name);
  useEffect(() => { if (!open) return; const k = (e: KeyboardEvent) => e.key === 'Escape' && closeDialog(); window.addEventListener('keydown', k); return () => window.removeEventListener('keydown', k); }, [open, closeDialog]);
  if (!open) return null;
  return (
    <div className="modal-back" onClick={closeDialog}>
      <div className="modal build-modal" role="dialog" aria-modal="true" aria-label="Build sheet" onClick={(e) => e.stopPropagation()}>
        <header className="modal-head"><div><h2>Build sheet</h2><div className="muted small">{name}: parts list, full-size fin templates and a marking guide.</div></div><button className="btn" onClick={closeDialog}>Close</button></header>
        <div className="tabs" role="tablist">
          {([['parts', 'Parts and cost'], ['fins', 'Fin templates'], ['marking', 'Marking guide']] as const).map(([id, label]) => <button key={id} role="tab" aria-selected={tab === id} onClick={() => setTab(id)}>{label}</button>)}
        </div>
        <div className="modal-body"><PrintHead what="Build sheet" />{tab === 'parts' ? <Parts /> : tab === 'fins' ? <Fins /> : <Marking />}</div>
      </div>
    </div>
  );
}
