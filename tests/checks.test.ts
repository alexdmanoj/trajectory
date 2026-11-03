import { describe, expect, it } from 'vitest';
import { buildChecklist } from '../src/engine/checklist';
import { certificationFor, finStrengthCheck, flutterCheck, flutterSpeed, shockLoad, thicknessForFlutter } from '../src/engine/checks';
import { DEFAULT_FLIGHT, simulateFlight } from '../src/engine/flight';
import { defaultRocket, type FinSet } from '../src/engine/model';
import { applyMotor, findMotor, MOTORS } from '../src/engine/motors';
import { buildStarter, STARTERS } from '../src/engine/starters';

const finOf = (r: ReturnType<typeof defaultRocket>) => r.stages[0]!.components[1]!.children.find((c): c is FinSet => c.type === 'fins')!;
const withMotor = (name: string, maker: string) => {
  const r = buildStarter(STARTERS[4]!);
  const m = MOTORS.find((x) => x.maker === maker && x.name === name)!;
  applyMotor(r.stages[0]!.components[1]!.children.find((c) => c.type === 'motor') as never, m);
  return r;
};

describe('fin flutter (NACA TN 4197)', () => {
  it('matches a hand calculation of the published formula', () => {
    // fin: root 0.10 m, tip 0.05 m, span 0.08 m, thickness 3 mm, fiberglass G = 4 GPa, sea level (P = 101325 Pa, a = 340 m/s)
    const area = 0.5 * 0.15 * 0.08;                 // 0.006 m²
    const ar = 0.08 ** 2 / area;                    // 1.0667
    const tc = 0.003 / 0.10;
    const lambda = 0.5;
    const denom = (1.337 * ar ** 3 * 101325 * (lambda + 1)) / (2 * (ar + 2) * tc ** 3);
    const expected = 340 * Math.sqrt(4e9 / denom);
    const got = flutterSpeed({ rootChord: 0.10, tipChord: 0.05, span: 0.08, thickness: 0.003 }, 4e9, 101325, 340);
    expect(got).toBeCloseTo(expected, 6);
    expect(got).toBeGreaterThan(450); expect(got).toBeLessThan(700);
  });
  it('rises with thickness and stiffness, falls with span', () => {
    const f = { rootChord: 0.1, tipChord: 0.05, span: 0.08, thickness: 0.003 };
    const v = (o: Partial<typeof f>, g = 4e9) => flutterSpeed({ ...f, ...o }, g, 101325, 340);
    expect(v({ thickness: 0.004 })).toBeGreaterThan(v({}) * 1.3);
    expect(v({ span: 0.12 })).toBeLessThan(v({}));
    expect(v({}, 8e9)).toBeCloseTo(v({}) * Math.SQRT2, 6);
    expect(flutterSpeed(f, 4e9, 50000, 320)).toBeGreaterThan(v({})); // Vf ∝ a/√P: lower pressure raises it faster than the lower sound speed cuts it, so the worst case is near the ground
  });
  it('flags thin balsa fins on a fast rocket and passes sturdy fiberglass', () => {
    const r = withMotor('H283', 'AeroTech');
    const fast = simulateFlight(r, { ...DEFAULT_FLIGHT });
    const fin = finOf(r);
    fin.material = 'balsa'; fin.thickness = 0.002;
    const weak = flutterCheck(r, fast)[0]!;
    expect(weak.safe).toBe(false);
    fin.material = 'fiberglass'; fin.thickness = 0.004;
    const strong = flutterCheck(r, fast)[0]!;
    expect(strong.minMargin).toBeGreaterThan(weak.minMargin * 5);
    expect(strong.safe).toBe(true);
  });
  it('finds a thickness that fixes a flutter problem', () => {
    const r = defaultRocket();
    const fin = finOf(r);
    fin.material = 'balsa'; fin.thickness = 0.0015; fin.span *= 3;
    const flight = simulateFlight(r, { ...DEFAULT_FLIGHT });
    const before = flutterCheck(r, flight)[0]!;
    if (before.minMargin < 1.6) {
      const t = thicknessForFlutter(r, fin.id, flight, 1.6);
      expect(t === null || t > fin.thickness).toBe(true);
    }
  });
});

