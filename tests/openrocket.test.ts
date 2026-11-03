import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { analyze } from '../src/engine/analysis';
import { DEFAULT_FLIGHT, simulateFlight } from '../src/engine/flight';
import { configureMotor, findCatalogMotor, parseOrk } from '../src/engine/io/ork';
import type { Motor } from '../src/engine/motors';
import { sampleTrack } from '../src/engine/playback';
import { dragBase } from '../src/engine/sim';
import reference from './reference/openrocket-24.12.json';

/**
 * Compares Trajectory with OpenRocket 24.12 on OpenRocket's own bundled example designs.
 * The .ork files are GPL data that we do not redistribute: point OPENROCKET_EXAMPLES at the folder
 * `datafiles/examples` extracted from the OpenRocket jar. Without it these tests are skipped.
 * Reference numbers (tests/reference/openrocket-24.12.json) come from scripts/openrocket/*.java.
 * See docs/VALIDATION.md.
 */
const DIR = process.env.OPENROCKET_EXAMPLES;
const have = !!DIR && existsSync(DIR);
const pct = (got: number, want: number) => ((got - want) / want) * 100;
const median = (xs: number[]) => { const s = [...xs].sort((a, b) => a - b); return s.length ? (s.length % 2 ? s[(s.length - 1) / 2]! : (s[s.length / 2 - 1]! + s[s.length / 2]!) / 2) : NaN; };

interface Ref { file: string; sim: string; config: string; apogee: number; tApogee: number; vmax: number; flight: number; ground: number; rodVelocity: number; mass0: number; cg0: number; wind: number; rod: number; error?: string }
interface MotorRef { designation: string; impulse: number; burn: number }
const data = reference as unknown as { results: Ref[]; motors: Record<string, Record<string, MotorRef>>; aero: Record<string, { 'mach0.05': { cna: number; cp: number; cd: number }; components: Array<{ type: string; cna: number; cp: number; cd: number }> }> };

// Designs Trajectory can represent. Chute release has two parachutes (reefed + main), so landing metrics are skipped there.
const FILES: Array<{ file: string; landing: boolean }> = [
  { file: 'A simple model rocket.ork', landing: true },
  { file: '3D printable nose cone and fins.ork', landing: true },
  { file: 'Dual parachute deployment.ork', landing: false }, // drogue + main: Trajectory models one parachute
  { file: 'Chute release.ork', landing: false },
  { file: 'Tube fin rocket.ork', landing: true }, // six tube fins
];

const curveImpulse = (m: Motor): number => {
  let imp = 0;
  for (let i = 1; i < m.curve.length; i++) imp += ((m.curve[i]![1] + m.curve[i - 1]![1]) / 2) * (m.curve[i]![0] - m.curve[i - 1]![0]);
  return imp;
};
/** Same motor, thrust scaled so the total impulse equals the one OpenRocket used (its data file can differ from the catalog's). */
const matchImpulse = (m: Motor, target: number): Motor => {
  const k = target / curveImpulse(m);
  return { ...m, curve: m.curve.map(([t, f]) => [t, f * k] as [number, number]) };
};

