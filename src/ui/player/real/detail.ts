import { useMemo } from 'react';
import { create } from 'zustand';
import { usePlayer } from '../../../store/player';
import { useSettings, type Realism } from '../../../store/settings';

/** How much work goes into one picture of the realistic view. */
export interface Detail { /** false: the simple view */ real: boolean; samples: number; /** most screen dots drawn for each point */ sharp: number; cloudScale: number; cloudSteps: number; cloudTaps: number; trees: number; /** on the roads of a real place */ cars: number; whole: number; grass: number; shade: number; stars: number }

export const SIMPLE: Detail = { real: false, samples: 0, sharp: 2, cloudScale: 0, cloudSteps: 0, cloudTaps: 0, trees: 0, cars: 200, whole: 0, grass: 0, shade: 0, stars: 0 };
const PHONE: Detail = { real: true, samples: 2, sharp: 1.5, cloudScale: 0.28, cloudSteps: 26, cloudTaps: 3, trees: 5000, cars: 180, whole: 70, grass: 2200, shade: 1024, stars: 2200 };
const FULL: Detail = { real: true, samples: 4, sharp: 1.5, cloudScale: 0.34, cloudSteps: 40, cloudTaps: 4, trees: 14000, cars: 460, whole: 240, grass: 5200, shade: 2048, stars: 3500 };
const ULTRA: Detail = { real: true, samples: 4, sharp: 2, cloudScale: 0.5, cloudSteps: 72, cloudTaps: 6, trees: 32000, cars: 700, whole: 420, grass: 9000, shade: 4096, stars: 5000 };

/** Smaller pictures for slower computers, as a share of the full size. */
export const STEPS = [1, 0.85, 0.72, 0.6, 0.5];
const KEY = 'liftoff.pace.v2', MINUTE = 60000, DAY = 86400000;
export interface Pace { /** index into STEPS */ step: number; /** too slow even for the smallest picture: the automatic setting falls back to the simple view */ slow: boolean; /** the speed has been measured on this device */ known: boolean; /** when it was last made smaller */ at: number; /** how many flights in a row ended up too slow */ times: number }
export const NEW: Pace = { step: 0, slow: false, known: false, at: 0, times: 0 };
/** What a flight that begins now starts with. A computer that was slow may only have been busy, so it is soon measured again; only one that is slow time after time is believed for longer. */
export function again(p: Pace, now: number): Pace {
  const age = now - p.at, wait = !p.slow ? 30 * MINUTE : p.times < 2 ? 3 * MINUTE : p.times < 4 ? 30 * MINUTE : 7 * DAY;
  return (p.slow || p.step > 0) && (age > wait || age < 0) ? { ...NEW, times: p.times } : p;
}
/** Reads what was kept. */
export function recall(raw: string | null, now: number): Pace {
  try {
    const p = { ...NEW, ...(JSON.parse(raw ?? '{}') as Partial<Pace>) }, whole = (x: unknown) => Math.max(Math.round(Number(x)) || 0, 0);
    return again({ step: Math.min(whole(p.step), STEPS.length - 1), slow: !!p.slow, known: !!p.known, at: Number(p.at) || 0, times: whole(p.times) }, now);
  } catch { return NEW; }
}
const saved = () => { try { return recall(localStorage.getItem(KEY), Date.now()); } catch { return NEW; } };
/** What this device turned out to manage, kept for the next flight so that it starts at the right size. */
export const usePace = create<Pace>()(() => saved());
usePace.subscribe((p) => { try { localStorage.setItem(KEY, JSON.stringify(p)); } catch { /* ignore */ } });
usePlayer.subscribe((s, was) => { if (s.open && !was.open) usePace.setState((p) => again(p, Date.now())); });
/** It was too slow, from now on. */
export const tooSlow = () => usePace.setState((p) => (p.slow ? p : { slow: true, known: true, at: Date.now(), times: p.times + 1 }));
/** A new choice in Settings is a new start. */
useSettings.subscribe((s, was) => { if (s.realism !== was.realism) usePace.setState(NEW); });

let able: { real: boolean; phone: boolean } | null = null;
/** Whether the graphics card can do it at all. One that is only imitated by the processor cannot. */
function device() {
  if (able) return able;
  let real = false;
  try {
    const gl = document.createElement('canvas').getContext('webgl2');
    const info = gl?.getExtension('WEBGL_debug_renderer_info'), name = gl && info ? String(gl.getParameter(info.UNMASKED_RENDERER_WEBGL)) : '';
    real = !!gl?.getExtension('EXT_color_buffer_float') && !/swiftshader|llvmpipe|software|basic render/i.test(name);
    gl?.getExtension('WEBGL_lose_context')?.loseContext();
  } catch { /* no 3D at all */ }
  able = { real, phone: window.matchMedia('(pointer: coarse)').matches };
  return able;
}

export function detailFor(realism: Realism, quality: string, slow: boolean): Detail {
  if (realism === 'simple' || (realism === 'auto' && (quality === 'low' || slow))) return SIMPLE;
  const d = device();
  if (!d.real) return SIMPLE;
  return realism === 'ultra' ? ULTRA : d.phone ? PHONE : FULL;
}

/** False when this device cannot draw the realistic view at all. */
export const canBeReal = () => device().real;
/** What the flight on the screen is drawn with. `plain` is for scenes that have only the simple look. */
export function useDetail(plain: boolean): Detail {
  const realism = useSettings((s) => s.realism), quality = useSettings((s) => s.quality), slow = usePace((s) => s.slow);
  return useMemo(() => (plain ? SIMPLE : detailFor(realism, quality, slow)), [plain, realism, quality, slow]);
}

/**
 * Watches how long pictures take and asks for smaller ones when the device cannot keep up. One slow picture says nothing (something was loading);
 * the middle one of many does.
 */
export class Governor {
  private took: number[] = []; private rest = 40;
  /** `ms` since the last picture. 'fine' says that it has watched long enough and is content. */
  frame(ms: number, step: number, sample = 36): 'wait' | 'fine' | 'smaller' | 'simple' {
    if (ms > 400) { this.calm(30); return 'wait'; } // the page was hidden, or something loaded
    if (this.rest > 0) { this.rest--; return 'wait'; }
    this.took.push(ms);
    if (this.took.length < sample) return 'wait';
    const mid = [...this.took].sort((a, b) => a - b)[sample >> 1]!;
    this.took = [];
    if (mid <= 24) return 'fine'; // 42 pictures a second or more
    if (step < STEPS.length - 1) { this.calm(6); return 'smaller'; }
    return mid > 45 ? 'simple' : 'fine';
  }
  /** Skips the next pictures: something is being loaded or built. */
  calm(n = 20) { this.rest = Math.max(this.rest, n); this.took = []; }
}
