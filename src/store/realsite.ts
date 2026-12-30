/**
 * "Real place" in the 3D flight: satellite ground round a launch site, and the wind forecast there. This store decides
 * which wind the next flight uses; the pictures are drawn by ui/player/SatelliteGround.
 */
import { create } from 'zustand';
import { currentHourIndex, useWeather } from './weather';
import { useSettings } from './settings';
import { useSite, type Site } from './site';
import { wrap180 } from '../engine/geo';

const KEY = 'liftoff.realsite.v1';
interface Saved {
  on: boolean;
  /** Fly in the forecast for the place, or in the wind set by hand. */
  wind: 'forecast' | 'own';
  /** What the place is called, and which coordinates that name belongs to. */
  name: string | null; nameFor: Site | null;
}
interface RealSite extends Saved {
  /** Why the forecast could not be used for the last flight. */
  problem: string | null;
  /** The next click on the map moves the launch pad there. */
  placing: boolean;
  set: (p: Partial<Pick<RealSite, 'on' | 'wind' | 'placing'>>) => void;
  /** Choose the place. A pad moved a short way keeps the name of the place it is near. */
  choose: (site: Site, name: string | null) => void;
  /** Gets the wind for the place ready: called just before each flight. */
  prepare: () => Promise<void>;
}

const same = (a: { lat: number; lon: number } | undefined, b: Site) => !!a && Math.abs(a.lat - b.lat) < 0.005 && Math.abs(wrap180(a.lon - b.lon)) < 0.005;
/** Any place on the globe will do. */
export const validSite = (s: Site) => Number.isFinite(s.lat) && Number.isFinite(s.lon) && Math.abs(s.lat) <= 90 && Math.abs(s.lon) <= 180;
/** The place to fly at, or null until the person gives one. */
export const chosenSite = (): Site | null => { const { site, chosen } = useSite.getState(); return chosen && validSite(site) ? site : null; };

function load(): Saved {
  const base: Saved = { on: false, wind: 'forecast', name: null, nameFor: null };
  try { const raw = localStorage.getItem(KEY); if (raw) return { ...base, ...(JSON.parse(raw) as Partial<Saved>) }; } catch { /* ignore */ }
  return base;
}

const FRESH = 30 * 60 * 1000; // ask for a new forecast after half an hour
/** The last time the forecast failed, and where: for a minute after that, flights there do not wait for it again. */
let failed: { site: Site; at: number } | null = null;
export const retryForecast = () => { failed = null; };

export const useRealSite = create<RealSite>()((set, get) => ({
  ...load(), problem: null, placing: false,
  set: (p) => set(p),
  choose: (site, name) => { useSite.getState().setSite(site); set({ name, nameFor: name ? site : null, placing: false }); },
  prepare: async () => {
    const site = chosenSite();
    set({ problem: null });
    if (!get().on || !site) return;
    const wx = useWeather.getState();
    const f0 = wx.forecast, old = !f0 || !same(f0.asked, site) || Date.now() - f0.fetched > FRESH || !f0.hours[0]?.sky;
    if (get().wind === 'own') { // never fly here in another place's wind; the sky there is still wanted, but nothing waits for it
      if (wx.applied && !same(wx.applied.asked, site)) wx.clear();
      if (old && useSettings.getState().realism !== 'simple') void wx.load(site.lat, site.lon);
      return;
    }
    let f = f0;
    if (old && !(failed && same(failed.site, site) && Date.now() - failed.at < 60000)) { await wx.load(site.lat, site.lon); f = useWeather.getState().forecast; failed = useWeather.getState().status === 'error' ? { site, at: Date.now() } : null; }
    const now = f && same(f.asked, site) ? currentHourIndex(f) : -1;
    if (!f || now < 0) {
      if (useWeather.getState().applied) useWeather.getState().clear();
      set({ problem: `${useWeather.getState().error ?? 'There is no forecast for this place.'} This flight used your own wind setting.` });
      return;
    }
    // keep a later hour the person picked; otherwise fly in the wind of the hour it is now
    const was = useWeather.getState().applied;
    const later = was && same(was.asked, site) ? f.hours.findIndex((h) => h.time === was.hour.time) : -1;
    useWeather.getState().select(Math.max(later, now));
    useWeather.getState().apply();
  },
}));
useRealSite.subscribe((s) => { try { localStorage.setItem(KEY, JSON.stringify({ on: s.on, wind: s.wind, name: s.name, nameFor: s.nameFor } satisfies Saved)); } catch { /* ignore */ } });
