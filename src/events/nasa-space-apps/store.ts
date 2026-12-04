import { create } from 'zustand';
import { MISSIONS, PLANETS, getMission, type PlanetId } from './missions';

/** control = the Mission Control game (default); mission = the earlier hobby-rocket missions in the 3D designer; standard = the plain designer. */
export type EventMode = 'control' | 'mission' | 'standard';
export type Dock = 'left' | 'right' | 'min';
export type PlanetChoice = 'mission' | PlanetId;

interface Saved { v: number; mode: EventMode; missionId: number; welcomed: boolean; tourSeen: boolean; badgeOpen: boolean; dock: Dock; planetChoice: PlanetChoice; best: Record<number, number> }
interface EventState extends Saved {
  setMode: (m: EventMode) => void;
  setMission: (id: number) => void;
  setDock: (d: Dock) => void;
  setBadgeOpen: (o: boolean) => void;
  setPlanetChoice: (p: PlanetChoice) => void;
  /** Welcome choice: which mode to start in. */
  welcome: (mode: EventMode) => void;
  recordScore: (missionId: number, score: number) => void;
  markTourSeen: () => void;
}

const KEY = 'trajectory.nasa2026.v1';
const DEFAULTS: Saved = { v: 2, mode: 'control', missionId: 1, welcomed: false, tourSeen: false, badgeOpen: true, dock: 'right', planetChoice: 'mission', best: {} };

function load(): Saved {
  try {
    const raw = JSON.parse(localStorage.getItem(KEY) ?? 'null') as Partial<Saved> | null;
    if (!raw) return DEFAULTS;
    return {
      v: 2,
      // people who saved before Mission Control existed (no v) and were in the old missions move to the new game; they can switch back from the footer
      mode: raw.mode === 'standard' ? 'standard' : raw.mode === 'mission' && raw.v === 2 ? 'mission' : 'control',
      missionId: MISSIONS.some((m) => m.id === raw.missionId) ? raw.missionId! : 1,
      welcomed: !!raw.welcomed,
      tourSeen: !!raw.tourSeen,
      badgeOpen: raw.badgeOpen !== false,
      dock: raw.dock === 'left' || raw.dock === 'min' ? raw.dock : 'right',
      planetChoice: raw.planetChoice === 'earth' || raw.planetChoice === 'mars' || raw.planetChoice === 'moon' ? raw.planetChoice : 'mission',
      best: raw.best && typeof raw.best === 'object' ? raw.best : {},
    };
  } catch { return DEFAULTS; }
}

export const useNasa = create<EventState>()((set, get) => ({
  ...load(),
  setMode: (mode) => set({ mode }),
  setMission: (missionId) => set({ missionId }),
  setDock: (dock) => set({ dock }),
  setBadgeOpen: (badgeOpen) => set({ badgeOpen }),
  setPlanetChoice: (planetChoice) => set({ planetChoice }),
  welcome: (mode) => set({ welcomed: true, mode }),
  markTourSeen: () => set({ tourSeen: true }),
  recordScore: (id, score) => { if (score > (get().best[id] ?? -1)) set({ best: { ...get().best, [id]: score } }); },
}));

useNasa.subscribe((s) => {
  const { mode, missionId, welcomed, tourSeen, badgeOpen, dock, planetChoice, best } = s;
  try { localStorage.setItem(KEY, JSON.stringify({ v: 2, mode, missionId, welcomed, tourSeen, badgeOpen, dock, planetChoice, best })); } catch { /* ignore */ }
});

/** The world the flights happen on: the mission's, unless the person picked another one. */
export function activePlanet(s: Pick<EventState, 'missionId' | 'planetChoice'>) {
  return PLANETS[s.planetChoice === 'mission' ? getMission(s.missionId).planet : s.planetChoice];
}
