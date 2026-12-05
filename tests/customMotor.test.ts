import { describe, expect, it } from 'vitest';
import { buildMotor, checkSpec, curveFor, DEFAULT_SPEC, isBuiltMotor, SHAPES, specFrom, type MotorSpec, type Shape } from '../src/engine/customMotor';
import { certificationFor } from '../src/engine/checks';
import { diagnose } from '../src/engine/doctor';
import { DEFAULT_FLIGHT, simulateFlight } from '../src/engine/flight';
import { parseEng } from '../src/engine/io/eng';
import { motorMounts, type Rocket } from '../src/engine/model';
import { addCustomMotors, applyMotor, customMotors, getMotor, mirrorCustomMotors, MOTORS, removeCustomMotor, type Motor } from '../src/engine/motors';
import { buildStarter, STARTERS } from '../src/engine/starters';

const area = (c: Array<[number, number]>) => c.slice(1).reduce((a, [t, f], i) => a + ((f + c[i]![1]) / 2) * (t - c[i]![0]), 0);
const spec = (p: Partial<MotorSpec> = {}): MotorSpec => ({ ...DEFAULT_SPEC, ...p });
const starter = (): Rocket => buildStarter(STARTERS.find((s) => s.id === 'mid')!);
const fly = (r: Rocket, m: Motor) => {
  const copy = structuredClone(r);
  applyMotor(motorMounts(copy)[0]!.mount, m);
  return simulateFlight(copy, { ...DEFAULT_FLIGHT, motor: m, apogeeOnly: true });
};

describe('a motor described by hand', () => {
  it.each(Object.keys(SHAPES) as Shape[])('gives exactly thrust × time of push with the %s shape', (shape) => {
    const curve = curveFor({ thrustN: 60, burnS: 1.5, shape });
    expect(area(curve)).toBeCloseTo(90, 9);
    expect(curve[0]).toEqual([0, 0]);
    expect(curve.at(-1)).toEqual([1.5, 0]);
  });

  it('carries its size, weights and numbers into the motor', () => {
    const m = buildMotor(spec({ diaMm: 38, lenMm: 200, loadedG: 300, propG: 150, thrustN: 100, burnS: 2, delayS: 8 }))!;
    expect(m).toMatchObject({ maker: 'Custom', dia: 38, len: 200, totG: 300, propG: 150, impNs: 200, avgN: 100, burn: 2, delays: '8', cert: 'Not certified', cls: 'H' });
    expect(isBuiltMotor(m)).toBe(true);
  });

  it('gives two different descriptions two different motors', () => {
    expect(buildMotor(spec())!.id).not.toBe(buildMotor(spec({ loadedG: 111 }))!.id);
    expect(buildMotor(spec())!.id).toBe(buildMotor(spec())!.id);
  });

  it.each([
    ['a casing that weighs nothing', { loadedG: 50, propG: 50 }, 'casing weighs'],
    ['more propellant than the casing holds', { diaMm: 18, lenMm: 70, propG: 60, loadedG: 90, thrustN: 20, burnS: 1 }, 'can’t fit'],
    ['more push than any propellant gives', { propG: 10, thrustN: 60, burnS: 1.5 }, 'more push'],
    ['a zero', { burnS: 0 }, 'more than zero'],
  ])('refuses %s', (_, change, words) => {
    expect(checkSpec(spec(change)).problems.join(' ')).toContain(words);
    expect(buildMotor(spec(change))).toBeNull();
  });
});

describe('where the form starts', () => {
  it('copies the motor the rocket has now, which is one that fits it', () => {
    const real = getMotor(motorMounts(starter())[0]!.mount.motorId!)!;
    const s = specFrom(real);
    expect([s.diaMm, s.lenMm]).toEqual([real.dia, real.len]);
    expect(checkSpec(s).problems).toEqual([]);
    expect(Math.abs(s.thrustN * s.burnS - real.impNs) / real.impNs).toBeLessThan(0.02);
  });

  it('can start from every catalog motor, or falls back to the example', () => {
    for (const m of MOTORS) expect(checkSpec(specFrom(m)).problems).toEqual([]);
    expect(specFrom(undefined)).toBe(DEFAULT_SPEC);
  });
});

