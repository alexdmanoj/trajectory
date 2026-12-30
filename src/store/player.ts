import { create } from 'zustand';
import type { LandingFault } from '../engine/lander';
import type { SimResult } from '../engine/sim';
import { duration } from '../engine/playback';
import { runTrackedFlight } from './flight';
import { useLaunch } from './launch';
import { useSettings } from './settings';
import { useExtensions } from './extensions';
import type { Terrain } from '../engine/ground';
import { landingAt } from '../engine/geo';
import { useMC } from './montecarlo';
import { loadTerrain } from './terrain';
import { chosenSite, useRealSite } from './realsite';
import type { Site } from './site';
import { useWeather, type Applied } from './weather';

export type GroundView = 'rocket' | 'wide';
export type CameraMode = 'chase' | 'fixed' | 'onboard' | 'motor' | 'orbit' | 'map' | 'can';

/** Mutable playback clock read every frame by the 3D scene (kept out of React state on purpose). */
export const clock = { t: 0, playing: false, speed: 1, duration: 0 };

/** The day a flight was flown in, kept with its result so that the picture always shows the wind the flight really had. */
export interface Flown {
  /** The real place, when the flight is shown on satellite ground. */
  site: Site | null;
  forecast: Applied | null;
  windSpeed: number;
  /** Compass bearings: the way the wind at the ground blows, and the direction the climb was simulated in. */
  windToDeg: number; planeBearing: number;
  /** The real ground it flew over. Without it the ground was level. */
  terrain?: Terrain | null;
}

interface PlayerState {
  open: boolean;
  loading: boolean;
  error: string | null;
  result: SimResult | null;
  flown: Flown | null;
  camera: CameraMode;
  /** What the Ground camera shows: zoomed in on the rocket, or the ground and the rocket in one picture. */
  groundView: GroundView;
  setGroundView: (v: GroundView) => void;
  playing: boolean;
  speed: number;
  hudT: number; // throttled copy of clock.t for the HUD
  /** Seconds left before ignition (5 to 1), 0 while "LIFTOFF" shows, null when no countdown is running. */
  countdown: number | null;
  /** While the 3D scene is still loading: how much of it is ready, 0 to 1. The countdown (or the flight) starts when it is complete. */
  waiting: number | null;
  /** The scene reports how far it is, and that it is complete. */
  sceneProgress: (share: number) => void;
  sceneReady: () => void;
  countdownOn: boolean;
  /** Sound in the 3D flight (the whistle of a whistling nose cone). */
  sound: boolean;
  setSound: (on: boolean) => void;
  countdownSeconds: number;
  setCountdownSeconds: (n: number) => void;
  setCountdownOn: (on: boolean) => void;
  skipCountdown: () => void;
  pendingWind: number;
  pendingTilt: number; /** which way the rod leans, degrees clockwise from straight into the wind */ pendingDir: number;
  pendingShear: boolean;
  /** What goes wrong with a propeller landing, chosen for the next flight. */
  fault: LandingFault;
  openPlayer: () => Promise<void>;
  closePlayer: () => void;
  /** Fly again in the conditions set now. The countdown runs once the scene has loaded, except while the pad is being moved about on the map. */
  refly: () => Promise<void>;
  setCamera: (c: CameraMode) => void;
  setSpeed: (s: number) => void;
  toggle: () => void;
  seek: (t: number) => void;
  step: (dir: 1 | -1) => void;
  restart: () => void;
  setPending: (p: { wind?: number; tilt?: number; dir?: number; shear?: boolean; fault?: LandingFault }) => void;
}

