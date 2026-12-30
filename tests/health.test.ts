import { describe, expect, it } from 'vitest';
import { diagnose } from '../src/engine/doctor';
import { DEFAULT_FLIGHT, simulateFlight } from '../src/engine/flight';
import { changes, checkOf, fixAll, healthChecks, numbersOf, readiness, sortChecks } from '../src/engine/health';
import type { Rocket } from '../src/engine/model';
import { blankRocket, buildStarter, STARTERS } from '../src/engine/starters';
import { DEFAULT_THRESHOLDS as TH } from '../src/engine/thresholds';

const sim = (r: Rocket) => simulateFlight(r, { ...DEFAULT_FLIGHT });
const checks = (r: Rocket) => healthChecks(r, sim(r), TH, 'metric');

/** A starter with its fins cut down and a small parachute: unstable and landing hard. */
function broken(): Rocket {
  const r = buildStarter(STARTERS[1]!);
  for (const c of r.stages[0]!.components.flatMap((p) => p.children)) {
    if (c.type === 'fins') { c.span *= 0.4; c.rootChord *= 0.6; }
    if (c.type === 'parachute') c.diameter *= 0.35;
  }
  return r;
}

describe('health report', () => {
  it('lists every check with a value on a healthy starter, none of them failing', () => {
    const list = checks(buildStarter(STARTERS[1]!));
    expect(list.map((c) => c.id)).toEqual(['motor', 'lift', 'stability', 'rail', 'twr', 'flutter', 'recovery', 'timing', 'field']);
    expect(list.filter((c) => c.status === 'fail' || c.status === 'warn')).toEqual([]);
    expect(list.every((c) => c.value !== '—')).toBe(true);
    expect(list.find((c) => c.id === 'stability')!.meter!.good).toEqual([TH.minMargin, TH.maxMargin]);
  });
  it('puts each finding under its check and sorts problems to the top', () => {
    const r = broken();
    const issues = diagnose(r, sim(r));
    const list = healthChecks(r, sim(r), TH, 'metric', issues);
    expect(list.flatMap((c) => c.issues).length).toBe(issues.filter((i) => i.severity !== 'ok').length);
    expect(list.find((c) => c.id === 'stability')!.status).not.toBe('pass');
    expect(list.find((c) => c.id === 'recovery')!.status).toBe('fail');
    expect(['fail', 'warn']).toContain(sortChecks(list)[0]!.status);
    expect(list.find((c) => c.id === 'recovery')!.partId).toBeTruthy();
  });
  it('shows what cannot be checked as waiting when there is no motor', () => {
    const list = checks(blankRocket());
    expect(list.find((c) => c.id === 'motor')!.status).toBe('fail');
    expect(list.find((c) => c.id === 'rail')!.status).toBe('wait');
    expect(list.find((c) => c.id === 'twr')!.value).toBe('—');
  });
  it('never drops a finding it does not know', () => {
    expect(checkOf('something-new')).toBe('other');
  });
});

describe('fix preview and fix all', () => {
  it('says what one fix changes', () => {
    const r = broken();
    const fix = diagnose(r, sim(r)).find((i) => i.id === 'unstable')!.fixes![0]!;
    const after = structuredClone(r);
    fix.apply!(after);
    const diff = changes(numbersOf(r, sim(r)), numbersOf(after, sim(after)), 'metric');
    expect(diff.map((d) => d.label)).toContain('Stability');
    expect(changes(numbersOf(r, sim(r)), numbersOf(r, sim(r)), 'metric')).toEqual([]);
  });
  it('fixes everything it can, leaves the original alone, and ends better than it began', () => {
    const r = broken();
    const original = JSON.stringify(r);
    const run = fixAll(r, sim, TH, 'metric');
    expect(JSON.stringify(r)).toBe(original);
    expect(run.applied.length).toBeGreaterThanOrEqual(2);
    expect(run.remaining.filter((i) => i.severity === 'error')).toEqual([]);
    expect(readiness(diagnose(run.rocket, sim(run.rocket)), sim(run.rocket), null).level).not.toBe('stop');
  });
  it('changes nothing when there is nothing to fix', () => {
    const r = buildStarter(STARTERS[1]!);
    const run = fixAll(r, sim, TH, 'metric');
    expect(run.applied).toEqual([]);
    expect(run.rocket).toBe(r);
  });
  it('can take a rocket with no fins and no parachute to one that only needs a motor', () => {
    const run = fixAll(blankRocket(), sim, TH, 'metric');
    const ids = diagnose(run.rocket, sim(run.rocket)).map((i) => i.id);
    expect(ids).not.toContain('no-fins');
    expect(ids).not.toContain('no-chute');
    expect(ids).toContain('no-motor');
  });
});
