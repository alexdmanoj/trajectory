import { lazy, Suspense, useEffect, useState } from 'react';
import { useDesign } from './store/design';
import { motorTooWide } from './engine/doctor';
import './store/flight';
import { useSettings } from './store/settings';
import { usePlayer } from './store/player';
import { landing, useUI } from './store/ui';
import { ComponentTree } from './ui/ComponentTree';
import { Doctor } from './ui/Doctor';
import { FlightLogDialog } from './ui/FlightLogDialog';
import { Player } from './ui/player/Player';
import { useMC } from './store/montecarlo';
import { useWeather } from './store/weather';
import { useAnalysis } from './store/analysis';
import { useScale } from './store/scale';
import { useChecks } from './store/checks';
import { useExplore } from './store/explore';
import { useBuild } from './store/build';
import { useGuide } from './store/guide';
import { downloadPrintFile } from './ui/build/printDownload';
import { ToolsMenu } from './ui/ToolsMenu';
import { MoreMenu } from './ui/MoreMenu';
import { PrintHead } from './ui/PrintHead';
import { UpdateToast } from './ui/UpdateToast';
import { useDialogFocus } from './ui/useDialogFocus';
import { openFromLocation, saveDesignFile } from './ui/designIO';
import { CommandPalette, ShortcutsDialog, useGlobalShortcuts } from './ui/CommandPalette';
import { usePalette } from './store/palette';
import { ImportDialog, useFileDrop } from './ui/ImportDialog';
import { FlightChart } from './ui/FlightChart';
import { Home } from './ui/Home';
import { Dashboard } from './ui/dashboard/Dashboard';
import { ClassicEditor } from './ui/classic/ClassicEditor';
import { OriginBar, SaveTemplateDialog } from './ui/templates/EditorTemplates';
import { Library } from './ui/Library';
import { Properties } from './ui/Properties';
import { StatsBar } from './ui/StatsBar';
import { EditorSkeleton, ResultsSkeleton, ViewSkeleton } from './ui/Skeleton';
import { AboutPage } from './ui/pages/AboutPage';
import { FaqPage } from './ui/pages/FaqPage';
import { FeedbackPage } from './ui/pages/FeedbackPage';
import { PrivacyPage } from './ui/pages/PrivacyPage';
import { AccountButton } from './ui/account/AccountButton';
import { AuthDialog } from './ui/account/AuthDialog';
import { useFlight } from './store/flight';
import { Tour } from './ui/Tour';
import { Viewport2D } from './ui/Viewport2D';
import { useStandby } from './ui/intro/useStandby';
import { EventHeaderSlot, EventMount } from './events';
import { BrandMark } from './ui/BrandMark';
import { usePrint } from './store/print';

const TemplatesPage = lazy(() => import('./ui/templates/TemplatesPage').then((m) => ({ default: m.TemplatesPage })));
const SettingsPage = lazy(() => import('./ui/settings/SettingsPage'));
const ValidationPage = lazy(() => import('./ui/ValidationPage').then((m) => ({ default: m.ValidationPage })));
const Intro = lazy(() => import('./ui/intro/Intro'));
const AdminPage = lazy(() => import('./ui/admin/AdminPage'));
const Standby = lazy(() => import('./ui/intro/Standby'));
const BuildSheetDialog = lazy(() => import('./ui/build/BuildSheetDialog'));
const GuideDialog = lazy(() => import('./ui/build/GuideDialog'));
const PrintCheckDialog = lazy(() => import('./ui/build/PrintCheckDialog'));
const ExploreDialog = lazy(() => import('./ui/explore/ExploreDialog'));
const ScaleDialog = lazy(() => import('./ui/scale/ScaleDialog'));
const AnalysisDialog = lazy(() => import('./ui/analysis/AnalysisDialog'));
const ChecksDialog = lazy(() => import('./ui/checks/ChecksDialog'));
const WeatherDialog = lazy(() => import('./ui/weather/WeatherDialog'));
const MonteCarloDialog = lazy(() => import('./ui/montecarlo/MonteCarloDialog'));
const Viewport3D = lazy(() => import('./ui/Viewport3D'));

