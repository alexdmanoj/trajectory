import { create } from 'zustand';
import { motorMounts } from '../engine/model';
import { customMotors, getMotor } from '../engine/motors';
import { DEFAULT_MC, summarize, type MCResult, type MCSettings, type MCSummary } from '../engine/montecarlo';
import { useDesign } from './design';
import { flightOptions, useLaunch } from './launch';

const KEY = 'liftoff.montecarlo.v1';
interface Persisted { settings: MCSettings }

function load(): Persisted {
  const l = useLaunch.getState();
  const base: Persisted = { settings: { ...DEFAULT_MC, windMean: Math.max(l.windSpeed, 1), tiltMean: l.launchAngle, tiltDir: l.launchDirection } };
  try { const raw = localStorage.getItem(KEY); if (raw) { const v = JSON.parse(raw) as Partial<Persisted>; return { settings: { ...base.settings, ...v.settings } }; } } catch { /* ignore */ }
  return base;
}

interface MCState extends Persisted {
  open: boolean;
  status: 'idle' | 'running' | 'done' | 'error';
  done: number;
  result: MCResult | null;
  summary: MCSummary | null;
  totalImpulse: number;
  error: string | null;
  worker: Worker | null;
  openDialog: () => void;
  closeDialog: () => void;
  set: (patch: Partial<MCSettings>) => void;
  useLaunchConditions: () => void;
  run: () => void;
  cancel: () => void;
  reroll: () => void;
}

export const useMC = create<MCState>()((set, get) => ({
  ...load(), open: false, status: 'idle', done: 0, result: null, summary: null, totalImpulse: 0, error: null, worker: null,
  openDialog: () => set({ open: true }),
  closeDialog: () => { get().cancel(); set({ open: false }); },
  set: (patch) => set((s) => ({ settings: { ...s.settings, ...patch } })),
  useLaunchConditions: () => { const l = useLaunch.getState(); set((s) => ({ settings: { ...s.settings, windMean: Math.max(l.windSpeed, 0), tiltMean: l.launchAngle, tiltDir: l.launchDirection } })); },
  reroll: () => set((s) => ({ settings: { ...s.settings, seed: Math.floor(Math.random() * 1e9) } })),

  run: () => {
    get().cancel();
    const rocket = useDesign.getState().rocket;
    const mount = rocket.stages.flatMap((st) => st.components.flatMap((p) => p.children)).find((c) => c.type === 'motor') ?? motorMounts(rocket)[0]?.mount;
    const motor = mount && mount.type === 'motor' ? getMotor(mount.motorId) : undefined;
    if (!motor) { set({ status: 'error', error: 'Choose a motor first: a landing zone needs a flight to repeat.' }); return; }
    const worker = new Worker(new URL('../workers/mc.worker.ts', import.meta.url), { type: 'module' });
    const settings = get().settings;
    set({ worker, status: 'running', done: 0, error: null, totalImpulse: motor.impNs });
    worker.onmessage = (e: MessageEvent<{ type: string; done?: number; result?: MCResult; message?: string }>) => {
      const m = e.data;
      if (m.type === 'progress') set({ done: m.done ?? 0 });
      else if (m.type === 'done' && m.result) {
        worker.terminate();
        if (m.result.runs.length < 3) set({ worker: null, status: 'error', error: 'Too few flights succeeded to draw a landing zone. Check that the rocket is stable and the motor can lift it.' });
        else set({ worker: null, status: 'done', result: m.result, summary: summarize(m.result, motor.impNs) });
      } else if (m.type === 'error') { worker.terminate(); set({ worker: null, status: 'error', error: m.message ?? 'Simulation failed' }); }
    };
    worker.onerror = (e) => { worker.terminate(); set({ worker: null, status: 'error', error: e.message }); };
    worker.postMessage({ rocket, base: flightOptions(), settings, motors: customMotors() });
  },
  cancel: () => { const w = get().worker; if (w) { w.terminate(); set({ worker: null, status: get().result ? 'done' : 'idle' }); } },
}));

useMC.subscribe((s) => { try { localStorage.setItem(KEY, JSON.stringify({ settings: s.settings })); } catch { /* ignore */ } });
