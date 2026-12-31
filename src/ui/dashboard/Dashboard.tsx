import { useEffect, useMemo, useRef, useState } from 'react';
import { analyze, stabilityVerdict, type StabilityVerdict } from '../../engine/analysis';
import { isGlider } from '../../engine/glider';
import type { Thresholds } from '../../engine/thresholds';
import { motorTooWide } from '../../engine/doctor';
import { DEFAULT_FLIGHT, simulateAscent } from '../../engine/flight';
import { motorMounts, type Rocket } from '../../engine/model';
import { blankRocket, buildStarter, STARTERS } from '../../engine/starters';
import { authShown } from '../../auth/config';
import { DESKTOP, MAC_DOWNLOAD, WINDOWS_DOWNLOAD } from '../../desktop';
import { useAccount } from '../../store/account';
import { designTouched, useDesign } from '../../store/design';
import { useTour } from '../../store/tour';
import { usePalette } from '../../store/palette';
import { usePlayer } from '../../store/player';
import { useSettings } from '../../store/settings';
import { useTemplates, type UserTemplate } from '../../store/templates';
import { useToast } from '../../store/toast';
import { useUI, type Route } from '../../store/ui';
import { AccountButton, Avatar } from '../account/AccountButton';
import { ImportButton } from '../ImportDialog';
import { RocketSilhouette } from '../Silhouette';
import './dashboard.css';
import { BrandMark } from '../BrandMark';

const calm = (): boolean => {
  const m = document.documentElement.dataset.motion;
  return m === 'reduce' || (m !== 'full' && window.matchMedia('(prefers-reduced-motion: reduce)').matches);
};
const VIEW_KEY = 'trajectory.dash.view';
const readView = (): 'grid' | 'list' => { try { return localStorage.getItem(VIEW_KEY) === 'list' ? 'list' : 'grid'; } catch { return 'grid'; } };

/** One saved rocket with the figures the dashboard shows. A rocket that would tumble has no height, so it gets none. */
interface Row { t: UserTemplate; verdict: StabilityVerdict | null; margin: number | null; apogee: number | null; motor: string; when: number; needs: boolean }

const motorNames = (r: Rocket): string => {
  const names = [...new Set(motorMounts(r).map((m) => m.mount.designation))];
  return names.length ? names.join(' + ') : 'No motor';
};

function rowOf(t: UserTemplate, th: Thresholds): Row {
  let margin: number | null = t.metrics?.margin ?? null;
  if (margin === null) { try { margin = analyze(t.rocket).margin; } catch { margin = null; } }
  const verdict = margin === null ? null : stabilityVerdict(margin, th, isGlider(t.rocket));
  const tumbles = verdict?.level === 'unstable';
  const apogee = !tumbles && t.metrics && t.metrics.apogee > 0 ? t.metrics.apogee : null;
  return { t, verdict, margin, apogee, motor: motorNames(t.rocket), when: t.updatedAt ?? t.createdAt, needs: verdict?.level !== 'good' || t.metrics === null };
}

const ago = (ms: number): string => {
  const s = Math.max(0, (Date.now() - ms) / 1000);
  if (s < 60) return 'just now';
  if (s < 3600) return `${Math.floor(s / 60)} min ago`;
  if (s < 86400) { const h = Math.floor(s / 3600); return `${h} hour${h === 1 ? '' : 's'} ago`; }
  const d = Math.floor(s / 86400);
  if (d < 31) return `${d} day${d === 1 ? '' : 's'} ago`;
  return new Date(ms).toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' });
};

/** Counts up to a number, and from the old number to a new one when it changes. */
function useCount(to: number, ms = 800): number {
  const shown = useRef(calm() ? to : 0);
  const [v, setV] = useState(shown.current);
  useEffect(() => {
    if (calm()) { shown.current = to; setV(to); return; }
    const from = shown.current, start = performance.now();
    let raf = 0;
    const step = (now: number) => {
      const k = Math.min(1, (now - start) / ms);
      const val = from + (to - from) * (1 - (1 - k) ** 3);
      shown.current = val; setV(val);
      if (k < 1) raf = requestAnimationFrame(step);
    };
    raf = requestAnimationFrame(step);
    return () => cancelAnimationFrame(raf);
  }, [to, ms]);
  return v;
}

