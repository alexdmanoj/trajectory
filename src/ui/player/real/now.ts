import { useMemo } from 'react';
import * as THREE from 'three';
import { cleared, FINE, lookOf, type SkyLook } from '../../../engine/air';
import { ahead, clockThere, localThere, momentOf, moonLit, moonWay, starTurn, sunWay, type Way } from '../../../engine/heavens';
import type { Flown } from '../../../store/player';
import { useSettings } from '../../../store/settings';
import { useSkyTime } from '../../../store/skytime';
import { currentHourIndex, useWeather, type Applied } from '../../../store/weather';
import { inScene } from '../facing';
import type { Lights } from './sky';

/** The sky over a flight: when and where it is, what shines, and the weather in it. */
export interface SkyNow extends Lights { ms: number; /** turns directions among the stars into the scene's axes */ stars: THREE.Matrix3; look: SkyLook; /** changes when any of it does */ key: string }
export interface When { ms: number; zone: string | undefined; lat: number; lon: number; /** minutes since midnight on the clocks there */ clock: number; /** "2026-10-17", by the calendar there */ day: string; /** the hour and the day are those of the launch, not picked by hand */ matched: boolean; report: Applied['hour'] | null; /** the weather is that of the moment shown; otherwise there is no forecast for it, and it stays that of the launch */ foreseen: boolean }

const hm = (clock: number) => { const m = Math.min(Math.max(Math.round(clock), 0), 1439); return `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`; };

/** The made-up field: a fine afternoon in September, with the sun where it shows a rocket best in the usual wind from the west. `bearing` is only for a view with no flight in it. */
const FIELD = { lat: 35.35, lon: -97.5, day: '2026-09-26', clock: 14 * 60 + 35, bearing: 90 };
const near = (a: { lat: number; lon: number } | undefined, b: { lat: number; lon: number }) => !!a && Math.abs(a.lat - b.lat) < 0.05 && Math.abs(a.lon - b.lon) < 0.05;

/** Works out the moment to show. `now` is this very moment. */
export function whenFor(flown: Pick<Flown, 'site' | 'forecast'> | null, own: number | null, weather: ReturnType<typeof useWeather.getState>['forecast'], now: number, day: string | null = null): When {
  const applied = flown?.forecast ?? null, place = flown?.site ?? applied?.asked ?? (applied ? { lat: applied.lat, lon: applied.lon } : null);
  if (!place) { const on = day ?? FIELD.day, clock = own ?? FIELD.clock; return { ms: momentOf(`${on}T00:00`, undefined, FIELD.lon) + clock * 60000, zone: undefined, lat: FIELD.lat, lon: FIELD.lon, clock, day: on, matched: own === null && day === null, report: null, foreseen: false }; }
  // a flight in one's own wind still has the sky of the place, when its forecast is known
  const known = weather && near(weather.asked, place) ? weather : null, i = known ? currentHourIndex(known, new Date(now)) : -1, launch = applied?.hour ?? (i >= 0 ? known!.hours[i]! : null), zone = applied?.timezone || known?.timezone || undefined;
  let ms = launch ? momentOf(launch.time, zone, place.lon) : now, report = launch, foreseen = !!launch;
  if (Math.abs(ms - now) < 3600000) ms = now; // the hour it is now: to the minute
  const matched = own === null && day === null;
  if (!matched) {
    ms = momentOf(`${day ?? localThere(ms, zone, place.lon).slice(0, 10)}T${hm(own ?? clockThere(ms, zone, place.lon))}`, zone, place.lon);
    const hour = localThere(ms + 1800000, zone, place.lon).slice(0, 13), then = known?.hours.find((h) => h.time.slice(0, 13) === hour);
    foreseen = !!then; report = then ?? launch;
  }
  return { ms, zone, lat: place.lat, lon: place.lon, clock: clockThere(ms, zone, place.lon), day: localThere(ms, zone, place.lon).slice(0, 10), matched, report, foreseen };
}
export function useWhen(flown: Flown | null): When {
  const own = useSkyTime((s) => s.own), day = useSkyTime((s) => s.day), weather = useWeather((s) => s.forecast), now = useMemo(() => Date.now(), [flown, own, day, weather]);
  return useMemo(() => whenFor(flown, own, weather, now, day), [flown, own, day, weather, now]);
}

export function useSkyNow(flown: Flown | null): SkyNow {
  const w = useWhen(flown), clear = useSettings((s) => s.clearSkies);
  return useMemo(() => {
    const bearing = flown?.planeBearing ?? FIELD.bearing, scene = (q: Way) => inScene(q, bearing); // the same direction as the ground, the wind and the compass
    // the axes of the star map, one by one, as they stand over the place
    const turn = (starTurn(w.ms, w.lon) * Math.PI) / 180, f = (w.lat * Math.PI) / 180, axis = (x: number, y: number, z: number) => { const e = -x * Math.sin(turn) + y * Math.cos(turn), h = x * Math.cos(turn) + y * Math.sin(turn); return scene({ east: e, up: h * Math.cos(f) + z * Math.sin(f), north: -h * Math.sin(f) + z * Math.cos(f) }); };
    const a = axis(1, 0, 0), b = axis(0, 1, 0), c = axis(0, 0, 1), stars = new THREE.Matrix3().set(a.x, b.x, c.x, a.y, b.y, c.y, a.z, b.z, c.z);
    const r = w.report, there = r ? lookOf({ cloud: r.cloud, temperature: r.temperature, ...r.sky }) : FINE, look = clear ? cleared(there) : there, sun = scene(sunWay(w.ms, w.lat, w.lon)), moon = scene(moonWay(w.ms, w.lat, w.lon));
    return { ms: w.ms, sun, moon, lit: moonLit(w.ms), stars, look, key: `${sun.toArray().map((v) => v.toFixed(4)).join()};${Object.values(look).map((v) => +v.toPrecision(3)).join()}` };
  }, [w, flown, clear]);
}
export { ahead };
