import { create } from 'zustand';
import type { Priced } from '../engine/buildsheet';

const KEY = 'liftoff.build.v1';
type Tab = 'parts' | 'fins' | 'marking';
type Info = Record<string, Record<string, Priced>>; // rocket id → row key → price and supplier

function load(): Info { try { const v = localStorage.getItem(KEY); return v ? (JSON.parse(v) as Info) : {}; } catch { return {}; } }

interface BuildState {
  open: boolean; tab: Tab; info: Info;
  openDialog: (tab?: Tab) => void; closeDialog: () => void; setTab: (t: Tab) => void;
  setInfo: (rocketId: string, key: string, patch: Priced) => void;
}
export const useBuild = create<BuildState>()((set) => ({
  open: false, tab: 'parts', info: load(),
  openDialog: (tab) => set((s) => ({ open: true, tab: tab ?? s.tab })),
  closeDialog: () => set({ open: false }),
  setTab: (tab) => set({ tab }),
  setInfo: (rid, key, patch) => set((s) => ({ info: { ...s.info, [rid]: { ...s.info[rid], [key]: { ...s.info[rid]?.[key], ...patch } } } })),
}));
useBuild.subscribe((s) => { try { localStorage.setItem(KEY, JSON.stringify(s.info)); } catch { /* ignore */ } });
