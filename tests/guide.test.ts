import { describe, expect, it } from 'vitest';
import { buildGuide, CAD_APPS } from '../src/engine/guide';
import { EXAMPLES } from '../src/engine/examples';

describe('modelling guide', () => {
  it('builds for every example without bad numbers', () => {
    for (const ex of EXAMPLES) for (const app of CAD_APPS) {
      const g = buildGuide(ex.build(), app.id);
      expect(g.parts.length).toBeGreaterThan(2);
      const all = JSON.stringify(g);
      expect(all).not.toMatch(/NaN|undefined|Infinity/);
      for (const p of g.parts) { expect(p.dims.length).toBeGreaterThan(0); expect(p.real.length).toBeGreaterThan(0); expect(p.cad.length).toBeGreaterThan(0); }
    }
  });
  it('gives the nose cone outline as a closed DXF in mm', () => {
    const g = buildGuide(EXAMPLES[0]!.build());
    const nose = g.parts.find((p) => p.kind === 'Nose cone')!;
    expect(nose.dxf!.text).toContain('$INSUNITS');
    expect(nose.table!.rows.length).toBe(25);
    expect(+nose.table!.rows.at(-1)![1]!).toBeCloseTo(+nose.dims[0]!.value.split(' ')[0]!, 1);
  });
});
