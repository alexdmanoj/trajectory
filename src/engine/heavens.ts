/**
 * What stands in the sky over a place at a moment: the sun and the moon to about a third of a degree, the bright planets and the stars. The formulas
 * are the short ones of the Astronomical Almanac and JPL's table of planet orbits, good for this century.
 */
const RAD = Math.PI / 180, sin = (d: number) => Math.sin(d * RAD), cos = (d: number) => Math.cos(d * RAD);
/** Right ascension and declination, degrees. */
export interface Spot { ra: number; dec: number }
/** A direction over a place, each part of a unit vector. */
export interface Way { east: number; up: number; north: number }

/** Days since noon on 1 January 2000. */
export const days = (ms: number) => (ms - 946728000000) / 86400000;
const tilt = (n: number) => 23.439 - 4e-7 * n;
const spotOf = (lon: number, lat: number, n: number): Spot => {
  const e = tilt(n), x = cos(lon) * cos(lat), y = sin(lon) * cos(lat), z = sin(lat), v = y * cos(e) - z * sin(e);
  return { ra: ((Math.atan2(v, x) / RAD) + 360) % 360, dec: Math.asin(y * sin(e) + z * cos(e)) / RAD };
};
const sunLon = (n: number) => { const g = 357.528 + 0.9856003 * n; return 280.46 + 0.9856474 * n + 1.915 * sin(g) + 0.02 * sin(2 * g); };
export const sunSpot = (ms: number): Spot => { const n = days(ms); return spotOf(sunLon(n), 0, n); };

/** `near` is how far the moon shifts when seen from the ground and not from the middle of the earth, degrees. */
export function moonSpot(ms: number): Spot & { near: number } {
  const n = days(ms), t = n / 36525;
  const lon = 218.32 + 481267.881 * t + 6.29 * sin(135 + 477198.87 * t) - 1.27 * sin(259.3 - 413335.36 * t) + 0.66 * sin(235.7 + 890534.22 * t) + 0.21 * sin(269.9 + 954397.74 * t) - 0.19 * sin(357.5 + 35999.05 * t) - 0.11 * sin(186.5 + 966404.03 * t);
  const lat = 5.13 * sin(93.3 + 483202.02 * t) + 0.28 * sin(228.2 + 960400.89 * t) - 0.28 * sin(318.3 + 6003.15 * t) - 0.17 * sin(217.6 - 407332.21 * t);
  return { ...spotOf(lon, lat, n), near: 0.9508 + 0.0518 * cos(135 + 477198.87 * t) + 0.0095 * cos(259.3 - 413335.36 * t) + 0.0078 * cos(235.7 + 890534.22 * t) };
}

// a, e, inclination, mean longitude, longitude of the perihelion, of the node; and what each changes by in a century
type Orbit = [number, number, number, number, number, number, number, number, number, number, number, number];
const EARTH: Orbit = [1.00000261, 0.01671123, -0.00001531, 100.46457166, 102.93768193, 0, 0.00000562, -0.00004392, -0.01294668, 35999.37244981, 0.32327364, 0];
const PLANETS: Array<{ name: string; orbit: Orbit; colour: [number, number, number]; mag: (r: number, d: number) => number }> = [
  { name: 'Venus', orbit: [0.72333566, 0.00677672, 3.39467605, 181.9790995, 131.60246718, 76.67984255, 0.0000039, -0.00004107, -0.0007889, 58517.81538729, 0.00268329, -0.27769418], colour: [1, 0.97, 0.88], mag: () => -4.1 },
  { name: 'Mars', orbit: [1.52371034, 0.0933941, 1.84969142, -4.55343205, -23.94362959, 49.55953891, 0.00001847, 0.00007882, -0.00813131, 19140.30268499, 0.44441088, -0.29257343], colour: [1, 0.66, 0.42], mag: (r, d) => -1.3 + 5 * Math.log10(r * d) },
  { name: 'Jupiter', orbit: [5.202887, 0.04838624, 1.30439695, 34.39644051, 14.72847983, 100.47390909, -0.00011607, -0.00013253, -0.00183714, 3034.74612775, 0.21252668, 0.20469106], colour: [1, 0.95, 0.84], mag: (r, d) => -9.3 + 5 * Math.log10(r * d) },
  { name: 'Saturn', orbit: [9.53667594, 0.05386179, 2.48599187, 49.95424423, 92.59887831, 113.66242448, -0.0012506, -0.00050991, 0.00193609, 1222.49362201, -0.41897216, -0.28867794], colour: [1, 0.93, 0.76], mag: (r, d) => -8.9 + 5 * Math.log10(r * d) },
];
function placeOn(o: Orbit, t: number): [number, number, number] {
  const [a, e, i, l, peri, node] = [0, 1, 2, 3, 4, 5].map((k) => o[k]! + o[k + 6]! * t) as [number, number, number, number, number, number];
  const m = ((l - peri) % 360) * RAD; let E = m; for (let k = 0; k < 8; k++) E -= (E - e * Math.sin(E) - m) / (1 - e * Math.cos(E));
  const x = a * (Math.cos(E) - e), y = a * Math.sqrt(1 - e * e) * Math.sin(E), w = peri - node;
  return [(cos(w) * cos(node) - sin(w) * sin(node) * cos(i)) * x + (-sin(w) * cos(node) - cos(w) * sin(node) * cos(i)) * y, (cos(w) * sin(node) + sin(w) * cos(node) * cos(i)) * x + (-sin(w) * sin(node) + cos(w) * cos(node) * cos(i)) * y, sin(w) * sin(i) * x + cos(w) * sin(i) * y];
}
export function planetSpots(ms: number): Array<Spot & { name: string; mag: number; colour: [number, number, number] }> {
  const n = days(ms), t = n / 36525, home = placeOn(EARTH, t);
  return PLANETS.map((p) => {
    const at = placeOn(p.orbit, t), [x, y, z] = at.map((v, k) => v - home[k]!) as [number, number, number], d = Math.hypot(x, y, z);
    return { name: p.name, ...spotOf(Math.atan2(y, x) / RAD, Math.asin(z / d) / RAD, n), mag: p.mag(Math.hypot(...at), d), colour: p.colour };
  });
}

