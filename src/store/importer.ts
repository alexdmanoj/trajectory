import { create } from 'zustand';
import { applyConfig, parseOrk, type OrkImport } from '../engine/io/ork';
import { useDesign } from './design';
import { useLaunch } from './launch';
import { useUI } from './ui';

interface ImportState {
  imp: OrkImport | null;
  fileName: string;
  error: string | null;
  configId: string;
  useFileLaunch: boolean;
  openFile: (file: File) => Promise<void>;
  setConfig: (id: string) => void;
  setUseFileLaunch: (v: boolean) => void;
  confirm: () => void;
  close: () => void;
}

export const useImport = create<ImportState>()((set, get) => ({
  imp: null,
  fileName: '',
  error: null,
  configId: '',
  useFileLaunch: true,

  openFile: async (file) => {
    try {
      const imp = parseOrk(new Uint8Array(await file.arrayBuffer()));
      set({ imp, fileName: file.name, error: null, configId: imp.defaultConfig ?? imp.configList[0]?.id ?? Object.keys(imp.configs)[0] ?? '', useFileLaunch: true });
    } catch (e) {
      const why = e instanceof Error ? e.message : String(e);
      // our own message reads well; anything from the file parser is jargon, so it gets a plain sentence instead
      const plain = /^Not an OpenRocket file/.test(why) ? 'it is not an OpenRocket design' : 'its contents are not a valid OpenRocket design';
      console.warn('Could not read the .ork file:', why);
      set({ imp: null, fileName: file.name, error: `This file could not be opened: ${plain}. In OpenRocket, use File → Save as to make an .ork file, then try again.` });
    }
  },

  setConfig: (configId) => set({ configId }),
  setUseFileLaunch: (useFileLaunch) => set({ useFileLaunch }),

  confirm: () => {
    const { imp, configId, useFileLaunch } = get();
    if (!imp) return;
    const rocket = structuredClone(imp.rocket);
    applyConfig(rocket, imp, configId);
    const sim = imp.sims.find((s) => s.configId === configId) ?? imp.sims[0];
    if (useFileLaunch && sim) useLaunch.getState().set({ windSpeed: sim.windSpeed, launchAngle: Math.min(Math.abs(sim.launchAngle), 89), launchDirection: (sim.launchDirection + (sim.launchAngle < 0 ? 180 : 0)) % 360, railLength: Math.max(sim.railLength, 0.2), windShear: false }); // OpenRocket files use the same wind at every height
    useDesign.getState().replace(rocket);
    useUI.getState().go('editor');
    set({ imp: null, error: null });
  },

  close: () => set({ imp: null, error: null }),
}));


/** Offer a file picker's or a drop's first .ork / .xml file to the import dialog. */
export function offerFile(file: File | undefined | null): boolean {
  if (!file || !/\.(ork|xml)$/i.test(file.name)) return false;
  void useImport.getState().openFile(file);
  return true;
}
