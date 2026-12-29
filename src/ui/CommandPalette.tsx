import { useEffect, useMemo, useRef, useState } from 'react';
import { desktopApp } from '../desktop';
import { rank } from '../engine/commands';
import { EXAMPLES } from '../engine/examples';
import { useDesign } from '../store/design';
import { usePalette } from '../store/palette';
import { usePlayer } from '../store/player';
import { useSettings } from '../store/settings';
import { useTour } from '../store/tour';
import { useUI } from '../store/ui';
import { ADD_GROUPS } from './ComponentTree';
import { TOOLS } from './ToolsMenu';

interface Command { id: string; group: string; label: string; keywords?: string; shortcut?: string; run: () => void }


/** The commands, built each time the palette opens so labels such as "Switch to imperial" reflect the current setting. */
function buildCommands(): Command[] {
  const ui = useUI.getState(), settings = useSettings.getState(), design = useDesign.getState();
  const editor = (fn: () => void) => () => { if (useUI.getState().route !== 'editor') ui.go('editor'); fn(); };
  const cmds: Command[] = [
    { id: 'go-home', group: 'Go to', label: 'Welcome page', keywords: 'home start', run: () => ui.go('home') },
    { id: 'go-dash', group: 'Go to', label: 'Dashboard', keywords: 'my rockets projects saved recent', run: () => ui.go('dashboard') },
    { id: 'go-editor', group: 'Go to', label: 'Rocket editor', keywords: 'design build', run: () => ui.go('editor') },
    { id: 'go-templates', group: 'Go to', label: 'Template library', keywords: 'best rocket for every motor', run: () => ui.go('templates') },
    { id: 'go-settings', group: 'Go to', label: 'Settings', keywords: 'preferences options theme text size units site physics limits export backup', shortcut: 'Ctrl ,', run: () => ui.go('settings') },
    { id: 'parts', group: 'Go to', label: 'Parts and motors', keywords: 'catalog library estes aerotech', run: editor(() => ui.openLibrary()) },
    { id: 'motors', group: 'Go to', label: 'Choose a motor', keywords: 'engine thrust', run: editor(() => ui.openLibrary('motors')) },
    { id: 'fly3d', group: 'Flight', label: 'Fly in 3D', keywords: 'play simulation watch launch', shortcut: '', run: editor(() => { void usePlayer.getState().openPlayer(); }) },
    ...TOOLS.filter((t) => t.id !== 'templates').map((t): Command => ({ id: `tool-${t.id}`, group: t.group, label: t.label, keywords: t.hint, run: editor(t.run) })),
    { id: 'undo', group: 'Design', label: 'Undo', shortcut: 'Ctrl Z', run: () => design.undo() },
    { id: 'redo', group: 'Design', label: 'Redo', shortcut: 'Ctrl Shift Z', run: () => design.redo() },
    ...(design.selectedId ? [
      { id: 'dup', group: 'Design', label: 'Duplicate the selected part', shortcut: 'Ctrl D', run: () => design.duplicate(design.selectedId!) },
      { id: 'del', group: 'Design', label: 'Delete the selected part', shortcut: 'Delete', run: () => design.remove(design.selectedId!) },
    ] : []),
    ...ADD_GROUPS.flatMap((g) => g.items.map((it): Command => ({ id: `add-${it.label}`, group: 'Add a part', label: `Add ${it.label === 'CanSat' ? 'CanSat' : it.label.toLowerCase()}`, keywords: `new insert ${g.title}`, run: editor(() => (it.action === 'stage' ? design.addStage() : design.add(it.type, design.selectedId ?? undefined, it.preset))) }))),
    ...EXAMPLES.map((ex): Command => ({ id: `example-${ex.id}`, group: 'Design', label: `Open the example: ${ex.title}`, keywords: 'staging stage booster pod strap-on sample', run: () => { design.replace(ex.build()); ui.go('editor'); } })),
    { id: 'units', group: 'View', label: settings.units === 'metric' ? 'Switch to imperial units (in, ft)' : 'Switch to metric units (mm, m)', keywords: 'inches feet millimetres meters', run: () => settings.setUnits(settings.units === 'metric' ? 'imperial' : 'metric') },
    { id: 'dark', group: 'View', label: settings.dark ? 'Switch to light mode' : 'Switch to dark mode', keywords: 'theme appearance night', run: () => settings.toggleDark() },
    { id: 'level', group: 'View', label: settings.advanced ? 'Switch to beginner view' : 'Switch to advanced view', keywords: 'expert simple options', run: () => settings.setAdvanced(!settings.advanced) },
    { id: 'view', group: 'View', label: settings.view === '2d' ? 'Show the 3D model' : 'Show the side view', keywords: 'camera 2d 3d', run: editor(() => settings.setView(settings.view === '2d' ? '3d' : '2d')) },
    { id: 'layout', group: 'View', label: settings.editorStyle === 'openrocket' ? 'Switch to the Trajectory editor layout' : 'Switch to the OpenRocket editor layout', keywords: 'classic old ui openrocket layout veteran familiar tree add component simulations', run: editor(() => settings.setPrefs({ editorStyle: settings.editorStyle === 'openrocket' ? 'modern' : 'openrocket' })) },
    { id: 'tour', group: 'Help', label: 'Start the tutorial', keywords: 'learn guide walkthrough', run: editor(() => { settings.setPrefs({ editorStyle: 'modern' }); useTour.getState().start(); }) },
    ...(desktopApp ? [{ id: 'updates', group: 'Help', label: 'Check for updates', keywords: 'update upgrade new version install download latest app', run: () => { void desktopApp!.checkForUpdates(); ui.go('settings'); } }] : []),
    { id: 'help', group: 'Help', label: 'Keyboard shortcuts', keywords: 'keys hotkeys cheat sheet', shortcut: '?', run: () => usePalette.getState().openHelp() },
  ];
  return cmds;
}

