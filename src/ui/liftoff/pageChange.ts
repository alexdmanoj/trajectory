import { useUI, type Route } from '../../store/ui';
import { Exhaust } from './exhaust';
import './liftoff.css';

/**
 * Changing pages: a rocket lifts off from the bottom of the page, its exhaust rolls up over the old page, and the new one
 * is there when the smoke clears. The new page is mounted and usable underneath from the start. Off with reduced motion, in
 * the OpenRocket layout, and where the graphics card can't do it.
 */
export const COVER = 680, CLEAR = 780, PATIENCE = 1500; // ms: until all is smoke, until it has gone, and the longest wait for a page still loading

/** Whether this page change gets the lift-off. */
export const wanted = (from: Route, to: Route): boolean => {
  const el = document.documentElement, motion = el.dataset.motion;
  if (from === to || from === 'intro' || to === 'intro' || document.hidden || el.classList.contains('or-on')) return false;
  return motion === 'full' || (motion !== 'reduce' && !window.matchMedia('(prefers-reduced-motion: reduce)').matches);
};

const ease = (k: number) => { const c = Math.min(1, Math.max(0, k)); return c * c * (3 - 2 * c); };
/** Where everything is `t` ms after the start; `open` is when it began to clear (or null while it is still covering). */
export function stageAt(t: number, open: number | null) {
  const s = t / 1000;
  return {
    time: s,
    // it is already moving when it comes into view, and accelerates: 0.5·a·t²
    tail: -0.27 + 0.45 * s + 0.5 * 5.4 * s * s,
    rise: ease(t / COVER),
    clear: open === null ? 0 : Math.min(1, (t - open) / CLEAR),
    heat: 1 - ease((t - COVER * 0.9) / 260),
  };
}

const ROCKET = '<svg viewBox="0 0 60 320" aria-hidden="true"><path class="lo-fin" d="M20 232 L2 286 L2 312 L20 298 Z M40 232 L58 286 L58 312 L40 298 Z"/><path class="lo-body" d="M30 2 C24 22 19 48 18.500 78 L18.500 304 L41.500 304 L41.500 78 C41 48 36 22 30 2 Z"/><path class="lo-line" d="M18.500 78 H41.500 M18.500 206 H41.500 M30 226 V310"/><path class="lo-nozzle" d="M24 304 L21.500 316 L38.500 316 L36 304 Z"/></svg>';

interface Stage { layer: HTMLDivElement; canvas: HTMLCanvasElement; rocket: HTMLDivElement; exhaust: Exhaust }
let made: Stage | null | undefined;
function stage(): Stage | null {
  if (made !== undefined) return made;
  const layer = document.createElement('div'), canvas = document.createElement('canvas'), rocket = document.createElement('div');
  layer.className = 'liftoff'; layer.setAttribute('aria-hidden', 'true'); layer.inert = true;
  rocket.className = 'lo-rocket'; rocket.innerHTML = ROCKET;
  layer.append(canvas, rocket);
  const exhaust = Exhaust.on(canvas);
  canvas.addEventListener('webglcontextlost', () => { running?.stop(); made = undefined; });
  return (made = exhaust && { layer, canvas, rocket, exhaust });
}

let running: { covered: boolean; stop: () => void } | null = null;

/** Keeps the page React has just taken away on screen, exactly as it was, until the smoke hides it. */
function keepOldPage(): { drop: () => void } {
  const old = document.querySelector<HTMLElement>('.route'), host = old?.parentElement;
  if (!old || !host) return { drop: () => {} };
  const top = window.scrollY, inner = [...old.querySelectorAll<HTMLElement>('*')].filter((e) => e.scrollTop || e.scrollLeft).map((e) => [e, e.scrollTop, e.scrollLeft] as const);
  const holder = document.createElement('div');
  holder.className = 'lo-old'; holder.setAttribute('aria-hidden', 'true'); holder.inert = true;
  const seen = new MutationObserver(() => {
    if (old.isConnected) return;
    seen.disconnect();
    holder.append(old); document.body.append(holder);
    holder.scrollTop = top;
    for (const [e, y, x] of inner) { e.scrollTop = y; e.scrollLeft = x; }
  });
  seen.observe(host, { childList: true });
  return { drop: () => { seen.disconnect(); holder.remove(); } };
}

function change() {
  if (running && !running.covered) return; // another page was picked while the smoke was still rising: it simply clears onto that one
  running?.stop();
  const s = stage();
  if (!s) return;
  const old = keepOldPage(), h = innerHeight;
  let raf = 0, began = 0, open: number | null = null;
  const me = { covered: false, stop: () => { cancelAnimationFrame(raf); s.layer.remove(); old.drop(); if (running === me) running = null; } };
  running = me;
  s.exhaust.resize(innerWidth, h);
  const dark = document.documentElement.dataset.theme === 'dark';
  const frame = (now: number) => {
    began ||= now;
    const t = now - began, a = stageAt(t, open);
    s.exhaust.draw({ ...a, dark });
    s.rocket.style.transform = `translate(-50%, ${(-a.tail * h).toFixed(1)}px)`;
    if (!s.layer.isConnected) document.body.append(s.layer);
    if (!me.covered && t >= COVER) {
      me.covered = true; old.drop();
    }
    if (me.covered && open === null && (t > PATIENCE || !document.querySelector('.route .skel-view'))) open = t;
    if (a.clear >= 1) { me.stop(); return; }
    raf = requestAnimationFrame(frame);
  };
  raf = requestAnimationFrame(frame);
}

/** Runs before React hears about the new page, while the old one is still on screen. */
export function startPageChanges(): void {
  useUI.subscribe((now, was) => {
    if (now.route === was.route) return;
    if (wanted(was.route, now.route)) change(); else running?.stop();
    // a new page starts at its top, not wherever the last one was scrolled to
    requestAnimationFrame(() => window.scrollTo({ top: 0, behavior: 'instant' }));
  });
  // get the graphics card ready while nothing is happening, so the first launch doesn't stutter
  const ready = () => { const s = stage(); if (s) { s.exhaust.resize(64, 64); s.exhaust.draw({ ...stageAt(300, null), dark: false }); } };
  if ('requestIdleCallback' in window) requestIdleCallback(ready, { timeout: 4000 }); else setTimeout(ready, 2500);
}
