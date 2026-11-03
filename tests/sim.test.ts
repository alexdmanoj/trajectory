import { describe, expect, it } from 'vitest';
import { analyze } from '../src/engine/analysis';
import { defaultRocket } from '../src/engine/model';
import { findMotor, MOTORS, thrustAt } from '../src/engine/motors';
import { simulateAscent } from '../src/engine/flight';
import { makeDragModel } from '../src/engine/drag';
import { isa } from '../src/engine/sim';
import { buildStarter, STARTERS } from '../src/engine/starters';

describe('atmosphere (ISA)', () => {
  it('sea level', () => {
    const s = isa(0);
    expect(s.rho).toBeCloseTo(1.225, 3);
    expect(s.T).toBeCloseTo(288.15, 2);
    expect(s.a).toBeCloseTo(340.3, 0);
  });
  it('11 km', () => {
    const s = isa(11000);
    expect(s.rho).toBeCloseTo(0.3639, 3);
    expect(s.T).toBeCloseTo(216.65, 2);
  });
});

describe('motor database', () => {
  it('has the major makers with sane data', () => {
    const makers = new Set(MOTORS.map((m) => m.maker));
    for (const m of ['Estes', 'Quest', 'AeroTech', 'Cesaroni', 'Loki']) expect(makers.has(m)).toBe(true);
    expect(MOTORS.length).toBeGreaterThan(500);
    for (const m of MOTORS) { expect(m.curve.length).toBeGreaterThan(1); expect(m.curve[0]![0]).toBe(0); }
  });
  it('curve impulse is within 15% of published total impulse (Estes C6)', () => {
    const m = findMotor('Estes', 'C6')!;
    let imp = 0;
    for (let i = 1; i < m.curve.length; i++) imp += ((m.curve[i]![1] + m.curve[i - 1]![1]) / 2) * (m.curve[i]![0] - m.curve[i - 1]![0]);
    expect(Math.abs(imp - m.impNs) / m.impNs).toBeLessThan(0.15);
    expect(thrustAt(m, 99)).toBe(0);
  });
});

describe('ascent simulation', () => {
  it('Estes C6 in a ~50 g rocket reaches a plausible 200–450 m', () => {
    const r = simulateAscent(defaultRocket());
    expect(r.ok).toBe(true);
    expect(r.apogee).toBeGreaterThan(200);
    expect(r.apogee).toBeLessThan(450);
    expect(r.railExitSpeed).toBeGreaterThan(10);
  });
  it('a heavier rocket flies lower', () => {
    const light = defaultRocket();
    const heavy = defaultRocket();
    heavy.stages[0]!.components[0]!.massOverride = 0.15;
    expect(simulateAscent(heavy).apogee).toBeLessThan(simulateAscent(light).apogee);
  });
  it('transonic drag peaks near Mach 1', () => {
    const cd = makeDragModel(defaultRocket());
    const at = (m: number) => cd({ speed: m * 340, altitude: 0, mach: m, density: 1.225, temperature: 288 });
    expect(at(1.05)).toBeGreaterThan(at(0.5) * 1.3);
    expect(at(1.05)).toBeGreaterThan(at(2.5));
  });
});

describe('starter rockets', () => {
  for (const s of STARTERS) {
    it(`${s.title} is stable, has a fitting motor, and flies`, () => {
      const r = buildStarter(s);
      const a = analyze(r);
      expect(a.margin).toBeGreaterThan(1.2);
      expect(a.margin).toBeLessThan(2.5);
      const tube = r.stages[0]!.components[1]!;
      const motor = tube.children.find((c) => c.type === 'motor')!;
      expect(motor.type === 'motor' && motor.motorId).toBeTruthy();
      if (tube.type === 'tube' && motor.type === 'motor') expect(motor.motorDiameter).toBeLessThanOrEqual(tube.outerDiameter - 2 * tube.thickness + 1e-6);
      const sim = simulateAscent(r);
      console.log(s.id, 'margin', a.margin.toFixed(2), 'mass g', (a.mass * 1000).toFixed(0), 'apogee', sim.apogee.toFixed(0), 'rail', sim.railExitSpeed.toFixed(1), 'tw', sim.thrustToWeight.toFixed(1));
      expect(sim.ok).toBe(true);
    });
  }
});

describe('simulation results are independent', () => {
  it('does not share sample arrays between runs', () => {
    const a = simulateAscent(defaultRocket());
    const n = a.t.length;
    simulateAscent(defaultRocket());
    expect(a.t.length).toBe(n);
  });
});
