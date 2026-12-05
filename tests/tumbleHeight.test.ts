import { describe, expect, it } from 'vitest';
import { analyze, willTumble } from '../src/engine/analysis';
import { diagnose } from '../src/engine/doctor';
import { DEFAULT_FLIGHT, simulateFlight } from '../src/engine/flight';
import { healthChecks, numbersOf } from '../src/engine/health';
import { defaultRocket, type FinSet, type Rocket } from '../src/engine/model';
import { DEFAULT_THRESHOLDS } from '../src/engine/thresholds';

const th = DEFAULT_THRESHOLDS;
const fly = (r: Rocket) => simulateFlight(r, { ...DEFAULT_FLIGHT, apogeeOnly: true });
const smallFins = (): Rocket => {
  const r = defaultRocket();
  const fins = r.stages[0]!.components.flatMap((c) => c.children).find((c): c is FinSet => c.type === 'fins')!;
  fins.rootChord *= 0.2; fins.tipChord *= 0.2; fins.span *= 0.2; fins.sweep *= 0.2;
  return r;
};

describe('an unstable rocket has no height', () => {
  it('is decided by the same line the “will tumble” label uses', () => {
    expect(willTumble(th.minMargin / 2 - 0.01, th)).toBe(true);
    expect(willTumble(th.minMargin / 2, th)).toBe(false);
  });

  it('leaves height and landing distance out of the checks and fix comparisons', () => {
    const r = smallFins(), f = fly(r);
    expect(willTumble(analyze(r).margin, th)).toBe(true);
    expect(f.ok).toBe(true); // the simulator still returns numbers; they must not be shown
    expect(numbersOf(r, f, th).apogee).toBeNull();
    const field = healthChecks(r, f, th, 'metric').find((c) => c.id === 'field')!;
    expect(field.value).toBe('—');
    expect(field.why).toMatch(/tumble/);
    expect(diagnose(r, f, th, 'metric').some((i) => i.id === 'drift')).toBe(false);
  });

  it('keeps them for a stable rocket', () => {
    const r = defaultRocket(), f = fly(r);
    expect(numbersOf(r, f, th).apogee).toBeGreaterThan(0);
    expect(healthChecks(r, f, th, 'metric').find((c) => c.id === 'field')!.why).toBeUndefined();
  });
});
