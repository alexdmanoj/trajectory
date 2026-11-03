import { create } from 'zustand';

export type AnalysisTab = 'parts' | 'drag' | 'data';

interface AnalysisState {
  open: boolean;
  tab: AnalysisTab;
  mach: number;
  /** The two variables drawn on the flight-data graph (ids from FLIGHT_VARS); `second` may be empty. */
  first: string;
  second: string;
  openDialog: (tab?: AnalysisTab) => void;
  closeDialog: () => void;
  set: (p: Partial<Pick<AnalysisState, 'tab' | 'mach' | 'first' | 'second'>>) => void;
}

export const useAnalysis = create<AnalysisState>()((set) => ({
  open: false, tab: 'parts', mach: 0.3, first: 'alt', second: 'speed',
  openDialog: (tab) => set((s) => ({ open: true, tab: tab ?? s.tab })),
  closeDialog: () => set({ open: false }),
  set: (p) => set(p),
}));