type Panel = 'parts' | 'view' | 'props';

/** Starts the 3D flight, unless a motor is wider than its tube: such a rocket cannot be built, so its flight would mean nothing. */
function FlyButton() {
  const noFit = useDesign((st) => motorTooWide(st.rocket));
  return <button className="btn primary" data-tour="fly" disabled={noFit} onClick={() => void usePlayer.getState().openPlayer()} title={noFit ? 'The motor is wider than its tube. Pick a smaller motor first.' : 'Watch this rocket fly in 3D'}>▶ Fly<span className="desk"> in 3D</span></button>;
}

export default function App() {
  const route = useUI((s) => s.route);
  const [asleep, wake] = useStandby(route === 'intro');
  useFileDrop();
  useGlobalShortcuts();
  useDialogFocus();
  useEffect(() => { openFromLocation(); const h = () => { openFromLocation(); }; window.addEventListener('hashchange', h); return () => window.removeEventListener('hashchange', h); }, []);
  return (
    <>
      {asleep && <Suspense fallback={null}><Standby onWake={wake} /></Suspense>}
      <div className="route" key={route}>{route === 'intro' ? <Suspense fallback={<div className="intro-wait" />}><Intro /></Suspense> : route === 'home' ? <Home /> : route === 'dashboard' ? <Dashboard /> : route === 'templates' ? <Suspense fallback={<ViewSkeleton label="Loading templates" />}><TemplatesPage /></Suspense> : route === 'settings' ? <Suspense fallback={<ViewSkeleton label="Loading settings" />}><SettingsPage /></Suspense> : route === 'validation' ? <Suspense fallback={<ViewSkeleton label="Loading" />}><ValidationPage /></Suspense> : route === 'about' ? <AboutPage /> : route === 'faq' ? <FaqPage /> : route === 'feedback' ? <FeedbackPage /> : route === 'privacy' ? <PrivacyPage /> : route === 'admin' ? <Suspense fallback={<ViewSkeleton label="Loading" />}><AdminPage /></Suspense> : <Editor />}</div>
      <Library />
      <ImportDialog />
      <FlightLogDialog />
      <Player />
      <McMount />
      <WxMount />
      <ChecksMount />
      <AnalysisMount />
      <ScaleMount />
      <ExploreMount />
      <BuildMount />
      <GuideMount />
      <PrintCheckMount />
      <Tour />
      <SaveTemplateDialog />
      <CommandPalette />
      <ShortcutsDialog />
      <UpdateToast />
      <AuthDialog />
      <EventMount />
    </>
  );
}

function BuildMount() {
  const open = useBuild((s) => s.open);
  return open ? <Suspense fallback={null}><BuildSheetDialog /></Suspense> : null;
}

function GuideMount() {
  const open = useGuide((s) => s.open);
  return open ? <Suspense fallback={null}><GuideDialog /></Suspense> : null;
}

function PrintCheckMount() {
  const open = usePrint((s) => s.ask !== null);
  return open ? <Suspense fallback={null}><PrintCheckDialog /></Suspense> : null;
}

function ExploreMount() {
  const open = useExplore((s) => s.open);
  return open ? <Suspense fallback={null}><ExploreDialog /></Suspense> : null;
}

function ScaleMount() {
  const open = useScale((s) => s.open);
  return open ? <Suspense fallback={null}><ScaleDialog /></Suspense> : null;
}

function AnalysisMount() {
  const open = useAnalysis((s) => s.open);
  return open ? <Suspense fallback={null}><AnalysisDialog /></Suspense> : null;
}

function ChecksMount() {
  const open = useChecks((s) => s.open);
  return open ? <Suspense fallback={null}><ChecksDialog /></Suspense> : null;
}

function WxMount() {
  const open = useWeather((s) => s.dialogOpen);
  return open ? <Suspense fallback={null}><WeatherDialog /></Suspense> : null;
}