const GV_KEY = 'liftoff.groundview.v1';
const loadGroundView = (): GroundView => { try { return localStorage.getItem(GV_KEY) === 'wide' ? 'wide' : 'rocket'; } catch { return 'rocket'; } };
const SND_KEY = 'liftoff.sound.v1';
const loadSound = (): boolean => { try { return localStorage.getItem(SND_KEY) !== 'off'; } catch { return true; } };
const CD_KEY = 'liftoff.countdown.v1', CDS_KEY = 'liftoff.countdownseconds.v1';
const loadCountdownSeconds = (): number => { try { const n = Number(localStorage.getItem(CDS_KEY)); return n >= 1 && n <= 30 ? Math.round(n) : 5; } catch { return 5; } };
const loadCountdownOn = (): boolean => { try { return localStorage.getItem(CD_KEY) !== 'off'; } catch { return true; } };
export const COUNTDOWN_FROM = 5;
let cdTimer: ReturnType<typeof setTimeout> | null = null;
let wait: { start: () => void; limit: ReturnType<typeof setTimeout> } | null = null;
const stopWaiting = () => { if (wait) { clearTimeout(wait.limit); wait = null; } };
const stopCountdownTimer = () => { stopWaiting(); if (cdTimer) { clearTimeout(cdTimer); cdTimer = null; } };
/** The longest a flight waits for its scene, however slow the internet is, ms. */
export const LONGEST_WAIT = 60000;

/** Counts 5, 4, 3, 2, 1 a second apart, shows LIFTOFF for a moment, and starts the flight playing. */
function runCountdown(set: (p: Partial<PlayerState>) => void, from: number) {
  stopCountdownTimer();
  clock.playing = false; clock.t = 0;
  set({ playing: false, hudT: 0, countdown: from });
  const tick = (n: number) => {
    cdTimer = setTimeout(() => {
      if (n > 1) { set({ countdown: n - 1 }); tick(n - 1); return; }
      clock.playing = true; clock.t = 0;
      set({ countdown: 0, playing: true });
      cdTimer = setTimeout(() => { set({ countdown: null }); cdTimer = null; }, 900);
    }, 1000);
  };
  tick(from);
}

let flight = 0; // only the newest request may show its result
async function fly(set: (p: Partial<PlayerState>) => void, countdown: boolean, seconds: number) {
  stopCountdownTimer();
  set({ loading: true, error: null, countdown: null, waiting: null });
  const id = ++flight;
  try {
    // on another world there is no real place to show, and no forecast
    const world = !!useExtensions.getState().flightPatch?.planet;
    if (!world) await useRealSite.getState().prepare();
    if (id !== flight) return;
    const forecast = world ? null : useWeather.getState().applied;
    const site = !world && useRealSite.getState().on ? chosenSite() : null;
    const windSpeed = forecast ? forecast.hour.windSpeed : useLaunch.getState().windSpeed;
    const windToDeg = ((forecast ? forecast.hour.windFromDeg : useMC.getState().settings.windFromDeg) + 180) % 360;
    const landingFault = usePlayer.getState().fault;
    let result = await runTrackedFlight({ landingFault }), terrain: Terrain | null = null;
    if (id !== flight) return;
    if (site && result.ok && result.track) {
      // flown over level ground first, to know which land to get the heights of; then over the real ground
      const tr = result.track, i = tr.t.length - 1, bearing = forecast ? result.planeBearing ?? windToDeg : windToDeg;
      terrain = await loadTerrain(site, landingAt(site, tr.x[i]!, tr.y[i]!, bearing));
      if (id !== flight) return;
      if (terrain) result = await runTrackedFlight({ landingFault, terrain: { ...terrain, bearing } });
      if (id !== flight) return;
    }
    set({ flown: { site, forecast, windSpeed, windToDeg, planeBearing: forecast ? result.planeBearing ?? windToDeg : windToDeg, terrain } });
    if (!result.ok || !result.track) { set({ loading: false, result: null, error: result.reason ?? 'This design cannot be flown yet.' }); return; }
    clock.duration = duration(result); clock.t = 0;
    const start = () => {
      stopWaiting();
      if (countdown) { set({ waiting: null }); runCountdown(set, seconds); }
      else { clock.playing = true; clock.t = 0; set({ waiting: null, playing: true, hudT: 0 }); }
    };
    if (useRealSite.getState().placing) { set({ loading: false, result }); start(); return; } // moving the pad about on the map: show each new spot at once
    // first the whole picture, then the countdown
    clock.playing = false;
    wait = { start, limit: setTimeout(start, LONGEST_WAIT) };
    set({ loading: false, result, playing: false, hudT: 0, waiting: 0 });
  } catch (e) { if (id === flight) set({ loading: false, result: null, error: e instanceof Error ? e.message : String(e) }); }
}

