import { describe, expect, it } from 'vitest';
import { clampPatch, clampValue } from '../src/engine/limits';
import { analyze } from '../src/engine/analysis';
import { DEFAULT_FLIGHT, simulateFlight } from '../src/engine/flight';
import { buildStarter, STARTERS } from '../src/engine/starters';

describe('part limits', () => {
  it('stop absurd values, round counts, and leave sensible values alone', () => {
    expect(clampValue('nose', 'length', 1e9)).toEqual({ value: 2, clamped: true });
    expect(clampValue('tube', 'outerDiameter', 99999)).toEqual({ value: 0.6, clamped: true });
    expect(clampValue('fins', 'count', -5)).toEqual({ value: 1, clamped: true });
    expect(clampValue('fins', 'count', 99999)).toEqual({ value: 12, clamped: true });
    expect(clampValue('fins', 'count', 3.6)).toEqual({ value: 4, clamped: true });
    expect(clampValue('tube', 'length', 0.3)).toEqual({ value: 0.3, clamped: false });
    expect(clampValue('tube', 'length', Number.NaN).clamped).toBe(true);
    expect(clampValue('anything', 'unknownKey', 123456)).toEqual({ value: 123456, clamped: false });
    expect(clampPatch('fins', { span: 50, name: 'x', points: [[9, -1]] })).toEqual({ span: 1, name: 'x', points: [[1.5, 0.0005]] });
  });
  it('a design built from the largest allowed values still analyses and flies without non-finite numbers', () => {
    const r = buildStarter(STARTERS[1]!);
    const tube = r.stages[0]!.components.find((c) => c.type === 'tube') as any;
    const patch = clampPatch('tube', { length: 1e9, outerDiameter: 1e9, thickness: 1e9 });
    Object.assign(tube, patch);
    const a = analyze(r);
    expect([a.mass, a.cg, a.cp, a.margin].every(Number.isFinite)).toBe(true);
    const res = simulateFlight(r, DEFAULT_FLIGHT);
    expect(res.ok ? [res.apogee, res.maxVelocity].every(Number.isFinite) : !!res.reason).toBe(true);
  });
});
