import { create } from 'zustand';
import { fetchForecast, type Forecast, type HourForecast } from '../engine/weather';

const CACHE_KEY = 'liftoff.weather.cache.v1', APPLIED_KEY = 'liftoff.weather.applied.v1';

/** The forecast hour that is applied to the simulation. */
export interface Applied { hour: HourForecast; lat: number; lon: number; elevation: number; fetched: number; asked?: { lat: number; lon: number }; /** the clocks the hour is in */ timezone?: string }

function read<T>(k: string): T | null { try { const v = localStorage.getItem(k); return v ? (JSON.parse(v) as T) : null; } catch { return null; } }

/** Index of the hour it is now at the forecast's own place, or -1 when the forecast is too old to have it. */
export function currentHourIndex(f: Forecast, now = new Date()): number {
  let local: string;
  try { local = now.toLocaleString('sv-SE', { timeZone: f.timezone || undefined }).replace(' ', 'T').slice(0, 13); } catch { local = now.toISOString().slice(0, 13); }
  return f.hours.findIndex((h) => h.time.slice(0, 13) >= local);
}
/** The same, falling back to the first hour of an old forecast. */
export const nextHourIndex = (f: Forecast, now = new Date()): number => Math.max(currentHourIndex(f, now), 0);

interface WState {
  forecast: Forecast | null;
  status: 'idle' | 'loading' | 'error';
  error: string | null;
  fromCache: boolean;
  selected: number;
  applied: Applied | null;
  dialogOpen: boolean;
  openDialog: () => void;
  closeDialog: () => void;
  load: (lat: number, lon: number) => Promise<void>;
  select: (i: number) => void;
  apply: () => void;
  clear: () => void;
}

export const useWeather = create<WState>()((set, get) => {
  const cached = read<Forecast>(CACHE_KEY);
  return {
    forecast: cached, status: 'idle', error: null, fromCache: !!cached, selected: cached ? nextHourIndex(cached) : 0, applied: read<Applied>(APPLIED_KEY),
    dialogOpen: false,
    openDialog: () => set({ dialogOpen: true }),
    closeDialog: () => set({ dialogOpen: false }),
    load: async (lat, lon) => {
      set({ status: 'loading', error: null });
      try {
        const f = await fetchForecast(lat, lon);
        try { localStorage.setItem(CACHE_KEY, JSON.stringify(f)); } catch { /* ignore */ }
        set({ forecast: f, status: 'idle', fromCache: false, selected: nextHourIndex(f) });
      } catch (e) {
        const why = e instanceof Error ? e.message : String(e);
        const offline = e instanceof TypeError; // fetch fails with TypeError when there is no network
        set({ status: 'error', error: offline ? 'Could not reach the weather service. Check your internet connection.' : why, fromCache: !!get().forecast });
      }
    },
    select: (selected) => set({ selected }),
    apply: () => {
      const { forecast, selected } = get();
      const hour = forecast?.hours[selected];
      if (!forecast || !hour) return;
      const applied: Applied = { hour, lat: forecast.lat, lon: forecast.lon, elevation: forecast.elevation, fetched: forecast.fetched, asked: forecast.asked, timezone: forecast.timezone };
      try { localStorage.setItem(APPLIED_KEY, JSON.stringify(applied)); } catch { /* ignore */ }
      set({ applied });
    },
    clear: () => { try { localStorage.removeItem(APPLIED_KEY); } catch { /* ignore */ } set({ applied: null }); },
  };
});
