import { create } from 'zustand';
import { downsampleLog, type FlightLog } from '../engine/io/altimeter';
import { useDesign } from './design';

const KEY = 'liftoff.flightlog.v1';

interface LogState {
  log: FlightLog | null;
  name: string;
  rocketId: string | null;
  pending: { name: string; text: string } | null; // a file waiting in the import dialog
  loadFile: (file: File) => Promise<void>;
  use: (log: FlightLog, name: string) => void;
  clear: () => void;
  cancel: () => void;
}

function load(): Pick<LogState, 'log' | 'name' | 'rocketId'> {
  try {
    const raw = localStorage.getItem(KEY);
    if (raw) {
      const v = JSON.parse(raw) as Pick<LogState, 'log' | 'name' | 'rocketId'>;
      if (v.rocketId === useDesign.getState().rocket.id) return v;
    }
  } catch { /* ignore */ }
  return { log: null, name: '', rocketId: null };
}

export const useFlightLog = create<LogState>()((set) => ({
  ...load(),
  pending: null,
  loadFile: async (file) => { set({ pending: { name: file.name, text: await file.text() } }); },
  use: (log, name) => set({ log: downsampleLog(log), name, rocketId: useDesign.getState().rocket.id, pending: null }),
  clear: () => set({ log: null, name: '', rocketId: null }),
  cancel: () => set({ pending: null }),
}));

useFlightLog.subscribe((s) => {
  try { localStorage.setItem(KEY, JSON.stringify({ log: s.log, name: s.name, rocketId: s.rocketId })); } catch { /* storage may be full or blocked */ }
});
// A flight log belongs to one rocket: drop it when a different design is opened.
useDesign.subscribe((s) => {
  const { rocketId, log } = useFlightLog.getState();
  if (log && rocketId && s.rocket.id !== rocketId) useFlightLog.getState().clear();
});

export function offerLogFile(file: File | undefined | null): boolean {
  if (!file || !/\.(csv|txt|tsv)$/i.test(file.name)) return false;
  void useFlightLog.getState().loadFile(file);
  return true;
}