export function CommandPalette() {
  const open = usePalette((s) => s.palette);
  const close = usePalette((s) => s.closePalette);
  const [query, setQuery] = useState('');
  const [active, setActive] = useState(0);
  const input = useRef<HTMLInputElement>(null);
  const list = useRef<HTMLUListElement>(null);
  const commands = useMemo(() => (open ? buildCommands() : []), [open]);
  const results = useMemo(() => rank(commands, query), [commands, query]);

  useEffect(() => { if (open) { setQuery(''); setActive(0); setTimeout(() => input.current?.focus(), 0); } }, [open]);
  useEffect(() => { setActive(0); }, [query]);
  useEffect(() => { list.current?.querySelector('[aria-selected="true"]')?.scrollIntoView({ block: 'nearest' }); }, [active, results]);

  if (!open) return null;
  const run = (c: Command | undefined) => { if (!c) return; close(); setTimeout(c.run, 0); };
  const onKey = (e: React.KeyboardEvent) => {
    if (e.key === 'ArrowDown') { e.preventDefault(); setActive((a) => Math.min(a + 1, results.length - 1)); }
    else if (e.key === 'ArrowUp') { e.preventDefault(); setActive((a) => Math.max(a - 1, 0)); }
    else if (e.key === 'Enter') { e.preventDefault(); run(results[active]); }
    else if (e.key === 'Escape') { e.preventDefault(); close(); }
  };
  let lastGroup = '';
  return (
    <div className="modal-back palette-back" onMouseDown={close}>
      <div className="palette" role="dialog" aria-modal="true" aria-label="Command palette" onMouseDown={(e) => e.stopPropagation()} onKeyDown={onKey}>
        <input
          ref={input} className="palette-input" placeholder="Type what you want to do…" aria-label="Search commands" role="combobox" aria-expanded="true" aria-controls="palette-list"
          aria-activedescendant={results[active] ? `cmd-${results[active]!.id}` : undefined} value={query} onChange={(e) => setQuery(e.target.value)} autoComplete="off" spellCheck={false}
        />
        <ul id="palette-list" ref={list} className="palette-list" role="listbox">
          {results.length === 0 && <li className="palette-empty">Nothing matches “{query}”. Try a shorter word, like “motor” or “dark”.</li>}
          {results.map((c, i) => {
            const head = !query.trim() && c.group !== lastGroup ? <li key={`g-${c.group}`} className="palette-group" role="presentation">{c.group}</li> : null;
            lastGroup = c.group;
            return [
              head,
              <li key={c.id} id={`cmd-${c.id}`} role="option" aria-selected={i === active} className={`palette-item${i === active ? ' on' : ''}`} onMouseMove={() => setActive(i)} onClick={() => run(c)}>
                <span>{c.label}{query.trim() ? <small className="muted"> {c.group}</small> : null}</span>
                {c.shortcut ? <kbd>{c.shortcut}</kbd> : null}
              </li>,
            ];
          })}
        </ul>
        <div className="palette-foot muted small"><span><kbd>↑</kbd> <kbd>↓</kbd> choose</span><span><kbd>Enter</kbd> run</span><span><kbd>Esc</kbd> close</span></div>
      </div>
    </div>
  );
}