function McMount() {
  const open = useMC((s) => s.open);
  return open ? (
    <Suspense fallback={<div className="modal-back"><div className="modal mc-modal"><header className="modal-head"><h2>Landing zone</h2></header><div className="mc-body"><aside className="mc-settings"><ResultsSkeleton /></aside><section className="mc-results"><ResultsSkeleton /></section></div></div></div>}>
      <MonteCarloDialog />
    </Suspense>
  ) : null;
}

/** Undo, redo, delete, save and duplicate from the keyboard, in either editor layout. */
function useEditorKeys() {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement;
      const typing = t instanceof HTMLInputElement || t instanceof HTMLTextAreaElement || t instanceof HTMLSelectElement;
      const mod = e.ctrlKey || e.metaKey;
      const st = useDesign.getState();
      if (mod && e.key.toLowerCase() === 'z' && !typing) { e.preventDefault(); if (e.shiftKey) st.redo(); else st.undo(); }
      else if (mod && e.key.toLowerCase() === 'y' && !typing) { e.preventDefault(); st.redo(); }
      else if ((e.key === 'Delete' || e.key === 'Backspace') && !typing && st.selectedId) { e.preventDefault(); st.remove(st.selectedId); }
      else if (mod && e.key.toLowerCase() === 's') { e.preventDefault(); saveDesignFile(); }
      else if (mod && e.key.toLowerCase() === 'd' && !typing && st.selectedId) { e.preventDefault(); st.duplicate(st.selectedId); }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);
}

/** True on screens wide enough for the OpenRocket-style layout; phones and narrow windows keep the normal editor. */
function useWide(): boolean {
  const q = '(min-width: 980px)';
  const [wide, setWide] = useState(() => window.matchMedia(q).matches);
  useEffect(() => { const m = window.matchMedia(q); const h = () => setWide(m.matches); m.addEventListener('change', h); return () => m.removeEventListener('change', h); }, []);
  return wide;
}

function Editor() {
  useEditorKeys();
  const classic = useSettings((s) => s.editorStyle === 'openrocket');
  const wide = useWide();
  return classic && wide ? <ClassicEditor /> : <ModernEditor />;
}

