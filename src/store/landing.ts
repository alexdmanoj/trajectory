import { create } from 'zustand';
import type { Trial } from '../engine/landingTrials';
import type { Rocket } from '../engine/model';
import { customMotors } from '../engine/motors';
import { useDesign } from './design';
import { flightOptions } from './launch';

/** The repeated landing test: many flights with small differences, and with things going wrong. It runs in a worker. */
interface LandingState {
  running: boolean;
  /** Share of the flights done, 0 to 1. */
  done: number;
  trials: Trial[] | null;
  /** The design these results belong to: any change to it makes them out of date. */
  rocket: Rocket | null;
  error: string | null;
  run: () => void;
  stop: () => void;
}
let worker: Worker | null = null;
const end = () => { worker?.terminate(); worker = null; };

export const useLanding = create<LandingState>()((set) => ({
  running: false, done: 0, trials: null, rocket: null, error: null,
  run: () => {
    end();
    const rocket = useDesign.getState().rocket;
    set({ running: true, done: 0, trials: null, error: null, rocket });
    const w = worker = new Worker(new URL('../workers/landing.worker.ts', import.meta.url), { type: 'module' });
    w.onmessage = (e: MessageEvent<{ type: string; done?: number; total?: number; trials?: Trial[]; message?: string }>) => {
      const m = e.data;
      if (m.type === 'progress') { set({ done: (m.done ?? 0) / (m.total || 1) }); return; }
      end();
      if (m.type === 'done' && m.trials?.some((t) => t.flights > 0)) set({ running: false, trials: m.trials });
      else set({ running: false, error: m.type === 'done' ? 'None of the flights left the ground. Check the motor and the stability first.' : 'The test stopped with an error. Try it again.' });
    };
    w.onerror = () => { end(); set({ running: false, error: 'The test stopped with an error. Try it again.' }); };
    w.postMessage({ rocket, base: flightOptions(), motors: customMotors() });
  },
  stop: () => { end(); set({ running: false }); },
}));
