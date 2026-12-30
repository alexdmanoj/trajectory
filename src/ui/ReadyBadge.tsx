import { StatusMark } from './Doctor';
import { useIssues } from './useIssues';
import { useReadiness } from './useReadiness';

const STATUS = { go: 'pass', check: 'warn', stop: 'fail', none: 'wait' } as const;

/**
 * "Is it safe to launch?" in the stats bar. Red means something is likely to go wrong; yellow means look at it first; green means nothing
 * was found (which is not a promise). Pressing it brings the Design Doctor into view.
 */
export function ReadyBadge({ onOpen }: { onOpen?: () => void }) {
  const info = useReadiness();
  const issues = useIssues(), problems = issues.filter((i) => i.severity === 'error' || i.severity === 'warn').length;
  const sub = info.level === 'go' ? (issues.some((i) => i.id === 'print-heavy') ? 'As drawn, not as a 3D print' : 'No problems found') : info.level === 'none' ? 'Choose a motor' : problems ? `${problems} to fix, see Design Doctor` : info.why;
  return (
    <button className={`stat ready ready-${info.level}`} onClick={onOpen} title={`${info.why} Show the Design Doctor.`} aria-label={`${info.title}. ${info.why}`}>
      <div className="stat-label">Ready to launch?</div>
      <div className="stat-value"><StatusMark status={STATUS[info.level]} /> {info.title}</div>
      <div className="stat-sub">{sub}</div>
    </button>
  );
}
