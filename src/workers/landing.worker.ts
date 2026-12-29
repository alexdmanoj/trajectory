import type { FlightOptions } from '../engine/flight';
import { landingTrials } from '../engine/landingTrials';
import type { Rocket } from '../engine/model';
import { mirrorCustomMotors, type Motor } from '../engine/motors';

self.onmessage = (e: MessageEvent<{ rocket: Rocket; base: FlightOptions; motors: Motor[] }>) => {
  const { rocket, base, motors } = e.data;
  try {
    mirrorCustomMotors(motors);
    const trials = landingTrials(rocket, base, undefined, undefined, (done, total) => self.postMessage({ type: 'progress', done, total }));
    self.postMessage({ type: 'done', trials });
  } catch (err) {
    self.postMessage({ type: 'error', message: String(err) });
  }
};
