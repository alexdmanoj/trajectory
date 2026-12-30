/**
 * The heaviest rocket each Estes engine is made for ("maximum lift weight"), in grams, engine included, by ejection delay in seconds.
 * From Estes' product pages (estesrockets.com, read December 2026) and its printed engine chart, which agree. A longer delay means a lower limit: a heavy
 * rocket is already falling by the time a late charge opens the parachute. Other makers publish no such figure for each motor, so nothing is said about theirs.
 */
import type { Rocket } from './model';
import { MOTORS, type Motor } from './motors';
import { planStaging, type Plan } from './staging';

const ESTES: Record<string, Record<number, number>> = {
  '1/4A3': { 3: 28 }, '1/2A3': { 2: 57, 4: 28 }, '1/2A6': { 2: 57 }, A3: { 4: 57 }, A10: { 3: 85 }, A8: { 3: 85, 5: 57 },
  B4: { 2: 113, 4: 99 }, B6: { 0: 113, 2: 127, 4: 113, 6: 71 },
  C5: { 3: 226 }, C6: { 0: 113, 3: 113, 5: 113, 7: 71 }, C11: { 0: 170, 3: 170, 5: 142, 7: 113 },
  D12: { 0: 396, 3: 396, 5: 283, 7: 226 }, E9: { 4: 425, 6: 340, 8: 283 }, E12: { 4: 482, 6: 397, 8: 340 },
  E16: { 0: 509, 4: 566, 6: 453, 8: 396 }, F15: { 0: 539, 4: 595, 6: 482, 8: 425 },
};

/** The maker's limit for one motor, kg, and the name printed on it. With no delay chosen (or one that is not sold) the highest limit counts, so nothing is flagged by a guess. */
export function liftLimit(m: Motor | undefined, delay?: number): { limit: number; name: string } | null {
  const t = m?.maker === 'Estes' ? ESTES[m.name] : undefined;
  if (!m || !t) return null;
  const exact = delay === undefined ? undefined : t[delay];
  return { limit: (exact ?? Math.max(...Object.values(t))) / 1000, name: exact === undefined ? m.name : `${m.name}-${delay}` };
}

export interface Lift { limit: number; name: string; motor: Motor; /** how many motors light at launch */ count: number; mountId: string }

/** What the motors that light at launch may lift between them; null when the maker of any of them gives no limit. */
export function liftOf(r: Rocket, plan: Plan = planStaging(r)): Lift | null {
  const lit = plan.slots.filter((s) => s.tIgn <= 1e-9);
  let limit = 0, count = 0, name = '';
  for (const s of lit) {
    const one = liftLimit(s.motor, s.mount.delay);
    if (!one) return null;
    limit += one.limit * s.count; count += s.count; name ||= one.name;
  }
  return lit.length ? { limit, name: count > 1 ? `${count} motors` : name, motor: lit[0]!.motor, count, mountId: lit[0]!.mount.id } : null;
}

/** The Estes motor of the same size to use instead: the smallest that leaves a quarter to spare (nose weight or a larger parachute may still come), else the strongest that lifts it; null when none can. */
export function strongerEstes(m: Motor, mass: number): { name: string; limit: number; motor: Motor; delay: number } | null {
  const fits = MOTORS.filter((x) => x.maker === 'Estes' && !x.oop && x.dia === m.dia && x.len === m.len && ESTES[x.name]);
  const all = fits.flatMap((x) => Object.entries(ESTES[x.name]!).filter(([d]) => Number(d) > 0).map(([d, g]) => ({ name: `${x.name}-${d}`, limit: g / 1000, motor: x, delay: Number(d) })));
  const lifts = all.filter((x) => x.limit >= mass).sort((a, b) => a.limit - b.limit);
  return lifts.find((x) => x.limit >= mass * 1.25) ?? lifts[lifts.length - 1] ?? null;
}
