import { simulateFlight, type FlightOptions } from '../engine/flight';
import type { Rocket } from '../engine/model';

self.onmessage = (e: MessageEvent<{ id: number; rocket: Rocket; opts: FlightOptions }>) => {
  const { id, rocket, opts } = e.data;
  try {
    self.postMessage({ id, result: simulateFlight(rocket, opts) });
  } catch (err) {
    self.postMessage({ id, error: String(err) });
  }
};
