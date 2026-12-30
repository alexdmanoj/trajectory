import { create } from 'zustand';
import { bayOf, bayParts, type BayFault, type StickLog } from '../engine/electronics';
import { startFlight, type FlightOptions, type LiveFlight } from '../engine/flight';
import { landerOf, type LandingFault } from '../engine/lander';
import type { Rocket } from '../engine/model';
import type { SimResult } from '../engine/sim';
import { duration } from '../engine/playback';
import { useDesign } from './design';
import { runTrackedFlight } from './flight';
import { flightOptions, useLaunch } from './launch';
import { readyPilot } from './pilot';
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
export type CameraMode = 'chase' | 'fixed' | 'onboard' | 'motor' | 'orbit' | 'map' | 'can' | 'drop';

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
  /** The flight as it was predicted, with nobody at the sticks. The same as `result` for a rocket without radio control. */
  plan: SimResult | null;
  /** This rocket has a radio control receiver: it is flown live, by hand. */
  radio: boolean;
  /** It is in the air now, and `result` is still growing. */
  live: boolean;
  /** It comes down on water. Set by the scene, which knows where the water is. */
  wet: boolean;
  /** A flight steered by hand is being looked at again. */
  again: boolean;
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
  /** What goes wrong in the electronics bay, chosen for the next flight. */
  bayFault: BayFault;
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
  setPending: (p: { wind?: number; tilt?: number; dir?: number; shear?: boolean; fault?: LandingFault; bayFault?: BayFault }) => void;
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

// ---------- a flight steered by hand ----------
/** The stick positions as the person held them, for the picture of the stick when the flight is watched again: [time, right, up]. */
export type StickPicture = Array<[number, number, number]>;
/** What the next live flight starts from: the rocket and the day of the prediction. */
let hangar: { rocket: Rocket; options: FlightOptions } | null = null;
let run: { flight: LiveFlight; log: StickLog; seen: StickPicture; free: boolean; lander: boolean } | null = null;
/** The sticks of the last flight that was steered. The simulator gives exactly the same flight again from them. */
export const lastSticks: { log: StickLog; seen: StickPicture } = { log: [], seen: [] };
/** The top of the flight that is in the air now: at Infinity until it is reached. */
export const liveTop = (): number => run?.flight.result.apogeeTime ?? Infinity;

/** The clock starts: a rocket with a receiver takes off live, any other plays the flight that was worked out. */
function takeOff(set: (p: Partial<PlayerState>) => void) {
  clock.playing = true; clock.t = 0; run = null; readyPilot();
  const { radio, plan } = usePlayer.getState();
  if (!radio || !plan || !hangar || useRealSite.getState().placing) return;
  const log: StickLog = [], flight = startFlight(hangar.rocket, { ...hangar.options, sticks: log });
  flight.to(0.06);
  if (flight.done) return;
  run = { flight, log, seen: [], free: true, lander: !!landerOf(hangar.rocket) };
  clock.duration = Infinity;
  set({ live: true, again: false, result: flight.result });
}
/** How far ahead of the picture the flight is worked out, s: one entry of its record. */
const AHEAD = 0.024;
/**
 * Called by the scene on every frame of a live flight, once the clock has moved: notes where the sticks are and works the flight out a little further.
 * `a` and `b` are the stick along the rocket's two fixed directions, `x` and `y` the stick as the person sees it. Once the parachute is out there is
 * nothing left to steer, so the rest is worked out over the next few frames and the flight is then an ordinary, finished one.
 */
export function flyOn(a: number, b: number, chute: boolean, x: number, y: number): void {
  if (!run) return;
  const { flight, log, seen } = run, last = log[log.length - 1], round = (v: number) => Math.round(v * 100) / 100 || 0;
  if (run.free) {
    const now: StickLog[number] = [flight.t + 1e-6, round(a), round(b), chute ? 1 : 0];
    const moved = last ? last[1] !== now[1] || last[2] !== now[2] : !!(now[1] || now[2]), flipped = (last?.[3] ?? 0) !== now[3];
    if (flipped || (moved && now[0] - (last?.[0] ?? -1) >= 0.015)) { log.push(now); seen.push([now[0], round(x), round(y)]); }
    flight.to(clock.t + AHEAD);
    const f = flight.result;
    if (!flight.done && (f.deployed || (run.lander && Number.isFinite(f.apogeeTime)))) { run.free = false; log.push([flight.t + 1e-6, 0, 0, chute ? 1 : 0]); seen.push([flight.t, 0, 0]); }
  } else for (const t0 = performance.now(); !flight.done && performance.now() - t0 < 5;) flight.to(flight.t + 0.5);
  if (!flight.done) return;
  run = null; lastSticks.log = log; lastSticks.seen = seen;
  const result = flight.result;
  if (!result.ok || !result.track) { clock.playing = false; usePlayer.setState({ live: false, playing: false, result: null, error: result.reason ?? 'This flight could not be finished.' }); return; }
  clock.duration = duration(result);
  usePlayer.setState({ live: false, result });
}

