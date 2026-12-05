import { GROUND, PX_PER_M } from './heroSketch';

/** Seconds, matched to the rocket on the card: it shakes on the pad, climbs, then comes down. */
const PAD = 0.52, CLIMB = 1.5, DOWN = 3.4, TUMBLE = 2.6;

/** The point on a left-to-right path at a given x. */
function atX(path: SVGPathElement, x: number): DOMPoint {
  let lo = 0, hi = path.getTotalLength();
  for (let i = 0; i < 24; i++) { const mid = (lo + hi) / 2; if (path.getPointAtLength(mid).x < x) lo = mid; else hi = mid; }
  return path.getPointAtLength(lo);
}

/**
 * Moves a dot along the margin chart (and the ruler's arrow up and down with it) for one launch. Returns a function
 * that stops it and puts the drawing back.
 */
export function followFlight(root: HTMLElement, pace: number, height: (m: number) => string): () => void {
  const dot = root.querySelector<SVGCircleElement>('.hm-live');
  const mark = root.querySelector<SVGGElement>('.hm-live-mark');
  const still = root.querySelector<SVGGElement>('.hm-l .hm-mark:not(.hm-live-mark)');
  const up = root.querySelector<SVGPathElement>('.hm-r .hm-up'), down = root.querySelector<SVGPathElement>('.hm-r .hm-down');
  const tumble = root.querySelector<SVGPathElement>('.hm-r .hm-tumble');
  if (!dot || !mark || (!tumble && !(up && down))) return () => {};
  let frame = 0;
  const stop = () => {
    cancelAnimationFrame(frame);
    dot.style.visibility = ''; mark.style.visibility = '';
    if (still) still.style.visibility = '';
  };
  const started = performance.now();
  const tick = (now: number) => {
    const t = (now - started) / 1000 - PAD, climb = CLIMB * pace;
    const length = tumble ? TUMBLE : climb + DOWN;
    if (t > length) { stop(); return; }
    let p: DOMPoint;
    if (tumble) p = tumble.getPointAtLength(tumble.getTotalLength() * Math.max(0, t / TUMBLE));
    else {
      const path = t < climb ? up! : down!;
      const k = Math.min(1, Math.max(0, t < climb ? t / climb : (t - climb) / DOWN));
      const from = path.getPointAtLength(0).x, to = path.getPointAtLength(path.getTotalLength()).x;
      p = atX(path, from + (to - from) * k);
    }
    dot.setAttribute('cx', String(p.x)); dot.setAttribute('cy', String(p.y));
    dot.style.visibility = 'visible';
    // a tumbling rocket has no trustworthy height, so the ruler stays empty
    if (!tumble) {
      mark.style.visibility = 'visible';
      if (still) still.style.visibility = 'hidden';
      mark.setAttribute('transform', `translate(0 ${p.y})`);
      mark.querySelector('text')!.textContent = height(Math.max(0, (GROUND - p.y) / PX_PER_M));
    }
    frame = requestAnimationFrame(tick);
  };
  frame = requestAnimationFrame(tick);
  return stop;
}
