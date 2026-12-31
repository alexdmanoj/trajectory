import { Fragment, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { authConfigured, config } from '../../auth/config';
import type { AccountRecord, OwnedDoc } from '../../auth/records';
import type { ProjectLevel, ProjectStatus } from '../../engine/projectStatus';
import { makeFmt } from '../../engine/fmt';
import { useAccount } from '../../store/account';
import { useSettings } from '../../store/settings';
import { StatusMark } from '../Doctor';
import { PageShell } from '../pages/PageShell';
import { Select } from '../Select';
import { checkProjects } from './checker';
import { ago, countLevels, inWords, labelOf, LEVELS, peopleOf, startedPerWeek, titleOf, usedWithin, type Counts, type Person, type Project, type Week } from './summary';
import './admin.css';

const MARK = { go: 'pass', check: 'warn', stop: 'fail', started: 'wait', unread: 'note' } as const satisfies Record<ProjectLevel, string>;
const PAGE = 100;

/**
 * For the people who run Trajectory: who uses it, and how their projects are doing. This page only shows what the database hands over,
 * and the database hands it to admins alone (firestore.rules), so hiding or showing anything here is not what keeps it private.
 */
export default function AdminPage() {
  const user = useAccount((s) => s.user);
  const ready = useAccount((s) => s.ready);
  const [allowed, setAllowed] = useState<{ uid: string; yes: boolean } | 'failed' | null>(null);
  const [slow, setSlow] = useState(false);

  useEffect(() => { void useAccount.getState().wake().then(() => { if (!useAccount.getState().ready) setTimeout(() => setSlow(true), 6000); }); }, []);
  const ask = useCallback(() => {
    const uid = useAccount.getState().user?.uid;
    if (!uid) return;
    setAllowed(null);
    useAccount.getState().checkAdmin().then((yes) => setAllowed({ uid, yes }), () => setAllowed('failed'));
  }, []);
  useEffect(ask, [ask, user?.uid]);

  const page = (lede: string, body: React.ReactNode) => <PageShell title="Admin panel" lede={lede}>{body}</PageShell>;
  if (!authConfigured) return page('Accounts are not set up on this copy of Trajectory, so there is nothing to show.', null);
  if (!ready) return page(slow ? 'Sign-in couldn’t load. Check your internet, then reload the page.' : 'One moment…', null);
  if (!user) return page('Sign in with an admin account to open this page.', <div className="adm"><button className="btn primary" onClick={() => useAccount.getState().open()}>Sign in</button></div>);
  if (allowed === 'failed') return page('Couldn’t check whether this account is an admin. Check your internet and try again.', <div className="adm"><button className="btn" onClick={ask}>Try again</button></div>);
  if (!allowed || allowed.uid !== user.uid) return page('One moment…', null);
  if (!allowed.yes) return page('This page is only for the people who run Trajectory.', <NotAdmin uid={user.uid} email={user.email || user.name} />);
  return page('Who uses Trajectory, and how their projects are going.', <Panel key={user.uid} me={user.uid} />);
}

function NotAdmin({ uid, email }: { uid: string; email: string }) {
  const [copied, setCopied] = useState(false);
  return (
    <div className="adm">
      <p>You’re signed in as {email}, which is not on the list of admins.</p>
      <p>If you run this site, add this account ID to the <code>admins</code> list in Firebase, then reload the page.</p>
      <p className="adm-id"><code>{uid}</code> <button className="btn small" onClick={() => { void navigator.clipboard?.writeText(uid).then(() => setCopied(true), () => {}); }}>{copied ? 'Copied' : 'Copy account ID'}</button></p>
    </div>
  );
}

interface Everyone { accounts: AccountRecord[]; projects: OwnedDoc[]; cut: boolean; at: number }

function Panel({ me }: { me: string }) {
  const units = useSettings((s) => s.units);
  const [all, setAll] = useState<Everyone | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [status, setStatus] = useState<ReadonlyMap<string, ProjectStatus>>(new Map());
  const [tab, setTab] = useState<'accounts' | 'projects'>('accounts');
  const [q, setQ] = useState('');
  const [who, setWho] = useState<'all' | 'week' | 'none' | 'stuck'>('all');
  const [level, setLevel] = useState<'all' | ProjectLevel>('all');
  const [sort, setSort] = useState<'seen' | 'joined' | 'projects'>('seen');
  const [open, setOpen] = useState<ReadonlySet<string>>(new Set());
  const [most, setMost] = useState(PAGE);
  const here = useRef(true);
  useEffect(() => { here.current = true; return () => { here.current = false; }; }, []);

  const load = useCallback(() => {
    setLoading(true); setError(null);
    useAccount.getState().readEveryone().then(
      (r) => { if (here.current) { setAll({ ...r, at: Date.now() }); setLoading(false); } },
      (e: { code?: string }) => { if (here.current) { setLoading(false); setError(e?.code === 'permission-denied' ? 'The database refused. Make sure the newest rules are published in Firebase.' : 'Couldn’t load the accounts. Check your internet and try again.'); } },
    );
  }, []);
  useEffect(load, [load]);

  // statuses arrive one by one; they are shown a handful at a time so the page is not redrawn for each
  useEffect(() => {
    if (!all) return;
    const now = new Map<string, ProjectStatus>();
    let timer: ReturnType<typeof setTimeout> | undefined;
    const show = () => { timer = undefined; setStatus(new Map(now)); };
    const stop = checkProjects(all.projects, (key, s) => { now.set(key, s); timer ??= setTimeout(show, 120); });
    return () => { stop(); clearTimeout(timer); };
  }, [all]);

  const people = useMemo(() => (all ? peopleOf(all.accounts, all.projects, status) : []), [all, status]);
  const projects = useMemo(() => people.flatMap((p) => p.projects), [people]);
  const owner = useMemo(() => new Map(people.map((p) => [p.uid, p])), [people]);
  const counts = useMemo(() => countLevels(projects), [projects]);
  const weeks = useMemo(() => startedPerWeek(projects), [projects]);
  const checked = projects.filter((p) => p.status).length;

  const s = q.trim().toLowerCase();
  const about = (p: Person) => `${p.name} ${p.email} ${p.uid}`.toLowerCase();
  const list = useMemo(() => people
    .filter((p) => (who === 'week' ? usedWithin(p, 7) : who === 'none' ? !p.projects.length : who === 'stuck' ? p.projects.some((x) => x.status?.level === 'stop') : true))
    .filter((p) => !s || about(p).includes(s) || p.projects.some((x) => x.status?.name.toLowerCase().includes(s)))
    .sort(sort === 'joined' ? (a, b) => (b.joined ?? 0) - (a.joined ?? 0) : sort === 'projects' ? (a, b) => b.projects.length - a.projects.length : (a, b) => b.seen - a.seen), [people, who, s, sort]);
  const rockets = useMemo(() => projects
    .filter((p) => level === 'all' || p.status?.level === level)
    .filter((p) => !s || `${p.status?.name ?? ''} ${p.status?.motor ?? ''}`.toLowerCase().includes(s) || about(owner.get(p.uid)!).includes(s))
    .sort((a, b) => b.savedAt - a.savedAt), [projects, level, s, owner]);
  useEffect(() => setMost(PAGE), [tab, s, who, level, sort]);

  if (!all) {
    return (
      <div className="adm" role="status">
        <p>{error ?? 'Loading the accounts…'}</p>
        {error && <button className="btn" onClick={load} disabled={loading}>Try again</button>}
      </div>
    );
  }
  const total = tab === 'accounts' ? list.length : rockets.length;
  const toggle = (uid: string) => setOpen((o) => { const n = new Set(o); if (!n.delete(uid)) n.add(uid); return n; });
  const showLevel = (l: ProjectLevel) => { setTab('projects'); setLevel(l); };

  return (
    <div className="adm">
      <div className="adm-bar">
        <span className="muted" role="status">{error ?? (loading ? 'Refreshing…' : checked < projects.length ? `Checking projects, ${checked} of ${projects.length}` : `Up to date at ${new Date(all.at).toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' })}`)}</span>
        <button className="btn small" onClick={load} disabled={loading}>Refresh</button>
      </div>
      {all.cut && <p className="adm-note">There is more than this page loads at once, so these numbers are too low.</p>}

      <dl className="adm-figures">
        <div><dt>Accounts</dt><dd>{people.length}</dd></div>
        <div><dt>Used in the last 7 days</dt><dd>{people.filter((p) => usedWithin(p, 7)).length}</dd></div>
        <div><dt>Have a project</dt><dd>{people.filter((p) => p.projects.length).length}</dd></div>
        <div><dt>Projects</dt><dd>{projects.length}</dd></div>
      </dl>

      <div className="adm-two">
        <section>
          <h2>How the projects are going</h2>
          {projects.length ? <Split counts={counts} onPick={showLevel} /> : <p className="muted">Nobody has saved a project yet.</p>}
        </section>
        <section>
          <h2>Projects started each week</h2>
          <Weeks weeks={weeks} />
        </section>
      </div>

      <div className="adm-controls">
        <div className="seg" role="group" aria-label="What to list">
          <button className={tab === 'accounts' ? 'on' : ''} aria-pressed={tab === 'accounts'} onClick={() => setTab('accounts')}>Accounts</button>
          <button className={tab === 'projects' ? 'on' : ''} aria-pressed={tab === 'projects'} onClick={() => setTab('projects')}>Projects</button>
        </div>
        <input type="search" className="adm-find" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Find a person or a rocket" aria-label="Find a person or a rocket" />
        {tab === 'accounts' ? (
          <>
            <span className="adm-pick">Show <Select aria-label="Which accounts" value={who} onChange={(e) => setWho(e.target.value as typeof who)}>
              <option value="all">Everyone</option><option value="week">Used in the last 7 days</option><option value="none">No project yet</option><option value="stuck">Has a project that’s not ready</option>
            </Select></span>
            <span className="adm-pick">Sort by <Select aria-label="Sort by" value={sort} onChange={(e) => setSort(e.target.value as typeof sort)}>
              <option value="seen">Last used</option><option value="joined">Newest account</option><option value="projects">Most projects</option>
            </Select></span>
          </>
        ) : (
          <span className="adm-pick">Show <Select aria-label="Which projects" value={level} onChange={(e) => setLevel(e.target.value as typeof level)}>
            <option value="all">Every project</option>{LEVELS.map((l) => <option key={l.id} value={l.id}>{l.label}</option>)}
          </Select></span>
        )}
        <span className="muted adm-n">{total} {tab === 'accounts' ? (total === 1 ? 'account' : 'accounts') : total === 1 ? 'project' : 'projects'}</span>
      </div>

      {!total ? <p className="adm-none">{s || who !== 'all' || level !== 'all' ? 'Nothing matches. Clear the search or choose another filter.' : 'Nobody has made an account yet.'}</p> : tab === 'accounts' ? (
        <table className="adm-table">
          <thead><tr><th scope="col">Account</th><th scope="col">Last used</th><th scope="col" className="num" title="Counted from the first visit after this page was added">Days used</th><th scope="col">Joined</th><th scope="col" className="num">Projects</th><th scope="col">Status</th></tr></thead>
          <tbody>
            {list.slice(0, most).map((p) => {
              const on = open.has(p.uid), n = countLevels(p.projects);
              return (
                <Fragment key={p.uid}>
                  <tr className={on ? 'on' : ''}>
                    <th scope="row">
                      <button className="adm-who" aria-expanded={on} disabled={!p.projects.length} onClick={() => toggle(p.uid)}>
                        <svg viewBox="0 0 10 10" width="10" height="10" aria-hidden="true"><path d="M3 1.5L7 5 3 8.5" /></svg>
                        <span><strong>{titleOf(p)}{p.uid === me && <em>You</em>}</strong><small>{p.name && p.email ? p.email : p.joined === null ? 'Email shows once they open Trajectory again' : p.email ? '' : 'No email shared'}</small></span>
                      </button>
                    </th>
                    <td data-label="Last used">{ago(p.seen)}</td>
                    <td data-label="Days used" className="num">{p.days ?? '—'}</td>
                    <td data-label="Joined">{p.joined ? new Date(p.joined).toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' }) : '—'}</td>
                    <td data-label="Projects" className="num">{p.projects.length}</td>
                    <td data-label="Status">{p.projects.length ? <span className="adm-sum"><Bar counts={n} />{inWords(n) || 'Checking…'}</span> : 'No project yet'}</td>
                  </tr>
                  {on && <tr className="adm-inner"><td colSpan={6}><Rockets list={p.projects} units={units} /></td></tr>}
                </Fragment>
              );
            })}
          </tbody>
        </table>
      ) : <Rockets list={rockets.slice(0, most)} units={units} owner={owner} />}
      {total > most && <button className="btn" onClick={() => setMost((m) => m + PAGE)}>Show more</button>}

      <p className="adm-foot muted">
        Status is worked out like the editor’s “Ready to launch?”, for a 1 m rail and a light wind. Deleted projects aren’t counted.
        Accounts made before this page was added show up once they save a rocket or come back; <a href={`https://console.firebase.google.com/project/${config.projectId}/authentication/users`} target="_blank" rel="noreferrer">Firebase has the full list</a>.
        Visitors without an account are only counted in <a href="https://vercel.com/dashboard" target="_blank" rel="noreferrer">Vercel Analytics</a>.
      </p>
    </div>
  );
}

function Rockets({ list, units, owner }: { list: Project[]; units: 'metric' | 'imperial'; owner?: Map<string, Person> }) {
  const f = makeFmt(units);
  return (
    <table className="adm-table adm-rockets">
      <thead><tr><th scope="col">Project</th>{owner && <th scope="col">Made by</th>}<th scope="col">Status</th><th scope="col">Motor</th><th scope="col" className="num">Goes up to</th><th scope="col" className="num">Weighs</th><th scope="col">Last saved</th></tr></thead>
      <tbody>
        {list.map(({ key, uid, savedAt, status: s }) => (
          <tr key={key}>
            <th scope="row">{s ? s.name : 'Checking…'}</th>
            {owner && <td data-label="Made by">{titleOf(owner.get(uid)!)}</td>}
            <td data-label="Status">{s && <span className="adm-status"><StatusMark status={MARK[s.level]} /><span><strong>{labelOf(s.level)}</strong><small>{s.why}{s.more > 0 ? ` And ${s.more} more.` : ''}</small></span></span>}</td>
            <td data-label="Motor">{s?.motor || '—'}</td>
            <td data-label="Goes up to" className="num">{s?.apogee ? f.dist(s.apogee) : '—'}</td>
            <td data-label="Weighs" className="num">{s?.mass ? f.mass(s.mass) : '—'}</td>
            <td data-label="Last saved">{ago(savedAt)}</td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

/** A thin bar split by status; the words beside it say the same. */
const Bar = ({ counts }: { counts: Counts }) => <span className="adm-split" aria-hidden="true">{LEVELS.map((l) => (counts[l.id] ? <i key={l.id} className={l.id} style={{ flexGrow: counts[l.id] }} /> : null))}</span>;

function Split({ counts, onPick }: { counts: Counts; onPick: (l: ProjectLevel) => void }) {
  return (
    <>
      <Bar counts={counts} />
      <ul className="adm-key">
        {LEVELS.filter((l) => l.id !== 'unread' || counts.unread).map((l) => (
          <li key={l.id}><button onClick={() => onPick(l.id)} title={`List these ${counts[l.id]}`}><StatusMark status={MARK[l.id]} /><span>{l.label}</span><strong>{counts[l.id]}</strong></button></li>
        ))}
      </ul>
    </>
  );
}

function Weeks({ weeks }: { weeks: Week[] }) {
  const [at, setAt] = useState<number | null>(null);
  const top = Math.max(...weeks.map((w) => w.n)), step = top <= 4 ? 1 : top <= 10 ? 2 : top <= 25 ? 5 : top <= 50 ? 10 : Math.ceil(top / 5 / 10) * 10, max = Math.max(step, Math.ceil(top / step) * step);
  const day = (ms: number) => new Date(ms).toLocaleDateString(undefined, { month: 'short', day: 'numeric', timeZone: 'UTC' });
  const span = (w: Week) => `${day(w.from)} to ${day(w.to - 1)}`;
  const seen = at === null ? null : weeks[at]!;
  if (!top) return <p className="muted">None in the last {weeks.length} weeks.</p>;
  return (
    <div className="adm-weeks">
      <div className="adm-plot" onPointerLeave={() => setAt(null)}>
        {Array.from({ length: Math.round(max / step) + 1 }, (_, i) => <span key={i} className="adm-line" style={{ bottom: `${((i * step) / max) * 100}%` }}><b>{i * step}</b></span>)}
        <div className="adm-cols">
          {weeks.map((w, i) => (
            <button key={w.from} className={at === i ? 'on' : ''} aria-label={`${span(w)}: ${w.n} started`} onPointerEnter={() => setAt(i)} onFocus={() => setAt(i)} onBlur={() => setAt(null)}><i style={{ height: `${(w.n / max) * 100}%` }} /></button>
          ))}
        </div>
      </div>
      <div className="adm-axis"><span>{day(weeks[0]!.from)}</span><span>{seen ? <><strong>{seen.n} started</strong> {span(seen)}</> : null}</span><span>Today</span></div>
    </div>
  );
}
