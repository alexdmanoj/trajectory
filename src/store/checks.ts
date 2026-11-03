import { create } from 'zustand';

const KEY = 'liftoff.checklist.v1';
type Ticks = Record<string, string[]>; // rocket id → ids of ticked items

function load(): Ticks { try { const v = localStorage.getItem(KEY); return v ? (JSON.parse(v) as Ticks) : {}; } catch { return {}; } }

interface ChecksState {
  open: boolean;
  tab: 'design' | 'cert' | 'list';
  ticks: Ticks;
  openDialog: (tab?: 'design' | 'cert' | 'list') => void;
  closeDialog: () => void;
  setTab: (t: 'design' | 'cert' | 'list') => void;
  toggle: (rocketId: string, itemId: string) => void;
  reset: (rocketId: string) => void;
}

export const useChecks = create<ChecksState>()((set) => ({
  open: false, tab: 'design', ticks: load(),
  openDialog: (tab) => set((s) => ({ open: true, tab: tab ?? s.tab })),
  closeDialog: () => set({ open: false }),
  setTab: (tab) => set({ tab }),
  toggle: (rid, id) => set((s) => { const cur = s.ticks[rid] ?? []; return { ticks: { ...s.ticks, [rid]: cur.includes(id) ? cur.filter((x) => x !== id) : [...cur, id] } }; }),
  reset: (rid) => set((s) => ({ ticks: { ...s.ticks, [rid]: [] } })),
}));
useChecks.subscribe((s) => { try { localStorage.setItem(KEY, JSON.stringify(s.ticks)); } catch { /* ignore */ } });