describe.skipIf(!have)('Trajectory vs OpenRocket 24.12 (bundled examples)', () => {
  const apogeeErr: number[] = [], apogeeErrCatalog: number[] = [], vmaxErr: number[] = [], rodErr: number[] = [], landErr: number[] = [], flightErr: number[] = [], massErr: number[] = [];
  const rows: string[] = [];

  for (const { file, landing } of FILES) {
    it(file, () => {
      const imp = parseOrk(new Uint8Array(readFileSync(join(DIR!, file))));
      expect(imp.supported).toBe(true);
      const a0 = analyze(imp.rocket);
      const aero = data.aero[file]?.['mach0.05'];
      if (aero) console.log(`${file} static: zero-lift Cd ${dragBase(imp.rocket).toFixed(3)} vs ${aero.cd.toFixed(3)} (${pct(dragBase(imp.rocket), aero.cd).toFixed(1)}%), CNα ${a0.cnAlpha.toFixed(2)} vs ${aero.cna.toFixed(2)} (OpenRocket adds body lift at 2° AoA)`);
      for (const ref of data.results.filter((r) => r.file === file && !r.error)) {
        const cfg = imp.configs[ref.config];
        const r = structuredClone(imp.rocket);
        if (!cfg || !configureMotor(r, cfg)) { rows.push(`${file} | ${ref.sim}: motor not in catalog`); continue; }
        const cat = findCatalogMotor(cfg)!;
        const orMotor = data.motors[file]?.[ref.sim];
        const opts = { ...DEFAULT_FLIGHT, railLength: ref.rod, windSpeed: ref.wind, windExponent: 0 };
        const base = simulateFlight(r, opts);
        const matched = orMotor ? simulateFlight(r, { ...opts, motor: matchImpulse(cat, orMotor.impulse) }) : base;
        const a = analyze(r);
        apogeeErrCatalog.push(Math.abs(pct(base.apogee, ref.apogee)));
        apogeeErr.push(pct(matched.apogee, ref.apogee));
        vmaxErr.push(pct(matched.maxVelocity, ref.vmax));
        rodErr.push(pct(matched.railExitSpeed, ref.rodVelocity));
        massErr.push(pct(a.mass, ref.mass0));
        if (landing) { landErr.push(pct(matched.landingSpeed, ref.ground)); flightErr.push(pct(matched.flightTime, ref.flight)); }
        rows.push(`${file.replace('.ork', '').padEnd(34)} ${ref.sim.slice(0, 12).padEnd(12)} ${cfg.designation.padEnd(6)} apogee ${matched.apogee.toFixed(1).padStart(7)} vs ${ref.apogee.toFixed(1).padStart(7)} (${pct(matched.apogee, ref.apogee).toFixed(1).padStart(5)}%; catalog motor ${pct(base.apogee, ref.apogee).toFixed(1)}%) | vmax ${pct(matched.maxVelocity, ref.vmax).toFixed(1)}% | rail ${pct(matched.railExitSpeed, ref.rodVelocity).toFixed(1)}% | land ${landing ? pct(matched.landingSpeed, ref.ground).toFixed(1) + '%' : 'n/a'} | flight ${landing ? pct(matched.flightTime, ref.flight).toFixed(1) + '%' : 'n/a'} | mass ${pct(a.mass, ref.mass0).toFixed(1)}%`);
        expect(matched.ok).toBe(true);
      }
    });
  }

  it('summary', () => {
    console.log('\n' + rows.join('\n'));
    const abs = (xs: number[]) => xs.map(Math.abs);
    console.log(`\nN=${apogeeErr.length} simulations. Median |error| vs OpenRocket (motor impulse matched): apogee ${median(abs(apogeeErr)).toFixed(1)}%, max speed ${median(abs(vmaxErr)).toFixed(1)}%, rail-exit speed ${median(abs(rodErr)).toFixed(1)}%, landing speed ${median(abs(landErr)).toFixed(1)}%, flight time ${median(abs(flightErr)).toFixed(1)}%, launch mass ${median(abs(massErr)).toFixed(1)}%. With the catalog motor: apogee ${median(apogeeErrCatalog).toFixed(1)}%. Within 5% for ${apogeeErr.filter((e) => Math.abs(e) <= 5).length}/${apogeeErr.length} apogees.`);
    expect(median(abs(apogeeErr))).toBeLessThan(6);
    expect(median(abs(vmaxErr))).toBeLessThan(4);
    expect(median(abs(massErr))).toBeLessThan(2);
  });
});