/** Counts 5, 4, 3, 2, 1 a second apart, shows LIFTOFF for a moment, and starts the flight playing. */
function runCountdown(set: (p: Partial<PlayerState>) => void, from: number) {
  stopCountdownTimer();
  clock.playing = false; clock.t = 0;
  set({ playing: false, hudT: 0, countdown: from });
  const tick = (n: number) => {
    cdTimer = setTimeout(() => {
      if (n > 1) { set({ countdown: n - 1 }); tick(n - 1); return; }
      takeOff(set);
      set({ countdown: 0, playing: true });
      cdTimer = setTimeout(() => { set({ countdown: null }); cdTimer = null; }, 900);
    }, 1000);
  };
  tick(from);
}

let flight = 0; // only the newest request may show its result
async function fly(set: (p: Partial<PlayerState>) => void, countdown: boolean, seconds: number) {
  stopCountdownTimer();
  if (run) { run = null; clock.playing = false; }
  set({ loading: true, live: false, again: false, error: null, countdown: null, waiting: null });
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
    const landingFault = usePlayer.getState().fault, bayFault = usePlayer.getState().bayFault;
    let result = await runTrackedFlight({ landingFault, bayFault }), terrain: Terrain | null = null;
    if (id !== flight) return;
    if (site && result.ok && result.track) {
      // flown over level ground first, to know which land to get the heights of; then over the real ground
      const tr = result.track, i = tr.t.length - 1, bearing = forecast ? result.planeBearing ?? windToDeg : windToDeg;
      terrain = await loadTerrain(site, landingAt(site, tr.x[i]!, tr.y[i]!, bearing));
      if (id !== flight) return;
      if (terrain) result = await runTrackedFlight({ landingFault, bayFault, terrain: { ...terrain, bearing } });
      if (id !== flight) return;
    }
    set({ flown: { site, forecast, windSpeed, windToDeg, planeBearing: forecast ? result.planeBearing ?? windToDeg : windToDeg, terrain } });
    const rocket = useDesign.getState().rocket, bay = bayOf(rocket)?.bay, ground = terrain && result.planeBearing !== undefined ? { ...terrain, bearing: forecast ? result.planeBearing : windToDeg } : terrain ? { ...terrain, bearing: windToDeg } : undefined;
    hangar = { rocket, options: flightOptions({ track: true, landingFault, bayFault, ...(ground ? { terrain: ground } : {}) }) };
    if (!result.ok || !result.track) { set({ loading: false, result: null, plan: null, radio: false, error: result.reason ?? 'This design cannot be flown yet.' }); return; }
    clock.duration = duration(result); clock.t = 0;
    set({ plan: result, radio: !!bay && bayParts(bay).receiver });
    const start = () => {
      stopWaiting();
      if (countdown) { set({ waiting: null }); runCountdown(set, seconds); }
      else { takeOff(set); set({ waiting: null, playing: true, hudT: 0 }); }
    };
    if (useRealSite.getState().placing) { set({ loading: false, result }); start(); return; } // moving the pad about on the map: show each new spot at once
    // first the whole picture, then the countdown
    clock.playing = false;
    wait = { start, limit: setTimeout(start, LONGEST_WAIT) };
    set({ loading: false, result, playing: false, hudT: 0, waiting: 0 });
  } catch (e) { if (id === flight) set({ loading: false, result: null, error: e instanceof Error ? e.message : String(e) }); }
}

/** A rocket with radio control that is in the air, or has not flown yet: there is no finished flight to look through. */
export const unflown = (p: Pick<PlayerState, 'live' | 'radio' | 'result' | 'plan'>): boolean => p.live || (p.radio && p.result === p.plan && !useRealSite.getState().placing);

/**
 * What the person did with a camera that can be turned (Free and CanSat). `theirs`: chose Free or turned the view in this flight (flights start in it, so being in it does not say that they want to
 * keep it). `zoomed`: chose how far away it is, which it otherwise does by itself. `held`: is moving it right now.
 */
export const freeView = { theirs: false, zoomed: false, held: false };

