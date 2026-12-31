import { create } from 'zustand';
import { DEFAULT_THRESHOLDS, type Thresholds } from '../engine/thresholds';
import { setNoLimits } from '../engine/limits';
import { setSpeedUnit, type SpeedUnit, type UnitSystem } from '../engine/units';

export type ThemeMode = 'light' | 'dark' | 'system';
export type TextSize = 'small' | 'normal' | 'large' | 'xlarge';
export type Motion = 'system' | 'reduce' | 'full';
export type Accent = 'navy' | 'orange' | 'blue' | 'green' | 'purple' | 'red';
/** 'fluid' is the default: the introduction's navy and orange with rounded, floating surfaces and springy motion. 'flight' is the same colours, sharp and ruled. 'classic' is the look the app had at first. */
export type Look = 'fluid' | 'flight' | 'classic';
export type Quality = 'low' | 'normal' | 'high';
/** How the 3D flight looks. 'auto' is the realistic view as far as the device keeps up with it. */
export type Realism = 'auto' | 'simple' | 'realistic' | 'ultra';
export type TempUnit = 'c' | 'f';
export type CameraMode = 'chase' | 'fixed' | 'onboard' | 'orbit';

/** Everything the Settings page can change. Saved in the browser. */
export interface Preferences {
  units: UnitSystem;
  speedUnit: SpeedUnit;
  tempUnit: TempUnit;
  themeMode: ThemeMode;
  textSize: TextSize;
  motion: Motion;
  contrast: boolean;
  /** Show the introduction's opening picture after five idle minutes. */
  standby: boolean;
  /** Experimental: lift the size limits on every part. */
  noLimits: boolean;
  /** Experimental: show the form for describing your own motor. */
  motorBuilder: boolean;
  accent: Accent;
  look: Look;
  advanced: boolean;
  view: '2d' | '3d';
  /** 'realistic' makes weakly stable rockets wobble; 'ideal' trusts the calculated stability (OpenRocket-style). */
  physics: 'realistic' | 'ideal';
  thresholds: Thresholds;
  showMarkers3D: boolean;
  quality: Quality;
  realism: Realism;
  autosave: boolean;
  /** Changing the width of a body part changes the parts joined to it that were the same width. */
  linkWidths: boolean;
  defaultCamera: CameraMode;
  defaultSpeed: number;
  /** Birds, lakes and the plants around them in the 3D flight scene: scenery for looks only. */
  sceneryExtras: boolean;
  /** The 3D flight is shown under a clear sky whatever the weather: for looks only, the flight does not change. */
  clearSkies: boolean;
  /** 'plain' uses everyday words (height, balance point); 'standard' uses rocketry's own terms (altitude, apogee, CG, CP). */
  terms: 'plain' | 'standard';
  /** 'modern' is Trajectory's own editor. 'openrocket' lays it out like OpenRocket's: parts tree beside a grid of Add buttons, the figure underneath, an edit window, and a Flight simulations tab. */
  editorStyle: 'modern' | 'openrocket';
}

export const DEFAULT_PREFERENCES: Preferences = {
  units: 'metric', speedUnit: 'auto', tempUnit: 'c', themeMode: 'light', textSize: 'normal', motion: 'system', contrast: false, standby: true, noLimits: false, motorBuilder: false, accent: 'navy', look: 'fluid',
  advanced: true, view: '2d', physics: 'realistic', thresholds: DEFAULT_THRESHOLDS, showMarkers3D: true, quality: 'normal', realism: 'auto', autosave: true, linkWidths: true, defaultCamera: 'orbit', defaultSpeed: 1, sceneryExtras: true, clearSkies: false, terms: 'plain', editorStyle: 'modern',
};

interface Settings extends Preferences {
  /** The theme actually in use (themeMode "system" follows the device). */
  dark: boolean;
  setPrefs: (p: Partial<Preferences>) => void;
  resetPrefs: () => void;
  setUnits: (u: UnitSystem) => void;
  toggleDark: () => void;
  setAdvanced: (v: boolean) => void;
  setView: (v: '2d' | '3d') => void;
}

const KEY = 'liftoff.settings.v1';
const LOOK_KEY = 'liftoff.look.v3';
const ACCENT_KEY = 'liftoff.accent.navy';
const CAMERA_KEY = 'liftoff.camera.free';
const KEYS = Object.keys(DEFAULT_PREFERENCES) as Array<keyof Preferences>;

