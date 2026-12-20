import { lazy, Suspense, useEffect, useMemo, useRef, useState } from 'react';
import { analyze, stabilityVerdict, willTumble } from '../../engine/analysis';
import { desktopApp } from '../../desktop';
import { motorTooWide } from '../../engine/doctor';
import { findById, findStage, motorMounts, typeLabel } from '../../engine/model';
import { formatWithUnit } from '../../engine/units';
import { useDesign } from '../../store/design';
import { useSettledRocket } from '../../store/drag';
import { useFlight } from '../../store/flight';
import { usePalette } from '../../store/palette';
import { usePlayer } from '../../store/player';
import { useSettings } from '../../store/settings';
import { useTour } from '../../store/tour';
import { landing, useUI } from '../../store/ui';
import { useAnalysis } from '../../store/analysis';
import { useMC } from '../../store/montecarlo';
import { useWeather } from '../../store/weather';
import { ADD_GROUPS, ComponentTree } from '../ComponentTree';
import { Doctor } from '../Doctor';
import { FlightChart } from '../FlightChart';
import { PartIcon } from '../PartIcon';
import { Properties } from '../Properties';
import { ViewSkeleton } from '../Skeleton';
import { toolsIn } from '../ToolsMenu';
import { Viewport2D } from '../Viewport2D';

const Viewport3D = lazy(() => import('../Viewport3D'));

interface Item { label: string; run?: () => void; disabled?: boolean; keys?: string; checked?: boolean }
type Entry = Item | 'sep';

/** A menu bar that works like a desktop program's: click a title to open it, then slide along to the others. */
function MenuBar({ menus }: { menus: Array<{ title: string; items: Entry[] }> }) {
  const [open, setOpen] = useState<number | null>(null);
  const ref = useRef<HTMLElement>(null);
  useEffect(() => {
    if (open === null) return;
    const away = (e: Event) => { if (!ref.current?.contains(e.target as Node)) setOpen(null); };
    const esc = (e: KeyboardEvent) => { if (e.key === 'Escape') setOpen(null); };
    document.addEventListener('pointerdown', away); document.addEventListener('keydown', esc);
    return () => { document.removeEventListener('pointerdown', away); document.removeEventListener('keydown', esc); };
  }, [open]);
  return (
    <nav className="or-menubar" ref={ref} aria-label="Menu">
      {menus.map((m, i) => (
        <div key={m.title} className="or-menu">
          <button className="or-menu-title" aria-haspopup="menu" aria-expanded={open === i}
            onClick={() => setOpen(open === i ? null : i)} onPointerEnter={() => { if (open !== null) setOpen(i); }}>{m.title}</button>
          {open === i && (
            <div className="or-menu-pop" role="menu">
              {m.items.map((it, k) => it === 'sep' ? <div key={`s${k}`} className="or-sep" role="separator" /> : (
                <button key={it.label} role={it.checked === undefined ? 'menuitem' : 'menuitemradio'} aria-checked={it.checked} disabled={it.disabled}
                  onClick={() => { setOpen(null); it.run?.(); }}>
                  <span className="or-check" aria-hidden="true">{it.checked ? '●' : ''}</span>
                  <span className="or-item-label">{it.label}</span>
                  {it.keys && <span className="or-keys">{it.keys}</span>}
                </button>
              ))}
            </div>
          )}
        </div>
      ))}
    </nav>
  );
}

