import { useEffect } from 'react';
import { makeFmt } from '../../engine/fmt';
import { roughSpeed } from '../../engine/health';
import { asPrinted, type PrintNumbers } from '../../engine/printCheck';
import { useDesign } from '../../store/design';
import { useGuide } from '../../store/guide';
import { usePrint } from '../../store/print';
import { useSettings } from '../../store/settings';
import { useToast } from '../../store/toast';

/** Shown instead of the download when the printed rocket would not pass the checks: the design on screen can be light card and balsa, and the print never is. */
export default function PrintCheckDialog() {
  const ask = usePrint((s) => s.ask), units = useSettings((s) => s.units), th = useSettings((s) => s.thresholds);
  const close = () => usePrint.setState({ ask: null });
  useEffect(() => {
    const k = (e: KeyboardEvent) => { if (e.key === 'Escape') { e.stopImmediatePropagation(); close(); } }; // only this window, not one that is open under it
    window.addEventListener('keydown', k, true); return () => window.removeEventListener('keydown', k, true);
  }, []);
  if (!ask) return null;
  const { drawn, printed, level, problems, weight } = ask.verdict, f = makeFmt(units);
  const speed = (v: number | null) => (v === null ? '—' : roughSpeed(units, v));
  const rows: Array<[string, (n: PrintNumbers) => string, boolean]> = [
    ['Takeoff weight', (n) => f.mass(n.mass), problems.some((p) => p.startsWith('Too heavy'))],
    ['Stability', (n) => `${n.margin.toFixed(2)} cal`, printed.margin < th.minMargin],
    ['Speed off the rail', (n) => speed(n.rail), printed.rail !== null && printed.rail < th.railMin],
    ['Highest point', (n) => (n.apogee === null ? '—' : f.dist(n.apogee)), false],
    ['Landing speed', (n) => speed(n.landing), printed.landing !== null && printed.landing > th.landingWarn],
  ];
  const fix = () => {
    useDesign.getState().update((d) => { Object.assign(d, asPrinted(d, weight)); });
    close(); useGuide.getState().closeDialog();
    useToast.getState().show('This design now has its printed weights. The Design Doctor shows what to fix. Undo (Ctrl+Z) takes it back.', 'ok', 9000);
  };
  return (
    <div className="modal-back" onClick={close}>
      <div className="modal small-modal print-check" role="dialog" aria-modal="true" aria-labelledby="print-check-title" onClick={(e) => e.stopPropagation()}>
        <header className="modal-head">
          <div><h2 id="print-check-title">{level === 'stop' ? 'The print would not be ready to launch' : 'Check this print before launching it'}</h2><div className="muted small">{ask.name}</div></div>
          <button className="btn" onClick={close}>Close</button>
        </header>
        <div className="modal-body">
          <p>Printed parts are heavier than this drawing. Every wall is at least {f.small(0.0012)} of solid plastic, and the kit adds a motor mount, a screw cap and locking joints.</p>
          <table className="pc-table">
            <thead><tr><th scope="col"><span className="sr-only">Number</span></th><th scope="col">As drawn</th><th scope="col">As printed</th></tr></thead>
            <tbody>{rows.map(([label, show, bad]) => <tr key={label}><th scope="row">{label}</th><td>{show(drawn)}</td><td className={bad ? 'bad' : undefined}>{show(printed)}</td></tr>)}</tbody>
          </table>
          <h3>What to fix</h3>
          <ul className="pc-list">{problems.map((p) => <li key={p}>{p}</li>)}</ul>
          <p className="muted small">The printed weight is for solid PLA, so a print with little infill can be lighter. Weigh the finished rocket, motor included, before you fly it.</p>
          <div className="mc-actions">
            <button className="btn primary" onClick={fix} title="Gives this design the weights of its print, so the Design Doctor can suggest fixes">Fix it first</button>
            <button className="btn" onClick={() => { close(); ask.save(); }}>Download anyway</button>
          </div>
        </div>
      </div>
    </div>
  );
}
