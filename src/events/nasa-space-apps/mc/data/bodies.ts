/**
 * Worlds and launch sites for Mission Control. Numbers are the published NASA fact-sheet values (rounded).
 * Earth's air is the 1976 U.S. Standard Atmosphere (density by height); Mars uses an exponential atmosphere; the Moon has none.
 */
export type BodyId = 'earth' | 'moon' | 'mars';

export interface Body {
  id: BodyId;
  name: string;
  /** Mean radius, m. */
  radius: number;
  /** Gravitational parameter GM, m³/s². */
  mu: number;
  /** Time for one turn about its axis (sidereal), s. */
  day: number;
  /** Height above which the air no longer matters for steering, m (0 = no air). */
  airTop: number;
  /** Height where the nose fairing is dropped, m. */
  fairingAlt: number;
  /** Colours for the picture. */
  color: string; sky: string;
  fact: string;
}

export const BODIES: Record<BodyId, Body> = {
  earth: { id: 'earth', name: 'Earth', radius: 6_371_000, mu: 3.986004418e14, day: 86_164.1, airTop: 120_000, fairingAlt: 110_000, color: '#2f6bd1', sky: '#0b1d4a',
    fact: 'Surface gravity 9.81 m/s². You must reach about 7.8 km/s sideways to stay in orbit, and the air costs you roughly 1.5 km/s more on the way up.' },
  moon: { id: 'moon', name: 'the Moon', radius: 1_737_400, mu: 4.9048695e12, day: 2_360_592, airTop: 0, fairingAlt: 5_000, color: '#a8a8ab', sky: '#020208',
    fact: 'Surface gravity 1.62 m/s², no air at all. Orbit speed near the ground is only 1.7 km/s, so a small engine is enough. There is no wind and no drag: the Apollo lunar module lifted off in a vacuum.' },
  mars: { id: 'mars', name: 'Mars', radius: 3_389_500, mu: 4.282837e13, day: 88_642.7, airTop: 60_000, fairingAlt: 50_000, color: '#c4623a', sky: '#3a1f1a',
    fact: 'Surface gravity 3.72 m/s². The air is about 1% as dense as Earth’s, so drag is tiny. Orbit speed near the ground is 3.5 km/s.' },
};

/** US Standard Atmosphere 1976, density in kg/m³ by height in km (rounded). */
const EARTH_AIR: Array<[number, number]> = [
  [0, 1.225], [2, 1.007], [5, 0.7364], [8, 0.5258], [10, 0.4135], [12, 0.3119], [15, 0.1948], [18, 0.1216], [20, 0.08891], [25, 0.04008], [30, 0.01841],
  [35, 0.008463], [40, 0.003996], [45, 0.001966], [50, 0.001027], [60, 3.097e-4], [70, 8.283e-5], [80, 1.846e-5], [90, 3.416e-6], [100, 5.604e-7],
  [120, 2.222e-8], [150, 2.076e-9], [200, 2.541e-10],
];

/** Air density at a height above the ground, kg/m³. */
export function airDensity(b: Body, h: number): number {
  if (h < 0) h = 0;
  if (b.id === 'moon') return 0;
  if (b.id === 'mars') return 0.020 * Math.exp(-h / 11_100);
  const km = h / 1000;
  if (km >= 200) return 0;
  let i = 0;
  while (i < EARTH_AIR.length - 2 && km > EARTH_AIR[i + 1]![0]) i++;
  const [h0, r0] = EARTH_AIR[i]!, [h1, r1] = EARTH_AIR[i + 1]!;
  const f = Math.min(Math.max((km - h0) / (h1 - h0), 0), 1);
  return Math.exp(Math.log(r0) + (Math.log(r1) - Math.log(r0)) * f);
}
export const surfaceDensity = (b: Body) => airDensity(b, 0);
/** Speed of sound, m/s (a rough constant-ish value is enough for the drag curve). */
export const soundSpeed = (b: Body, h: number) => (b.id === 'mars' ? 240 : b.id === 'earth' ? (h < 11_000 ? 340 - h * 0.0042 : h < 25_000 ? 295 : h < 50_000 ? 295 + (h - 25_000) * 0.0008 : 300) : 300);

export interface Site {
  id: string; name: string; body: BodyId;
  /** Latitude, degrees. */
  lat: number;
  /** Safe launch directions (compass degrees, clockwise from north): the range keeps rockets over water. */
  az: [number, number];
  note: string;
}

export const SITES: Site[] = [
  { id: 'ksc', name: 'Kennedy Space Center / Cape Canaveral', body: 'earth', lat: 28.5, az: [35, 120], note: 'Launches go out over the Atlantic. The Eastern Range allows roughly 35° to 120°, so the lowest orbit tilt (inclination) is 28.5°, the latitude.' },
  { id: 'vsfb', name: 'Vandenberg Space Force Base', body: 'earth', lat: 34.7, az: [147, 201], note: 'Launches go south over the Pacific: the way to polar and sun-synchronous orbits. Heading south costs a little speed, because the Earth turns east.' },
  { id: 'wallops', name: 'NASA Wallops Flight Facility', body: 'earth', lat: 37.9, az: [38, 125], note: 'NASA’s Virginia range for sounding rockets and small launchers. Launches go out over the Atlantic.' },
  { id: 'kourou', name: 'Guiana Space Centre, Kourou', body: 'earth', lat: 5.2, az: [-10, 94], note: 'Almost on the equator: the Earth’s spin gives you 463 m/s for free, which is why Europe launches here.' },
  { id: 'tranq', name: 'Mare Tranquillitatis (Apollo 11 site)', body: 'moon', lat: 0.7, az: [0, 360], note: 'Apollo 11’s landing site, 0.67° N. The Moon turns so slowly that its spin gives you almost nothing (4.6 m/s).' },
  { id: 'jezero', name: 'Jezero Crater (Perseverance site)', body: 'mars', lat: 18.4, az: [0, 360], note: 'Where Perseverance is caching samples for return to Earth. Mars turns about as fast as Earth, so a launch east gains ~220 m/s.' },
];
export const getSite = (id: string): Site => SITES.find((s) => s.id === id) ?? SITES[0]!;

const D2R = Math.PI / 180;
/** Orbit tilt (inclination, degrees) that a launch on this heading from this latitude reaches. */
export const inclinationFor = (lat: number, az: number) => Math.acos(Math.min(Math.max(Math.cos(lat * D2R) * Math.sin(az * D2R), -1), 1)) / D2R;
/** Heading that gives a wanted inclination from a latitude (the easterly one for orbits tilted less than 90°, the southerly one for tilted more), or null if that orbit is out of reach. */
export function azimuthFor(lat: number, inc: number): number | null {
  const s = Math.cos(inc * D2R) / Math.cos(lat * D2R);
  if (Math.abs(s) > 1) return null;
  const a = Math.asin(s) / D2R;
  return inc <= 90 ? (a + 360) % 360 : (180 - a + 360) % 360;
}
/** Speed the ground already moves along the launch heading, m/s. */
export const spinBoost = (b: Body, lat: number, az: number) => ((2 * Math.PI) / b.day) * b.radius * Math.cos(lat * D2R) * Math.sin(az * D2R);
/** Is a heading inside the site's safe window? */
export const azAllowed = (s: Site, az: number) => { const n = ((az % 360) + 360) % 360; const [lo, hi] = s.az; if (hi - lo >= 360) return true; const l = (lo + 360) % 360, h = (hi + 360) % 360; return l <= h ? n >= l && n <= h : n >= l || n <= h; };