const Icon = ({ d }: { d: string }) => <svg viewBox="0 0 20 20" width="18" height="18" aria-hidden="true" className="dash-ico"><path d={d} /></svg>;
const ICONS = {
  dash: 'M3 3h6v6H3zM11 3h6v6h-6zM3 11h6v6H3zM11 11h6v6h-6z',
  mine: 'M10 2l3 5v7l-3 4-3-4V7zM7 11l-3 4v-3M13 11l3 4v-3',
  tpl: 'M3 4h14v4H3zM3 10h6v6H3zM11 10h6v2h-6zM11 14h6v2h-6z',
  parts: 'M10 3a2 2 0 012 2v1h3v3h1a2 2 0 010 4h-1v3h-3v-1a2 2 0 00-4 0v1H5v-3H4a2 2 0 010-4h1V6h3V5a2 2 0 012-2z',
  editor: 'M4 16l1-4 8-8 3 3-8 8zM12 5l3 3',
  settings: 'M10 7a3 3 0 100 6 3 3 0 000-6zM10 2v2M10 16v2M2 10h2M16 10h2M4.3 4.3l1.4 1.4M14.3 14.3l1.4 1.4M4.3 15.7l1.4-1.4M14.3 5.7l1.4-1.4',
  plus: 'M10 4v12M4 10h12',
  search: 'M9 3a6 6 0 104 10.5L17 17M9 3a6 6 0 010 12',
};

function Kpi({ label, children, sub, onClick, i }: { label: string; children: React.ReactNode; sub?: React.ReactNode; onClick?: () => void; i: number }) {
  const body = <><div className="dash-k-label">{label}</div><div className="dash-k-value">{children}</div>{sub && <div className="dash-k-sub">{sub}</div>}</>;
  return onClick
    ? <button type="button" className="dash-card dash-kpi clickable" style={{ ['--i' as string]: i }} onClick={onClick}>{body}</button>
    : <div className="dash-card dash-kpi" style={{ ['--i' as string]: i }}>{body}</div>;
}

function Stability({ row, th }: { row: Row; th: Thresholds }) {
  if (row.margin === null) return null;
  const max = th.maxMargin * 1.8, at = (v: number) => `${Math.min(100, Math.max(0, (v / max) * 100))}%`;
  return (
    <div className="dash-stab" title={row.verdict?.title} aria-hidden="true">
      <i className="zone" style={{ left: at(th.minMargin), width: `calc(${at(th.maxMargin)} - ${at(th.minMargin)})` }} />
      <i className={`fill ${row.verdict?.color ?? ''}`} style={{ width: at(Math.max(row.margin, 0.04)) }} />
    </div>
  );
}

