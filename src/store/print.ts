import { create } from 'zustand';
import { customMotors } from '../engine/motors';
import { isPrinted, printable, type PrintVerdict } from '../engine/printCheck';
import { useDesign } from './design';
import { useDrag } from './drag';
import { flightOptions, useLaunch } from './launch';
import { useSettings } from './settings';
import { useUI } from './ui';
import { useWeather } from './weather';

/** `verdict`: how the design on screen would do as a 3D print. `ask`: a print file that waits for an answer, because the printed rocket would not be ready to launch. */
interface PrintState { verdict: PrintVerdict | null; ask: { name: string; verdict: PrintVerdict; save: () => void } | null }
export const usePrint = create<PrintState>()(() => ({ verdict: null, ask: null }));

// Shaping every printed part takes a few tenths of a second, so it is done in a worker, and only once the design has been left alone for a moment.
let worker: Worker | null = null;
let seq = 0;
let timer: ReturnType<typeof setTimeout> | undefined;

function run() {
  const rocket = useDesign.getState().rocket;
  if (useUI.getState().route !== 'editor') return;
  if (!printable(rocket)) { seq++; if (usePrint.getState().verdict) usePrint.setState({ verdict: null }); return; }
  if (!worker) {
    worker = new Worker(new URL('../workers/print.worker.ts', import.meta.url), { type: 'module' });
    worker.onmessage = (e: MessageEvent<{ id: number; verdict: PrintVerdict | null }>) => { if (e.data.id === seq) usePrint.setState({ verdict: e.data.verdict }); };
  }
  const { thresholds: th, units } = useSettings.getState();
  worker.postMessage({ id: ++seq, rocket, opts: flightOptions(), motors: customMotors(), th, units });
}
const soon = (ms = 700) => { clearTimeout(timer); timer = setTimeout(run, ms); };

useDesign.subscribe((s, p) => {
  if (s.rocket === p.rocket) return;
  // another rocket, or one just switched to its printed weights: the old answer is not about it
  if (s.rocket.id !== p.rocket.id || isPrinted(s.rocket) !== isPrinted(p.rocket)) { seq++; usePrint.setState({ verdict: null }); }
  if (!useDrag.getState().frozen) soon();
});
useDrag.subscribe((s, p) => { if (p.frozen && !s.frozen) soon(); });
useLaunch.subscribe(() => soon());
useWeather.subscribe((s, p) => { if (s.applied !== p.applied) soon(); });
useSettings.subscribe((s, p) => { if (s.thresholds !== p.thresholds || s.units !== p.units) soon(); });
useUI.subscribe((s, p) => { if (s.route !== p.route && s.route === 'editor') soon(1500); });
soon(2500); // the first look waits until the page has settled
