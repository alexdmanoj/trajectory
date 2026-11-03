import { useDesign } from '../store/design';
import { useIssues } from './useIssues';
import { useUI } from '../store/ui';

const ICON = { error: '■', warn: '▲', info: 'ℹ', ok: '●' } as const;

/** Plain-English design checks with one-click fixes. */
export function Doctor() {
  const issues = useIssues();
  const problems = issues.filter((i) => i.severity === 'error' || i.severity === 'warn');
  const errors = issues.filter((i) => i.severity === 'error').length;

  return (
    <section className="doctor" aria-label="Design Doctor" data-tour="doctor">
      <div className="panel-head">
        <h2 className="panel-title">Design Doctor
          {problems.length > 0 ? <span className={`badge${errors ? '' : ' warn'}`}>{problems.length}</span> : <span className="badge ok">✓</span>}
        </h2>
      </div>
      <ul className="doctor-list">
        {issues.map((i) => (
          <li key={i.id} className={`issue ${i.severity}`}>
            <div className="issue-title"><span aria-hidden="true">{ICON[i.severity]}</span> {i.title}</div>
            <p>{i.detail}</p>
            {i.fixes && (
              <div className="issue-actions">
                {i.fixes.map((f) => (
                  <button key={f.label} className="btn small" onClick={() => {
                    if (f.ui) useUI.getState().openLibrary(f.ui);
                    if (f.apply) useDesign.getState().update(f.apply);
                  }}>{f.label}</button>
                ))}
              </div>
            )}
          </li>
        ))}
      </ul>
    </section>
  );
}