export function Dashboard() {
  const go = useUI((s) => s.go);
  const openLibrary = useUI((s) => s.openLibrary);
  const user = useAccount((s) => s.user);
  const photo = useAccount((s) => s.photo);
  const admin = useAccount((s) => s.admin);
  const sync = useAccount((s) => s.sync);
  const units = useSettings((s) => s.units);
  const th = useSettings((s) => s.thresholds);
  const dark = useSettings((s) => s.dark);
  const toggleDark = useSettings((s) => s.toggleDark);
  const mine = useTemplates((s) => s.user);
  const current = useDesign((s) => s.rocket);

  // the sample rocket every new visitor starts with is not theirs, so it is not offered as "where you left off"
  const [worked] = useState(designTouched);
  const sample = useMemo(() => buildStarter(STARTERS[1]!), []);
  const [q, setQ] = useState('');
  const [filter, setFilter] = useState<'all' | 'stable' | 'needs' | string>('all');
  const [sort, setSort] = useState<'recent' | 'name' | 'height'>('recent');
  const [view, setView] = useState<'grid' | 'list'>(readView);
  const [renaming, setRenaming] = useState<string | null>(null);
  const [leaving, setLeaving] = useState<string | null>(null);
  const [fresh, setFresh] = useState<string | null>(null);
  const [undo, setUndo] = useState<{ t: UserTemplate; at: number; key: number } | null>(null);
  const [pressed, setPressed] = useState('');
  const [section, setSection] = useState(0);
  const search = useRef<HTMLInputElement>(null);
  const main = useRef<HTMLElement>(null);
  const projects = useRef<HTMLElement>(null);
  const undoTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const alt = (m: number) => (units === 'metric' ? { n: Math.round(m), u: 'm' } : { n: Math.round(m * 3.28084), u: 'ft' });
  const altText = (m: number) => { const a = alt(m); return `${a.n} ${a.u}`; };

  const rows = useMemo(() => mine.map((t) => rowOf(t, th)), [mine, th]);
  const tags = useMemo(() => [...new Set(rows.flatMap((r) => r.t.tags))].sort().slice(0, 6), [rows]);
  const counts = useMemo(() => ({
    stable: rows.filter((r) => r.verdict?.level === 'good').length,
    needs: rows.filter((r) => r.needs).length,
    best: rows.reduce<Row | null>((b, r) => (r.apogee !== null && (!b || r.apogee > (b.apogee ?? 0)) ? r : b), null),
  }), [rows]);

  const shown = useMemo(() => {
    const s = q.trim().toLowerCase();
    const out = rows.filter((r) => (filter === 'all' || (filter === 'stable' ? r.verdict?.level === 'good' : filter === 'needs' ? r.needs : r.t.tags.includes(filter)))
      && (!s || `${r.t.name} ${r.motor} ${r.t.tags.join(' ')}`.toLowerCase().includes(s)));
    return [...out].sort(sort === 'name' ? (a, b) => a.t.name.localeCompare(b.t.name) : sort === 'height' ? (a, b) => (b.apogee ?? -1) - (a.apogee ?? -1) : (a, b) => b.when - a.when);
  }, [rows, q, filter, sort]);

  // the rocket open in the editor, with its own numbers (worked out a moment after the page appears)
  const [now, setNow] = useState<{ margin: number; apogee: number | null; mass: number; verdict: StabilityVerdict } | null>(null);
  useEffect(() => {
    const id = setTimeout(() => {
      try {
        const a = analyze(current);
        const verdict = stabilityVerdict(a.margin, th, !!a.glider);
        const sim = verdict.level === 'unstable' ? null : simulateAscent(current, { ...DEFAULT_FLIGHT, apogeeOnly: true });
        setNow({ margin: a.margin, mass: a.mass, verdict, apogee: sim && sim.ok ? sim.apogee : null });
      } catch { setNow(null); }
    }, 30);
    return () => clearTimeout(id);
  }, [current, th]);

  const open = (t: UserTemplate) => useTemplates.getState().openTemplate(t.name, t.rocket);
  const fly = (rocket: Rocket) => { useDesign.getState().replace(structuredClone(rocket)); void usePlayer.getState().openPlayer(); };
  const create = (r: Rocket = blankRocket()) => { useDesign.getState().replace(r); go('editor'); };
  const toProjects = () => projects.current?.scrollIntoView({ behavior: calm() ? 'auto' : 'smooth', block: 'start' });

  const copy = (t: UserTemplate) => {
    const id = crypto.randomUUID(), at = Date.now();
    const rocket = structuredClone(t.rocket); rocket.name = `${t.name} copy`;
    useTemplates.setState((s) => ({ user: [{ ...t, id, name: `${t.name} copy`, rocket, createdAt: at, updatedAt: at }, ...s.user] }));
    setFresh(id); setTimeout(() => setFresh((f) => (f === id ? null : f)), 1600);
  };
  const remove = (t: UserTemplate) => {
    const finish = () => {
      const at = useTemplates.getState().user.findIndex((u) => u.id === t.id);
      if (at < 0) return;
      useTemplates.getState().removeUser(t.id);
      clearTimeout(undoTimer.current);
      setUndo({ t, at, key: Date.now() });
      undoTimer.current = setTimeout(() => setUndo(null), 7000);
    };
    if (calm()) { finish(); return; }
    setLeaving(t.id);
    setTimeout(() => { finish(); setLeaving(null); }, 240);
  };
  const restore = () => {
    if (!undo) return;
    const { t, at } = undo;
    useTemplates.setState((s) => (s.user.some((u) => u.id === t.id) ? s : { user: [...s.user.slice(0, at), t, ...s.user.slice(at)] }));
    setFresh(t.id); setTimeout(() => setFresh((f) => (f === t.id ? null : f)), 1600);
    clearTimeout(undoTimer.current); setUndo(null);
  };
  useEffect(() => () => clearTimeout(undoTimer.current), []);
  const setViewKept = (v: 'grid' | 'list') => { setView(v); try { localStorage.setItem(VIEW_KEY, v); } catch { /* storage blocked */ } };

  // keys: / finds a rocket, N starts one, T opens templates, P opens parts and motors
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement | null;
      if (e.ctrlKey || e.metaKey || e.altKey || document.querySelector('[aria-modal="true"], .modal-back')) return;
      if (t instanceof HTMLInputElement || t instanceof HTMLTextAreaElement || t instanceof HTMLSelectElement || t?.isContentEditable) return;
      const k = e.key.toLowerCase();
      const hit = k === '/' ? 'search' : k === 'n' ? 'new' : k === 't' ? 'templates' : k === 'p' ? 'parts' : '';
      if (!hit) return;
      e.preventDefault();
      setPressed(hit); setTimeout(() => setPressed(''), 260);
      if (hit === 'search') search.current?.focus();
      else if (hit === 'new') create();
      else if (hit === 'templates') go('templates');
      else openLibrary('motors');
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // the side menu follows the scrolling: "My rockets" once that list reaches the upper part of the page, else "Dashboard"
  useEffect(() => {
    const el = projects.current, root = main.current;
    if (!el || !root) return;
    let raf = 0;
    const check = () => {
      raf = 0;
      const top = el.getBoundingClientRect().top - root.getBoundingClientRect().top;
      const atEnd = root.scrollTop > 0 && root.scrollTop + root.clientHeight >= root.scrollHeight - 4;
      setSection(root.scrollTop > 0 && (top < root.clientHeight * 0.35 || atEnd) ? 1 : 0);
    };
    const onScroll = () => { if (!raf) raf = requestAnimationFrame(check); };
    root.addEventListener('scroll', onScroll, { passive: true });
    return () => { root.removeEventListener('scroll', onScroll); cancelAnimationFrame(raf); };
  }, []);

  const onGridKey = (e: React.KeyboardEvent) => {
    const t = e.target as HTMLElement;
    if (!t.classList.contains('dash-open')) return;
    const all = [...e.currentTarget.querySelectorAll<HTMLElement>('.dash-open')];
    const i = all.indexOf(t);
    const to = e.key === 'ArrowRight' || e.key === 'ArrowDown' ? all[i + 1] : e.key === 'ArrowLeft' || e.key === 'ArrowUp' ? all[i - 1] : undefined;
    if (to) { e.preventDefault(); to.focus(); }
    else if (e.key === 'Delete' || e.key === 'Backspace') { const r = shown.find((x) => x.t.id === t.dataset.id); if (r) { e.preventDefault(); remove(r.t); } }
  };

  const hour = new Date().getHours();
  const first = user?.name?.trim().split(/\s+/)[0] ?? '';
  const greeting = `${hour < 5 ? 'Up late' : hour < 12 ? 'Good morning' : hour < 18 ? 'Good afternoon' : 'Good evening'}${first ? `, ${first}` : ''}`;
  const today = new Date().toLocaleDateString(undefined, { weekday: 'long', month: 'long', day: 'numeric' });

  const total = useCount(rows.length, 700);
  const stableN = useCount(counts.stable, 800);
  const needsN = useCount(counts.needs, 800);
  const best = counts.best?.apogee ?? 0;
  const bestN = useCount(units === 'metric' ? best : best * 3.28084, 1000);
  const frac = rows.length ? counts.stable / rows.length : 0;
  const bars = useMemo(() => rows.filter((r) => r.apogee !== null).sort((a, b) => (b.apogee ?? 0) - (a.apogee ?? 0)).slice(0, 8), [rows]);
  const barMax = bars[0]?.apogee ?? 1;

  const NAV: Array<{ id: string; label: string; ico: string; run: () => void; badge?: number }> = [
    { id: 'dash', label: 'Dashboard', ico: ICONS.dash, run: () => main.current?.scrollTo({ top: 0, behavior: calm() ? 'auto' : 'smooth' }) },
    { id: 'mine', label: 'My rockets', ico: ICONS.mine, run: toProjects, badge: rows.length },
    { id: 'tpl', label: 'Templates', ico: ICONS.tpl, run: () => go('templates') },
    { id: 'parts', label: 'Parts & motors', ico: ICONS.parts, run: () => openLibrary('motors') },
    { id: 'editor', label: 'Editor', ico: ICONS.editor, run: () => go('editor') },
    { id: 'settings', label: 'Settings', ico: ICONS.settings, run: () => go('settings') },
  ];
  const more: Array<[Route, string]> = [['home', 'Welcome page'], ['validation', 'How it’s checked'], ['about', 'About'], ['faq', 'Q&A'], ['feedback', 'Feedback']];
  if (admin) more.unshift(['admin', 'Admin panel']);

  const syncChip = user
    ? sync.state === 'working' ? <span className="dash-sync working" role="status"><i />Saving to your account…</span>
      : sync.state === 'error' ? <span className="dash-sync error" role="status"><i />{sync.error ?? 'Couldn’t reach your account.'} <button className="link inline" onClick={() => void useAccount.getState().syncNow()}>Try again</button></span>
        : <span className="dash-sync ok" role="status"><i />Kept with your account{sync.at ? ` · ${ago(sync.at)}` : ''}</span>
    : null;

  return (
    <div className="dash" data-view={view}>
      <aside className="dash-side" aria-label="Menu">
        <button className="brand link-plain dash-brand" onClick={() => go('home')} title="Welcome page"><BrandMark /> Trajectory</button>
        <nav className="dash-nav" style={{ ['--at' as string]: section }}>
          <i className="dash-pip" aria-hidden="true" />
          {NAV.map((n, i) => (
            <button key={n.id} className="dash-link" aria-current={i === section ? 'page' : undefined} onClick={n.run}>
              <Icon d={n.ico} /><span>{n.label}</span>{n.badge ? <em>{n.badge}</em> : null}
            </button>
          ))}
        </nav>
        <div className="dash-more">{more.map(([r, label]) => <button key={r} className="link" onClick={() => go(r)}>{label}</button>)}</div>
        <div className="dash-me">
          {user ? (
            <button className="dash-who" onClick={() => useAccount.getState().open()} title="Your account">
              <Avatar user={user} photo={photo} /><span><strong>{user.name || 'Your account'}</strong><small>{user.email}</small></span>
            </button>
          ) : authShown ? <button className="btn small" onClick={() => useAccount.getState().open()}>Sign in</button> : null}
          <button className="btn small" onClick={toggleDark} aria-label={dark ? 'Switch to light mode' : 'Switch to dark mode'}>{dark ? 'Light' : 'Dark'}</button>
        </div>
      </aside>

      <section className="dash-body">
        <header className="dash-top">
          <label className="dash-search">
            <Icon d={ICONS.search} />
            <input ref={search} value={q} placeholder="Find a rocket" aria-label="Find one of your rockets"
              onChange={(e) => setQ(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Escape') { setQ(''); e.currentTarget.blur(); }
                else if (e.key === 'Enter' && shown[0]) open(shown[0].t);
              }} />
            {q ? <button type="button" className="dash-x" aria-label="Clear" onClick={() => { setQ(''); search.current?.focus(); }}>×</button> : <kbd className={pressed === 'search' ? 'hit' : ''}>/</kbd>}
          </label>
          <button className="btn desk" onClick={() => usePalette.getState().openPalette()} title="Search every command">Commands <kbd>Ctrl K</kbd></button>
          <button className="btn primary" onClick={() => create()}><Icon d={ICONS.plus} />New rocket <kbd className={pressed === 'new' ? 'hit' : ''}>N</kbd></button>
          <AccountButton />
        </header>

        <main className="dash-main" ref={main}>
          <div className="dash-hello">
            <div><h1>{greeting}</h1><p className="muted">{today}</p></div>
            {syncChip ?? (authShown && <button className="dash-nudge" onClick={() => useAccount.getState().open('signup')}>Sign in to keep your rockets on every device</button>)}
          </div>

          <div className="dash-row top">
            {!worked ? (
            <article className="dash-card dash-resume first" style={{ ['--i' as string]: 0 }}>
              <div className="dash-resume-art" aria-hidden="true"><div className="dash-float"><RocketSilhouette rocket={sample} /></div><i className="dash-shadow" /></div>
              <div className="dash-resume-info">
                <div className="dash-k-label">Your first rocket</div>
                <h2>Design a rocket in a few minutes</h2>
                <p className="muted">Pick a starter that already flies straight, or begin with a bare nose cone and tube. The height and stability update as you change it, and anything you save shows up here.</p>
                <div className="dash-actions">
                  <button className="btn primary" onClick={() => create(buildStarter(STARTERS[1]!))}>Start from a sport rocket</button>
                  <button className="btn" onClick={() => { create(buildStarter(STARTERS[1]!)); setTimeout(() => useTour.getState().start(), 400); }}>Take the 2-minute tour</button>
                  <button className="btn" onClick={() => create()}>Start from scratch</button>
                </div>
              </div>
            </article>
            ) : (
            <article className="dash-card dash-resume" style={{ ['--i' as string]: 0 }}>
              <div className="dash-resume-art" aria-hidden="true"><div className="dash-float"><RocketSilhouette rocket={current} /></div><i className="dash-shadow" /></div>
              <div className="dash-resume-info">
                <div className="dash-k-label">Pick up where you left off</div>
                <h2>{current.name || 'Untitled rocket'}</h2>
                <p className="muted small">{motorNames(current)}</p>
                <dl className="dash-facts">
                  <div><dt>Height</dt><dd>{now ? (now.apogee !== null ? altText(now.apogee) : '—') : <i className="dash-dash" />}</dd></div>
                  <div><dt>Stability</dt><dd>{now ? `${now.margin.toFixed(1)} cal` : <i className="dash-dash" />}</dd></div>
                  <div><dt>Weight</dt><dd>{now ? (units === 'metric' ? `${Math.round(now.mass * 1000)} g` : `${(now.mass * 35.274).toFixed(1)} oz`) : <i className="dash-dash" />}</dd></div>
                </dl>
                {now && <p className={`dash-verdict ${now.verdict.color}`}><i />{now.verdict.title}</p>}
                <div className="dash-actions">
                  <button className="btn primary" onClick={() => go('editor')}>Resume editing</button>
                  <button className="btn" disabled={motorTooWide(current)} onClick={() => void usePlayer.getState().openPlayer()} title={motorTooWide(current) ? 'The motor is wider than its tube.' : 'Watch it fly in 3D'}>▶ Fly in 3D</button>
                  <button className="btn" onClick={() => { const n = current.name || 'My rocket'; const same = mine.some((u) => u.name.trim().toLowerCase() === n.trim().toLowerCase()); useTemplates.getState().saveUser(n, []); useToast.getState().show(same ? `“${n}” updated` : `“${n}” saved to My rockets`); }}>Save to My rockets</button>
                </div>
              </div>
            </article>
            )}

            <article className="dash-card dash-jump" style={{ ['--i' as string]: 1 }}>
              <div className="dash-k-label">Start something</div>
              <ul>
                <li><button onClick={() => create()}><span>A blank rocket</span><kbd className={pressed === 'new' ? 'hit' : ''}>N</kbd></button></li>
                <li><button onClick={() => go('templates')}><span>The best rocket for a motor</span><kbd className={pressed === 'templates' ? 'hit' : ''}>T</kbd></button></li>
                <li><button onClick={() => openLibrary('motors')}><span>Browse parts and motors</span><kbd className={pressed === 'parts' ? 'hit' : ''}>P</kbd></button></li>
                <li><ImportButton className="dash-plain" label="Import an OpenRocket file" /></li>
                {!DESKTOP && <li><a className="dash-plain" href={WINDOWS_DOWNLOAD} title="Works without internet (117 MB). Windows may say it doesn’t recognise the app: choose More info, then Run anyway."><span>Get the Windows app</span><small className="muted">117 MB</small></a></li>}
                {!DESKTOP && <li><a className="dash-plain" href={MAC_DOWNLOAD} title="Works without internet, on Intel and Apple silicon Macs. The first time, macOS says it can’t check the app: open System Settings, Privacy & Security, and click Open Anyway."><span>Get the Mac app</span><small className="muted">Intel and Apple silicon</small></a></li>}
              </ul>
              <div className="dash-k-label gap">Or start from</div>
              <div className="dash-starters">
                {STARTERS.slice(0, 4).map((s) => <button key={s.id} className="chip" onClick={() => create(buildStarter(s))} title={s.blurb}>{s.title}</button>)}
              </div>
            </article>
          </div>

          <div className="dash-row kpis">
            <Kpi i={2} label="Rockets saved" sub={rows.length ? (user ? 'Kept with your account' : DESKTOP ? 'Kept on this computer' : 'Kept in this browser') : 'None yet'}>{Math.round(total)}</Kpi>
            <Kpi i={3} label="Fly straight" sub={rows.length ? `${counts.stable} of ${rows.length} are stable` : 'Save a rocket to see this'}>
              <span className="dash-ring-wrap">
                <svg viewBox="0 0 64 64" className="dash-ring" aria-hidden="true"><circle cx="32" cy="32" r="26" className="track" /><circle key={`${counts.stable}/${rows.length}`} cx="32" cy="32" r="26" className="arc" style={{ ['--to' as string]: 163.4 * (1 - frac) }} /></svg>
                <span>{Math.round(stableN)}</span>
              </span>
            </Kpi>
            <Kpi i={4} label="Highest predicted" sub={counts.best ? <>{counts.best.t.name} · calm air</> : 'Needs a rocket with a motor'}>
              {counts.best ? <>{Math.round(bestN)}<small>{alt(1).u}</small></> : '—'}
            </Kpi>
            <Kpi i={5} label="Need attention" sub={counts.needs ? 'Show them' : rows.length ? 'All good' : '—'} onClick={counts.needs ? () => { setFilter('needs'); toProjects(); } : undefined}>
              <span className={counts.needs ? 'warnnum' : ''}>{Math.round(needsN)}</span>
            </Kpi>
          </div>

          {bars.length > 1 && (
            <article className="dash-card dash-chart" style={{ ['--i' as string]: 6 }}>
              <div className="dash-k-label">Predicted height, highest first</div>
              <div className="dash-bars">
                {bars.map((r, i) => (
                  <button key={r.t.id} className={`dash-bar ${r.verdict?.color ?? ''}`} style={{ ['--h' as string]: `${Math.max(6, ((r.apogee ?? 0) / barMax) * 100)}%`, ['--i' as string]: i }} onClick={() => open(r.t)} aria-label={`${r.t.name}: ${altText(r.apogee ?? 0)}. Open it.`}>
                    <span className="dash-bar-val">{altText(r.apogee ?? 0)}</span>
                    <i />
                    <span className="dash-bar-name">{r.t.name}</span>
                  </button>
                ))}
              </div>
            </article>
          )}

          <section className="dash-projects" id="projects" ref={projects} aria-label="My rockets">
            <div className="dash-ptop">
              <h2>My rockets <span className="dash-count">{shown.length === rows.length ? rows.length : `${shown.length} of ${rows.length}`}</span></h2>
              <div className="dash-tools">
                <div className="seg" role="group" aria-label="Sort">
                  {(['recent', 'name', 'height'] as const).map((s) => <button key={s} aria-pressed={sort === s} onClick={() => setSort(s)}>{s === 'recent' ? 'Recent' : s === 'name' ? 'A–Z' : 'Highest'}</button>)}
                </div>
                <div className="seg" role="group" aria-label="Layout">
                  <button aria-pressed={view === 'grid'} onClick={() => setViewKept('grid')} aria-label="Cards" title="Cards">▦</button>
                  <button aria-pressed={view === 'list'} onClick={() => setViewKept('list')} aria-label="List" title="List">☰</button>
                </div>
              </div>
            </div>
            {rows.length > 0 && (
              <div className="dash-chips" role="group" aria-label="Show">
                {[['all', 'All', rows.length], ['stable', 'Stable', counts.stable], ['needs', 'Need attention', counts.needs]].map(([id, label, n]) => (
                  <button key={String(id)} className="chip" aria-pressed={filter === id} onClick={() => setFilter(String(id))}>{label}<em>{n}</em></button>
                ))}
                {tags.map((t) => <button key={t} className="chip tag" aria-pressed={filter === t} onClick={() => setFilter(filter === t ? 'all' : t)}>{t}</button>)}
              </div>
            )}

            {rows.length === 0 ? (
              <div className="dash-empty">
                <div className="dash-float" aria-hidden="true"><RocketSilhouette rocket={current} /></div>
                <h3>Your saved rockets will show up here</h3>
                <p className="muted">Design one, then save it with “Save to My rockets” on this page or Save as a template in the editor’s File menu. They stay {DESKTOP ? 'on this computer' : 'in this browser'}{authShown ? ', or with your account once you sign in' : ''}.</p>
                <div className="dash-actions"><button className="btn primary" onClick={() => create()}>Start a rocket</button><button className="btn" onClick={() => go('templates')}>Browse templates</button></div>
              </div>
            ) : shown.length === 0 ? (
              <div className="dash-empty small"><h3>No rocket matches</h3><p className="muted">Try a different word, or <button className="link inline" onClick={() => { setQ(''); setFilter('all'); }}>show everything</button>.</p></div>
            ) : (
              <div className="dash-grid" onKeyDown={onGridKey} key={`${view}-${filter}-${sort}`}>
                {shown.map((r, i) => (
                  <article key={r.t.id} className={`dash-card dash-proj${leaving === r.t.id ? ' leaving' : ''}${fresh === r.t.id ? ' fresh' : ''}`} style={{ ['--i' as string]: Math.min(i, 14) }}>
                    <button className="dash-open" data-id={r.t.id} onClick={() => open(r.t)} aria-label={`Open ${r.t.name}`} />
                    <div className="dash-art" aria-hidden="true"><RocketSilhouette rocket={r.t.rocket} /></div>
                    <div className="dash-info">
                      {renaming === r.t.id ? (
                        <input className="dash-rename" autoFocus defaultValue={r.t.name} aria-label="Rocket name" maxLength={60}
                          onClick={(e) => e.stopPropagation()}
                          onBlur={(e) => { const v = e.target.value.trim(); if (v && v !== r.t.name) useTemplates.getState().updateUser(r.t.id, { name: v }); setRenaming(null); }}
                          onKeyDown={(e) => { if (e.key === 'Enter') e.currentTarget.blur(); else if (e.key === 'Escape') { e.currentTarget.value = r.t.name; e.currentTarget.blur(); } }} />
                      ) : <h3>{r.t.name}</h3>}
                      <p className="muted small">{r.motor} · saved {ago(r.when)}</p>
                      <div className="dash-meta">
                        {r.verdict && <span className={`dash-tag ${r.verdict.color}`}><i />{r.verdict.level === 'good' ? 'Stable' : r.verdict.level === 'unstable' ? 'Would tumble' : r.verdict.level === 'marginal' ? 'Marginal' : 'Too stable'}</span>}
                        <span className="dash-h">{r.apogee !== null ? altText(r.apogee) : '—'}</span>
                      </div>
                      <Stability row={r} th={th} />
                    </div>
                    <div className="dash-hover" role="group" aria-label={`Actions for ${r.t.name}`}>
                      <button className="btn small primary" onClick={() => open(r.t)}>Open</button>
                      <button className="btn small" disabled={motorTooWide(r.t.rocket)} onClick={() => fly(r.t.rocket)} title="Watch it fly in 3D">▶ Fly</button>
                      <button className="btn small" onClick={() => setRenaming(r.t.id)}>Rename</button>
                      <button className="btn small" onClick={() => copy(r.t)}>Copy</button>
                      <button className="btn small danger" onClick={() => remove(r.t)} aria-label={`Delete ${r.t.name}`}>Delete</button>
                    </div>
                  </article>
                ))}
              </div>
            )}
          </section>
          <p className="dash-foot muted small">Heights are for calm air and have not been checked against real flights. Always follow your club’s safety code.</p>
        </main>
      </section>

      {undo && (
        <div className="dash-undo" role="status" key={undo.key}>
          <span>Deleted “{undo.t.name}”</span>
          <button className="btn small" onClick={restore}>Undo</button>
          <i className="dash-timer" />
        </div>
      )}
    </div>
  );
}
