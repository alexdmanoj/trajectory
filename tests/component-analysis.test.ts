import { describe, expect, it } from 'vitest';
import { componentAnalysis, dragCurve } from '../src/engine/componentAnalysis';
import { makeDragModel } from '../src/engine/drag';
import { makeComponent, type Child } from '../src/engine/model';
import { buildStarter, STARTERS } from '../src/engine/starters';

describe('component analysis', () => {
  const rocket = () => { const r = buildStarter(STARTERS[3]!); r.stages[0]!.components[1]!.children.push(makeComponent('railbutton') as Child); return r; };
  it('the drag shares of the components add up to the rocket total, at several speeds', () => {
    const r = rocket();
    for (const mach of [0.05, 0.3, 0.8, 1.5, 2.5]) {
      const a = componentAnalysis(r, mach);
      const sum = a.rows.reduce((t, x) => t + x.cd, 0);
      expect(sum, `Mach ${mach}`).toBeCloseTo(a.total.cd, 9);
      expect(a.total.friction + a.total.pressure).toBeCloseTo(a.total.cd, 9);
    }
  });
  it('lists every part with its mass, and the masses and lift slopes add up', () => {
    const r = rocket(); const a = componentAnalysis(r);
    expect(a.rows.length).toBeGreaterThan(5);
    expect(a.rows.reduce((t, x) => t + x.mass, 0)).toBeCloseTo(a.total.mass, 9);
    expect(a.rows.reduce((t, x) => t + x.cnAlpha, 0)).toBeCloseTo(a.total.cnAlpha, 9);
    expect(a.rows.find((x) => x.type === 'fins')!.cd).toBeGreaterThan(0);
    expect(a.rows.find((x) => x.type === 'railbutton')!.cd).toBeGreaterThan(0);
    expect(a.rows.find((x) => x.type === 'parachute')!.cd).toBe(0);
  });
  it('gives the same drag as the flight model, and a smooth curve with a transonic hump', () => {
    const r = rocket();
    const a = componentAnalysis(r, 0.4);
    const direct = makeDragModel(r)({ speed: 0.4 * 340.294, altitude: 0, mach: 0.4, density: 1.225, temperature: 288.15 });
    expect(a.total.cd).toBeCloseTo(direct, 4);
    const curve = dragCurve(r, 0, 0.1, 3, 58);
    expect(curve.every((p) => Number.isFinite(p.cd) && p.cd > 0)).toBe(true);
    const at = (m: number) => curve.reduce((b, p) => (Math.abs(p.mach - m) < Math.abs(b.mach - m) ? p : b)).cd;
    expect(at(1.1)).toBeGreaterThan(at(0.4));
    for (let i = 1; i < curve.length; i++) expect(Math.abs(curve[i]!.cd - curve[i - 1]!.cd) / curve[i - 1]!.cd).toBeLessThan(0.22);
  });
});
