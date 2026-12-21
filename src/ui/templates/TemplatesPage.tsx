import { useEffect, useMemo, useState } from 'react';
import type { Rocket } from '../../engine/model';
import { MOTORS, type Motor } from '../../engine/motors';
import { classIndex, difficultyLabel } from '../../engine/templates/genome';
import { rocketFromTemplate, type Template } from '../../engine/templates/optimizer';
import { useSettings } from '../../store/settings';
import { LIBRARY, motorOf, wantsMine, clearMineNext, useTemplates, type UserTemplate } from '../../store/templates';
import { landing, useUI } from '../../store/ui';
import { RocketSilhouette } from '../Silhouette';
import { TemplateDialog } from './TemplateDialog';
import { MyTemplateDialog } from './MyTemplateDialog';

import { SAFETY_NOTE } from './safety';
import { Select } from '../Select';
import { authShown } from '../../auth/config';
import { useAccount } from '../../store/account';
import { AccountButton } from '../account/AccountButton';
import { BrandMark } from '../BrandMark';

interface Card {
  key: string; title: string; subtitle: string; rocket: () => Rocket | null;
  apogee: number; margin: number; cost: number; difficulty?: number; rail?: number;
  tags: string[]; feasible: boolean; violations: string[]; motor?: Motor; template?: Template; user?: UserTemplate;
}

const PAGE = 24;
const SORTS: Array<{ id: string; label: string; fn: (a: Card, b: Card) => number }> = [
  { id: 'motor', label: 'Motor (smallest first)', fn: () => 0 },
  { id: 'apogee', label: 'Highest apogee', fn: (a, b) => b.apogee - a.apogee },
  { id: 'cost', label: 'Lowest cost', fn: (a, b) => a.cost - b.cost },
  { id: 'easy', label: 'Easiest build', fn: (a, b) => (a.difficulty ?? 99) - (b.difficulty ?? 99) },
];

function libraryCards(): Card[] {
  return LIBRARY.map((t) => {
    const m = motorOf(t.motorId);
    return {
      key: t.id, title: `${m?.maker ?? ''} ${m?.name ?? ''}`, subtitle: t.name.split(' · ')[1] ?? '', rocket: () => rocketFromTemplate(t),
      apogee: t.metrics.apogee, margin: t.metrics.margin, cost: t.metrics.cost, difficulty: t.metrics.difficulty, rail: t.metrics.rail,
      tags: t.tags, feasible: t.metrics.feasible, violations: t.metrics.violations, motor: m, template: t,
    };
  });
}

function CardView({ c, onDetails }: { c: Card; onDetails: () => void }) {
  const units = useSettings((s) => s.units);
  const openTemplate = useTemplates((s) => s.openTemplate);
  const rocket = useMemo(() => c.rocket(), [c]);
  const alt = (m: number) => (units === 'metric' ? `${Math.round(m)} m` : `${Math.round(m * 3.28084)} ft`);
  const diff = c.difficulty !== undefined ? difficultyLabel(c.difficulty) : null;
  return (
    <article className="tpl-card reveal">
      <div className="tpl-art" aria-hidden="true">{rocket && <RocketSilhouette rocket={rocket} />}</div>
      <div className="tpl-info">
        <div className="tpl-top"><h3>{c.title}</h3>{diff && <span className={`pill ${diff.toLowerCase()}`}>{diff}</span>}</div>
        <div className="muted small">{c.subtitle}{c.motor ? ` · ${c.motor.dia} mm, ${c.motor.impNs.toFixed(0)} N·s` : ''}</div>
        <dl className="mini-stats">
          <div><dt>Predicted height</dt><dd>{alt(c.apogee)}</dd></div>
          <div><dt>Stability</dt><dd>{c.margin.toFixed(1)} cal</dd></div>
          <div><dt>Build cost</dt><dd>${c.cost.toFixed(0)}</dd></div>
          {c.rail !== undefined && <div><dt>Off the rail</dt><dd>{units === 'metric' ? `${c.rail.toFixed(0)} m/s` : `${(c.rail * 3.28084).toFixed(0)} ft/s`}</dd></div>}
        </dl>
        <div className="tpl-tags">{c.tags.slice(0, 4).map((t) => <span key={t} className={`tag${t === 'needs review' ? ' warn' : ''}`}>{t}</span>)}</div>
        {!c.feasible && <p className="tpl-warn" role="note">Does not meet every rule yet: {c.violations[0]}</p>}
        <div className="tpl-actions">
          <button className="btn small primary" disabled={!rocket} onClick={() => rocket && openTemplate(c.title, rocket, c.template?.mode, c.template?.metrics.railLength)}>Open template</button>
          <button className="btn small" onClick={onDetails}>{c.template ? 'Details & optimize' : 'Details'}</button>
        </div>
      </div>
    </article>
  );
}

