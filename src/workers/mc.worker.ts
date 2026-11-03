import type { FlightOptions } from '../engine/flight';
import type { Rocket } from '../engine/model';
import { runMonteCarlo, type MCSettings } from '../engine/montecarlo';

self.onmessage = (e: MessageEvent<{ rocket: Rocket; base: FlightOptions; settings: MCSettings }>) => {
  const { rocket, base, settings } = e.data;
  try {
    const result = runMonteCarlo(rocket, base, settings, (done, total) => self.postMessage({ type: 'progress', done, total }));
    self.postMessage({ type: 'done', result });
  } catch (err) {
    self.postMessage({ type: 'error', message: String(err) });
  }
};
