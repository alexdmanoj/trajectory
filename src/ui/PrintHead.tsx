import { useDesign } from '../store/design';

/** A heading that only shows on paper: which rocket this is and when it was printed. */
export function PrintHead({ what }: { what?: string }) {
  const name = useDesign((s) => s.rocket.name);
  return <div className="print-head"><span><strong>{name}</strong>{what ? ` · ${what}` : ''}</span><span>{new Date().toLocaleDateString(undefined, { year: 'numeric', month: 'long', day: 'numeric' })} · Trajectory</span></div>;
}
