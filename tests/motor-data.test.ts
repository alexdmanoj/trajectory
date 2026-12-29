import { describe, expect, it } from 'vitest';
import { MOTORS } from '../src/engine/motors';

describe('motor catalog integrity', () => {
  it('every motor has every number the screens show, all finite and positive', () => {
    const bad: string[] = [];
    for (const m of MOTORS) {
      for (const k of ['dia', 'len', 'avgN', 'maxN', 'impNs', 'burn', 'totG', 'propG'] as const) if (!Number.isFinite(m[k]) || m[k] <= 0) bad.push(`${m.maker} ${m.name}: ${k} = ${m[k]}`);
      if (!m.curve.length) bad.push(`${m.maker} ${m.name}: no thrust curve`);
      if (typeof m.delays !== 'string' || typeof m.name !== 'string' || typeof m.cls !== 'string') bad.push(`${m.maker} ${m.name}: text field missing`);
      if (m.curve.some(([t, f]) => !Number.isFinite(t) || !Number.isFinite(f) || f < 0)) bad.push(`${m.maker} ${m.name}: bad curve point`);
      if (m.curve.some((p, i) => i > 0 && p[0] < m.curve[i - 1]![0])) bad.push(`${m.maker} ${m.name}: curve goes back in time`);
    }
    expect(bad.slice(0, 10)).toEqual([]);
  });
  it('the peak thrust shown is the peak of the curve, and total impulse agrees with the curve to within 12%', () => {
    const off: string[] = [];
    for (const m of MOTORS) {
      expect(m.maxN, `${m.maker} ${m.name}`).toBeCloseTo(Math.max(...m.curve.map((p) => p[1])), 6);
      let imp = 0; for (let i = 1; i < m.curve.length; i++) imp += ((m.curve[i]![1] + m.curve[i - 1]![1]) / 2) * (m.curve[i]![0] - m.curve[i - 1]![0]);
      if (Math.abs(imp - m.impNs) / m.impNs > 0.12) off.push(`${m.maker} ${m.name}: curve ${imp.toFixed(1)} vs listed ${m.impNs} N·s`);
    }
    expect(off.slice(0, 8)).toEqual([]);
  });

  it('puts the smallest motors in their own class, not under A', () => {
    const cls = (maker: string, name: string) => MOTORS.filter((m) => m.maker === maker && m.name === name).map((m) => m.cls);
    expect(new Set(cls('Quest', '1/8A0.3'))).toEqual(new Set(['1/8A']));
    expect(cls('Estes', '1/4A3')).toEqual(['1/4A']);
    expect(cls('Estes', '1/2A3')).toEqual(['1/2A']);
    expect(cls('Estes', '1/2A6')).toEqual(['1/2A']);
    for (const m of MOTORS) if (m.name.includes('/')) expect(m.name.startsWith(m.cls), `${m.maker} ${m.name} is filed under ${m.cls}`).toBe(true);
    for (const m of MOTORS) if (m.cls === 'A') expect(m.name.startsWith('A'), `${m.maker} ${m.name} is filed under A`).toBe(true);
  });
});
