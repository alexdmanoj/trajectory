import { simulateFlight, type FlightOptions } from '../engine/flight';
import type { Rocket } from '../engine/model';
import { mirrorCustomMotors, type Motor } from '../engine/motors';

self.onmessage = (e: MessageEvent<{ id: number; rocket: Rocket; opts: FlightOptions; motors: Motor[] }>) => {
  const { id, rocket, opts, motors } = e.data;
  try {
    mirrorCustomMotors(motors);
    self.postMessage({ id, result: simulateFlight(rocket, opts) });
  } catch (err) {
    self.postMessage({ id, error: String(err) });
  }
};
