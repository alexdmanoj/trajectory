import { describe, expect, it } from 'vitest';
import { analyze } from '../src/engine/analysis';
import { diagnose, type Fix } from '../src/engine/doctor';
import { DEFAULT_FLIGHT, simulateFlight } from '../src/engine/flight';
import { numbersOf, sideEffects } from '../src/engine/health';
import type { FinSet, MassObject, Rocket } from '../src/engine/model';
import { buildStarter, STARTERS } from '../src/engine/starters';
import { DEFAULT_THRESHOLDS as TH } from '../src/engine/thresholds';

const sim = (r: Rocket) => simulateFlight(r, { ...DEFAULT_FLIGHT });
const finsOf = (r: Rocket) => r.stages.flatMap((s) => s.components.flatMap((p) => p.children)).filter((c): c is FinSet => c.type === 'fins');

/** A starter with its fins resized, and optionally without its nose weight. */
function starter(n: number, span = 1, chord = 1, noseEmpty = false): Rocket {
  const r = buildStarter(STARTERS[n]!);
  if (noseEmpty) r.stages[0]!.components[0]!.children = [];
  for (const f of finsOf(r)) { f.span *= span; f.rootChord *= chord; f.tipChord *= chord; f.sweep *= chord; }
  return r;
}

const offered = (r: Rocket, id: 'unstable' | 'overstable'): Fix[] => diagnose(r, sim(r)).find((i) => i.id === id)!.fixes!;
const after = (r: Rocket, fix: Fix) => { const copy = structuredClone(r); fix.apply!(copy); return copy; };
const names = (fixes: Fix[]) => fixes.map((f) => f.label).join(' | ');

describe('choices for a rocket that is not stable enough', () => {
  const r = starter(1, 0.6);

  it('offers fins as well as nose weight, with fins first when they barely cost anything', () => {
    const fixes = offered(r, 'unstable');
    expect(names(fixes)).toMatch(/Widen fins/);
    expect(names(fixes)).toMatch(/nose weight/);
    expect(fixes[0]!.label).not.toMatch(/weight/);
  });
  it('reaches a safe margin with each choice, without touching the original', () => {
    const before = JSON.stringify(r);
    for (const fix of offered(r, 'unstable')) expect(analyze(after(r, fix)).margin, fix.label).toBeGreaterThanOrEqual(1.4);
    expect(JSON.stringify(r)).toBe(before);
  });
  it('offers longer fins where that is enough to clear the minimum', () => {
    const small = starter(0, 0.7);
    const long = offered(small, 'unstable').find((f) => f.label.startsWith('Longer fin tips'))!;
    const fin = finsOf(after(small, long))[0]!;
    expect(fin.tipChord).toBeGreaterThan(finsOf(small)[0]!.tipChord);
    expect(fin.span).toBe(finsOf(small)[0]!.span);
    expect(analyze(after(small, long)).margin).toBeGreaterThanOrEqual(TH.minMargin);
  });
  it('does not lead with fins that would flutter', () => {
    const fast = starter(3, 0.75, 1, true);
    const fixes = offered(fast, 'unstable');
    const first = after(fast, fixes[0]!);
    expect(sideEffects(numbersOf(fast, sim(fast)), numbersOf(first, sim(first)), TH, 'metric').join(' ')).not.toMatch(/flutter/);
    const wide = after(fast, fixes.find((f) => f.label.startsWith('Widen fins'))!);
    expect(sideEffects(numbersOf(fast, sim(fast)), numbersOf(wide, sim(wide)), TH, 'metric').join(' ')).toMatch(/flutter/);
  });
  it('moves fins that sit too far forward back to the end first', () => {
    const forward = starter(1);
    for (const f of finsOf(forward)) f.offset = 0.06;
    const fix = offered(forward, 'unstable')[0]!;
    expect(fix.label).toMatch(/^Move the fins/);
    expect(finsOf(after(forward, fix))[0]!.offset).toBe(0);
  });
});

describe('choices for a rocket that is too stable', () => {
  it('offers taking weight out as well as smaller fins, and each brings it back in range', () => {
    const r = starter(1);
    const nose = r.stages[0]!.components[0]!.children.find((c): c is MassObject => c.type === 'mass')!;
    nose.mass += 0.04;
    const fixes = offered(r, 'overstable');
    expect(fixes[0]!.label).toMatch(/^Remove .* nose weight/);
    expect(names(fixes)).toMatch(/Narrow fins/);
    for (const fix of fixes) expect(analyze(after(r, fix)).margin, fix.label).toBeLessThanOrEqual(TH.maxMargin);
  });
});

describe('fins added by the Design Doctor', () => {
  it('gets stable mostly through fin size, with little or no nose weight', () => {
    const r = starter(1, 1, 1, true);
    for (const p of r.stages[0]!.components) p.children = p.children.filter((c) => c.type !== 'fins');
    diagnose(r, null).find((i) => i.id === 'no-fins')!.fixes![0]!.apply!(r);
    const weight = r.stages[0]!.components[0]!.children.find((c): c is MassObject => c.type === 'mass');
    expect(analyze(r).margin).toBeGreaterThanOrEqual(1.55);
    expect(weight?.mass ?? 0).toBeLessThan(0.006);
  });
});
