import { create } from 'zustand';
import type { Rocket } from '../engine/model';
import { customMotors, MOTORS } from '../engine/motors';
import { measure, rocketFromTemplate, type Constraints, type Measured, type Mode, type Template } from '../engine/templates/optimizer';
import library from '../data/templates.json';
import { useDesign } from './design';
import { useLaunch } from './launch';
import { useUI } from './ui';

export const LIBRARY = (library as unknown as { templates: Template[] }).templates;
export const LIBRARY_BY_MOTOR = new Map(LIBRARY.map((t) => [t.motorId, t]));

export interface UserTemplate { id: string; name: string; tags: string[]; rocket: Rocket; metrics: Measured | null; createdAt: number; updatedAt?: number }
/** The template the current design was opened from, kept so it can be reset to or compared with. */
export interface Origin { name: string; rocket: Rocket; rocketId: string; mode?: Mode; metrics: Measured | null }

const USER_KEY = 'liftoff.templates.user.v1', ORIGIN_KEY = 'liftoff.templates.origin.v1';
function read<T>(k: string, d: T): T { try { const v = localStorage.getItem(k); return v ? (JSON.parse(v) as T) : d; } catch { return d; } }

interface TState {
  user: UserTemplate[];
  origin: Origin | null;
  running: boolean; progress: number; optError: string | null; optResult: { template: Template; rocket: Rocket } | null; worker: Worker | null;
  openTemplate: (name: string, rocket: Rocket, mode?: Mode, railLength?: number) => void;
  resetToTemplate: () => void;
  detach: () => void;
  /** Saves the open design under a name. A template with the same name is replaced instead of added again. Returns true when it replaced one. */
  saveUser: (name: string, tags: string[]) => boolean;
  updateUser: (id: string, patch: Partial<Pick<UserTemplate, 'name' | 'tags'>>) => void;
  removeUser: (id: string) => void;
  runOptimizer: (motorId: string, mode: Mode, constraints: Partial<Constraints>) => void;
  cancelOptimizer: () => void;
  clearResult: () => void;
}

export const useTemplates = create<TState>()((set, get) => ({
  user: read<UserTemplate[]>(USER_KEY, []),
  origin: (() => { const o = read<Origin | null>(ORIGIN_KEY, null); return o && o.rocketId === useDesign.getState().rocket.id ? o : null; })(),
  running: false, progress: 0, optError: null, optResult: null, worker: null,

  openTemplate: (name, rocket, mode, railLength) => {
    const r = structuredClone(rocket);
    useDesign.getState().replace(r);
    // a heavy rocket on a gentle motor needs a longer rail to be at speed when it leaves it: the launch settings follow the template
    if (railLength && railLength > 0) useLaunch.getState().set({ railLength });
    set({ origin: { name, rocket: structuredClone(r), rocketId: r.id, mode, metrics: measure(r, railLength ?? useLaunch.getState().railLength) } });
    useUI.getState().go('editor');
  },
  resetToTemplate: () => {
    const o = get().origin;
    if (!o) return;
    const r = structuredClone(o.rocket);
    useDesign.getState().update((d) => { d.stages = r.stages; d.name = r.name; });
  },
  detach: () => set({ origin: null }),

  saveUser: (name, tags) => {
    const rocket = structuredClone(useDesign.getState().rocket);
    rocket.name = name;
    const same = (u: UserTemplate) => u.name.trim().toLowerCase() === name.trim().toLowerCase();
    const old = get().user.find(same);
    const entry: UserTemplate = { id: old?.id ?? crypto.randomUUID(), name, tags: tags.length ? tags : old?.tags ?? [], rocket, metrics: measure(rocket), createdAt: Date.now(), updatedAt: Date.now() };
    set((s) => ({ user: old ? [entry, ...s.user.filter((u) => !same(u))] : [entry, ...s.user] }));
    return !!old;
  },
  updateUser: (id, patch) => set((s) => ({ user: s.user.map((u) => (u.id === id ? { ...u, ...patch, updatedAt: Date.now() } : u)) })),
  removeUser: (id) => set((s) => ({ user: s.user.filter((u) => u.id !== id) })),

  runOptimizer: (motorId, mode, constraints) => {
    get().cancelOptimizer();
    const worker = new Worker(new URL('../workers/opt.worker.ts', import.meta.url), { type: 'module' });
    set({ worker, running: true, progress: 0, optError: null, optResult: null });
    worker.onmessage = (e: MessageEvent<{ type: string; gen?: number; total?: number; template?: Template; message?: string }>) => {
      const m = e.data;
      if (m.type === 'progress') set({ progress: (m.gen ?? 0) / (m.total ?? 1) });
      else if (m.type === 'done' && m.template) {
        worker.terminate();
        const rocket = rocketFromTemplate(m.template, constraints);
        set({ worker: null, running: false, progress: 1, optResult: rocket ? { template: m.template, rocket } : null, optError: rocket ? null : 'Could not rebuild the design.' });
      } else if (m.type === 'error') { worker.terminate(); set({ worker: null, running: false, optError: m.message ?? 'Optimizer failed' }); }
    };
    worker.onerror = (e) => { worker.terminate(); set({ worker: null, running: false, optError: e.message }); };
    worker.postMessage({ motorId, mode, constraints, seed: Math.floor(Math.random() * 1e6), motors: customMotors() });
  },
  cancelOptimizer: () => { const w = get().worker; if (w) { w.terminate(); set({ worker: null, running: false }); } },
  clearResult: () => set({ optResult: null, optError: null, progress: 0 }),
}));

useTemplates.subscribe((s) => {
  try { localStorage.setItem(USER_KEY, JSON.stringify(s.user)); localStorage.setItem(ORIGIN_KEY, JSON.stringify(s.origin)); } catch { /* storage full: ignore */ }
});
// Opening a different design drops the origin.
useDesign.subscribe((s) => { const o = useTemplates.getState().origin; if (o && s.rocket.id !== o.rocketId) useTemplates.setState({ origin: null }); });

export const motorOf = (id: string) => MOTORS.find((m) => m.id === id);

/** Ask the Templates page to open on "My templates" the next time it shows (used by the home page's My rockets button). */
let mineNext = false;
export const showMineNext = () => { mineNext = true; };
export const wantsMine = () => mineNext;
export const clearMineNext = () => { mineNext = false; };
