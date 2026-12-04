import { create } from 'zustand';
import { azimuthFor, BODIES, getSite } from './data/bodies';
import { getEngine } from './data/engines';
import { getMission, MISSIONS, type McMission } from './data/missions';
import { getModule } from './data/modules';
import { DEFAULT_ASCENT, type Ascent, type FlightResult } from './sim/flight';
import type { RocketSpec } from './sim/rocket';
import { emptySat, type SatDesign } from './sim/satellite';
import type { Grade } from './sim/score';

export type Tab = 'campaign' | 'rocket' | 'satellite' | 'launch' | 'codex';

export interface Done { stars: number; score: number }
interface Saved {
  missionId: number;
  sandbox: boolean;
  done: Record<number, Done>;
  rockets: Record<number, RocketSpec>;
  sats: Record<number, SatDesign>;
  sites: Record<number, string>;
  azimuths: Record<number, number>;
  ascents: Record<number, Ascent>;
  seenIntro: boolean;
  launches: number;
}
interface State extends Saved {
  open: boolean;
  tab: Tab;
  /** Latest flight (not saved): its result and the grade it earned. */
  flight: { missionId: number; result: FlightResult; grade: Grade; at: number } | null;
  setOpen: (o: boolean) => void;
  setTab: (t: Tab) => void;
  selectMission: (id: number) => void;
  setSandbox: (b: boolean) => void;
  setRocket: (id: number, r: RocketSpec) => void;
  setSat: (id: number, s: SatDesign) => void;
  setSite: (id: number, s: string) => void;
  setAz: (id: number, az: number) => void;
  setAscent: (id: number, a: Ascent) => void;
  setFlight: (f: State['flight']) => void;
  record: (id: number, stars: number, score: number) => void;
  markIntro: () => void;
  reset: () => void;
}

const KEY = 'trajectory.nasa2026.mc.v1';
const EMPTY: Saved = { missionId: 1, sandbox: false, done: {}, rockets: {}, sats: {}, sites: {}, azimuths: {}, ascents: {}, seenIntro: false, launches: 0 };

function load(): Saved {
  try {
    const raw = JSON.parse(localStorage.getItem(KEY) ?? 'null') as Partial<Saved> | null;
    if (!raw || typeof raw !== 'object') return EMPTY;
    const obj = (v: unknown) => (v && typeof v === 'object' && !Array.isArray(v) ? v : {}) as never;
    // a saved rocket must have at least one stage with real numbers, or it is dropped (the game then starts that mission fresh)
    const rockets: Record<number, RocketSpec> = {};
    for (const [k, r] of Object.entries(obj(raw.rockets) as Record<string, RocketSpec>)) {
      const ok = r && Array.isArray(r.stages) && r.stages.length > 0 && Number.isFinite(r.diameter) && r.stages.every((s) => s && typeof s.engineId === 'string' && Number.isFinite(s.count) && s.count >= 1 && Number.isFinite(s.propellantKg));
      if (ok) rockets[Number(k)] = r;
    }
    const sats: Record<number, SatDesign> = {};
    for (const [k, s] of Object.entries(obj(raw.sats) as Record<string, SatDesign>)) if (s && typeof s.size === 'string' && s.parts && typeof s.parts === 'object') sats[Number(k)] = s;
    return { ...EMPTY, ...raw, done: obj(raw.done), rockets, sats, sites: obj(raw.sites), azimuths: obj(raw.azimuths), ascents: obj(raw.ascents) };
  } catch { return EMPTY; }
}

export const useMC = create<State>()((set, get) => ({
  ...load(),
  open: false, tab: 'campaign', flight: null,
  setOpen: (open) => set({ open }),
  setTab: (tab) => set({ tab }),
  selectMission: (missionId) => set({ missionId }),
  setSandbox: (sandbox) => set({ sandbox }),
  setRocket: (id, r) => set({ rockets: { ...get().rockets, [id]: r } }),
  setSat: (id, s) => set({ sats: { ...get().sats, [id]: s } }),
  setSite: (id, s) => set({ sites: { ...get().sites, [id]: s } }),
  setAz: (id, az) => set({ azimuths: { ...get().azimuths, [id]: az } }),
  setAscent: (id, a) => set({ ascents: { ...get().ascents, [id]: a } }),
  setFlight: (flight) => set({ flight }),
  record: (id, stars, score) => {
    const d = get().done[id];
    set({ launches: get().launches + 1, done: stars > 0 || score > (d?.score ?? 0) ? { ...get().done, [id]: { stars: Math.max(stars, d?.stars ?? 0), score: Math.max(score, d?.score ?? 0) } } : get().done });
  },
  markIntro: () => set({ seenIntro: true }),
  reset: () => set({ ...EMPTY, open: get().open, tab: 'campaign', flight: null }),
}));

useMC.subscribe((s) => {
  const { missionId, sandbox, done, rockets, sats, sites, azimuths, ascents, seenIntro, launches } = s;
  try { localStorage.setItem(KEY, JSON.stringify({ missionId, sandbox, done, rockets, sats, sites, azimuths, ascents, seenIntro, launches })); } catch { /* storage may be unavailable */ }
});

/** The highest mission finished successfully (parts unlock after the mission number they name). */
export const maxDone = (done: Record<number, Done>) => Math.max(0, ...Object.entries(done).filter(([, d]) => d.stars > 0).map(([k]) => Number(k)));
export const totalStars = (done: Record<number, Done>) => Object.values(done).reduce((t, d) => t + d.stars, 0);
export const isMissionOpen = (id: number, done: Record<number, Done>, sandbox: boolean) => sandbox || id === 1 || (done[id - 1]?.stars ?? 0) > 0 || (done[id]?.stars ?? 0) > 0;
export const isEngineOpen = (engineId: string, done: Record<number, Done>, sandbox: boolean) => sandbox || getEngine(engineId).unlock <= maxDone(done);
export const isModuleOpen = (id: string, done: Record<number, Done>, sandbox: boolean) => sandbox || getModule(id).unlock <= maxDone(done);

/** A first rocket for a mission: one stage on the best engine you have, sized roughly so it makes sense to start from. */
export function starterRocket(m: McMission, open: (id: string) => boolean): RocketSpec {
  const body = BODIES[m.body];
  const prefer = body.airTop === 0 ? ['lm-ascent', 'r4d', 'aj10'] : ['rutherford', 'merlin1d'];
  const id = prefer.find(open) ?? 'rutherford';
  const e = getEngine(id);
  // mission 1 starts from a rocket that nearly works (one small engine, strong walls); the rest start from one engine you then grow
  if (m.id === 1 && id === 'rutherford') return { name: 'My rocket', diameter: 0.5, grade: 'heavy', boosters: null, stages: [{ engineId: id, count: 1, propellantKg: 600 }] };
  return { name: 'My rocket', diameter: m.body === 'earth' ? 1.2 : 0.8, grade: 'standard', boosters: null, stages: [{ engineId: id, count: e.thrustVac > 200_000 ? 1 : 3, propellantKg: e.thrustVac > 200_000 ? 20_000 : 1_000 }] };
}

export function defaultAz(m: McMission, siteId: string): number {
  const site = getSite(siteId);
  if (m.incl) { const a = azimuthFor(site.lat, m.incl.deg); if (a !== null) return Math.round(a); }
  return site.az[1] - site.az[0] >= 360 ? 90 : Math.round((site.az[0] + site.az[1]) / 2);
}

export const missionById = getMission;
export const ALL_MISSIONS = MISSIONS;
export { DEFAULT_ASCENT, emptySat };