describe('fin strength and parachute load', () => {
  it('thicker fins are stronger, and the stress is plausible', () => {
    const r = defaultRocket();
    const flight = simulateFlight(r, { ...DEFAULT_FLIGHT });
    const a = finStrengthCheck(r, flight)[0]!;
    finOf(r).thickness *= 2;
    const b = finStrengthCheck(r, flight)[0]!;
    expect(b.safetyFactor).toBeGreaterThan(a.safetyFactor * 3.5); // bending strength grows with thickness squared
    expect(a.rootStress).toBeGreaterThan(1e3);
    expect(a.peakQ).toBeGreaterThan(1000);
  });
  it('estimates the load when the parachute opens', () => {
    const r = defaultRocket();
    const flight = simulateFlight(r, { ...DEFAULT_FLIGHT });
    const s = shockLoad(r, flight)!;
    expect(s.force).toBeGreaterThan(0);
    expect(s.recommended).toBeGreaterThanOrEqual(100);
    const early = defaultRocket();
    (early.stages[0]!.components[1]!.children.find((c) => c.type === 'parachute') as { deploy: unknown }).deploy = { event: 'timer', value: 1.5 };
    const hard = shockLoad(early, simulateFlight(early, { ...DEFAULT_FLIGHT }))!;
    expect(hard.force).toBeGreaterThan(s.force * 5); // opening at high speed hits much harder
  });
});

describe('certification', () => {
  it('classifies motors by total impulse', () => {
    expect(certificationFor(defaultRocket())!.category).toBe('model');
    expect(certificationFor(defaultRocket())!.level).toBe('none');
    const cases: Array<[string, string, string]> = [['Cesaroni', 'H123', 'L1'], ['AeroTech', 'I1299', 'L1']];
    for (const [maker, name, level] of cases) {
      const m = MOTORS.find((x) => x.maker === maker && x.name === name);
      if (!m) continue;
      const r = withMotor(name, maker);
      expect(certificationFor(r)!.level).toBe(level);
      expect(certificationFor(r)!.needsCertification).toBe(true);
    }
    const big = MOTORS.find((m) => m.impNs > 640 && m.impNs < 5000)!;
    const rb = withMotor(big.name, big.maker);
    expect(certificationFor(rb)!.level).toBe('L2');
    const huge = MOTORS.find((m) => m.impNs > 5120 && m.impNs < 40000)!;
    expect(certificationFor(withMotor(huge.name, huge.maker))!.level).toBe('L3');
    expect(findMotor('Estes', 'C6')).toBeTruthy();
  });
});

describe('checklist', () => {
  it('is built from the design and marks the critical items', () => {
    const r = defaultRocket();
    const sections = buildChecklist(r, { windSpeed: 4, fieldRadius: 150 });
    const all = sections.flatMap((s) => s.items);
    expect(sections.map((s) => s.title)).toEqual(['Build and weigh', 'Recovery', 'Weather and field', 'On the pad', 'Safety']);
    expect(all.some((i) => /ejection delay/i.test(i.text))).toBe(true);
    expect(all.some((i) => /Estes C6/.test(i.text))).toBe(true);
    expect(all.some((i) => /300 m across/.test(i.text))).toBe(true);
    expect(all.filter((i) => i.critical).length).toBeGreaterThanOrEqual(6);
    expect(new Set(all.map((i) => i.id)).size).toBe(all.length); // ids are unique so ticks can be remembered
  });
  it('adds certification and flutter items when they apply', () => {
    const r = withMotor('H123', 'Cesaroni');
    const text = buildChecklist(r, { flutter: [{ finId: 'x', finName: 'f', material: 'balsa', minMargin: 0.9, atTime: 1, atAltitude: 1, speedThen: 1, flutterThen: 1, safe: false, note: '' }] }).flatMap((s) => s.items).map((i) => i.text).join(' | ');
    expect(text).toMatch(/L1 certification/);
    expect(text).toMatch(/flutter/i);
  });
});
