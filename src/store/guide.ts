import { create } from 'zustand';
import type { CadApp } from '../engine/guide';

const KEY = 'liftoff.guide.v1';
type Tab = 'overview' | 'parts' | 'start' | 'printed';
export type Show = 'both' | 'real' | 'cad';

function load(): { app: CadApp; show: Show } {
  try { const v = JSON.parse(localStorage.getItem(KEY) ?? '{}') as { app?: CadApp; show?: Show }; return { app: v.app ?? 'fusion', show: v.show ?? 'both' }; } catch { return { app: 'fusion', show: 'both' }; }
}

interface GuideState {
  open: boolean; tab: Tab; app: CadApp; show: Show;
  openDialog: (tab?: Tab) => void; closeDialog: () => void; setTab: (t: Tab) => void; setApp: (a: CadApp) => void; setShow: (s: Show) => void;
}
export const useGuide = create<GuideState>()((set) => ({
  open: false, tab: 'overview', ...load(),
  openDialog: (tab) => set((s) => ({ open: true, tab: tab ?? s.tab })),
  closeDialog: () => set({ open: false }),
  setTab: (tab) => set({ tab }),
  setApp: (app) => set({ app }),
  setShow: (show) => set({ show }),
}));
useGuide.subscribe((s) => { try { localStorage.setItem(KEY, JSON.stringify({ app: s.app, show: s.show })); } catch { /* ignore */ } });
