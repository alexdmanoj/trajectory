import { withPatience } from './patience';
import type { SkyReport } from './air';
import type { WindLevel } from './windprofile';

/**
 * Weather from Open-Meteo (https://open-meteo.com, data licensed CC BY 4.0).
 * Winds near the ground come from the 10, 80, 120 and 180 m levels; winds higher up come from the model's pressure
 * levels (their heights are converted to heights above the launch site). These are model forecasts on a grid several
 * kilometres wide, not measurements at the pad.
 */
export const PRESSURE_LEVELS = [1000, 975, 950, 925, 900, 850, 800, 700] as const;
const SURFACE_HEIGHTS = [10, 80, 120, 180] as const;

/** What the 3D flight's sky is drawn from. */
const SKY: Array<[keyof SkyReport, string]> = [['low', 'cloud_cover_low'], ['mid', 'cloud_cover_mid'], ['high', 'cloud_cover_high'], ['visibility', 'visibility'], ['code', 'weather_code'], ['dewPoint', 'dew_point_2m'], ['wet', 'precipitation'], ['snow', 'snowfall']];

export const OPEN_METEO_URL = 'https://api.open-meteo.com/v1/forecast';

export function buildUrl(lat: number, lon: number, days = 3): string {
  const vars = ['temperature_2m', 'surface_pressure', 'wind_speed_10m', 'wind_direction_10m', 'wind_gusts_10m', 'cloud_cover', 'precipitation_probability', ...SKY.map((s) => s[1])];
  for (const h of SURFACE_HEIGHTS.slice(1)) vars.push(`wind_speed_${h}m`, `wind_direction_${h}m`);
  for (const l of PRESSURE_LEVELS) vars.push(`wind_speed_${l}hPa`, `wind_direction_${l}hPa`, `geopotential_height_${l}hPa`);
  const q = new URLSearchParams({ latitude: lat.toFixed(4), longitude: lon.toFixed(4), hourly: vars.join(','), wind_speed_unit: 'ms', forecast_days: String(days), timezone: 'auto' });
  return `${OPEN_METEO_URL}?${q.toString()}`;
}

export interface HourForecast {
  time: string; // local time, "2026-10-17T10:00"
  temperature: number; // °C at 2 m
  pressure: number; // hPa at the surface
  windSpeed: number; windFromDeg: number; gust: number; // at 10 m, m/s and degrees the wind comes FROM
  cloud: number; rain: number; // %
  profile: WindLevel[]; // heights above the launch site, sorted
  /** Fog, layers of cloud and the like. Missing in forecasts kept from before the sky was drawn from them. */
  sky?: SkyReport;
}

export interface Forecast {
  lat: number; lon: number; elevation: number; timezone: string; // the model's grid point, which can be a few km from the site
  /** The place the forecast was asked for. */
  asked?: { lat: number; lon: number };
  hours: HourForecast[];
  fetched: number; // ms since 1970
  source: 'Open-Meteo';
}

type Hourly = Record<string, Array<number | string | null>>;
const num = (v: unknown): number | null => (typeof v === 'number' && Number.isFinite(v) ? v : null);

/** Wind levels for one hour, as heights above ground. Levels below the ground or too close to a nearer level are dropped. */
export function levelsFor(h: Hourly, i: number, elevation: number): WindLevel[] {
  const out: WindLevel[] = [];
  const add = (z: number, speed: number | null, from: number | null) => { if (speed !== null && from !== null) out.push({ z, speed, toDeg: (from + 180) % 360 }); };
  add(10, num(h.wind_speed_10m?.[i]), num(h.wind_direction_10m?.[i]));
  for (const z of SURFACE_HEIGHTS.slice(1)) add(z, num(h[`wind_speed_${z}m`]?.[i]), num(h[`wind_direction_${z}m`]?.[i]));
  for (const l of PRESSURE_LEVELS) {
    const gh = num(h[`geopotential_height_${l}hPa`]?.[i]);
    if (gh === null) continue;
    const agl = gh - elevation;
    if (agl < 250) continue; // inside the surface layer already covered above, or underground
    add(Math.round(agl), num(h[`wind_speed_${l}hPa`]?.[i]), num(h[`wind_direction_${l}hPa`]?.[i]));
  }
  return out.sort((a, b) => a.z - b.z);
}

