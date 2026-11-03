import { describe, expect, it } from 'vitest';
import { analyze } from '../src/engine/analysis';
import { EXAMPLES } from '../src/engine/examples';
import type { StrapOn } from '../src/engine/model';

describe('strap-on sets move as one piece', () => {
  it('fins and motor keep their place relative to the pod tube when the set is moved', () => {
    for (const ex of EXAMPLES) {
      const r = ex.build();
      const body = r.stages[0]!.components[0]!;
      const so = [...r.stages.flatMap((s) => s.components.flatMap((p) => p.children))].find((c): c is StrapOn => c.type === 'strapon');
      if (!so) continue;
      const gaps = () => { const a = analyze(r); const tube = so.components.find((p) => p.type === 'tube')!; return so.components.flatMap((p) => p.children).map((ch) => a.parts.find((q) => q.id === ch.id)!.x - a.layout[tube.id]!.x); };
      const before = gaps();
      so.offset = (so.offset ?? 0) + 0.05;
      const after = gaps();
      expect(after.map((v) => +v.toFixed(6))).toEqual(before.map((v) => +v.toFixed(6)));
      void body;
    }
  });
});

describe('adding to a strap-on set', () => {
  it('a fin added with the set selected goes on the set\'s own tube', async () => {
    const { useDesign } = await import('../src/store/design');
    const st = useDesign.getState();
    st.add('strapon', undefined, { mode: 'pod', name: 'Pods' });
    const id = useDesign.getState().selectedId!;
    useDesign.getState().add('fins', id);
    const r = useDesign.getState().rocket;
    const so = r.stages.flatMap((s) => s.components.flatMap((p) => p.children)).find((c): c is StrapOn => c.type === 'strapon' && c.id === id)!;
    expect(so.components.flatMap((p) => p.children).some((c) => c.type === 'fins')).toBe(true);
  });
});