export function TemplatesPage() {
  const go = useUI((s) => s.go);
  const dark = useSettings((s) => s.dark);
  const toggleDark = useSettings((s) => s.toggleDark);
  const user = useTemplates((s) => s.user);
  const updateUser = useTemplates((s) => s.updateUser);
  const removeUser = useTemplates((s) => s.removeUser);
  const signedIn = useAccount((s) => s.user !== null);
  const [tab, setTab] = useState<'library' | 'mine'>(() => (wantsMine() ? 'mine' : 'library'));
  useEffect(() => { clearMineNext(); }, []);
  const [q, setQ] = useState('');
  const [maker, setMaker] = useState('');
  const [cls, setCls] = useState('');
  const [level, setLevel] = useState('');
  const [tag, setTag] = useState('');
  const [onlyOk, setOnlyOk] = useState(false);
  const [sort, setSort] = useState('motor');
  const [limit, setLimit] = useState(PAGE);
  const [detail, setDetail] = useState<Template | null>(null);
  const [mineDetail, setMineDetail] = useState<string | null>(null);

  const base = useMemo(libraryCards, []);
  const mine: Card[] = useMemo(() => user.map((u) => ({
    key: u.id, title: u.name, subtitle: 'My template', rocket: () => u.rocket, apogee: u.metrics?.apogee ?? 0, margin: u.metrics?.margin ?? 0, cost: u.metrics?.cost ?? 0, rail: u.metrics?.rail,
    tags: u.tags, feasible: true, violations: [], user: u,
  })), [user]);

  const allTags = useMemo(() => [...new Set([...LIBRARY.flatMap((t) => t.tags), ...user.flatMap((u) => u.tags)])].sort(), [user]);
  const source = tab === 'library' ? base : mine;
  const list = useMemo(() => {
    const s = q.trim().toLowerCase();
    const out = source.filter((c) =>
      (!s || `${c.title} ${c.subtitle} ${c.tags.join(' ')}`.toLowerCase().includes(s)) &&
      (!maker || c.motor?.maker === maker) && (!cls || c.motor?.cls === cls) &&
      (!level || (c.difficulty !== undefined && difficultyLabel(c.difficulty) === level)) &&
      (!tag || c.tags.includes(tag)) && (!onlyOk || c.feasible));
    const f = SORTS.find((x) => x.id === sort)!.fn;
    return sort === 'motor' ? out : [...out].sort(f);
  }, [source, q, maker, cls, level, tag, onlyOk, sort]);
  useEffect(() => setLimit(PAGE), [q, maker, cls, level, tag, onlyOk, sort, tab]);

  const makers = useMemo(() => [...new Set(MOTORS.map((m) => m.maker))].sort(), []);
  const classes = useMemo(() => [...new Set(MOTORS.map((m) => m.cls))].sort((a, b) => classIndex(a) - classIndex(b)), []);

  return (
    <div className="home tpl-page">
      <header className="home-nav">
        <button className="brand link-plain" onClick={() => go(landing())}><BrandMark /> Trajectory</button>
        <nav>
          <button className="link" onClick={() => go('dashboard')}>Dashboard</button>
          <button className="link" onClick={() => go('editor')}>Editor</button>
          <AccountButton />
          <button className="btn small" onClick={toggleDark}>{dark ? 'Light' : 'Dark'}</button>
        </nav>
      </header>

      <section className="tpl-head">
        <h1>The best rocket for every motor</h1>
        <p className="lede">For each of {LIBRARY.length} motors, a design searched by computer for height, within the safety rules: stable (1.5 to 2.5 calibers), fast off the rail (15 m/s on a 1 m rail), strong enough thrust (5:1), and a parachute for a 4 to 6 m/s landing. Open any one to edit it, or re-run the search for a different goal.</p>
        <p className="tpl-safety" role="note"><strong>Safety:</strong> {SAFETY_NOTE} Designs marked “needs review” could not meet every rule; for example, a low-thrust motor may need a longer launch rail.</p>
      </section>

      <section className="tpl-controls" aria-label="Filters">
        <div className="seg" role="group" aria-label="Library">
          <button aria-pressed={tab === 'library'} onClick={() => setTab('library')}>Library ({LIBRARY.length})</button>
          <button aria-pressed={tab === 'mine'} onClick={() => setTab('mine')}>My templates ({user.length})</button>
        </div>
        <input className="tpl-search" placeholder="Search motor, tag, size (e.g. C6, 29 mm, L1)" value={q} onChange={(e) => setQ(e.target.value)} aria-label="Search templates" />
        {tab === 'library' && (
          <>
            <Select value={maker} onChange={(e) => setMaker(e.target.value)} aria-label="Motor maker"><option value="">All makers</option>{makers.map((m) => <option key={m}>{m}</option>)}</Select>
            <Select value={cls} onChange={(e) => setCls(e.target.value)} aria-label="Power class"><option value="">All classes</option>{classes.map((c) => <option key={c}>{c}</option>)}</Select>
            <Select value={level} onChange={(e) => setLevel(e.target.value)} aria-label="Difficulty"><option value="">Any difficulty</option><option>Beginner</option><option>Intermediate</option><option>Advanced</option></Select>
          </>
        )}
        <Select value={tag} onChange={(e) => setTag(e.target.value)} aria-label="Tag"><option value="">All tags</option>{allTags.map((t) => <option key={t}>{t}</option>)}</Select>
        <Select value={sort} onChange={(e) => setSort(e.target.value)} aria-label="Sort">{SORTS.map((s) => <option key={s.id} value={s.id}>{s.label}</option>)}</Select>
        <label className="check small"><input type="checkbox" checked={onlyOk} onChange={(e) => setOnlyOk(e.target.checked)} /> Only designs that pass every rule</label>
        <span className="muted small tpl-count">{list.length} shown</span>
      </section>

      {tab === 'mine' && authShown && (
        <p className="muted tpl-account">{signedIn ? 'These are kept with your account.' : <>These are saved in this browser. <button className="link inline" onClick={() => useAccount.getState().open()}>Sign in</button> to keep them with an account.</>}</p>
      )}
      {tab === 'mine' && user.length === 0 && (
        <div className="tpl-empty"><p><strong>No templates of your own yet.</strong></p><p className="muted">Open the editor, design a rocket, and choose “Save as a template” in the File menu. Add tags such as “L1 cert” or “kids’ first rocket” to find it later.</p></div>
      )}

      <section className="tpl-grid" aria-label="Templates">
        {list.slice(0, limit).map((c) => <CardView key={c.key} c={c} onDetails={() => (c.template ? setDetail(c.template) : c.user && setMineDetail(c.user.id))} />)}
        {tab === 'library' && list.length === 0 && <p className="muted pad">No templates match. Try clearing a filter.</p>}
      </section>
      {tab === 'mine' && (
        <ul className="tpl-mine-edit">
          {user.map((u) => (
            <li key={u.id}>
              <strong>{u.name}</strong>
              <input aria-label={`Tags for ${u.name}`} defaultValue={u.tags.join(', ')} placeholder="tags, separated by commas" onBlur={(e) => updateUser(u.id, { tags: e.target.value.split(',').map((t) => t.trim()).filter(Boolean) })} />
              <button className="link small" onClick={() => { if (window.confirm(`Delete “${u.name}”? This cannot be undone.`)) removeUser(u.id); }}>Delete</button>
            </li>
          ))}
        </ul>
      )}
      {list.length > limit && <div className="tpl-more"><button className="btn" onClick={() => setLimit(limit + PAGE)}>Show more ({list.length - limit} left)</button></div>}

      <footer className="home-foot"><p>Brand names belong to their owners and are used only to identify compatible parts.</p></footer>
      {mineDetail && user.find((u) => u.id === mineDetail) && <MyTemplateDialog t={user.find((u) => u.id === mineDetail)!} onClose={() => setMineDetail(null)} />}
      {detail && <TemplateDialog template={detail} onClose={() => setDetail(null)} />}
    </div>
  );
}
