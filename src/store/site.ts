import { create } from 'zustand';

const KEY = 'liftoff.site.v1';
export interface Site { lat: number; lon: number }

/** The app starts with a stand-in site. `chosen` says that the person has given a place, even if it is that very spot. */
function load(): { site: Site; chosen: boolean } {
  const base: Site = { lat: 35, lon: -98 };
  try {
    const raw = localStorage.getItem(KEY);
    if (raw) return { site: { ...base, ...(JSON.parse(raw) as Partial<Site>) }, chosen: true };
    // earlier versions kept the site with the landing-zone settings
    const old = localStorage.getItem('liftoff.montecarlo.v1');
    if (old) { const s = (JSON.parse(old) as { site?: Partial<Site> }).site; if (s) return { site: { ...base, ...s }, chosen: (s.lat ?? base.lat) !== base.lat || (s.lon ?? base.lon) !== base.lon }; }
  } catch { /* ignore */ }
  return { site: base, chosen: false };
}

/** The launch site, shared by the landing-zone map and the weather forecast. */
export const useSite = create<{ site: Site; chosen: boolean; setSite: (s: Site) => void }>()((set) => ({ ...load(), setSite: (site) => set({ site, chosen: true }) }));
useSite.subscribe((s) => { try { localStorage.setItem(KEY, JSON.stringify(s.site)); } catch { /* ignore */ } });