function ModernEditor() {
  const { view, setView } = useSettings();
  const noLimits = useSettings((st) => st.noLimits);
  const go = useUI((s) => s.go);
  const openLibrary = useUI((s) => s.openLibrary);
  const rocket = useDesign((s) => s.rocket);
  const canUndo = useDesign((s) => s.past.length > 0);
  const canRedo = useDesign((s) => s.future.length > 0);
  const [panel, setPanel] = useState<Panel>('view');
  // "Ready to launch?" in the figures strip brings the Design Doctor into view (on a phone, it lives on the Parts tab)
  const showChecks = () => { setPanel('parts'); requestAnimationFrame(() => document.querySelector('[data-tour=doctor]')?.scrollIntoView({ block: 'start', behavior: window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' })); };
  // Show the editor's outline while the first prediction is calculated (at least a moment, so it does not flash).
  const hasFlight = useFlight((s) => s.result !== null);
  const [minWait, setMinWait] = useState(false);
  const [giveUp, setGiveUp] = useState(false);
  // Never longer than 0.45 s: a brief flash of the layout, then the real editor.
  useEffect(() => { const a = setTimeout(() => setMinWait(true), 180), b = setTimeout(() => setGiveUp(true), 450); return () => { clearTimeout(a); clearTimeout(b); }; }, []);
  const ready = (hasFlight && minWait) || giveUp;

  return (
    <div className="app" data-panel={panel}>
      <PrintHead what="Design summary" />
      <header className="topbar">
        <button className="brand link-plain" onClick={() => go(landing())} title="Back to home"><BrandMark /> Trajectory</button>
        <input
          className="doc-name" aria-label="Rocket name" value={rocket.name}
          onChange={(e) => useDesign.getState().update((r) => { r.name = e.target.value; }, 'rename')}
        />
        <div className="seg desk undo-redo" role="group" aria-label="Undo and redo">
          <button onClick={() => useDesign.getState().undo()} disabled={!canUndo} title="Undo (Ctrl+Z)" aria-label="Undo"><svg viewBox="0 0 16 16" width="15" height="15" aria-hidden="true"><path d="M6 3L2.5 6.5 6 10M3 6.5h6.5a4 4 0 010 8H7" /></svg></button>
          <button onClick={() => useDesign.getState().redo()} disabled={!canRedo} title="Redo (Ctrl+Shift+Z)" aria-label="Redo"><svg viewBox="0 0 16 16" width="15" height="15" aria-hidden="true"><path d="M10 3l3.5 3.5L10 10M13 6.5H6.5a4 4 0 000 8H9" /></svg></button>
        </div>
        <EventHeaderSlot />
        {noLimits && <button className="pill warn nolimits-pill" onClick={() => go('settings')} title="Experimental: part sizes are not limited. Results for very large or very small rockets are not meaningful. Click to change.">No limits</button>}
        <div className="spacer desk" />
        <button className="btn" data-tour="libbtn" onClick={() => openLibrary()}>Parts &amp; motors</button>
        <span className="desk" data-tour="tools"><ToolsMenu /></span>
        <button className="btn desk print-kit" onClick={() => downloadPrintFile(useDesign.getState().rocket)} title="The whole rocket as one STL, every part already standing the way it prints and spaced out on the plate — no supports, no couplers to glue: the launch lug is on the tube, the joints twist and lock, the motor mount is built in with its screw-on cap. Bed size and lettering are set in Build, Modelling guide.">Print kit (.stl)</button>
        <FlyButton />
        <MoreMenu />
        <button className="btn desk icon-btn" onClick={() => usePalette.getState().openPalette()} title="Search every command (Ctrl+K)" aria-label="Search every command"><svg viewBox="0 0 16 16" width="15" height="15" aria-hidden="true"><path d="M7 2a5 5 0 105 5 5 5 0 00-5-5zm3.6 8.6L14 14" /></svg></button>
        <AccountButton variant="bar" />
        <button className="btn desk icon-btn" data-tour="settings" onClick={() => go('settings')} title="Settings (Ctrl+,)" aria-label="Settings">⚙</button>
      </header>

      {ready && <OriginBar />}
      {!ready && <EditorSkeleton />}
      {ready && <StatsBar onChecks={showChecks} />}

      {ready && <nav className="mobile-tabs" aria-label="Panels">
        {(['parts', 'view', 'props'] as const).map((p) => (
          <button key={p} aria-pressed={panel === p} onClick={() => setPanel(p)}>{p === 'parts' ? 'Parts' : p === 'view' ? 'View' : 'Edit'}</button>
        ))}
      </nav>}

      {ready && <main className="workspace reveal">
        <aside className="panel left" aria-label="Parts and Design Doctor" data-tour="tree"><ComponentTree /><Doctor /></aside>
        <section className="panel center" aria-label="Rocket view">
          <div className="view-tools">
            <div className="seg" role="group" aria-label="View mode" data-tour="viewtoggle">
              <button aria-pressed={view === '2d'} onClick={() => setView('2d')}>Side view</button>
              <button aria-pressed={view === '3d'} onClick={() => setView('3d')}>3D</button>
            </div>
            <span className="muted small">{view === '2d' ? 'Click a part, then drag its dots to resize.' : 'Click a part, then drag its dots to resize. Drag anywhere else to turn the rocket.'}</span>
            <button className="btn small or-switch" onClick={() => useSettings.getState().setPrefs({ editorStyle: 'openrocket' })} title="Lay the editor out like OpenRocket: parts tree, Add new component buttons, the figure underneath and a Flight simulations tab. Switch back any time.">OpenRocket layout</button>
          </div>
          <div className="stage" data-tour="stage">
            {view === '2d' ? <Viewport2D /> : <Suspense fallback={<ViewSkeleton />}><Viewport3D /></Suspense>}
          </div>
          <FlightChart />
          <p className="notice">Computational estimate only. Not a substitute for safety review. Follow NAR / TRA safety codes before flying.</p>
        </section>
        <aside className="panel right" aria-label="Properties" data-tour="props"><Properties /></aside>
      </main>}
    </div>
  );
}
