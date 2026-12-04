import { describe, expect, it, afterEach } from 'vitest';
import { analyze } from '../src/engine/analysis';
import { DEFAULT_FLIGHT, simulateFlight } from '../src/engine/flight';
import { buildStarter, STARTERS } from '../src/engine/starters';
import { clampValue, rangeFor, setNoLimits } from '../src/engine/limits';

afterEach(() => setNoLimits(false));

describe('no size limits (experimental)', () => {
  it('normally stops a body at 6 m, and with the switch on lets it be far longer', () => {
    expect(clampValue('tube', 'length', 50).value).toBe(6);
    setNoLimits(true);
    expect(clampValue('tube', 'length', 50).value).toBe(50);
    expect(clampValue('tube', 'length', 1e9).value).toBe(1e6);
    expect(clampValue('tube', 'length', -3).value).toBeGreaterThan(0); // a size still has to exist
    expect(rangeFor('fins', 'count')?.integer).toBe(true);
  });

  it('huge and tiny designs still analyse and fly without crashing or non-numbers', () => {
    setNoLimits(true);
    for (const scale of [0.01, 30, 2000]) {
      const r = buildStarter(STARTERS[1]!);
      for (const s of r.stages) for (const c of s.components) {
        const o = c as unknown as Record<string, number>;
        for (const k of ['length', 'outerDiameter', 'baseDiameter', 'rootChord', 'tipChord', 'span', 'sweep', 'thickness']) if (typeof o[k] === 'number') o[k] = o[k]! * scale;
      }
      const t0 = Date.now();
      const an = analyze(r);
      const f = simulateFlight(r, DEFAULT_FLIGHT);
      expect(Number.isNaN(an.margin)).toBe(false);
      if (f.ok) { expect(Number.isFinite(f.apogee)).toBe(true); }
      expect(Date.now() - t0).toBeLessThan(15000);
    }
  });
});
