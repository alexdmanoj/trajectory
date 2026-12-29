import { useDrag } from './drag';
import { create } from 'zustand';
import type { FlightOptions } from '../engine/flight';
import { customMotors } from '../engine/motors';
import type { SimResult } from '../engine/sim';
import { useDesign } from './design';
import { useExtensions } from './extensions';
import { flightOptions, useLaunch } from './launch';
import { useWeather } from './weather';

interface FlightState { result: SimResult | null; running: boolean }
export const useFlight = create<FlightState>()(() => ({ result: null, running: false }));

// Instant simulation: re-run in a Web Worker (debounced) whenever the design changes.
let worker: Worker | null = null;
let seq = 0;
let timer: ReturnType<typeof setTimeout> | undefined;

function run() {
  if (!worker) {
    worker = new Worker(new URL('../workers/sim.worker.ts', import.meta.url), { type: 'module' });
    worker.onmessage = (e: MessageEvent<{ id: number; result?: SimResult }>) => {
      if (e.data.id === seq && e.data.result) useFlight.setState({ result: e.data.result, running: false });
    };
  }
  const id = ++seq;
  useFlight.setState({ running: true });
  worker.postMessage({ id, rocket: useDesign.getState().rocket, opts: flightOptions(), motors: customMotors() });
}

useDesign.subscribe((s, prev) => {
  if (s.rocket === prev.rocket || useDrag.getState().frozen) return; // while a handle is held, the flight waits for the let-go
  clearTimeout(timer);
  timer = setTimeout(run, 150);
});
useDrag.subscribe((s, p) => { if (p.frozen && !s.frozen) { clearTimeout(timer); timer = setTimeout(run, 0); } });
useLaunch.subscribe(() => { clearTimeout(timer); timer = setTimeout(run, 150); });
useExtensions.subscribe((s, p) => { if (s.flightPatch !== p.flightPatch) { clearTimeout(timer); timer = setTimeout(run, 0); } });
useWeather.subscribe((s, p) => { if (s.applied !== p.applied) { clearTimeout(timer); timer = setTimeout(run, 150); } });
setTimeout(run, 0);

/** Run one flight with the full track recorded, in its own short-lived worker. */
export function runTrackedFlight(extra: Partial<FlightOptions> = {}): Promise<SimResult> {
  return new Promise((resolve, reject) => {
    const w = new Worker(new URL('../workers/sim.worker.ts', import.meta.url), { type: 'module' });
    w.onmessage = (e: MessageEvent<{ result?: SimResult; error?: string }>) => {
      w.terminate();
      if (e.data.result) resolve(e.data.result); else reject(new Error(e.data.error ?? 'Simulation failed'));
    };
    w.onerror = (e) => { w.terminate(); reject(new Error(e.message)); };
    w.postMessage({ id: 0, rocket: useDesign.getState().rocket, opts: flightOptions({ track: true, ...extra }), motors: customMotors() });
  });
}