/** Each row: alternatives, each a combination of keys, and what it does. */
export const SHORTCUTS: Array<{ group: string; rows: Array<[string[][], string]> }> = [
  { group: 'Anywhere', rows: [[[['Ctrl', 'K']], 'Open the command palette: type what you want to do'], [[['?']], 'Show this list'], [[['Esc']], 'Close the window or menu that is open']] },
  { group: 'Editing the rocket', rows: [[[['Ctrl', 'Z']], 'Undo'], [[['Ctrl', 'Shift', 'Z'], ['Ctrl', 'Y']], 'Redo'], [[['Ctrl', 'D']], 'Duplicate the selected part'], [[['Delete']], 'Delete the selected part'], [[['Scroll']], 'Over a focused number box: nudge the value up or down']] },
  { group: 'Watching the flight in 3D', rows: [[[['Space']], 'Play or pause'], [[['←'], ['→']], 'Step back or forward'], [[['R']], 'Start again'], [[['1'], ['2'], ['3'], ['4']], 'Chase, ground, onboard or free camera'], [[['5']], 'Map from above, when flying at a real place']] },
];

export function ShortcutsDialog() {
  const open = usePalette((s) => s.help);
  const close = usePalette((s) => s.closeHelp);
  useEffect(() => { if (!open) return; const k = (e: KeyboardEvent) => e.key === 'Escape' && close(); window.addEventListener('keydown', k); return () => window.removeEventListener('keydown', k); }, [open, close]);
  if (!open) return null;
  const mac = /Mac|iPhone|iPad/.test(navigator.platform);
  return (
    <div className="modal-back" onClick={close}>
      <div className="modal small-modal" role="dialog" aria-modal="true" aria-label="Keyboard shortcuts" onClick={(e) => e.stopPropagation()}>
        <header className="modal-head"><h2>Keyboard shortcuts</h2><button className="btn" onClick={close}>Close</button></header>
        <div className="modal-body">
          {SHORTCUTS.map((g) => (
            <section key={g.group}>
              <h3 className="sub">{g.group}</h3>
              <dl className="keys">{g.rows.map(([alts, d]) => (
                <div key={d}>
                  <dt>{alts.map((combo, i) => <span key={combo.join('+')}>{i > 0 && <span className="muted small"> or </span>}{combo.map((k, j) => <span key={k}>{j > 0 && '+'}<kbd>{mac && k === 'Ctrl' ? '⌘' : k}</kbd></span>)}</span>)}</dt>
                  <dd>{d}</dd>
                </div>
              ))}</dl>
            </section>
          ))}
        </div>
      </div>
    </div>
  );
}

/** Ctrl/Cmd+K opens the palette from anywhere. "?" opens the shortcut list when you are not typing. */
export function useGlobalShortcuts() {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement | null;
      const typing = t instanceof HTMLInputElement || t instanceof HTMLTextAreaElement || t instanceof HTMLSelectElement || !!t?.isContentEditable;
      const mod = e.ctrlKey || e.metaKey;
      if (mod && e.key.toLowerCase() === 'k') { e.preventDefault(); usePalette.getState().togglePalette(); }
      else if (mod && e.key === ',') { e.preventDefault(); useUI.getState().go('settings'); }
      else if ((e.key === '?' || (mod && e.key === '/')) && !typing) { e.preventDefault(); usePalette.getState().toggleHelp(); }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);
}