/** How far the stars have turned over a place, degrees: the right ascension that stands in the south. */
export const starTurn = (ms: number, lon: number) => (((280.46061837 + 360.98564736629 * days(ms) + lon) % 360) + 360) % 360;
/** Where a spot among the stars is seen from a place. */
export function wayTo(s: Spot, ms: number, lat: number, lon: number): Way {
  const h = starTurn(ms, lon) - s.ra;
  return { east: -cos(s.dec) * sin(h), up: sin(lat) * sin(s.dec) + cos(lat) * cos(s.dec) * cos(h), north: cos(lat) * sin(s.dec) - sin(lat) * cos(s.dec) * cos(h) };
}
export const elevation = (w: Way) => Math.asin(Math.min(Math.max(w.up, -1), 1)) / RAD;
export const azimuth = (w: Way) => ((Math.atan2(w.east, w.north) / RAD) + 360) % 360;
const raised = (w: Way, by: number): Way => { const e = elevation(w) + by, k = cos(e) / (Math.hypot(w.east, w.north) || 1); return { east: w.east * k, north: w.north * k, up: sin(e) }; };
/** The air bends light upwards: a sun that touches the horizon has already set. Degrees. */
const bent = (e: number) => (e < -1.5 ? 0 : 1.02 / 60 / Math.tan((e + 10.3 / (e + 5.11)) * RAD));
export function sunWay(ms: number, lat: number, lon: number): Way { const w = wayTo(sunSpot(ms), ms, lat, lon); return raised(w, bent(elevation(w))); }
export function moonWay(ms: number, lat: number, lon: number): Way { const m = moonSpot(ms), w = wayTo(m, ms, lat, lon), e = elevation(w) - m.near * cos(elevation(w)); return raised(w, e + bent(e) - elevation(w)); }
/** The share of the moon's face that is lit, 0 to 1. */
export function moonLit(ms: number): number { const s = sunSpot(ms), m = moonSpot(ms); return (1 - (sin(s.dec) * sin(m.dec) + cos(s.dec) * cos(m.dec) * cos(s.ra - m.ra))) / 2; }

/* ---------- clocks ---------- */

/** How far the clocks of a time zone are ahead of universal time at a moment, minutes. Where the zone is not known, by the sun. */
export function ahead(ms: number, zone: string | undefined, lon: number): number {
  if (zone) try {
    const p = Object.fromEntries(new Intl.DateTimeFormat('en-US', { timeZone: zone, hourCycle: 'h23', year: 'numeric', month: 'numeric', day: 'numeric', hour: 'numeric', minute: 'numeric' }).formatToParts(new Date(ms)).map((q) => [q.type, Number(q.value)]));
    return Math.round((Date.UTC(p.year!, p.month! - 1, p.day!, p.hour!, p.minute!) - ms) / 60000);
  } catch { /* a zone this browser does not know */ }
  return Math.round(lon / 15) * 60;
}
/** The moment at which the clocks there show "2026-10-17T10:00". */
export function momentOf(local: string, zone: string | undefined, lon: number): number {
  const as = Date.parse(`${local.slice(0, 16)}:00Z`), first = as - ahead(as, zone, lon) * 60000;
  return as - ahead(first, zone, lon) * 60000;
}
/** The day and the hour the clocks there show, "2026-10-17T10:00". */
export const localThere = (ms: number, zone: string | undefined, lon: number) => new Date(ms + ahead(ms, zone, lon) * 60000).toISOString().slice(0, 16);
/** Minutes since midnight on the clocks there. */
export const clockThere = (ms: number, zone: string | undefined, lon: number) => { const m = Math.floor(ms / 60000) + ahead(ms, zone, lon); return ((m % 1440) + 1440) % 1440; };
