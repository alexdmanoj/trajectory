import { Fragment, type ReactNode } from 'react';
import type { Maths, Sum } from './equations';

/** Sets a formula in ordinary page text, small and sharp. Each piece carries its place in line (`--n`), so they can arrive one by one. */
function Line({ items, from }: { items: Maths[]; from: number }) {
  let n = from;
  const set = (list: Maths[]): ReactNode => list.map((m, i) => {
    if (typeof m === 'string') return <span key={i} className={/^[A-Za-zρθ]$|^SM$/.test(m) ? 'wk-t var' : 'wk-t'} style={{ ['--n' as string]: n++ }}><span>{m}</span></span>;
    if ('low' in m) return <sub key={i}>{m.low}</sub>;
    if ('high' in m) return <sup key={i}>{m.high}</sup>;
    if ('root' in m) return <span key={i} className="wk-root"><svg viewBox="0 0 10 24" preserveAspectRatio="none" aria-hidden="true"><path d="M0 14 L3 12 L6 23 L10 0.8" vectorEffect="non-scaling-stroke" /></svg><span>{set(m.root)}</span></span>;
    if ('over' in m) return <span key={i} className="wk-frac"><span>{set(m.over)}</span><span>{set(m.under)}</span></span>;
    return <Fragment key={i} />;
  });
  return <>{set(items)}</>;
}

/** The sum for one moment of the flight: the formula, and under it the rocket's own numbers rolling into the same places, then the answer. */
export function Worked({ sum }: { sum: Sum }) {
  return (
    <div className="wk" role="group" aria-label={sum.spoken}>
      <div className="wk-in" aria-hidden="true">
        <span className="wk-row wk-sym"><Line items={sum.left} from={0} /></span><span className="wk-eq">=</span><span className="wk-row wk-sym"><Line items={sum.formula} from={1} /></span>
        <span className="wk-gap" /><span className="wk-eq wk-eq2">=</span><span className="wk-row wk-num"><Line items={sum.filled} from={0} /></span>
        <span className="wk-gap" /><span className="wk-eq wk-eq2">=</span><span className="wk-ans"><strong>{sum.answer}</strong> <span>{sum.note}</span></span>
      </div>
    </div>
  );
}
