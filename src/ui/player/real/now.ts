import { useMemo } from 'react';
import * as THREE from 'three';
import { FINE, lookOf, type SkyLook } from '../../../engine/air';
import { groundToPlane } from '../../../engine/geo';
import { ahead, clockThere, momentOf, moonLit, moonWay, starTurn, sunWay, type Way } from '../../../engine/heavens';
import type { Flown } from '../../../store/player';
import { useSkyTime } from '../../../store/skytime';
import { currentHourIndex, useWeather, type Applied } from '../../../store/weather';
import type { Lights } from './sky';

/** The sky over a flight: when and where it is, what shines, and the weather in it. */
export interface SkyNow extends Lights { ms: number; /** turns directions among the stars into the scene's axes */ stars: THREE.Matrix3; look: SkyLook; /** changes when any of it does */ key: string }
export interface When { ms: number; zone: string | undefined; lat: number; lon: number; /** minutes since midnight on the clocks there */ clock: number; /** the hour comes from the place itself, not from the slider */ matched: boolean; report: Applied['hour'] | null }

/** The made-up field: a fine afternoon in June, with the sun where it shows a rocket best. */
const FIELD = { lat: 35.35, lon: -97.5, day: '2026-06-12', clock: 16 * 60 + 5, bearing: 262 - 128.5 };
const near = (a: { lat: number; lon: number } | undefined, b: { lat: number; lon: number }) => !!a && Math.abs(a.lat - b.lat) < 0.05 && Math.abs(a.lon - b.lon) < 0.05;

/** Works out the moment to show. `now` is this very moment. A flight in a forecast has one time only, the hour picked for the launch, so `own` counts just for the others. */
export function whenFor(flown: Pick<Flown, 'site' | 'forecast'> | null, own: number | null, weather: ReturnType<typeof useWeather.getState>['forecast'], now: number): When {
  const applied = flown?.forecast ?? null, place = flown?.site ?? applied?.asked ?? (applied ? { lat: applied.lat, lon: applied.lon } : null);
  if (!place) { const ms0 = momentOf(`${FIELD.day}T00:00`, undefined, FIELD.lon), clock = own ?? FIELD.clock; return { ms: ms0 + clock * 60000, zone: undefined, lat: FIELD.lat, lon: FIELD.lon, clock, matched: own === null, report: null }; }
  // a flight in one's own wind still has the sky of the place, when its forecast is known
  const known = weather && near(weather.asked, place) ? weather : null, i = known ? currentHourIndex(known, new Date(now)) : -1, report = applied?.hour ?? (i >= 0 ? known!.hours[i]! : null), zone = applied?.timezone || known?.timezone || undefined;
  let ms = report ? momentOf(report.time, zone, place.lon) : now;
  if (Math.abs(ms - now) < 3600000) ms = now; // the hour it is now: to the minute
  if (applied) own = null;
  if (own !== null) ms += (own - clockThere(ms, zone, place.lon)) * 60000;
  return { ms, zone, lat: place.lat, lon: place.lon, clock: clockThere(ms, zone, place.lon), matched: own === null, report };
}
export function useWhen(flown: Flown | null): When {
  const own = useSkyTime((s) => s.own), weather = useWeather((s) => s.forecast), now = useMemo(() => Date.now(), [flown, own, weather]);
  return useMemo(() => whenFor(flown, own, weather, now), [flown, own, weather, now]);
}

export function useSkyNow(flown: Flown | null): SkyNow {
  const w = useWhen(flown);
  return useMemo(() => {
    const bearing = flown?.site || flown?.forecast ? flown.planeBearing : FIELD.bearing;
    const scene = (q: Way) => { const p = groundToPlane(q.east, q.north, bearing); return new THREE.Vector3(p.along, q.up, p.right).normalize(); };
    // the axes of the star map, one by one, as they stand over the place
    const turn = (starTurn(w.ms, w.lon) * Math.PI) / 180, f = (w.lat * Math.PI) / 180, axis = (x: number, y: number, z: number) => { const e = -x * Math.sin(turn) + y * Math.cos(turn), h = x * Math.cos(turn) + y * Math.sin(turn); return scene({ east: e, up: h * Math.cos(f) + z * Math.sin(f), north: -h * Math.sin(f) + z * Math.cos(f) }); };
    const a = axis(1, 0, 0), b = axis(0, 1, 0), c = axis(0, 0, 1), stars = new THREE.Matrix3().set(a.x, b.x, c.x, a.y, b.y, c.y, a.z, b.z, c.z);
    const r = w.report, look = r ? lookOf({ cloud: r.cloud, temperature: r.temperature, ...r.sky }) : FINE, sun = scene(sunWay(w.ms, w.lat, w.lon)), moon = scene(moonWay(w.ms, w.lat, w.lon));
    return { ms: w.ms, sun, moon, lit: moonLit(w.ms), stars, look, key: `${sun.toArray().map((v) => v.toFixed(4)).join()};${Object.values(look).map((v) => +v.toPrecision(3)).join()}` };
  }, [w, flown]);
}
export { ahead };
