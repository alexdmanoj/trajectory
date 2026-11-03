import { describe, expect, it } from 'vitest';
import { impulseClass, parseEng } from '../src/engine/io/eng';
import { addCustomMotors, getMotor, MOTORS, removeCustomMotor } from '../src/engine/motors';
import { simulateFlight, DEFAULT_FLIGHT } from '../src/engine/flight';
import { applyMotor } from '../src/engine/motors';
import { buildStarter, STARTERS } from '../src/engine/starters';
import type { MotorMount } from '../src/engine/model';

const C6 = `; Estes C6 test file
; second comment
C6 18 70 3-5-7 0.0108 0.0244 Estes
   0.031 0.946
   0.092 4.826
   0.139 9.936
   0.192 14.090
   0.209 11.446
   0.231 7.381
   0.248 6.151
   0.292 5.489
   0.370 4.921
   0.475 4.448
   0.671 4.258
   0.702 4.542
   0.723 4.164
   0.850 4.448
   1.063 4.353
   1.211 4.353
   1.242 4.069
   1.303 4.258
   1.468 4.353
   1.656 4.353
   1.821 4.353
   1.834 2.271
   1.847 0.000
;
B4 18 70 P 0.0125 0.0213 Estes
   0.05 5
   0.4 5
   0.8 0
`;

describe('.eng import', () => {
  it('reads every motor in a RASP file, with its size, delays and impulse', () => {
    const { motors, skipped } = parseEng(C6);
    expect(skipped).toEqual([]);
    expect(motors.map((m) => m.name)).toEqual(['C6 (Estes)', 'B4 (Estes)']);
    const c6 = motors[0]!;
    expect(c6.dia).toBe(18); expect(c6.len).toBe(70);
    expect(c6.delays).toBe('3,5,7'); expect(motors[1]!.delays).toBe('P');
    expect(c6.propG).toBeCloseTo(10.8); expect(c6.totG).toBeCloseTo(24.4);
    expect(c6.impNs).toBeGreaterThan(8); expect(c6.impNs).toBeLessThan(10); // a C motor
    expect(c6.cls).toBe('C'); expect(c6.maxN).toBeCloseTo(14.09);
    expect(c6.curve[0]).toEqual([0, 0]); // the curve starts at zero thrust at time zero
    expect(c6.avgN).toBeCloseTo(c6.impNs / c6.burn, 6);
  });
  it('names the power class from the impulse', () => {
    expect(impulseClass(2)).toBe('A'); expect(impulseClass(2.5)).toBe('A'); expect(impulseClass(2.6)).toBe('B');
    expect(impulseClass(8.8)).toBe('C'); expect(impulseClass(160)).toBe('G'); expect(impulseClass(161)).toBe('H'); expect(impulseClass(0.5)).toBe('1/4A'); expect(impulseClass(1)).toBe('1/2A');
  });
  it('skips what it cannot read, and says why, without losing the good motors', () => {
    const r = parseEng(`${C6}\nBAD 18 70\n 1 2\n 2 3\nEMPTY 18 70 P 0.01 0.02 X\n`);
    expect(r.motors.length).toBe(2);
    expect(r.skipped.length).toBe(2);
    expect(parseEng('hello world').motors).toEqual([]);
    expect(parseEng('').skipped).toEqual([]);
    const neg = parseEng('N1 18 70 P 0.01 0.02 X\n 0 0\n 1 -5\n 2 0\n');
    expect(neg.motors).toEqual([]); expect(neg.skipped[0]).toMatch(/negative/);
  });
  it('adds to the catalog, flies like any motor, and can be removed', () => {
    const { motors } = parseEng(C6);
    const before = MOTORS.length;
    expect(addCustomMotors(motors, false)).toBe(2);
    expect(addCustomMotors(motors, false)).toBe(0); // the same file twice adds nothing
    expect(MOTORS.length).toBe(before + 2);
    const m = getMotor(motors[0]!.id)!;
    const r = buildStarter(STARTERS[1]!);
    const mount = r.stages.flatMap((s) => s.components.flatMap((p) => [p, ...p.children])).find((c) => c.type === 'motor') as MotorMount;
    applyMotor(mount, m);
    const res = simulateFlight(r, DEFAULT_FLIGHT);
    expect(res.ok).toBe(true); expect(res.apogee).toBeGreaterThan(50);
    removeCustomMotor(m.id); removeCustomMotor(motors[1]!.id);
    expect(MOTORS.length).toBe(before);
  });
});
