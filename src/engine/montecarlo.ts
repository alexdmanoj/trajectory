import { simulateFlight, DEFAULT_FLIGHT, type FlightOptions } from './flight';
import { isLander, type LandingOutcome } from './lander';
import { getMotor, type Motor } from './motors';
import { isGlider } from './glider';
import { motorMounts, type MotorMount, type Parachute, type Rocket } from './model';

/**
 * Dispersion analysis: fly the rocket many times with randomised wind, launch angle and motor, and see where it lands.
 *
 * Each flight is run with the wind along one axis, and the result is placed on the ground using the wind direction picked for that flight. Sideways error comes from two
 * sources: the wind direction changing from flight to flight, and a launch tilt that is not exactly along the wind, which
 * the simulator flies in all three dimensions. Gusts and wind changes with time are not modelled. See docs/PHYSICS.md.
 */
export interface MCSettings {
  runs: number;
  windMean: number; // m/s at 10 m
  windSd: number; // m/s
  windFromDeg: number; // compass bearing the wind blows FROM (0 = north, 90 = east)
  windDirSd: number; // degrees
  tiltMean: number; // degrees from vertical, into the wind
  tiltSd: number; // degrees
  tiltDir: number; // degrees clockwise from straight into the wind: the way the rod leans
  tiltAzSd: number; // degrees: spread of the tilt direction around that
  thrustSd: number; // fraction, e.g. 0.04 = 4%
  delaySd: number; // seconds
  chuteCdSd: number; // fraction
  seed: number;
}

export const DEFAULT_MC: MCSettings = {
  runs: 300, windMean: 4, windSd: 1.5, windFromDeg: 270, windDirSd: 15, tiltMean: 3, tiltSd: 1.5, tiltDir: 0, tiltAzSd: 30, thrustSd: 0.04, delaySd: 0.3, chuteCdSd: 0.05, seed: 12345,
};

export interface MCRun {
  east: number; north: number; // metres from the pad
  downwind: number; cross: number; // metres, in the wind frame
  apogee: number; landingSpeed: number; flightTime: number;
  windSpeed: number; windToDeg: number; tilt: number;
  deployed: boolean;
  /** Gliders only: whether it came down in a glide, and not in a dive. */
  glided?: boolean;
  /** Only for a rocket with a propeller landing kit: how the landing ended. */
  landing?: LandingOutcome;
}