describe.skipIf(!have)('wind sweep vs OpenRocket 24.12 (constant wind, vertical rod)', () => {
  it('apogee, upwind lean and landing distance track OpenRocket up to 9 m/s', () => {
    const sweep = (reference as unknown as { windSweep: { rows: Array<{ wind: number; apogee: number; apogeeUpwind: number; landingDownwind: number }> } }).windSweep;
    const imp = parseOrk(new Uint8Array(readFileSync(join(DIR!, 'A simple model rocket.ork'))));
    const r = structuredClone(imp.rocket);
    configureMotor(r, imp.configs['e1dc7488-77c0-403a-b54f-c01db07aba2f']!);
    for (const row of sweep.rows) {
      const res = simulateFlight(r, { ...DEFAULT_FLIGHT, windSpeed: row.wind, windExponent: 0, launchAngle: 0, track: true });
      const tr = res.track!;
      const up = -sampleTrack(tr, res.apogeeTime).x, land = -tr.x[tr.x.length - 1]!;
      console.log(`wind ${row.wind} m/s: apogee ${res.apogee.toFixed(0)} vs ${row.apogee} (${pct(res.apogee, row.apogee).toFixed(1)}%), upwind at apogee ${up.toFixed(0)} vs ${row.apogeeUpwind}, landing ${(-land).toFixed(0)} vs ${row.landingDownwind} (${row.landingDownwind ? pct(-land, row.landingDownwind).toFixed(1) : '0'}%)`);
      if (row.wind > 0 && row.wind <= 9) {
        expect(Math.abs(pct(res.apogee, row.apogee))).toBeLessThan(5);
        expect(Math.abs(pct(-land, row.landingDownwind))).toBeLessThan(10);
        expect(Math.abs(up - row.apogeeUpwind)).toBeLessThan(25);
      }
    }
  });
});

describe.skipIf(!have)('fin shapes against OpenRocket 24.12', () => {
  it('freeform fins (Base drag hack example): normal-force slope and centre of pressure of the fin set', () => {
    const file = 'Base drag hack (short-wide).ork';
    const imp = parseOrk(new Uint8Array(readFileSync(join(DIR!, file))));
    const fins = imp.rocket.stages[0]!.components.flatMap((p) => p.children).find((c) => c.type === 'fins');
    expect(fins && fins.type === 'fins' && fins.shape).toBe('freeform');
    const part = analyze(imp.rocket).parts.find((p) => p.id === fins!.id)!;
    const ref = data.aero[file]!.components.find((c) => c.type === 'FreeformFinSet')!;
    console.log(`freeform fins: CNα ${part.cnAlpha.toFixed(3)} vs ${ref.cna.toFixed(3)} (${pct(part.cnAlpha, ref.cna).toFixed(1)}%), CP ${(part.cp * 1000).toFixed(1)} vs ${(ref.cp * 1000).toFixed(1)} mm`);
    expect(Math.abs(pct(part.cnAlpha, ref.cna))).toBeLessThan(3);
    expect(Math.abs(part.cp - ref.cp)).toBeLessThan(0.005);
  });
  it('tube fins (Tube fin rocket example): normal-force slope, centre of pressure and drag', () => {
    const file = 'Tube fin rocket.ork';
    const imp = parseOrk(new Uint8Array(readFileSync(join(DIR!, file))));
    const tf = imp.rocket.stages[0]!.components.flatMap((p) => p.children).find((c) => c.type === 'tubefins')!;
    const part = analyze(imp.rocket).parts.find((p) => p.id === tf.id)!;
    const ref = data.aero[file]!.components.find((c) => c.type === 'TubeFinSet')!;
    console.log(`tube fins: CNα ${part.cnAlpha.toFixed(3)} vs ${ref.cna.toFixed(3)} (${pct(part.cnAlpha, ref.cna).toFixed(1)}%), CP ${(part.cp * 1000).toFixed(1)} vs ${(ref.cp * 1000).toFixed(1)} mm`);
    expect(Math.abs(pct(part.cnAlpha, ref.cna))).toBeLessThan(1);
    expect(Math.abs(part.cp - ref.cp)).toBeLessThan(0.002);
    const cd = dragBase(imp.rocket), want = data.aero[file]!['mach0.05'].cd;
    expect(Math.abs(pct(cd, want))).toBeLessThan(3);
  });
});