export const usePlayer = create<PlayerState>()((set, get) => ({
  open: false, loading: false, error: null, result: null, plan: null, radio: false, live: false, wet: false, again: false, flown: null, camera: 'chase', groundView: loadGroundView(), playing: false, speed: 1, hudT: 0, countdown: null, waiting: null, countdownOn: loadCountdownOn(), sound: loadSound(), countdownSeconds: loadCountdownSeconds(),
  pendingWind: useLaunch.getState().windSpeed, pendingTilt: useLaunch.getState().launchAngle, pendingDir: useLaunch.getState().launchDirection, pendingShear: useLaunch.getState().windShear, fault: 'none', bayFault: 'none',

  openPlayer: async () => {
    const l = useLaunch.getState();
    const prefs = useSettings.getState();
    Object.assign(freeView, { theirs: false, zoomed: false, held: false });
    set({ open: true, fault: 'none', bayFault: 'none', pendingWind: l.windSpeed, pendingTilt: l.launchAngle, pendingDir: l.launchDirection, pendingShear: l.windShear, camera: prefs.defaultCamera, speed: prefs.defaultSpeed });
    clock.speed = get().speed;
    await fly(set, get().countdownOn, get().countdownSeconds);
  },
  closePlayer: () => { flight++; stopCountdownTimer(); useRealSite.getState().set({ placing: false }); clock.playing = false; run = null; set({ open: false, live: false, playing: false, countdown: null, waiting: null, loading: false }); },
  sceneProgress: (share) => { const w = get().waiting; if (w !== null && share > w + 0.004) set({ waiting: Math.min(share, 1) }); },
  sceneReady: () => wait?.start(),
  refly: async () => {
    const { pendingWind, pendingTilt, pendingDir, pendingShear } = get();
    freeView.theirs = false;
    useLaunch.getState().set({ windSpeed: pendingWind, launchAngle: pendingTilt, launchDirection: pendingDir, windShear: pendingShear });
    await fly(set, get().countdownOn && !useRealSite.getState().placing, get().countdownSeconds);
  },
  setCountdownSeconds: (n) => { const v = Math.min(Math.max(Math.round(n), 1), 30); try { localStorage.setItem(CDS_KEY, String(v)); } catch { /* ignore */ } set({ countdownSeconds: v }); },
  setSound: (on) => { try { localStorage.setItem(SND_KEY, on ? 'on' : 'off'); } catch { /* ignore */ } set({ sound: on }); },
  setCountdownOn: (on) => { try { localStorage.setItem(CD_KEY, on ? 'on' : 'off'); } catch { /* ignore */ } set({ countdownOn: on }); },
  skipCountdown: () => {
    if (get().waiting === null && (get().countdown === null || get().countdown === 0)) return;
    stopCountdownTimer(); takeOff(set); set({ countdown: null, waiting: null, playing: true, hudT: 0 });
  },
  setCamera: (camera) => { freeView.theirs = camera === 'orbit'; set({ camera }); },
  setGroundView: (v) => { try { localStorage.setItem(GV_KEY, v); } catch { /* ignore */ } set({ groundView: v }); },
  setSpeed: (speed) => { clock.speed = speed; set({ speed }); },
  toggle: () => {
    if (get().waiting !== null || (get().countdown !== null && get().countdown !== 0)) { get().skipCountdown(); return; }
    if (!clock.playing && clock.t >= clock.duration - 1e-6) { clock.t = 0; set({ again: true }); } // replay from the start
    clock.playing = !clock.playing; set({ playing: clock.playing, hudT: clock.t });
  },
  seek: (t) => { if (unflown(get())) return; stopCountdownTimer(); set({ countdown: null, waiting: null, again: true }); clock.t = Math.min(Math.max(t, 0), clock.duration); set({ hudT: clock.t }); },
  step: (dir) => { if (unflown(get())) return; stopCountdownTimer(); set({ countdown: null, waiting: null, again: true }); clock.playing = false; clock.t = Math.min(Math.max(clock.t + dir * 0.04, 0), clock.duration); set({ playing: false, hudT: clock.t }); },
  restart: () => { stopCountdownTimer(); if (unflown(get())) takeOff(set); else { clock.t = 0; clock.playing = true; set({ again: true }); } set({ playing: true, hudT: 0, countdown: null, waiting: null }); },
  setPending: (p) => set({ ...(p.wind !== undefined ? { pendingWind: p.wind } : {}), ...(p.tilt !== undefined ? { pendingTilt: p.tilt } : {}), ...(p.dir !== undefined ? { pendingDir: p.dir } : {}), ...(p.shear !== undefined ? { pendingShear: p.shear } : {}), ...(p.fault !== undefined ? { fault: p.fault } : {}), ...(p.bayFault !== undefined ? { bayFault: p.bayFault } : {}) }),
}));
