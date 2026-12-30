import { useEffect, useRef, useState } from 'react';
import { useAnalysis } from '../store/analysis';
import { useBuild } from '../store/build';
import { useGuide } from '../store/guide';
import { useChecks } from '../store/checks';
import { useExplore } from '../store/explore';
import { useScale } from '../store/scale';
import { useMC } from '../store/montecarlo';
import { useWeather } from '../store/weather';
import { offerFile } from '../store/importer';
import { useSaveTemplate } from '../store/saveTemplate';
import { useDesign } from '../store/design';
import { useUI } from '../store/ui';
import { downloadPrintFile } from './build/printDownload';
import { copyShareLink, exportObjFile, exportOrkFile, exportRasAeroFile, exportRockSimFile, saveDrawingFile, openDesignFile, saveDesignFile } from './designIO';

export type ToolGroup = 'Analyze' | 'Build' | 'File';
export interface ToolItem { id: string; group: ToolGroup; label: string; hint: string; run: () => void }

/** Everything that opens a window of its own. Shared by the Tools menu and the command palette. */
export const TOOLS: ToolItem[] = [
  { id: 'landing', group: 'Analyze', label: 'Landing zone', hint: 'Fly many times with varying wind to see where it may land', run: () => useMC.getState().openDialog() },
  { id: 'weather', group: 'Analyze', label: 'Weather forecast', hint: 'Real wind at every height for your launch site', run: () => useWeather.getState().openDialog() },
  { id: 'explore', group: 'Analyze', label: 'Tune and compare', hint: 'Try a change to the design or find a motor for a height', run: () => useExplore.getState().openDialog('sweep') },
  { id: 'optimize', group: 'Analyze', label: 'Optimize the design', hint: 'Search fins, nose, weight and finish together for the highest, fastest or lightest rocket', run: () => useExplore.getState().openDialog('optimize') },
  { id: 'checks', group: 'Analyze', label: 'Safety checks', hint: 'Fin flutter, strength, certification and launch checklist', run: () => useChecks.getState().openDialog() },
  { id: 'analyze', group: 'Analyze', label: 'Analyze', hint: 'Part-by-part weight, lift and drag, the drag curve and every flight number', run: () => useAnalysis.getState().openDialog() },
  { id: 'print-kit', group: 'Build', label: 'Print kit (.stl)', hint: 'Every part standing the way it prints, laid out on one plate', run: () => downloadPrintFile(useDesign.getState().rocket) },
  { id: 'scale', group: 'Build', label: 'Resize the rocket', hint: 'Make the whole rocket bigger or smaller in one step', run: () => useScale.getState().openDialog() },
  { id: 'templates', group: 'File', label: 'Templates', hint: 'The best rocket for every motor, and your own saved designs', run: () => useUI.getState().go('templates') },
  { id: 'import-ork', group: 'File', label: 'Import an OpenRocket file', hint: 'Open a design made in OpenRocket (.ork). You can also drop the file on the page', run: () => { const i = document.createElement('input'); i.type = 'file'; i.accept = '.ork,.xml'; i.onchange = () => offerFile(i.files?.[0]); i.click(); } },
  { id: 'save-template', group: 'File', label: 'Save as a template', hint: 'Keep this design in your own template list', run: () => useSaveTemplate.getState().setOpen(true) },
  { id: 'save-file', group: 'File', label: 'Save a Trajectory file (.json)', hint: 'To keep or send. Only Trajectory opens it: for OpenRocket use Export', run: saveDesignFile },
  { id: 'export-ork', group: 'File', label: 'Export for OpenRocket (.ork)', hint: 'The file OpenRocket opens, with File → Open', run: exportOrkFile },
  { id: 'export-rocksim', group: 'File', label: 'Export for RockSim (.rkt)', hint: 'Every part with its size, material and weight', run: exportRockSimFile },
  { id: 'export-rasaero', group: 'File', label: 'Export for RASAero II (.CDX1)', hint: 'The outside shape, fins, weight and balance, for supersonic drag', run: exportRasAeroFile },
  { id: 'export-obj', group: 'File', label: 'Export a 3D model (.obj)', hint: 'The whole rocket put together, for Blender and other 3D programs', run: exportObjFile },
  { id: 'export-drawing', group: 'File', label: 'Save a design drawing (.svg)', hint: 'The rocket on one sheet, to scale, with every size. Print it to get a PDF', run: saveDrawingFile },
  { id: 'open-file', group: 'File', label: 'Open a Trajectory file (.json)', hint: 'Open a design saved with Trajectory', run: openDesignFile },
  { id: 'share', group: 'File', label: 'Copy a share link', hint: 'A link that opens this exact design for anyone', run: () => void copyShareLink() },
  { id: 'build', group: 'Build', label: 'Build sheet', hint: 'Parts list, full-size fin templates and marking guide', run: () => useBuild.getState().openDialog() },
  { id: 'guide', group: 'Build', label: 'How to build and model it', hint: 'Every size, drawn and written, to make it for real or model it in Fusion 360 and other 3D programs', run: () => useGuide.getState().openDialog() },
];

const ORDER: ToolGroup[] = ['Analyze', 'Build', 'File'];
const SUB: Record<ToolGroup, string> = {
  Analyze: 'Landing zone, weather, tuning, safety checks and the number-by-number analysis',
  Build: 'Print kit, build sheet, how to build and model it, and resizing',
  File: 'Templates, open, save, import, export and share',
};
export const toolsIn = (g: ToolGroup) => TOOLS.filter((t) => t.group === g);

function DropMenu({ group }: { group: ToolGroup }) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const away = (e: MouseEvent) => { if (!ref.current?.contains(e.target as Node)) setOpen(false); };
    const esc = (e: KeyboardEvent) => { if (e.key === 'Escape') setOpen(false); };
    document.addEventListener('mousedown', away); document.addEventListener('keydown', esc);
    return () => { document.removeEventListener('mousedown', away); document.removeEventListener('keydown', esc); };
  }, [open]);
  return (
    <div className="tools-menu" ref={ref}>
      <button className="btn" aria-haspopup="menu" aria-expanded={open} onClick={() => setOpen((o) => !o)} title={SUB[group]}>{group} ▾</button>
      {open && (
        <div className="menu-pop" role="menu">
          {toolsIn(group).map((t) => (
            <button key={t.id} role="menuitem" className="menu-item" onClick={() => { setOpen(false); t.run(); }}>
              <span className="menu-label">{t.label}</span><span className="menu-hint">{t.hint}</span>
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

/** The three menus in the top bar: what to check, how to make it, and what to do with the file. */
export function ToolsMenu() {
  return <div className="tools-group">{ORDER.map((g) => <DropMenu key={g} group={g} />)}</div>;
}
