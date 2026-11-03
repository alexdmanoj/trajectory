import { describe, expect, it } from 'vitest';
import { analyze } from '../src/engine/analysis';
import { DEFAULT_FLIGHT, simulateFlight } from '../src/engine/flight';
import { findMotor, getMotor } from '../src/engine/motors';
import { makeComponent, motorWith, uid, type BodyTube, type FinSet, type LaunchLug, type NoseCone, type Parachute, type Rocket } from '../src/engine/model';
import { dragBase, isa } from '../src/engine/sim';

/** Validation checks. Each prints its percent error; docs/VALIDATION.md records the numbers. */
const pct = (got: number, want: number) => ((got - want) / want) * 100;
const IN = 0.0254;

describe('ISA atmosphere vs the standard table', () => {
  // U.S. Standard Atmosphere 1976 (density kg/m³, temperature K)
  const table: Array<[number, number, number]> = [[0, 1.225, 288.15], [1000, 1.1117, 281.65], [3000, 0.9093, 268.65], [5000, 0.7364, 255.65], [8000, 0.5258, 236.15], [10000, 0.4135, 223.15]];
  for (const [h, rho, T] of table) {
    it(`${h} m`, () => {
      const s = isa(h);
      console.log(`ISA ${h} m: rho ${s.rho.toFixed(4)} (table ${rho}) err ${pct(s.rho, rho).toFixed(2)}%`);
      expect(Math.abs(pct(s.rho, rho))).toBeLessThan(0.3);
      expect(s.T).toBeCloseTo(T, 1);
    });
  }
});

/** Estes Alpha III as published (length 12.1–12.25 in, BT-50, 3 plastic fins, 12 in chute, 34 g built). Fin size is NOT published: assumed. */
function alphaIII(finScale = 1): Rocket {
  const nose = makeComponent('nose', 0.0248) as NoseCone;
  Object.assign(nose, { shape: 'ogive', length: 3.4 * IN, material: 'polystyrene', thickness: 0.0012 });
  const body = makeComponent('tube', 0.0248) as BodyTube;
  body.length = 12.1 * IN - nose.length;
  const fin = makeComponent('fins') as FinSet;
  Object.assign(fin, { count: 3, rootChord: 2.0 * IN * finScale, tipChord: 1.0 * IN * finScale, span: 1.4 * IN * finScale, sweep: 1.0 * IN * finScale, thickness: 0.002, material: 'polystyrene' });
  const lug = makeComponent('lug') as LaunchLug;
  Object.assign(lug, { offset: 0.1 });
  const chute = makeComponent('parachute') as Parachute;
  chute.diameter = 12 * IN;
  body.children.push(chute, fin, lug, motorWith(findMotor('Estes', 'C6')));
  const r: Rocket = { id: uid(), name: 'Alpha III', stages: [{ id: uid(), name: 's', components: [nose, body] }] };
  // make the built (no-motor) rocket weigh 34 g, the published figure
  const a = analyze(r);
  const dry = a.mass - 0.0241;
  body.massOverride = Math.max(a.parts.find((p) => p.id === body.id)!.mass + (0.034 - dry), 0.005);
  return r;
}

describe('Estes Alpha III on a C6 (published: Estes 1150 ft projected; RocketReviews ~1000–1062 ft simulated)', () => {
  it('apogee lands inside the published 1000–1150 ft band (±15%)', () => {
    const r = alphaIII();
    const a = analyze(r);
    const res = simulateFlight(r, DEFAULT_FLIGHT);
    const ft = res.apogee * 3.28084;
    console.log(`Alpha III: mass ${(a.mass * 1000).toFixed(1)} g, margin ${a.margin.toFixed(2)} cal, apogee ${ft.toFixed(0)} ft; vs Estes 1150: ${pct(ft, 1150).toFixed(1)}%, vs RocketReviews 1062: ${pct(ft, 1062).toFixed(1)}%`);
    console.log(`  zero-lift Cd ${dragBase(r).toFixed(2)}, max speed ${res.maxVelocity.toFixed(0)} m/s, rail exit ${res.railExitSpeed.toFixed(1)} m/s`);
    for (const k of [0.8, 1.2]) {
      const s = simulateFlight(alphaIII(k), DEFAULT_FLIGHT);
      console.log(`  fin scale ${k}: ${(s.apogee * 3.28084).toFixed(0)} ft`);
    }
    expect(a.mass * 1000).toBeGreaterThan(55);
    expect(a.mass * 1000).toBeLessThan(61);
    expect(ft).toBeGreaterThan(1000 * 0.85);
    expect(ft).toBeLessThan(1150 * 1.15);
  });
});

describe('physical bounds', () => {
  it('apogee is below the drag-free, gravity-loss-free upper bound', () => {
    const r = alphaIII();
    const m = getMotor(findMotor('Estes', 'C6')!.id)!;
    const res = simulateFlight(r, DEFAULT_FLIGHT);
    const mEnd = analyze(r).mass - m.propG / 1000;
    const vIdeal = m.impNs / mEnd;
    expect(res.apogee).toBeLessThan((vIdeal * vIdeal) / (2 * 9.80665));
    expect(res.maxVelocity).toBeLessThan(vIdeal);
  });
});
