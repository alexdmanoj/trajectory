import { create } from 'zustand';
import { DEFAULT_THRESHOLDS, type Thresholds } from '../engine/thresholds';
import { setSpeedUnit, type SpeedUnit, type UnitSystem } from '../engine/units';

export type ThemeMode = 'light' | 'dark' | 'system';
export type TextSize = 'small' | 'normal' | 'large' | 'xlarge';
export type Motion = 'system' | 'reduce' | 'full';
export type Accent = 'orange' | 'blue' | 'green' | 'purple' | 'red';
export type Quality = 'low' | 'normal' | 'high';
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
  accent: Accent;
  advanced: boolean;
  view: '2d' | '3d';
  /** 'realistic' makes weakly stable rockets wobble; 'ideal' trusts the calculated stability (OpenRocket-style). */
  physics: 'realistic' | 'ideal';
  thresholds: Thresholds;
  showMarkers3D: boolean;
  quality: Quality;
  autosave: boolean;
  /** Changing the width of a body part changes the parts joined to it that were the same width. */
  linkWidths: boolean;
  defaultCamera: CameraMode;
  defaultSpeed: number;
  /** Birds, lakes and the plants around them in the 3D flight scene: scenery for looks only. */
  sceneryExtras: boolean;
}

export const DEFAULT_PREFERENCES: Preferences = {
  units: 'metric', speedUnit: 'auto', tempUnit: 'c', themeMode: 'light', textSize: 'normal', motion: 'system', contrast: false, accent: 'blue',
  advanced: true, view: '2d', physics: 'realistic', thresholds: DEFAULT_THRESHOLDS, showMarkers3D: true, quality: 'normal', autosave: true, linkWidths: true, defaultCamera: 'chase', defaultSpeed: 1, sceneryExtras: true,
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
const KEYS = Object.keys(DEFAULT_PREFERENCES) as Array<keyof Preferences>;

function load(): Preferences {
  try {
    const raw = localStorage.getItem(KEY);
    if (raw) {
      const saved = JSON.parse(raw) as Partial<Preferences> & { dark?: boolean };
      const p: Preferences = { ...DEFAULT_PREFERENCES, ...saved, thresholds: { ...DEFAULT_THRESHOLDS, ...(saved.thresholds ?? {}) } };
      if (saved.themeMode === undefined && saved.dark !== undefined) p.themeMode = saved.dark ? 'dark' : 'light'; // from an earlier version
      return p;
    }
  } catch { /* ignore */ }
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
  if (typeof document === 'undefined') return; // tests and workers have no page
  const el = document.documentElement;
  const theme = s.dark ? 'dark' : 'light';
  if (el.dataset.theme && el.dataset.theme !== theme && el.dataset.motion !== 'reduce') {
    el.classList.add('theme-fade');
    window.setTimeout(() => el.classList.remove('theme-fade'), 450);
  }
  el.dataset.theme = theme;
  el.dataset.text = s.textSize;
  el.dataset.motion = s.motion;
  el.dataset.contrast = s.contrast ? 'high' : 'normal';
  el.dataset.accent = s.accent;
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
