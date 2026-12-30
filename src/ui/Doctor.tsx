import { useEffect, useMemo, useState } from 'react';
import { changes, compareCells, fixAll, healthChecks, numbersOf, sideEffects, sortChecks, type Change, type Check, type Numbers, type Status } from '../engine/health';
import { simulateFlight } from '../engine/flight';
import type { Fix, Issue } from '../engine/doctor';
import type { Rocket } from '../engine/model';
import { useChecks } from '../store/checks';
import { useDesign } from '../store/design';
import { useSettledRocket } from '../store/drag';
import { useFlight } from '../store/flight';
import { usePrint } from '../store/print';
import { flightOptions } from '../store/launch';
import { useSettings } from '../store/settings';
import { useUI } from '../store/ui';
import { Meter } from './Meter';
import { useIssues } from './useIssues';
import { useReadiness } from './useReadiness';

const simulate = (r: Rocket) => simulateFlight(r, flightOptions());
const WORD: Record<Status, string> = { fail: 'Fix', warn: 'Check', note: 'Note', pass: 'Passes', wait: 'Not checked yet' };

export function StatusMark({ status }: { status: Status }) {
  return (
    <svg className={`mark-${status}`} viewBox="0 0 16 16" width="16" height="16" role="img" aria-label={WORD[status]}>
      {status === 'fail' && <><circle cx="8" cy="8" r="7.5" /><path className="glyph" d="M5.2 5.2l5.6 5.6M10.8 5.2l-5.6 5.6" /></>}
      {status === 'warn' && <><path d="M8 .8l7.6 13.7H.4z" /><path className="glyph" d="M8 6v3.6M8 12v.2" /></>}
      {status === 'note' && <><circle cx="8" cy="8" r="7.5" /><path className="glyph" d="M8 7.4V12M8 4.4v.2" /></>}
      {status === 'pass' && <><circle cx="8" cy="8" r="7.5" /><path className="glyph" d="M4.6 8.3l2.3 2.3 4.5-4.8" /></>}
      {status === 'wait' && <circle className="ring" cx="8" cy="8" r="6.5" />}
    </svg>
  );
}

interface Preview { rocket: Rocket; key: string; before: Numbers; after: Array<Numbers | null> }

/** What each fix would give, worked out by flying a copy of the rocket with the fix applied. Done after the panel has drawn. */
function usePreviews(rocket: Rocket, fixes: Fix[]): Preview | null {
  const th = useSettings((s) => s.thresholds);
  const [out, setOut] = useState<Preview | null>(null);
  const key = fixes.map((f) => f.label).join('|');
  useEffect(() => {
    const t = setTimeout(() => {
      try {
        const before = numbersOf(rocket, simulate(rocket), th);
        setOut({ rocket, key, before, after: fixes.map((fix) => {
          if (!fix.apply) return null;
          const copy = structuredClone(rocket);
          fix.apply(copy);
          return numbersOf(copy, simulate(copy), th);
        }) });
      } catch { setOut(null); }
    }, 60);
    return () => clearTimeout(t);
  }, [rocket, key]); // eslint-disable-line react-hooks/exhaustive-deps
  return out && out.rocket === rocket && out.key === key ? out : null; // never show one design's numbers against another
}

const ChangeList = ({ list }: { list: Change[] }) => (
  <dl className="dr-changes">
    {list.map((c) => <div key={c.label}><dt>{c.label}</dt><dd>{c.from} <span aria-label="becomes">→</span> <strong>{c.to}</strong></dd></div>)}
  </dl>
);

/** Several ways to put the same thing right, with what each one gives, side by side. The first changes the rocket the least. */
function Choices({ fixes, preview, onApply }: { fixes: Fix[]; preview: Preview | null; onApply: (fix: Fix) => void }) {
  const th = useSettings((s) => s.thresholds);
  const units = useSettings((s) => s.units);
  const cells = (n: Numbers | null | undefined) => (n ? compareCells(n, units) : ['…', '…', '…']).map((t, i) => <td key={i}>{t}</td>);
  return (
    <table className="dr-compare" aria-busy={!preview}>
      <caption className="sr-only">Ways to fix this, with the stability, height and weight each one gives</caption>
      <thead><tr><th scope="col"><span className="sr-only">Choice</span></th><th scope="col">Stability</th><th scope="col">Height</th><th scope="col">Weight</th></tr></thead>
      <tbody><tr className="dr-now"><th scope="row">Now</th>{cells(preview?.before)}</tr></tbody>
      {fixes.map((fix, n) => {
        const after = preview?.after[n];
        return (
          <tbody key={fix.label}>
            <tr className="dr-choice"><th colSpan={4} scope="rowgroup"><button className={`btn small${n === 0 ? ' primary' : ''}`} onClick={() => onApply(fix)}>{fix.label}</button></th></tr>
            <tr className="dr-nums"><td>{n === 0 ? 'Suggested' : ''}</td>{cells(after)}</tr>
            {after && sideEffects(preview!.before, after, th, units).map((t) => <tr className="dr-side" key={t}><td colSpan={4}>{t}</td></tr>)}
          </tbody>
        );
      })}
    </table>
  );
}

