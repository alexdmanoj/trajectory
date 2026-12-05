/** What the four home page demos share: when to play, the clock, the rocket they fly, and how numbers are written. */
import { useCallback, useEffect, useRef, useState, type RefObject } from 'react';
import { buildStarter, STARTERS } from '../../engine/starters';
import type { Rocket } from '../../engine/model';
import { useSettings } from '../../store/settings';

export const CLASSIC = STARTERS[1]!;
/** The colours the 3D view gives a rocket that has none of its own. */
export const BODY = '#f6f5f2', FINS = '#d9552b';
let built: Rocket | null = null;
/** The Classic sport rocket. Built once; copy it before changing anything. */
export const classic = (): Rocket => {
  if (!built) {
    built = buildStarter(CLASSIC);
    for (const p of built.stages[0]!.components) {
      p.color ??= BODY;
      for (const c of p.children) if (c.type === 'fins') c.color ??= FINS;
    }
  }
  return built;
};

export const calmMotion = (): boolean => {
  const m = document.documentElement.dataset.motion;
  return m === 'reduce' || (m !== 'full' && window.matchMedia('(prefers-reduced-motion: reduce)').matches);
};

/**
 * A demo plays by itself while it is on screen and stands aside while someone is using it (`use`), then carries on.
 * People who ask for less motion get a still picture with a Play button.
 */
export function useLive(ref: RefObject<HTMLElement>, rest = 6000) {
  const [onScreen, setOnScreen] = useState(false);
  const [tabHidden, setTabHidden] = useState(() => document.hidden);
  const [held, setHeld] = useState(false);
  const [calm, setCalm] = useState(calmMotion);
  const [asked, setAsked] = useState(false);
  const timer = useRef(0);

  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    if (!('IntersectionObserver' in window)) { setOnScreen(true); return; }
    const io = new IntersectionObserver((es) => setOnScreen(es[es.length - 1]!.isIntersecting), { threshold: 0.15 });
    io.observe(el);
    return () => io.disconnect();
  }, [ref]);
  useEffect(() => {
    const f = () => setTabHidden(document.hidden);
    document.addEventListener('visibilitychange', f);
    return () => document.removeEventListener('visibilitychange', f);
  }, []);
  useEffect(() => {
    const f = () => setCalm(calmMotion());
    const mq = window.matchMedia('(prefers-reduced-motion: reduce)');
    mq.addEventListener('change', f);
    const mo = new MutationObserver(f);
    mo.observe(document.documentElement, { attributeFilter: ['data-motion'] });
    return () => { mq.removeEventListener('change', f); mo.disconnect(); };
  }, []);
  useEffect(() => () => window.clearTimeout(timer.current), []);

  const use = useCallback(() => {
    setHeld(true);
    window.clearTimeout(timer.current);
    timer.current = window.setTimeout(() => setHeld(false), rest);
  }, [rest]);

  const seen = onScreen && !tabHidden;
  const allowed = !calm || asked;
  return { seen, held, use, allowed, playing: seen && allowed && !held, play: () => { setAsked(true); setHeld(false); } };
}

/** Calls `tick` with the seconds since the last frame, for as long as `on` is true. */
export function useTick(on: boolean, tick: (dt: number) => void): void {
  const fn = useRef(tick);
  fn.current = tick;
  useEffect(() => {
    if (!on) return;
    let raf = 0, last = performance.now();
    const step = (now: number) => {
      const dt = Math.min(0.1, Math.max(0, (now - last) / 1000));
      last = now;
      fn.current(dt);
      raf = requestAnimationFrame(step);
    };
    raf = requestAnimationFrame(step);
    return () => cancelAnimationFrame(raf);
  }, [on]);
}

/** Heights, sizes and weights in the units chosen in Settings. */
export function useFormat() {
  const metric = useSettings((s) => s.units) === 'metric';
  return {
    height: (m: number) => (metric ? `${Math.round(m)} m` : `${Math.round(m * 3.28084)} ft`),
    size: (m: number) => (metric ? `${Math.round(m * 1000)} mm` : `${(m * 39.3701).toFixed(1)} in`),
    weight: (kg: number) => (metric ? `${(kg * 1000).toFixed(0)} g` : `${(kg * 35.274).toFixed(1)} oz`),
    speed: (v: number) => (metric ? `${Math.round(v)} m/s` : `${Math.round(v * 3.28084)} ft/s`),
  };
}

export const ease = (k: number): number => { const c = Math.min(1, Math.max(0, k)); return c * c * (3 - 2 * c); };

export const hasWebGL = (): boolean => {
  try { const c = document.createElement('canvas'); return !!(c.getContext('webgl2') || c.getContext('webgl')); } catch { return false; }
};