/** The numbers OpenRocket writes in the corners of its rocket figure. */
function FigureInfo() {
  const rocket = useSettledRocket();
  const units = useSettings((s) => s.units);
  const th = useSettings((s) => s.thresholds);
  const flight = useFlight((s) => s.result);
  const a = useMemo(() => analyze(rocket), [rocket]);
  const v = stabilityVerdict(a.margin, th);
  const noFit = useMemo(() => motorTooWide(rocket), [rocket]);
  const f = flight && flight.ok && !noFit && !willTumble(a.margin, th) ? flight : null;
  const len = (m: number) => formatWithUnit(m, 'length', units);
  const dist = (m: number) => (units === 'metric' ? `${m.toFixed(0)} m` : `${(m * 3.28084).toFixed(0)} ft`);
  const speed = (ms: number) => (units === 'metric' ? `${ms.toFixed(0)} m/s` : `${(ms * 3.28084).toFixed(0)} ft/s`);
  const accel = (ms2: number) => (units === 'metric' ? `${ms2.toFixed(0)} m/s²` : `${(ms2 * 3.28084).toFixed(0)} ft/s²`);
  const pct = a.length > 0 ? (a.margin * a.refDiameter / a.length) * 100 : 0;
  return (
    <>
      <div className="or-info tl">
        <strong>{rocket.name || 'Rocket'}</strong>
        <span>Length {len(a.length)}, max. diameter {len(a.refDiameter)}</span>
        <span>Mass with motors {formatWithUnit(a.mass, 'mass', units)}</span>
      </div>
      <div className="or-info tr">
        <span>Stability: <b className={`or-stab ${v.color}`}>{a.margin.toFixed(2)} cal</b> / {pct.toFixed(1)} %</span>
        <span>CG: {len(a.cg)}</span>
        <span>CP: {len(a.cp)}</span>
      </div>
      <div className="or-info bl">
        {f ? <>
          <span>Apogee: {dist(f.apogee)}</span>
          <span>Max. velocity: {speed(f.maxVelocity)} (Mach {f.maxMach.toFixed(2)})</span>
          <span>Max. acceleration: {accel(f.maxAccel)}</span>
        </> : <span>{noFit ? 'No flight: the motor is wider than its tube' : flight && !flight.ok ? (flight.reason ?? 'No flight') : flight ? 'No height: it would not fly straight' : 'Calculating…'}</span>}
      </div>
    </>
  );
}

/** OpenRocket's component configuration window: the selected part's settings, in a small window you can move. */
function EditWindow({ onClose }: { onClose: () => void }) {
  const rocket = useSettledRocket();
  const selectedId = useDesign((s) => s.selectedId);
  const [pos, setPos] = useState<{ x: number; y: number } | null>(null);
  const win = useRef<HTMLDivElement>(null);
  const stage = selectedId ? findStage(rocket, selectedId) : null;
  const entry = selectedId && !stage ? findById(rocket, selectedId) : null;
  if (!stage && !entry) return null;
  const title = stage ? `${stage.name} configuration` : `${typeLabel(entry!.c)} configuration`;
  const drag = (e: React.PointerEvent) => {
    if (e.button !== 0 || (e.target as HTMLElement).closest('button')) return;
    const el = win.current, box = el?.offsetParent?.getBoundingClientRect();
    if (!el || !box) return;
    const r = el.getBoundingClientRect(), dx = e.clientX - r.left, dy = e.clientY - r.top;
    const move = (ev: PointerEvent) => setPos({
      x: Math.min(Math.max(ev.clientX - box.left - dx, 0), box.width - r.width),
      y: Math.min(Math.max(ev.clientY - box.top - dy, 0), box.height - 40),
    });
    const up = () => { window.removeEventListener('pointermove', move); window.removeEventListener('pointerup', up); };
    window.addEventListener('pointermove', move); window.addEventListener('pointerup', up);
  };
  return (
    <div className="or-window" ref={win} role="dialog" aria-label={title} style={pos ? { left: pos.x, top: pos.y, right: 'auto' } : undefined}>
      <div className="or-window-title" onPointerDown={drag}>
        <span>{title}</span>
        <button className="or-x" onClick={onClose} aria-label="Close" title="Close">×</button>
      </div>
      <div className="or-window-body"><Properties /></div>
      <div className="or-window-foot"><button className="or-btn" onClick={onClose}>Close</button></div>
    </div>
  );
}