export const usePlayer = create<PlayerState>()((set, get) => ({
  open: false, loading: false, error: null, result: null, flown: null, camera: 'chase', groundView: loadGroundView(), playing: false, speed: 1, hudT: 0, countdown: null, waiting: null, countdownOn: loadCountdownOn(), sound: loadSound(), countdownSeconds: loadCountdownSeconds(),
  pendingWind: useLaunch.getState().windSpeed, pendingTilt: useLaunch.getState().launchAngle, pendingDir: useLaunch.getState().launchDirection, pendingShear: useLaunch.getState().windShear, fault: 'none',

  openPlayer: async () => {
    const l = useLaunch.getState();
    const prefs = useSettings.getState();
    set({ open: true, fault: 'none', pendingWind: l.windSpeed, pendingTilt: l.launchAngle, pendingDir: l.launchDirection, pendingShear: l.windShear, camera: prefs.defaultCamera, speed: prefs.defaultSpeed });
    clock.speed = get().speed;
    await fly(set, get().countdownOn, get().countdownSeconds);
  },
  closePlayer: () => { flight++; stopCountdownTimer(); useRealSite.getState().set({ placing: false }); clock.playing = false; set({ open: false, playing: false, countdown: null, waiting: null, loading: false }); },
  sceneProgress: (share) => { const w = get().waiting; if (w !== null && share > w + 0.004) set({ waiting: Math.min(share, 1) }); },
  sceneReady: () => wait?.start(),
  refly: async () => {
    const { pendingWind, pendingTilt, pendingDir, pendingShear } = get();
    useLaunch.getState().set({ windSpeed: pendingWind, launchAngle: pendingTilt, launchDirection: pendingDir, windShear: pendingShear });
    await fly(set, get().countdownOn && !useRealSite.getState().placing, get().countdownSeconds);
  },
  setCountdownSeconds: (n) => { const v = Math.min(Math.max(Math.round(n), 1), 30); try { localStorage.setItem(CDS_KEY, String(v)); } catch { /* ignore */ } set({ countdownSeconds: v }); },
  setSound: (on) => { try { localStorage.setItem(SND_KEY, on ? 'on' : 'off'); } catch { /* ignore */ } set({ sound: on }); },
  setCountdownOn: (on) => { try { localStorage.setItem(CD_KEY, on ? 'on' : 'off'); } catch { /* ignore */ } set({ countdownOn: on }); },
  skipCountdown: () => {
    if (get().waiting === null && (get().countdown === null || get().countdown === 0)) return;
    stopCountdownTimer(); clock.playing = true; clock.t = 0; set({ countdown: null, waiting: null, playing: true, hudT: 0 });
  },
  setCamera: (camera) => set({ camera }),
  setGroundView: (v) => { try { localStorage.setItem(GV_KEY, v); } catch { /* ignore */ } set({ groundView: v }); },
  setSpeed: (speed) => { clock.speed = speed; set({ speed }); },
  toggle: () => {
    if (get().waiting !== null || (get().countdown !== null && get().countdown !== 0)) { get().skipCountdown(); return; }
    if (!clock.playing && clock.t >= clock.duration - 1e-6) clock.t = 0; // replay from the start
    clock.playing = !clock.playing; set({ playing: clock.playing, hudT: clock.t });
  },
  seek: (t) => { stopCountdownTimer(); set({ countdown: null, waiting: null }); clock.t = Math.min(Math.max(t, 0), clock.duration); set({ hudT: clock.t }); },
  step: (dir) => { stopCountdownTimer(); set({ countdown: null, waiting: null }); clock.playing = false; clock.t = Math.min(Math.max(clock.t + dir * 0.04, 0), clock.duration); set({ playing: false, hudT: clock.t }); },
  restart: () => { stopCountdownTimer(); clock.t = 0; clock.playing = true; set({ playing: true, hudT: 0, countdown: null, waiting: null }); },
  setPending: (p) => set({ ...(p.wind !== undefined ? { pendingWind: p.wind } : {}), ...(p.tilt !== undefined ? { pendingTilt: p.tilt } : {}), ...(p.dir !== undefined ? { pendingDir: p.dir } : {}), ...(p.shear !== undefined ? { pendingShear: p.shear } : {}), ...(p.fault !== undefined ? { fault: p.fault } : {}) }),
}));
