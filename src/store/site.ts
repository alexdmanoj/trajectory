import { create } from 'zustand';

const KEY = 'liftoff.site.v1';
export interface Site { lat: number; lon: number }

function load(): Site {
  const base: Site = { lat: 35, lon: -98 };
  try {
    const raw = localStorage.getItem(KEY);
    if (raw) return { ...base, ...(JSON.parse(raw) as Partial<Site>) };
    // earlier versions kept the site with the landing-zone settings
    const old = localStorage.getItem('liftoff.montecarlo.v1');
    if (old) { const s = (JSON.parse(old) as { site?: Partial<Site> }).site; if (s) return { ...base, ...s }; }
  } catch { /* ignore */ }
  return base;
}

/** The launch site, shared by the landing-zone map and the weather forecast. */
export const useSite = create<{ site: Site; setSite: (s: Site) => void }>()((set) => ({ site: load(), setSite: (site) => set({ site }) }));
useSite.subscribe((s) => { try { localStorage.setItem(KEY, JSON.stringify(s.site)); } catch { /* ignore */ } });
