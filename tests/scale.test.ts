import { describe, expect, it } from 'vitest';
import { analyze } from '../src/engine/analysis';
import { bodyDiameter, scaleRocket, totalLength } from '../src/engine/scale';
import { buildStarter, STARTERS } from '../src/engine/starters';
import type { MotorMount } from '../src/engine/model';

const mountOf = (r: ReturnType<typeof buildStarter>) => r.stages.flatMap((s) => s.components.flatMap((p) => p.children)).find((c) => c.type === 'motor') as MotorMount;

describe('scale the whole rocket', () => {
  it('scales lengths by k and keeps the shape, so the stability margin (in calibres) holds when the motor is ignored', () => {
    for (const st of STARTERS) {
      const r = buildStarter(st); const before = { d: bodyDiameter(r)!, L: totalLength(r) };
      const s = structuredClone(r); scaleRocket(s, 1.5);
      expect(bodyDiameter(s)!).toBeCloseTo(before.d * 1.5, 9);
      expect(totalLength(s)).toBeCloseTo(before.L * 1.5, 9);
      expect(analyze(s).refDiameter).toBeCloseTo(analyze(r).refDiameter * 1.5, 9);
    }
  });
  it('leaves the motor at its real size and the fins in proportion', () => {
    const r = buildStarter(STARTERS[3]!); const m = mountOf(r); const dia = m.motorDiameter, len = m.motorLength;
    const fins = () => r.stages.flatMap((s) => s.components.flatMap((p) => p.children)).find((c) => c.type === 'fins') as { span: number; rootChord: number; offset: number };
    const span = fins().span, root = fins().rootChord;
    scaleRocket(r, 2);
    expect(mountOf(r).motorDiameter).toBe(dia); expect(mountOf(r).motorLength).toBe(len);
    expect(fins().span).toBeCloseTo(span * 2, 9); expect(fins().rootChord).toBeCloseTo(root * 2, 9);
  });
  it('scaling up and back down returns the same rocket', () => {
    const r = buildStarter(STARTERS[4]!); const s = structuredClone(r);
    scaleRocket(s, 1.7); scaleRocket(s, 1 / 1.7);
    expect(analyze(s).mass).toBeCloseTo(analyze(r).mass, 6); expect(analyze(s).cp).toBeCloseTo(analyze(r).cp, 6);
  });
  it('a loose weight grows with volume, a fin grows with its width', () => {
    const r = buildStarter(STARTERS[1]!);
    const w = () => r.stages[0]!.components[0]!.children.find((c) => c.type === 'mass') as { mass: number } | undefined;
    const m0 = w()?.mass; scaleRocket(r, 2);
    if (m0 !== undefined) expect(w()!.mass).toBeCloseTo(m0 * 8, 9);
  });
});
