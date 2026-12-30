import { create } from 'zustand';

type Tab = 'sweep' | 'optimize' | 'motors';
interface ExploreState { open: boolean; tab: Tab; openDialog: (tab?: Tab) => void; closeDialog: () => void; setTab: (t: Tab) => void }
export const useExplore = create<ExploreState>()((set) => ({
  open: false, tab: 'sweep',
  openDialog: (tab) => set((s) => ({ open: true, tab: tab ?? s.tab })),
  closeDialog: () => set({ open: false }),
  setTab: (tab) => set({ tab }),
}));