function Finding({ issue, rocket, showTitle, onApply }: { issue: Issue; rocket: Rocket; showTitle: boolean; onApply: (fix: Fix) => void }) {
  const units = useSettings((s) => s.units);
  const fixes = issue.fixes ?? [];
  const preview = usePreviews(rocket, fixes);
  const compare = fixes.length > 1 && fixes.every((f) => f.apply);
  return (
    <div className="dr-finding">
      {showTitle && <h4>{issue.title}</h4>}
      <p>{issue.detail}</p>
      {compare ? <Choices fixes={fixes} preview={preview} onApply={onApply} /> : fixes.map((fix, n) => {
        const after = preview?.after[n];
        const list = after ? changes(preview!.before, after, units) : [];
        return (
          <div className="dr-fix" key={fix.label}>
            <button className={`btn small${n === 0 && fix.apply ? ' primary' : ''}`} onClick={() => onApply(fix)}>{fix.label}</button>
            {fix.apply && (after ? list.length > 0 && <ChangeList list={list} /> : <span className="dr-working">Working out what this changes…</span>)}
          </div>
        );
      })}
    </div>
  );
}

/** A finding whose title only repeats the row's own number ("Stability is -0.36 cal" under "Stability -0.36 cal") is not printed twice. */
const repeats = (i: Issue, c: Check) => { const n = parseFloat(c.value); return Number.isFinite(n) && (i.id === 'unstable' || i.id === 'overstable' || i.id.startsWith('chute-') || i.id === 'rail' || i.id === 'twr' || i.id === 'flutter' || i.id === 'drift'); };

function Row({ check, open, onToggle, rocket, onApply }: { check: Check; open: boolean; onToggle: () => void; rocket: Rocket; onApply: (fix: Fix) => void }) {
  const bad = check.status === 'fail' || check.status === 'warn';
  const selected = useDesign((s) => s.selectedId);
  return (
    <li className={`dr-row is-${check.status}${open ? ' open' : ''}`}>
      <button className="dr-head" aria-expanded={open} onClick={onToggle}>
        <StatusMark status={check.status} />
        <span className="dr-label">{check.label}</span>
        <span className="dr-value">{check.value}</span>
      </button>
      {(open || bad) && check.meter && <div className="dr-meter"><Meter {...check.meter} ticks={open} /></div>}
      {open && (
        <div className="dr-body">
          {check.target && <p className="dr-target">Wanted: {check.target}</p>}
          {check.why && <p>{check.why}</p>}
          {check.issues.map((i) => <Finding key={i.id} issue={i} rocket={rocket} showTitle={check.issues.length > 1 || !repeats(i, check)} onApply={onApply} />)}
          {!check.issues.length && check.status === 'wait' && <p>This needs a flight to measure. Choose a motor that can lift the rocket.</p>}
          {!check.issues.length && check.status === 'pass' && <p>Nothing to change here.</p>}
          {check.partId && <button className="link small" disabled={selected === check.partId} onClick={() => useDesign.getState().select(check.partId!)}>{selected === check.partId ? 'Highlighted on the drawing' : 'Highlight the part on the drawing'}</button>}
        </div>
      )}
    </li>
  );
}

interface Done { title: string; list: string[]; diff: Change[]; rocket: Rocket | null }

