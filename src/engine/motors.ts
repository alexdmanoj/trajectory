import data from '../data/motors.json';
import { impulseClass } from './io/eng';
import type { MotorMount } from './model';

export interface Motor {
  id: string; maker: string; name: string; cls: string; dia: number; len: number; // mm
  type: string; avgN: number; maxN: number; impNs: number; burn: number;
  totG: number; propG: number; delays: string; prop: string; cert: string; oop: boolean;
  curve: Array<[number, number]>; // [s, N]
}

export const MOTORS = (data as unknown as { motors: Motor[] }).motors;
// Some catalog entries lack weights. Estimate (≈2.5 N·s per gram of propellant, casing ≈ propellant) so they still simulate.
for (const m of MOTORS) {
  if (m.cls === 'A' && m.impNs > 0) m.cls = impulseClass(m.impNs); // ThrustCurve files 1/8A, 1/4A and 1/2A motors under plain A
  // Some entries have no peak thrust, average or burn time: take them from the thrust curve itself so every field the screens show exists
  // A few entries carry a curve whose area is well off the listed total impulse (a different test firing): rescale it to the listed value
  let area = 0;
  for (let i = 1; i < m.curve.length; i++) area += ((m.curve[i]![1] + m.curve[i - 1]![1]) / 2) * (m.curve[i]![0] - m.curve[i - 1]![0]);
  if (area > 0 && m.impNs > 0 && Math.abs(area - m.impNs) / m.impNs > 0.05) { const k = m.impNs / area; m.curve = m.curve.map(([t, f]) => [t, f * k] as [number, number]); }
  const peak = m.curve.length ? Math.max(...m.curve.map((p) => p[1])) : 0;
  const end = m.curve.length ? m.curve[m.curve.length - 1]![0] : 0;
  if (peak > 0) m.maxN = peak; // the peak shown always matches the curve that is drawn and flown
  if (!Number.isFinite(m.burn) || !m.burn) m.burn = end;
  if (!Number.isFinite(m.avgN) || !m.avgN) m.avgN = m.burn > 0 ? m.impNs / m.burn : m.maxN;
  if (typeof m.delays !== 'string') m.delays = '';
  if (!Number.isFinite(m.propG) || !m.propG) m.propG = Math.max(m.impNs / 2.5, 0.5);
  if (!Number.isFinite(m.totG) || !m.totG) m.totG = m.propG * 2.2;
}
export const MOTOR_SOURCE = { fetched: (data as { fetched: string }).fetched, source: (data as { source: string }).source };

const byId = new Map(MOTORS.map((m) => [m.id, m]));

const CUSTOM_KEY = 'liftoff.motors.v1';
/** Motors the person imported from .eng files: kept in this browser and added to the catalog at start-up. */
export function addCustomMotors(list: Motor[], save = true): number {
  let added = 0;
  for (const m of list) {
    if (byId.has(m.id)) continue;
    MOTORS.push(m); byId.set(m.id, m); added++;
  }
  if (save && added) {
    try { localStorage.setItem(CUSTOM_KEY, JSON.stringify(MOTORS.filter((m) => m.maker === 'Custom'))); } catch { /* storage full or blocked: they last for this visit */ }
  }
  return added;
}
export function removeCustomMotor(id: string): void {
  const i = MOTORS.findIndex((m) => m.id === id && m.maker === 'Custom');
  if (i < 0) return;
  MOTORS.splice(i, 1); byId.delete(id);
  try { localStorage.setItem(CUSTOM_KEY, JSON.stringify(MOTORS.filter((m) => m.maker === 'Custom'))); } catch { /* ignore */ }
}
try {
  const saved = typeof localStorage !== 'undefined' ? localStorage.getItem(CUSTOM_KEY) : null;
  if (saved) addCustomMotors((JSON.parse(saved) as Motor[]).filter((m) => m && m.maker === 'Custom' && Array.isArray(m.curve) && m.curve.length > 1), false);
} catch { /* nothing saved, or unreadable: ignore */ }

/** The person's own motors, to hand to a background worker: a worker has no storage to read them from. */
export const customMotors = (): Motor[] => MOTORS.filter((m) => m.maker === 'Custom');
/** In a worker: make its own motors match the page's before it works with them. */
export function mirrorCustomMotors(list: Motor[]): void {
  for (let i = MOTORS.length - 1; i >= 0; i--) {
    if (MOTORS[i]!.maker === 'Custom') { byId.delete(MOTORS[i]!.id); MOTORS.splice(i, 1); }
  }
  addCustomMotors(list, false);
}

export const getMotor = (id: string | undefined): Motor | undefined => (id ? byId.get(id) : undefined);

/** Thrust (N) at time t by linear interpolation of the published curve. */
export function thrustAt(m: Motor, t: number): number {
  const c = m.curve;
  if (t <= 0 || t >= c[c.length - 1]![0]) return 0;
  let lo = 0, hi = c.length - 1;
  while (hi - lo > 1) { const mid = (lo + hi) >> 1; if (c[mid]![0] <= t) lo = mid; else hi = mid; }
  const [t0, f0] = c[lo]!, [t1, f1] = c[hi]!;
  return t1 === t0 ? f0 : f0 + ((f1 - f0) * (t - t0)) / (t1 - t0);
}

/** Look up a motor by maker + name, e.g. ('Estes', 'C6'). */
export const findMotor = (maker: string, name: string): Motor | undefined => MOTORS.find((m) => m.maker === maker && m.name === name);

/** First motor matching class and diameter (used by starter rockets). */
export const pickMotor = (cls: string, dia: number, makers: string[]): Motor | undefined => {
  for (const mk of makers) {
    const m = MOTORS.find((x) => x.maker === mk && x.cls === cls && x.dia === dia && !x.oop);
    if (m) return m;
  }
  return MOTORS.find((x) => x.cls === cls && x.dia === dia);
};

export const motorLabel = (m: Motor): string => `${m.maker} ${m.name}`;

/** Copy a catalog motor's size and mass onto a motor-mount component. */
export function applyMotor(mount: MotorMount, m: Motor): void {
  mount.motorId = m.id;
  mount.designation = motorLabel(m);
  mount.motorDiameter = m.dia / 1000;
  mount.motorLength = m.len / 1000;
  mount.loadedMass = m.totG / 1000;
  mount.propellantMass = m.propG / 1000;
}

/** A sensible D-class motor for a tube this wide inside (m): the Estes D12 if it fits, otherwise a common-size motor from a well-known maker, so a new stage never starts with a motor too big for its tube. */
export function defaultMotorFor(innerDiameter: number): Motor {
  const mm = innerDiameter * 1000 + 1e-6;
  const d12 = findMotor('Estes', 'D12');
  if (d12 && d12.dia <= mm) return d12;
  const fits = MOTORS.filter((m) => !m.oop && m.dia <= mm && m.totG > 0 && m.curve.length > 3);
  if (!fits.length) return d12 ?? MOTORS[0]!;
  const common = fits.filter((m) => [13, 18, 24, 29, 38, 54, 75, 98].includes(m.dia));
  const pool = common.length ? common : fits;
  const widest = Math.max(...pool.map((m) => m.dia));
  const atWidth = pool.filter((m) => m.dia === widest);
  const makers = ['Estes', 'AeroTech', 'Cesaroni'];
  const known = atWidth.filter((m) => makers.includes(m.maker));
  return (known.length ? known : atWidth).sort((x, y) => Math.abs(x.impNs - 15) - Math.abs(y.impNs - 15))[0]!;
}