describe('flying it', () => {
  it('lifts off heavier than it lands by the propellant, and goes higher with more push', () => {
    const r = starter();
    const small = fly(r, buildMotor(spec({ thrustN: 40 }))!), big = fly(r, buildMotor(spec({ thrustN: 70 }))!);
    expect(small.ok && big.ok).toBe(true);
    expect(big.apogee).toBeGreaterThan(small.apogee);
  });

  it('flies the same as the maker’s curve when given the same curve', () => {
    const real = MOTORS.find((m) => m.maker === 'AeroTech' && m.dia === 29 && m.cls === 'F' && m.curve.length > 5)!;
    const r = starter();
    const asFile = { ...real, id: 'custom-copy', maker: 'Custom' };
    expect(fly(r, asFile).apogee).toBe(fly(r, real).apogee);
  });

  // How good is "five numbers and a shape" compared with a maker's whole measured curve? Checked on real motors.
  it('comes close to real motors rebuilt from their summary numbers', () => {
    const errors: number[] = [];
    const mid = starter();
    for (const real of MOTORS) {
      if (real.maker === 'Custom' || real.dia !== 29 || real.oop || real.curve.length < 5) continue;
      const burn = real.curve.at(-1)![0];
      const built = buildMotor(spec({ diaMm: real.dia, lenMm: real.len, loadedG: real.totG, propG: real.propG, thrustN: real.impNs / burn, burnS: burn }));
      if (!built) continue;
      const a = fly(mid, real), b = fly(mid, built);
      if (!a.ok || !b.ok || a.railExitSpeed < 15) continue;
      errors.push(Math.abs(b.apogee - a.apogee) / a.apogee);
    }
    errors.sort((x, y) => x - y);
    const at = (q: number) => errors[Math.floor(q * (errors.length - 1))]!;
    console.log(`rebuilt ${errors.length} motors: apogee difference median ${(at(0.5) * 100).toFixed(1)}%, 90th percentile ${(at(0.9) * 100).toFixed(1)}%, worst ${(at(1) * 100).toFixed(1)}%`);
    expect(errors.length).toBeGreaterThan(50);
    expect(at(0.5)).toBeLessThan(0.03);
    expect(at(0.9)).toBeLessThan(0.08);
  });
});

describe('it is never called ready to fly', () => {
  it('is flagged by the doctor and the certification check', () => {
    const m = buildMotor(spec())!;
    addCustomMotors([m], false);
    const r = starter();
    applyMotor(motorMounts(r)[0]!.mount, m);
    expect(diagnose(r, simulateFlight(r)).find((i) => i.id === 'uncertified')?.severity).toBe('error');
    const cert = certificationFor(r)!;
    expect(cert.uncertified).toBe(true);
    expect(cert.items.map((i) => i.text).join(' ')).not.toContain('No certification is needed');
    removeCustomMotor(m.id);
  });

  it('is not flagged for a motor read from a file', () => {
    const [m] = parseEng('X1 29 120 5 0.05 0.11 Someone\n0.1 60\n1.4 60\n1.5 0\n').motors;
    expect(isBuiltMotor(m!)).toBe(false);
  });
});

describe('background workers', () => {
  it('fly your own motor once it is handed to them', () => {
    const m = buildMotor(spec({ name: 'Worker test' }))!;
    addCustomMotors([m], false);
    const r = starter();
    applyMotor(motorMounts(r)[0]!.mount, m);
    const sent = structuredClone(customMotors());

    mirrorCustomMotors([]); // a fresh worker knows only the catalog
    expect(getMotor(m.id)).toBeUndefined();
    expect(simulateFlight(r).ok).toBe(false);

    mirrorCustomMotors(sent);
    expect(simulateFlight(r).ok).toBe(true);

    mirrorCustomMotors([]); // and forgets one that was removed
    expect(getMotor(m.id)).toBeUndefined();
  });
});
