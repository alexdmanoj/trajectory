import { optimizeDesign, type DesignOptions } from '../engine/designOptimizer';
import { mirrorCustomMotors, type Motor } from '../engine/motors';

self.onmessage = (e: MessageEvent<{ job: DesignOptions; motors: Motor[] }>) => {
  try {
    mirrorCustomMotors(e.data.motors);
    self.postMessage({ type: 'done', result: optimizeDesign({ ...e.data.job, onProgress: (p) => self.postMessage({ type: 'progress', ...p }) }) });
  } catch (err) { self.postMessage({ type: 'error', message: String(err) }); }
};