/** The Design Doctor: every check it makes, what it measured, and fixes that say what they will change before you press them. */
export function Doctor() {
  const issues = useIssues();
  const rocket = useSettledRocket();
  const flight = useFlight((s) => s.result);
  const th = useSettings((s) => s.thresholds);
  const units = useSettings((s) => s.units);
  const ready = useReadiness();
  const print = usePrint((s) => (s.verdict?.differs && s.verdict.level !== 'none' ? s.verdict.printed.mass : null));
  const checks = useMemo(() => sortChecks(healthChecks(rocket, flight, th, units, issues, print)), [rocket, flight, th, units, issues, print]);
  const firstProblem = checks.find((c) => c.status === 'fail' || c.status === 'warn')?.id ?? null;
  // undefined: follow the worst problem. null: the person closed everything.
  const [chosen, setChosen] = useState<string | null | undefined>(undefined);
  const openId = chosen === undefined ? firstProblem : chosen;
  const [done, setDone] = useState<Done | null>(null);
  const [busy, setBusy] = useState(false);

  const problems = issues.filter((i) => i.severity === 'error' || i.severity === 'warn');
  const fixable = problems.filter((i) => i.fixes?.some((f) => f.apply)).length;
  const notes = issues.filter((i) => i.severity === 'info').length;
  const passed = checks.filter((c) => c.status === 'pass').length;
  const counts = [problems.length ? `${problems.length} to fix` : '', notes ? `${notes} ${notes === 1 ? 'note' : 'notes'}` : '', `${passed} of ${checks.length} pass`].filter(Boolean).join(', ');

  const apply = (fix: Fix) => {
    if (fix.ui) { useUI.getState().openLibrary(fix.ui); return; }
    if (!fix.apply) return;
    const before = numbersOf(rocket, simulate(rocket), th);
    useDesign.getState().update(fix.apply);
    const next = useDesign.getState().rocket;
    setDone({ title: fix.label, list: [], diff: changes(before, numbersOf(next, simulate(next), th), units), rocket: next });
    setChosen(undefined);
  };

  const applyAll = () => {
    setBusy(true);
    setTimeout(() => { // let the button say it is working first
      const start = useDesign.getState().rocket;
      const run = fixAll(start, simulate, th, units);
      if (run.applied.length) {
        const before = numbersOf(start, simulate(start), th);
        useDesign.getState().update((d) => { Object.assign(d, structuredClone(run.rocket)); });
        const next = useDesign.getState().rocket;
        const left = run.remaining.length;
        setDone({ title: left ? `Applied ${run.applied.length}, ${left} still need your choice` : `Applied ${run.applied.length} ${run.applied.length === 1 ? 'fix' : 'fixes'}`, list: run.applied, diff: changes(before, numbersOf(next, simulate(next), th), units), rocket: next });
      } else setDone({ title: 'No automatic change would make this better', list: [], diff: [], rocket: start });
      setChosen(undefined);
      setBusy(false);
    }, 40);
  };

  const live = useDesign((s) => s.rocket);
  const showDone = done && done.rocket === live;

  return (
    <section className="doctor" aria-label="Design Doctor" data-tour="doctor">
      <div className={`dr-verdict level-${ready.level}`} role="status" aria-live="polite">
        <span className="dr-name">Design Doctor</span>
        <h2>{ready.title}</h2>
        <p>{ready.level === 'none' ? ready.why : counts}</p>
        {ready.level === 'go' && issues.some((i) => i.id === 'print-heavy') && <p>As drawn. A 3D print of it would not be.</p>}
        {fixable > 0 && <button className="btn primary dr-all" disabled={busy} onClick={applyAll}>{busy ? 'Applying…' : fixable === 1 ? 'Apply the suggested fix' : `Apply all ${fixable} suggested fixes`}</button>}
      </div>

      {showDone && (
        <div className="dr-done" role="status">
          <div className="dr-done-head"><strong>{done.title}</strong>{done.diff.length > 0 && <button className="link small" onClick={() => { useDesign.getState().undo(); setDone(null); }}>Undo</button>}</div>
          {done.list.length > 0 && <ul>{done.list.map((t, i) => <li key={i}>{t}</li>)}</ul>}
          {done.diff.length > 0 && <ChangeList list={done.diff} />}
        </div>
      )}

      <ul className="dr-list">
        {checks.map((c) => <Row key={c.id} check={c} rocket={rocket} onApply={apply} open={openId === c.id} onToggle={() => setChosen(openId === c.id ? null : c.id)} />)}
      </ul>

      <div className="dr-foot">
        <p>These checks are estimates. They do not replace careful building, test flights or your club’s safety code.</p>
        <button className="link small" onClick={() => useChecks.getState().openDialog('design')}>Fin strength, certification and launch checklist</button>
      </div>
    </section>
  );
}
