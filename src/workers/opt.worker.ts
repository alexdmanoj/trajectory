import { MOTORS } from '../engine/motors';
import { makeTemplate, type Constraints, type Mode } from '../engine/templates/optimizer';

self.onmessage = (e: MessageEvent<{ motorId: string; mode: Mode; constraints: Partial<Constraints>; seed: number }>) => {
  const { motorId, mode, constraints, seed } = e.data;
  const motor = MOTORS.find((m) => m.id === motorId);
  if (!motor) { self.postMessage({ type: 'error', message: 'Unknown motor' }); return; }
  try {
    const { template } = makeTemplate(motor, mode, constraints, {
      seed, population: 24, generations: 24,
      onProgress: (gen, total) => self.postMessage({ type: 'progress', gen, total }),
    });
    self.postMessage({ type: 'done', template });
  } catch (err) {
    self.postMessage({ type: 'error', message: String(err) });
  }
};