function SimulationsTab() {
  const rocket = useSettledRocket();
  const units = useSettings((s) => s.units);
  const th = useSettings((s) => s.thresholds);
  const flight = useFlight((s) => s.result);
  const running = useFlight((s) => s.running);
  const a = useMemo(() => analyze(rocket), [rocket]);
  const noFit = useMemo(() => motorTooWide(rocket), [rocket]);
  const tumbles = willTumble(a.margin, th);
  const f = flight && flight.ok && !noFit ? flight : null;
  const motor = motorMounts(rocket).map((m) => m.mount.designation).join(' + ') || 'No motor';
  const dist = (m: number) => (units === 'metric' ? `${m.toFixed(0)} m` : `${(m * 3.28084).toFixed(0)} ft`);
  const speed = (ms: number) => (units === 'metric' ? `${ms.toFixed(1)} m/s` : `${(ms * 3.28084).toFixed(1)} ft/s`);
  const accel = (ms2: number) => (units === 'metric' ? `${ms2.toFixed(0)} m/s²` : `${(ms2 * 3.28084).toFixed(0)} ft/s²`);
  const secs = (s: number) => `${s.toFixed(1)} s`;
  const ok = !!f && !tumbles;
  const status = running ? 'Running' : ok ? 'Up to date' : 'Problem';
  const cells = f ? [
    speed(f.railExitSpeed), tumbles ? '—' : dist(f.apogee), tumbles ? '—' : secs(Math.max(f.apogeeTime - f.burnout, 0)),
    speed(f.maxVelocity), accel(f.maxAccel), tumbles ? '—' : secs(f.apogeeTime), secs(f.flightTime), speed(f.landingSpeed),
  ] : Array<string>(8).fill('—');
  return (
    <div className="or-sims">
      <div className="or-toolbar">
        <button className="or-btn" disabled={noFit} onClick={() => void usePlayer.getState().openPlayer()}>Run in 3D</button>
        <button className="or-btn" onClick={() => useAnalysis.getState().openDialog()}>Plot / export</button>
        <button className="or-btn" onClick={() => useMC.getState().openDialog()}>Landing zone</button>
        <button className="or-btn" onClick={() => useWeather.getState().openDialog()}>Weather</button>
        <span className="or-muted">The simulation runs again by itself every time the design or the launch conditions change.</span>
      </div>
      <div className="or-table-wrap">
        <table className="or-table">
          <thead><tr>
            <th aria-label="Status" />
            <th>Name</th><th>Configuration</th><th>Velocity off rod</th><th>Apogee</th><th>Optimum delay</th>
            <th>Max. velocity</th><th>Max. acceleration</th><th>Time to apogee</th><th>Flight time</th><th>Ground hit velocity</th>
          </tr></thead>
          <tbody><tr className="or-row-on">
            <td><span className={`or-status ${running ? 'run' : ok ? 'ok' : 'bad'}`} title={status} aria-label={status} /></td>
            <td>Simulation 1</td><td>{motor}</td>
            {cells.map((c, i) => <td key={i} className="num">{c}</td>)}
          </tr></tbody>
        </table>
        {!ok && !running && <p className="or-muted or-why">{noFit ? 'The motor is wider than its tube. Choose a smaller motor.' : tumbles ? 'This rocket is not stable, so it would not fly straight and has no apogee.' : flight?.reason ?? ''}</p>}
      </div>
      <div className="or-sims-lower">
        <section className="or-group or-plot" aria-label="Flight plot and launch conditions"><div className="or-group-title">Plot and launch conditions</div><FlightChart /></section>
        <section className="or-group or-doctor" aria-label="Design Doctor"><Doctor /></section>
      </div>
    </div>
  );
}

