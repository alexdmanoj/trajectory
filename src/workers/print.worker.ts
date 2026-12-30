import type { FlightOptions } from '../engine/flight';
import type { Rocket } from '../engine/model';
import { mirrorCustomMotors, type Motor } from '../engine/motors';
import { printVerdict, printWeight } from '../engine/printCheck';
import { buildPrintPlate } from '../engine/stl';
import type { Thresholds } from '../engine/thresholds';
import type { UnitSystem } from '../engine/units';

self.onmessage = (e: MessageEvent<{ id: number; rocket: Rocket; opts: FlightOptions; motors: Motor[]; th: Thresholds; units: UnitSystem }>) => {
  const { id, rocket, opts, motors, th, units } = e.data;
  try {
    mirrorCustomMotors(motors);
    self.postMessage({ id, verdict: printVerdict(rocket, printWeight(rocket, buildPrintPlate(rocket)), opts, th, units) });
  } catch {
    self.postMessage({ id, verdict: null }); // a shape the kit cannot print has nothing to say here: the print kit explains why
  }
};
