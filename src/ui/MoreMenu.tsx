import { useEffect, useRef, useState } from 'react';
import { useDesign } from '../store/design';
import { usePalette } from '../store/palette';
import { useSettings } from '../store/settings';
import { useTour } from '../store/tour';
import { useUI } from '../store/ui';
import { toolsIn } from './ToolsMenu';

/** On a phone the top bar has no room for every button: they live here instead. Hidden on larger screens. */
export function MoreMenu() {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  const settings = useSettings();
  const canUndo = useDesign((s) => s.past.length > 0);
  const canRedo = useDesign((s) => s.future.length > 0);
  const go = useUI((s) => s.go);
  useEffect(() => {
    if (!open) return;
    const away = (e: Event) => { if (!ref.current?.contains(e.target as Node)) setOpen(false); };
    const esc = (e: KeyboardEvent) => { if (e.key === 'Escape') setOpen(false); };
    document.addEventListener('pointerdown', away); document.addEventListener('keydown', esc);
    return () => { document.removeEventListener('pointerdown', away); document.removeEventListener('keydown', esc); };
  }, [open]);
  const item = (label: string, run: () => void, disabled = false, hint?: string) => (
    <button key={label} role="menuitem" className="menu-item" disabled={disabled} onClick={() => { setOpen(false); run(); }}>
      <span className="menu-label">{label}</span>{hint && <span className="menu-hint">{hint}</span>}
    </button>
  );
  return (
    <div className="tools-menu more-menu" ref={ref}>
      <button className="btn" aria-haspopup="menu" aria-expanded={open} onClick={() => setOpen((o) => !o)} aria-label="More">⋯ More</button>
      {open && (
        <div className="menu-pop more-pop" role="menu">
          {(['Analyze', 'Build', 'File'] as const).map((g) => [<div key={g} className="menu-group">{g}</div>, ...toolsIn(g).map((t) => item(t.label, t.run, false, t.hint))])}
          <div className="menu-group">Design</div>
          {item('Undo', () => useDesign.getState().undo(), !canUndo)}
          {item('Redo', () => useDesign.getState().redo(), !canRedo)}
          {item('Templates', () => go('templates'), false, 'Best rocket for every motor')}
          <div className="menu-group">Display</div>
          {item(settings.units === 'metric' ? 'Switch to imperial (in, ft)' : 'Switch to metric (mm, m)', () => settings.setUnits(settings.units === 'metric' ? 'imperial' : 'metric'))}
          {item(settings.advanced ? 'Show the beginner view' : 'Show the advanced view', () => settings.setAdvanced(!settings.advanced))}
          {item(settings.dark ? 'Light mode' : 'Dark mode', () => settings.toggleDark())}
          <div className="menu-group">Help</div>
          {item('Search commands', () => usePalette.getState().openPalette())}
          {item('Settings', () => go('settings'))}
          {item('Start the tutorial', () => useTour.getState().start())}
        </div>
      )}
    </div>
  );
}
