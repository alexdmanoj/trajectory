import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { analyze } from '../src/engine/analysis';
import { DEFAULT_FLIGHT, simulateFlight } from '../src/engine/flight';
import { applyConfig, parseOrk } from '../src/engine/io/ork';
import { motorMounts } from '../src/engine/model';
import { getMotor, type Motor } from '../src/engine/motors';
import reference from './reference/openrocket-24.12.json';
import stagedMotors from './reference/openrocket-24.12-staged-motors.json';

/**
 * Compares Trajectory with OpenRocket 24.12 on the bundled example designs that use stages, strap-on boosters, pods, clusters and
 * payload separation. Like tests/openrocket.test.ts it needs the (GPL) example files: point OPENROCKET_EXAMPLES at `datafiles/examples`
 * extracted from the OpenRocket jar. Without it these tests are skipped. Reference numbers: tests/reference/*.json, made by scripts/openrocket/*.java.
 * Each motor's thrust is scaled to the total impulse OpenRocket used, so the comparison tests staging and aerodynamics rather than motor data files.
 */
const DIR = process.env.OPENROCKET_EXAMPLES;
const have = !!DIR && existsSync(DIR);

interface Ref { file: string; sim: string; config: string; apogee: number; tApogee: number; vmax: number; rodVelocity: number; mass0: number; wind: number; rod: number; error?: string }
interface OrMotor { designation: string; impulse: number }
const results = (reference as unknown as { results: Ref[] }).results;
const motors = stagedMotors as unknown as Record<string, Record<string, OrMotor[]>>;

const curveImpulse = (m: Motor): number => {
  let imp = 0;
  for (let i = 1; i < m.curve.length; i++) imp += ((m.curve[i]![1] + m.curve[i - 1]![1]) / 2) * (m.curve[i]![0] - m.curve[i - 1]![0]);
  return imp;
};
/** "H148R" and "H148" are the same motor sold with different reload suffixes; compare without the trailing letters and the delay. */
const norm = (x: string) => x.replace(/\s+/g, '').replace(/-\d+$/, '').replace(/[A-Za-z]+$/, '');
const pct = (got: number, want: number) => ((got - want) / want) * 100;
const median = (xs: number[]) => { const s = [...xs].sort((a, b) => a - b); return s.length % 2 ? s[(s.length - 1) / 2]! : (s[s.length / 2 - 1]! + s[s.length / 2]!) / 2; };

/** The examples, and the most apogee error allowed on each (percent). The second pods design has tiny A-motor flights that are sensitive to the exact thrust curve. */
const FILES: Array<{ file: string; tol: number; why: string }> = [
  { file: 'Two stage high power rocket.ork', tol: 3, why: 'two stages, two configurations (staging on burnout / on upper ignition), dual parachutes opening by configuration' },
  { file: 'Three stage low power rocket.ork', tol: 6, why: 'three stages' },
  { file: 'Parallel booster staging.ork', tol: 5, why: 'strap-on boosters; one configuration has no booster motors' },
  { file: 'Airstart timing.ork', tol: 3, why: 'a cluster lit at five different times after launch' },
  { file: 'Pods--powered with recovery deployment.ork', tol: 5, why: 'powered pods, a stage, motors that never light, stages switched off' },
  { file: 'Clustered motors.ork', tol: 5, why: 'a four-motor cluster' },
  { file: 'Deployable payload.ork', tol: 5, why: 'payload parachute opening when the lower stage lets go' },
  { file: 'ARC payload rocket.ork', tol: 3, why: 'two stages with a payload parachute' },
  { file: 'Pods--airframes and winglets.ork', tol: 9, why: 'unpowered pods (freeform winglets are left out)' },
];

describe.skipIf(!have)('Trajectory vs OpenRocket 24.12 (stages, boosters, pods, clusters)', () => {
  const errors: number[] = [], speedErrors: number[] = [];
  const rows: string[] = [];

  for (const { file, tol, why } of FILES) {
    it(`${file} (${why})`, () => {
      const imp = parseOrk(new Uint8Array(readFileSync(join(DIR!, file))));
      const refs = results.filter((r) => r.file === file && !r.error);
      expect(refs.length).toBeGreaterThan(0);
      for (const ref of refs) {
        const r = structuredClone(imp.rocket);
        expect(applyConfig(r, imp, ref.config), `${ref.sim}: a motor is not in the catalogue`).toBe(true);
        const a = analyze(r);
        // scale each catalogue motor to the impulse OpenRocket's own data file for it has, for this run only
        const orMotors = [...(motors[file]?.[ref.sim] ?? [])];
        const saved: Array<[Motor, Array<[number, number]>]> = [];
        for (const { mount } of motorMounts(r)) {
          const m = mount.motorId ? getMotor(mount.motorId) : undefined;
          if (!m || saved.some(([q]) => q === m)) continue;
          const match = orMotors.find((q) => norm(q.designation) === norm(m.name));
          if (!match) continue;
          const k = match.impulse / curveImpulse(m);
          saved.push([m, m.curve]);
          m.curve = m.curve.map(([t, f]) => [t, f * k] as [number, number]);
        }
        let f;
        try { f = simulateFlight(r, { ...DEFAULT_FLIGHT, railLength: ref.rod, windSpeed: ref.wind, windExponent: 0, idealStability: true } /* like OpenRocket: no safety nudge for designs with a thin margin */); } finally { for (const [m, c] of saved) m.curve = c; }
        expect(f.ok, `${ref.sim}: ${f.reason}`).toBe(true);
        const e = pct(f.apogee, ref.apogee), v = pct(f.maxVelocity, ref.vmax);
        errors.push(Math.abs(e)); speedErrors.push(Math.abs(v));
        rows.push(`${file.replace('.ork', '').padEnd(44)} ${ref.sim.slice(0, 26).padEnd(26)} apogee ${f.apogee.toFixed(0).padStart(5)} vs ${ref.apogee.toFixed(0).padStart(5)} (${e.toFixed(1).padStart(5)}%) | top speed ${v.toFixed(1).padStart(5)}% | to apogee ${f.apogeeTime.toFixed(1)} vs ${ref.tApogee.toFixed(1)} s | mass ${pct(a.mass, ref.mass0).toFixed(1)}%`);
        expect(Math.abs(e), `${file} / ${ref.sim}`).toBeLessThan(tol);
      }
    });
  }

  it('summary', () => {
    console.log('\n' + rows.join('\n'));
    console.log(`\nN=${errors.length} simulations. Median |error| vs OpenRocket: apogee ${median(errors).toFixed(1)}%, top speed ${median(speedErrors).toFixed(1)}%. Largest apogee error ${Math.max(...errors).toFixed(1)}%. Within 5% for ${errors.filter((x) => x <= 5).length}/${errors.length} apogees.`);
    expect(median(errors)).toBeLessThan(2);
    expect(median(speedErrors)).toBeLessThan(3);
  });
});
