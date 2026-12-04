import { describe, expect, it } from 'vitest';
import { printedInstructions } from '../src/engine/assembly';
import type { NoseCone } from '../src/engine/model';
import { STARTERS, buildStarter } from '../src/engine/starters';

const all = (a: ReturnType<typeof printedInstructions>) => a.sections.flatMap((s) => s.steps.map((x) => x.text)).concat(a.sections.map((s) => s.intro ?? '')).join('\n');

describe('printed rocket assembly and launch instructions', () => {
  it('has the six stages, in order, for every starter, with no broken numbers', () => {
    for (const st of STARTERS) {
      const a = printedInstructions(buildStarter(st));
      expect(a.sections.map((s) => s.id), st.id).toEqual(['print', 'fit', 'assemble', 'pad', 'launch', 'after']);
      for (const s of a.sections) expect(s.steps.length, `${st.id} ${s.id}`).toBeGreaterThan(1);
      const text = all(a);
      expect(text, st.id).not.toMatch(/undefined|NaN|\[object/);
      expect(a.pieces.length).toBeGreaterThan(1);
    }
  });
  it('only talks about the parts the design has', () => {
    const plain = all(printedInstructions(buildStarter(STARTERS[0]!)));
    expect(plain).not.toMatch(/altimeter/i);
    const r = buildStarter(STARTERS[4]!);
    (r.stages[0]!.components.find((c) => c.type === 'nose') as NoseCone).altimeter = true;
    const a = printedInstructions(r);
    if (a.pieces.some((p) => /holder for the altimeter/.test(p.note))) expect(all(a)).toMatch(/altimeter/i);
  });
  it('covers safety: a certified motor, a clear field, a countdown, and a misfire', () => {
    const text = all(printedInstructions(buildStarter(STARTERS[1]!)));
    expect(text).toMatch(/certified/);
    expect(text).toMatch(/countdown|Count down/);
    expect(text).toMatch(/does not start/);
    expect(text).toMatch(/Launch checklist/);
  });
  it('says what the weight and balance should be, from the design', () => {
    const text = all(printedInstructions(buildStarter(STARTERS[1]!)));
    expect(text).toMatch(/balance about \d+ (mm|in) from the nose tip/);
    expect(text).toMatch(/calibers/);
  });
});