export function parseForecast(json: unknown, fetched = Date.now()): Forecast {
  const d = json as { latitude?: number; longitude?: number; elevation?: number; timezone?: string; hourly?: Hourly; error?: boolean; reason?: string };
  if (d.error) throw new Error(d.reason ?? 'The weather service reported an error.');
  if (!d.hourly || !Array.isArray(d.hourly.time)) throw new Error('The weather service sent an unexpected answer.');
  const h = d.hourly, elevation = d.elevation ?? 0;
  const hours: HourForecast[] = [];
  (h.time as string[]).forEach((time, i) => {
    const profile = levelsFor(h, i, elevation);
    const speed = num(h.wind_speed_10m?.[i]), from = num(h.wind_direction_10m?.[i]);
    if (!profile.length || speed === null || from === null) return;
    hours.push({
      time, temperature: num(h.temperature_2m?.[i]) ?? 15, pressure: num(h.surface_pressure?.[i]) ?? 1013.25,
      windSpeed: speed, windFromDeg: from, gust: num(h.wind_gusts_10m?.[i]) ?? speed,
      cloud: num(h.cloud_cover?.[i]) ?? 0, rain: num(h.precipitation_probability?.[i]) ?? 0, profile,
      sky: Object.fromEntries(SKY.flatMap(([k, name]) => { const v = num(h[name]?.[i]); return v === null ? [] : [[k, v]]; })),
    });
  });
  if (!hours.length) throw new Error('No usable hours in the forecast.');
  return { lat: d.latitude ?? 0, lon: d.longitude ?? 0, elevation, timezone: d.timezone ?? '', hours, fetched, source: 'Open-Meteo' };
}

export async function fetchForecast(lat: number, lon: number, fetchFn: typeof fetch = fetch, patience = 8000): Promise<Forecast> {
  if (!(Math.abs(lat) <= 90 && Math.abs(lon) <= 180)) throw new Error('Latitude must be between -90 and 90 and longitude between -180 and 180.');
  return withPatience(patience, async (signal) => {
    const res = await fetchFn(buildUrl(lat, lon), { signal });
    if (res.status >= 500) throw new Error('The weather service is not working right now. Try again in a few minutes.');
    if (!res.ok) throw new Error(`The weather service answered ${res.status}. Try again in a minute.`);
    return { ...parseForecast(await res.json()), asked: { lat, lon } };
  }, 'The weather service is not answering right now. Try again in a few minutes.');
}

/** Conditions of the air at the pad for the simulator. */
export const surfaceOf = (h: HourForecast) => ({ T0: h.temperature + 273.15, p0: h.pressure * 100 });

export type Suitability = 'good' | 'marginal' | 'poor';
/**
 * A plain launch-day verdict from surface wind, gusts and weather. The thresholds (5 m/s ≈ 11 mph, 8 m/s ≈ 18 mph) are common
 * club limits for model rockets; your club's and the NAR / TRA safety codes decide.
 */
export function suitability(h: HourForecast, windLimit = 8): { level: Suitability; reasons: string[] } {
  const reasons: string[] = [];
  let level: Suitability = 'good';
  const worse = (l: Suitability) => { if (l === 'poor' || (l === 'marginal' && level === 'good')) level = l; };
  if (h.windSpeed > windLimit || h.gust > windLimit * 1.4) { worse('poor'); reasons.push('Too windy'); }
  else if (h.windSpeed > windLimit * 0.625 || h.gust > windLimit) { worse('marginal'); reasons.push('Breezy'); }
  if (h.rain >= 50) { worse('poor'); reasons.push('Likely rain'); }
  else if (h.rain >= 25) { worse('marginal'); reasons.push('Chance of rain'); }
  if (h.cloud >= 95 && h.windSpeed < 5) reasons.push('Overcast: a low cloud ceiling can hide the rocket');
  return { level, reasons };
}

const COMPASS = ['N', 'NNE', 'NE', 'ENE', 'E', 'ESE', 'SE', 'SSE', 'S', 'SSW', 'SW', 'WSW', 'W', 'WNW', 'NW', 'NNW'];
export const compassName = (deg: number): string => COMPASS[Math.round((((deg % 360) + 360) % 360) / 22.5) % 16]!;

const dayFmt = new Intl.DateTimeFormat('en-US', { weekday: 'short', month: 'short', day: 'numeric', timeZone: 'UTC' });
/** "Sat, Oct 17, 2 pm" from the forecast's local time string (no time-zone conversion). */
export function hourLabel(time: string): string {
  const [d, t] = time.split('T');
  const [y, m, day] = d!.split('-').map(Number);
  const h = Number(t!.slice(0, 2)), min = t!.slice(3, 5);
  return `${dayFmt.format(new Date(Date.UTC(y!, m! - 1, day!)))}, ${h % 12 || 12}${min === '00' ? '' : `:${min}`} ${h < 12 ? 'am' : 'pm'}`;
}