/** The editor laid out like OpenRocket, for people who know that program: same parts, same numbers, familiar places. */
export function ClassicEditor() {
  const go = useUI((s) => s.go);
  const openLibrary = useUI((s) => s.openLibrary);
  const settings = useSettings();
  const rocket = useDesign((s) => s.rocket);
  const selectedId = useDesign((s) => s.selectedId);
  const canUndo = useDesign((s) => s.past.length > 0);
  const canRedo = useDesign((s) => s.future.length > 0);
  const [tab, setTab] = useState<'design' | 'sims'>('design');
  const [editOpen, setEditOpen] = useState(true);
  const noFit = useDesign((s) => motorTooWide(s.rocket));
  const st = useDesign.getState;
  // choosing a part opens its window again
  useEffect(() => { if (selectedId) setEditOpen(true); }, [selectedId]);
  // the dialogs (parts & motors, Analyze, Build, Settings…) open over the page, outside this layout: mark the page so they match it
  useEffect(() => {
    document.documentElement.classList.add('or-on');
    return () => document.documentElement.classList.remove('or-on');
  }, []);
  const motor = motorMounts(rocket).map((m) => m.mount.designation).join(' + ');
  const view = settings.view;

  const tool = (id: string) => toolsIn('File').concat(toolsIn('Analyze'), toolsIn('Build')).find((t) => t.id === id)!;
  const asItem = (id: string): Item => { const t = tool(id); return { label: t.label, run: t.run }; };
  const menus: Array<{ title: string; items: Entry[] }> = [
    { title: 'File', items: [
      { label: 'New rocket', run: () => go('dashboard') },
      asItem('open-file'), asItem('import-ork'), 'sep',
      { ...asItem('save-file'), keys: 'Ctrl+S' }, asItem('export-ork'), asItem('save-template'), asItem('share'), 'sep',
      asItem('templates'), { label: 'Back to home', run: () => go(landing()) },
    ] },
    { title: 'Edit', items: [
      { label: 'Undo', run: () => st().undo(), disabled: !canUndo, keys: 'Ctrl+Z' },
      { label: 'Redo', run: () => st().redo(), disabled: !canRedo, keys: 'Ctrl+Y' }, 'sep',
      { label: 'Duplicate', run: () => selectedId && st().duplicate(selectedId), disabled: !selectedId, keys: 'Ctrl+D' },
      { label: 'Delete', run: () => selectedId && st().remove(selectedId), disabled: !selectedId, keys: 'Del' }, 'sep',
      { label: 'Resize the rocket…', run: tool('scale').run },
      { label: 'Preferences', run: () => go('settings'), keys: 'Ctrl+,' },
    ] },
    { title: 'Analyze', items: toolsIn('Analyze').map((t) => ({ label: t.label, run: t.run })) },
    { title: 'Build', items: toolsIn('Build').map((t) => ({ label: t.label, run: t.run })) },
    { title: 'View', items: [
      { label: 'Side view', run: () => settings.setView('2d'), checked: view === '2d' },
      { label: '3D', run: () => settings.setView('3d'), checked: view === '3d' }, 'sep',
      { label: 'Metric units', run: () => settings.setUnits('metric'), checked: settings.units === 'metric' },
      { label: 'Imperial units', run: () => settings.setUnits('imperial'), checked: settings.units === 'imperial' }, 'sep',
      { label: 'Light', run: () => settings.setPrefs({ themeMode: 'light' }), checked: !settings.dark },
      { label: 'Dark', run: () => settings.setPrefs({ themeMode: 'dark' }), checked: settings.dark }, 'sep',
      { label: 'Trajectory layout', run: () => settings.setPrefs({ editorStyle: 'modern' }), checked: false },
      { label: 'OpenRocket layout', checked: true },
    ] },
    { title: 'Help', items: [
      { label: 'Search every command', run: () => usePalette.getState().openPalette(), keys: 'Ctrl+K' },
      { label: 'Start the tutorial', run: () => { settings.setPrefs({ editorStyle: 'modern' }); useTour.getState().start(); } },
      { label: 'How it’s checked', run: () => go('validation') },
      ...(desktopApp ? [{ label: 'Check for updates', run: () => { void desktopApp!.checkForUpdates(); go('settings'); } }] : []),
      { label: 'About Trajectory', run: () => go('about') },
    ] },
  ];

  return (
    <div className="or-app">
      <header className="or-titlebar">
        <button className="or-brand" onClick={() => go(landing())} title="Back to home"><span aria-hidden="true">▲</span> Trajectory</button>
        <MenuBar menus={menus} />
        <input className="or-name" aria-label="Rocket name" value={rocket.name} onChange={(e) => st().update((r) => { r.name = e.target.value; }, 'rename')} />
        <span className="or-spacer" />
        <button className="or-btn" onClick={() => openLibrary()}>Parts &amp; motors</button>
        <button className="or-btn primary" disabled={noFit} onClick={() => void usePlayer.getState().openPlayer()} title={noFit ? 'The motor is wider than its tube. Pick a smaller motor first.' : 'Watch this rocket fly in 3D'}>▶ Fly in 3D</button>
        <button className="or-btn" onClick={() => settings.setPrefs({ editorStyle: 'modern' })} title="Go back to Trajectory's own layout. You can switch again in View, or in Settings.">Trajectory layout</button>
      </header>

      <div className="or-tabs" role="tablist" aria-label="Sections">
        <button role="tab" aria-selected={tab === 'design'} onClick={() => setTab('design')}>Rocket design</button>
        <button role="tab" aria-selected={tab === 'sims'} onClick={() => setTab('sims')}>Flight simulations</button>
      </div>

      {tab === 'design' ? (
        <main className="or-design" role="tabpanel" aria-label="Rocket design">
          <div className="or-upper">
            <section className="or-group or-tree" aria-label="Rocket parts">
              <div className="or-group-title">Rocket</div>
              <ComponentTree />
              <div className="or-tree-buttons">
                <button className="or-btn" disabled={!selectedId} onClick={() => selectedId && st().move(selectedId, -1)}>Move up</button>
                <button className="or-btn" disabled={!selectedId} onClick={() => selectedId && st().move(selectedId, 1)}>Move down</button>
                <button className="or-btn" disabled={!selectedId} onClick={() => setEditOpen(true)}>Edit</button>
                <button className="or-btn" onClick={() => st().addStage()}>New stage</button>
                <button className="or-btn" disabled={!selectedId} onClick={() => selectedId && st().remove(selectedId)}>Delete</button>
              </div>
            </section>
            <section className="or-group or-add" aria-label="Add new component">
              <div className="or-group-title">Add new component</div>
              <div className="or-add-scroll">
                {ADD_GROUPS.map((g) => (
                  <div key={g.title} className="or-add-group">
                    <div className="or-add-head">{g.title}</div>
                    <div className="or-add-grid">
                      {g.items.map((it) => (
                        <button key={it.label} className="or-add-btn" title={`Add ${it.label.toLowerCase()}${selectedId ? ' next to or inside the selected part' : ''}`}
                          onClick={() => { if (it.action === 'stage') st().addStage(); else st().add(it.type, selectedId ?? undefined, it.preset); }}>
                          <PartIcon type={it.type} /><span>{it.label.replace(' (a new one below)', '')}</span>
                        </button>
                      ))}
                    </div>
                  </div>
                ))}
              </div>
            </section>
          </div>

          <section className="or-figure" aria-label="Rocket figure">
            <div className="or-toolbar">
              <label className="or-field">View:
                <select value={view} onChange={(e) => settings.setView(e.target.value as '2d' | '3d')}>
                  <option value="2d">Side view</option><option value="3d">3D</option>
                </select>
              </label>
              <span className="or-muted">{view === '2d' ? 'Click a part to edit it. Drag its orange dots to resize, scroll to zoom.' : 'Drag to turn it, scroll to zoom.'}</span>
              <span className="or-spacer" />
              <span className="or-field">Flight configuration:
                <button className="or-btn or-config" onClick={() => openLibrary('motors')} title="Choose the motor">{motor || 'No motor'} ▾</button>
              </span>
            </div>
            <div className="or-canvas">
              <div className="stage">{view === '2d' ? <Viewport2D /> : <Suspense fallback={<ViewSkeleton />}><Viewport3D /></Suspense>}</div>
              <FigureInfo />
              {editOpen && <EditWindow onClose={() => { setEditOpen(false); st().select(null); }} />}
            </div>
          </section>
        </main>
      ) : <main className="or-design" role="tabpanel" aria-label="Flight simulations"><SimulationsTab /></main>}

      <footer className="or-status-bar">Computational estimate only. Not a substitute for safety review. Follow NAR / TRA safety codes before flying.</footer>
    </div>
  );
}
