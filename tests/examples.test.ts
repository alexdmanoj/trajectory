import { describe, expect, it } from 'vitest';
import { analyze } from '../src/engine/analysis';
import { diagnose } from '../src/engine/doctor';
import { EXAMPLES } from '../src/engine/examples';
import { DEFAULT_FLIGHT, simulateFlight } from '../src/engine/flight';
import { validateRocket } from '../src/engine/designfile';
import { DEFAULT_THRESHOLDS } from '../src/engine/thresholds';

describe('the staging examples', () => {
  for (const ex of EXAMPLES) {
    if (ex.id === 'lander' || ex.id === 'glider') continue; // the glider needs a test file of its own; the lander has no stages and lands on propellers: see lander.test.ts
    it(`${ex.title}: flies, stays stable after every let-go, and raises no error`, () => {
      const r = ex.build();
      for (const wind of [0, 5]) {
        const f = simulateFlight(r, { ...DEFAULT_FLIGHT, windSpeed: wind, track: true });
        expect(f.ok, f.reason).toBe(true);
        expect(f.apogee).toBeGreaterThan(300);
        expect(f.deployed).toBe(true);
        const whole = ex.id === 'radio'; // one stage, and nothing falls off it
        if (ex.id !== 'cansat' && !whole) expect(f.staging!.configs.length).toBeGreaterThan(1);
        for (const c of f.staging!.configs) expect(c.margin, c.label).toBeGreaterThan(1);
        if (whole) expect(f.staging!.drops).toEqual([]); else expect(f.staging!.drops.length).toBeGreaterThan(0);
        for (const d of f.staging!.drops) { expect(d.hasChute).toBe(true); if (d.canId) { expect(d.descentSpeed).toBeGreaterThan(8); expect(d.descentSpeed).toBeLessThan(11); } else expect(d.landingSpeed).toBeLessThan(8); }
        expect(f.descentSpeed).toBeLessThan(8);
        const errors = diagnose(r, f, DEFAULT_THRESHOLDS, 'metric').filter((i) => i.severity === 'error');
        expect(errors.map((e) => e.title)).toEqual([]);
        if (wind === 0) expect(diagnose(r, f, DEFAULT_THRESHOLDS, 'metric').filter((i) => i.severity === 'warn').map((e) => e.title)).toEqual(whole ? ['Experimental: steering is a simulation only'] : []); // the examples are meant to look clean, but this one always says that
        expect(f.railExitSpeed).toBeGreaterThan(15);
      }
      expect(analyze(r).margin).toBeGreaterThan(1);
    });
    it(`${ex.title}: survives being saved and opened again`, () => {
      const r = ex.build();
      const back = validateRocket(JSON.parse(JSON.stringify(r)));
      expect(back.ok).toBe(true);
      if (back.ok) {
        const a = analyze(r), b = analyze(back.rocket);
        expect(b.mass).toBeCloseTo(a.mass, 9);
        expect(simulateFlight(back.rocket, DEFAULT_FLIGHT).apogee).toBeCloseTo(simulateFlight(r, DEFAULT_FLIGHT).apogee, 6);
        expect(back.rocket.stages.map((s) => s.separationDelay ?? 0)).toEqual(r.stages.map((s) => s.separationDelay ?? 0));
      }
    });
  }
});
