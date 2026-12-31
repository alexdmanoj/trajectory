/**
 * A queue for work that would hold up the page: each job waits until the page has been still for a moment, and they run one
 * at a time with a breath in between.
 */
const STILL = 220, BREATH = 120; // ms
let movedAt = -Infinity, timer = 0, listening = false;
const jobs: Array<() => void> = [];

function next() {
  timer = 0;
  if (!jobs.length) return;
  if (performance.now() - movedAt >= STILL) jobs.shift()!();
  if (jobs.length) timer = window.setTimeout(next, BREATH);
}

/** Runs `job` once the page is still. Returns a way to leave the queue. */
export function whenStill(job: () => void): () => void {
  if (!listening) { listening = true; window.addEventListener('scroll', () => { movedAt = performance.now(); }, { passive: true, capture: true }); movedAt = performance.now(); }
  jobs.push(job);
  if (!timer) timer = window.setTimeout(next, BREATH);
  return () => { const i = jobs.indexOf(job); if (i >= 0) jobs.splice(i, 1); };
}