function load(): Preferences {
  try {
    const raw = localStorage.getItem(KEY);
    if (raw) {
      const saved = JSON.parse(raw) as Partial<Preferences> & { dark?: boolean };
      const p: Preferences = { ...DEFAULT_PREFERENCES, ...saved, thresholds: { ...DEFAULT_THRESHOLDS, ...(saved.thresholds ?? {}) } };
      if (saved.themeMode === undefined && saved.dark !== undefined) p.themeMode = saved.dark ? 'dark' : 'light'; // from an earlier version
      // One time, settings saved by an earlier version move to the current defaults (light theme, blue accent, the fluid look; "classic" stays if it was chosen). Anything chosen afterwards sticks.
      if (localStorage.getItem(LOOK_KEY) !== '1') {
        p.themeMode = 'light'; p.accent = 'blue';
        if (saved.look !== 'classic') p.look = 'fluid';
        localStorage.setItem(LOOK_KEY, '1'); localStorage.setItem(KEY, JSON.stringify(p));
      }
      // One time, the old default blue moves to the logo's navy, the new default. A colour chosen afterwards sticks.
      if (localStorage.getItem(ACCENT_KEY) !== '1') {
        if (p.accent === 'blue') p.accent = 'navy';
        localStorage.setItem(ACCENT_KEY, '1'); localStorage.setItem(KEY, JSON.stringify(p));
      }
      // One time, the old starting camera (Chase) becomes the new one (Free). A camera chosen afterwards sticks.
      if (localStorage.getItem(CAMERA_KEY) !== '1') {
        if (p.defaultCamera === 'chase') p.defaultCamera = 'orbit';
        localStorage.setItem(CAMERA_KEY, '1'); localStorage.setItem(KEY, JSON.stringify(p));
      }
      return p;
    }
  } catch { /* ignore */ }
  try { localStorage.setItem(LOOK_KEY, '1'); localStorage.setItem(ACCENT_KEY, '1'); localStorage.setItem(CAMERA_KEY, '1'); } catch { /* ignore */ }
  return { ...DEFAULT_PREFERENCES };
}

const systemDark = (): boolean => { try { return window.matchMedia('(prefers-color-scheme: dark)').matches; } catch { return false; } };
const isDark = (m: ThemeMode): boolean => (m === 'system' ? systemDark() : m === 'dark');

const initial = load();

export const useSettings = create<Settings>()((set, get) => ({
  ...initial,
  dark: isDark(initial.themeMode),
  setPrefs: (p) => set((s) => ({ ...p, dark: p.themeMode ? isDark(p.themeMode) : s.dark })),
  resetPrefs: () => set({ ...DEFAULT_PREFERENCES, thresholds: { ...DEFAULT_THRESHOLDS }, dark: isDark(DEFAULT_PREFERENCES.themeMode) }),
  setUnits: (units) => set({ units }),
  toggleDark: () => set({ themeMode: get().dark ? 'light' : 'dark', dark: !get().dark }),
  setAdvanced: (advanced) => set({ advanced }),
  setView: (view) => set({ view }),
}));

/** Put the look-and-feel choices on the page: CSS reads them from attributes on <html>. */
function apply(s: Settings): void {
  setSpeedUnit(s.speedUnit);
  setNoLimits(s.noLimits);
  if (typeof document === 'undefined') return; // tests and workers have no page
  const el = document.documentElement;
  const theme = s.dark ? 'dark' : 'light';
  const set = () => {
    el.dataset.theme = theme;
    el.dataset.text = s.textSize;
    el.dataset.motion = s.motion;
    el.dataset.contrast = s.contrast ? 'high' : 'normal';
    el.dataset.accent = s.accent;
    // The OpenRocket layout brings its own desktop-program look to every page, in place of the site's looks.
    const openRocket = s.editorStyle === 'openrocket';
    el.dataset.look = openRocket ? 'openrocket' : s.look;
    el.classList.toggle('or-on', openRocket);
  };
  // A light/dark switch cross-fades one picture of the page into the other (done by the browser, on the graphics card).
  // Fading every element's colours one by one was slow and showed half-switched bars; browsers without it just switch.
  const vt = (document as Document & { startViewTransition?: (cb: () => void) => unknown }).startViewTransition;
  const changing = el.dataset.theme !== undefined && el.dataset.theme !== theme;
  if (changing && vt && el.dataset.motion !== 'reduce' && !window.matchMedia('(prefers-reduced-motion: reduce)').matches) vt.call(document, set);
  else set();
}

useSettings.subscribe((s) => {
  const prefs = Object.fromEntries(KEYS.map((k) => [k, s[k]]));
  try { localStorage.setItem(KEY, JSON.stringify(prefs)); } catch { /* ignore */ }
  apply(s);
});
apply(useSettings.getState());

// "System" follows the device when its colour scheme changes
try {
  window.matchMedia('(prefers-color-scheme: dark)').addEventListener('change', () => {
    const s = useSettings.getState();
    if (s.themeMode === 'system') useSettings.setState({ dark: systemDark() });
  });
} catch { /* ignore */ }