/** Small seeded generator so a result can be reproduced. */
export function makeRng(seed: number) {
  let a = seed >>> 0;
  const next = () => { a = (a + 0x6d2b79f5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
  let spare: number | null = null;
  const normal = () => {
    if (spare !== null) { const s = spare; spare = null; return s; }
    let u = 0, v = 0;
    while (u === 0) u = next();
    v = next();
    const r = Math.sqrt(-2 * Math.log(u));
    spare = r * Math.sin(2 * Math.PI * v);
    return r * Math.cos(2 * Math.PI * v);
  };
  return { next, normal };
}

const rad = (d: number) => (d * Math.PI) / 180;

function scaledMotor(m: Motor, k: number): Motor {
  return { ...m, curve: m.curve.map(([t, f]) => [t, f * k] as [number, number]) };
}

/** Run one randomised flight. Returns null if the rocket does not fly. */
export function oneRun(rocket: Rocket, base: FlightOptions, s: MCSettings, rng: ReturnType<typeof makeRng>): MCRun | null {
  const wind = Math.max(0, s.windMean + s.windSd * rng.normal());
  const windToDeg = s.windFromDeg + 180 + s.windDirSd * rng.normal();
  const tilt = Math.min(Math.max(0, s.tiltMean + s.tiltSd * rng.normal()), 89);
  const lean = (s.tiltDir ?? 0) + s.tiltAzSd * rng.normal();

  const r = structuredClone(rocket);
  const kids = r.stages.flatMap((st) => st.components.flatMap((p) => p.children));
  const mount: MotorMount | undefined = kids.find((c): c is MotorMount => c.type === 'motor') ?? motorMounts(r)[0]?.mount, wing = isGlider(r);
  const chute = kids.find((c): c is Parachute => c.type === 'parachute');
  if (!mount) return null;
  const catalog = getMotor(mount.motorId);
  if (!catalog) return null;
  if (chute) chute.cd = Math.max(0.3, chute.cd * (1 + s.chuteCdSd * rng.normal()));
  if (mount.delay !== undefined) mount.delay = Math.max(0, mount.delay + s.delaySd * rng.normal());
  else {
    const first = catalog.delays.split(/[,\s]+/).map(Number.parseFloat).find((x) => Number.isFinite(x) && x > 0) ?? 5;
    mount.delay = Math.max(0, (Number.isFinite(first) ? first : 5) + s.delaySd * rng.normal());
  }
  const k = Math.max(0.7, 1 + s.thrustSd * rng.normal());
  const landingSeed = kids.some(isLander) ? 1 + Math.floor(rng.next() * 1e6) : undefined; // each landing has its own gusts and position error
  const res = simulateFlight(r, { ...base, windProfile: undefined, windSpeed: wind, launchAngle: tilt, launchDirection: lean, motor: scaledMotor(catalog, k), landingSeed }); // each flight draws its own wind, so a forecast profile is not used here
  if (!res.ok || res.flightTime <= 0) return null;

  const downwind = res.range[res.range.length - 1] ?? 0; // metres along the wind (negative if it landed upwind)
  const cross = res.lateral[res.lateral.length - 1] ?? 0; // positive = to the right of the downwind direction
  const b = rad(windToDeg), bl = b + Math.PI / 2;
  return {
    east: downwind * Math.sin(b) + cross * Math.sin(bl),
    north: downwind * Math.cos(b) + cross * Math.cos(bl),
    downwind, cross, apogee: res.apogee, landingSpeed: res.landingSpeed, flightTime: res.flightTime, windSpeed: wind, windToDeg, tilt, deployed: res.deployed, ...(res.glide || wing ? { glided: res.glide?.outcome === 'landed' } : {}), ...(res.landing ? { landing: res.landing.outcome } : {}),
  };
}

export interface MCResult { runs: MCRun[]; failed: number; settings: MCSettings }

export function runMonteCarlo(rocket: Rocket, base: FlightOptions, s: MCSettings, onProgress?: (done: number, total: number) => void): MCResult {
  const rng = makeRng(s.seed);
  const runs: MCRun[] = [];
  let failed = 0;
  for (let i = 0; i < s.runs; i++) {
    const r = oneRun(rocket, { ...DEFAULT_FLIGHT, ...base }, s, rng);
    if (r) runs.push(r); else failed++;
    if (onProgress && (i % 10 === 9 || i === s.runs - 1)) onProgress(i + 1, s.runs);
  }
  return { runs, failed, settings: s };
}

// ---------- statistics ----------
export interface Ellipse { cx: number; cy: number; a: number; b: number; angle: number /* radians, direction of the long axis in east-north */; p: number }

/** chi-square (2 degrees of freedom) quantile: the squared radius that holds a fraction p of a 2-D Gaussian. */
export const chi2q = (p: number) => -2 * Math.log(1 - p);

/** Confidence ellipse for 2-D points (east, north) assuming a Gaussian spread. */
export function confidenceEllipse(pts: Array<{ east: number; north: number }>, p: number): Ellipse {
  const n = pts.length;
  if (n < 3) return { cx: 0, cy: 0, a: 0, b: 0, angle: 0, p };
  const cx = pts.reduce((s, q) => s + q.east, 0) / n, cy = pts.reduce((s, q) => s + q.north, 0) / n;
  let sxx = 0, syy = 0, sxy = 0;
  for (const q of pts) { const dx = q.east - cx, dy = q.north - cy; sxx += dx * dx; syy += dy * dy; sxy += dx * dy; }
  sxx /= n - 1; syy /= n - 1; sxy /= n - 1;
  const tr = sxx + syy, det = sxx * syy - sxy * sxy;
  const disc = Math.sqrt(Math.max(tr * tr / 4 - det, 0));
  const l1 = tr / 2 + disc, l2 = Math.max(tr / 2 - disc, 0);
  const angle = 0.5 * Math.atan2(2 * sxy, sxx - syy);
  const k = Math.sqrt(chi2q(p));
  return { cx, cy, a: k * Math.sqrt(l1), b: k * Math.sqrt(l2), angle, p };
}

/** Points around an ellipse, in east-north metres. */
export function ellipsePoints(e: Ellipse, n = 72): Array<[number, number]> {
  const out: Array<[number, number]> = [];
  for (let i = 0; i <= n; i++) {
    const t = (i / n) * 2 * Math.PI;
    const x = e.a * Math.cos(t), y = e.b * Math.sin(t);
    out.push([e.cx + x * Math.cos(e.angle) - y * Math.sin(e.angle), e.cy + x * Math.sin(e.angle) + y * Math.cos(e.angle)]);
  }
  return out;
}

export const percentile = (xs: number[], p: number): number => {
  if (!xs.length) return NaN;
  const s = [...xs].sort((a, b) => a - b);
  const i = (s.length - 1) * p, lo = Math.floor(i), hi = Math.ceil(i);
  return s[lo]! + (s[hi]! - s[lo]!) * (i - lo);
};
const mean = (xs: number[]) => xs.reduce((a, b) => a + b, 0) / (xs.length || 1);
const sd = (xs: number[]) => { const m = mean(xs); return Math.sqrt(xs.reduce((a, b) => a + (b - m) ** 2, 0) / Math.max(xs.length - 1, 1)); };

/** NAR Model Rocket Safety Code: minimum launch-site dimension by installed total impulse (N·s → metres). */
export function narMinimumSite(totalImpulse: number): number | null {
  const table: Array<[number, number]> = [[1.25, 15], [2.5, 15], [5, 30], [10, 60], [20, 120], [40, 150], [80, 300], [160, 300], [320, 300]];
  for (const [limit, metres] of table) if (totalImpulse <= limit) return metres;
  return null; // high-power: follow the HPR code and the site rules
}

export interface MCSummary {
  n: number;
  centroid: { east: number; north: number };
  ellipses: { p50: Ellipse; p90: Ellipse; p99: Ellipse };
  distance: { p50: number; p90: number; p99: number; max: number };
  apogee: { mean: number; sd: number; min: number; max: number };
  landingSpeed: { mean: number; max: number; fractionFast: number };
  flightTime: { mean: number };
  /** Rockets that land on propellers: the share that stood upright after a soft landing. */
  landed?: number;
  /** Gliders only: the share that came down in a glide. */
  glided?: number;
  noChute: number; // flights where the parachute never opened
  /** Suggested clear radius around the pad, metres. */
  fieldRadius: number;
}

export function summarize(res: MCResult, totalImpulse: number): MCSummary {
  const r = res.runs;
  const dist = r.map((q) => Math.hypot(q.east, q.north));
  const p99 = percentile(dist, 0.99);
  const e99 = confidenceEllipse(r, 0.99);
  const reach = Math.max(Math.hypot(e99.cx, e99.cy) + Math.max(e99.a, e99.b), p99);
  const nar = narMinimumSite(totalImpulse);
  const landers = r.filter((q) => q.landing);
  // a landing that works brings it back to the pad, but the field has to be big enough for the one that does not: half the greatest height, at least
  const failed = landers.length ? Math.ceil((0.5 * Math.max(...r.map((q) => q.apogee))) / 25) * 25 : 0;
  const radius = Math.max(Math.ceil((reach * 1.15) / 25) * 25, nar ? nar / 2 : 0, failed);
  return {
    n: r.length,
    centroid: { east: mean(r.map((q) => q.east)), north: mean(r.map((q) => q.north)) },
    ellipses: { p50: confidenceEllipse(r, 0.5), p90: confidenceEllipse(r, 0.9), p99: e99 },
    distance: { p50: percentile(dist, 0.5), p90: percentile(dist, 0.9), p99, max: Math.max(...dist, 0) },
    apogee: { mean: mean(r.map((q) => q.apogee)), sd: sd(r.map((q) => q.apogee)), min: Math.min(...r.map((q) => q.apogee)), max: Math.max(...r.map((q) => q.apogee)) },
    landingSpeed: { mean: mean(r.map((q) => q.landingSpeed)), max: Math.max(...r.map((q) => q.landingSpeed), 0), fractionFast: r.filter((q) => q.landingSpeed > 6.5).length / (r.length || 1) },
    flightTime: { mean: mean(r.map((q) => q.flightTime)) },
    ...(landers.length ? { landed: landers.filter((q) => q.landing === 'landed').length / landers.length } : {}),
    ...(r.some((q) => q.glided !== undefined) ? { glided: r.filter((q) => q.glided).length / r.length } : {}),
    noChute: r.filter((q) => !q.deployed).length,
    fieldRadius: radius,
  };
}
