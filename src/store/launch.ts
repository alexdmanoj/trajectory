import { create } from 'zustand';
import { DEFAULT_FLIGHT, type FlightOptions } from '../engine/flight';
import { isa } from '../engine/sim';
import { surfaceOf } from '../engine/weather';
import { useExtensions } from './extensions';
import { useSettings } from './settings';
import { useWeather } from './weather';

type Conditions = Pick<FlightOptions, 'windSpeed' | 'launchAngle' | 'railLength'> & { /** which way the rod leans, degrees clockwise from straight into the wind */ launchDirection: number; windShear: boolean; /** launch site height above sea level, m */ siteAltitude: number; /** how much warmer (+) or colder (-) than a standard day, °C */ tempOffset: number };
interface LaunchState extends Conditions { set: (c: Partial<Conditions>) => void }

const KEY = 'liftoff.launch.v1';
function load(): Conditions {
  const base: Conditions = { windSpeed: 3.28, launchAngle: 0, launchDirection: 0, railLength: DEFAULT_FLIGHT.railLength, windShear: true, siteAltitude: 0, tempOffset: 0 };
  try { const raw = localStorage.getItem(KEY); if (raw) return { ...base, ...(JSON.parse(raw) as Partial<Conditions>) }; } catch { /* ignore */ }
  return base;
}

export const useLaunch = create<LaunchState>()((set) => ({ ...load(), set: (c) => set(c) }));
useLaunch.subscribe((s) => {
  try { localStorage.setItem(KEY, JSON.stringify({ windSpeed: s.windSpeed, launchAngle: s.launchAngle, launchDirection: s.launchDirection, railLength: s.railLength, windShear: s.windShear, siteAltitude: s.siteAltitude, tempOffset: s.tempOffset })); } catch { /* ignore */ }
});

export const flightOptions = (extra: Partial<FlightOptions> = {}): FlightOptions => {
  const s = useLaunch.getState();
  const w = useWeather.getState().applied;
  let atmosphere: Partial<FlightOptions> = {};
  if (w) atmosphere = { windProfile: w.hour.profile, surface: surfaceOf(w.hour), windSpeed: w.hour.windSpeed };
  else if (s.siteAltitude !== 0 || s.tempOffset !== 0) {
    // a standard atmosphere at the launch site's height, warmed or cooled by the chosen offset
    const air = isa(s.siteAltitude);
    atmosphere = { surface: { T0: air.T + s.tempOffset, p0: air.rho * 287.053 * air.T } };
  }
  return { ...DEFAULT_FLIGHT, windSpeed: s.windSpeed, launchAngle: s.launchAngle, launchDirection: s.launchDirection, railLength: s.railLength, windExponent: s.windShear ? DEFAULT_FLIGHT.windExponent : 0, idealStability: useSettings.getState().physics === 'ideal', ...atmosphere, ...useExtensions.getState().flightPatch, ...extra };
};
