import { describe, expect, it } from 'vitest';
import { simulateFlight, DEFAULT_FLIGHT } from '../src/engine/flight';
import { analyze } from '../src/engine/analysis';
import { rangeFor } from '../src/engine/limits';
import { walk, type ComponentType, type Rocket } from '../src/engine/model';
import { useDesign } from '../src/store/design';
import { rng } from './helpers/designs';

/** Random sequences of the things a person does in the editor: nothing may throw and the design must stay sound. */
const TYPES: ComponentType[] = ['nose', 'tube', 'transition', 'fins', 'lug', 'railbutton', 'tubefins', 'ring', 'innertube', 'mass', 'parachute', 'motor', 'strapon'];

const ids = (r: Rocket): string[] => [...r.stages.map((s) => s.id), ...Array.from(walk(r)).map((e) => e.c.id)];

describe('editor actions in any order', () => {
  it('300 random actions keep the design valid, and undo and redo walk back and forth', () => {
    const g = rng(42);
    const d = useDesign.getState();
    d.reset();
    for (let step = 0; step < 300; step++) {
      const s = useDesign.getState();
      const all = Array.from(walk(s.rocket)).map((e) => e.c.id);
      const pick = () => all[Math.floor(g() * all.length)];
      const roll = g();
      if (roll < 0.25) s.add(TYPES[Math.floor(g() * TYPES.length)]!, g() < 0.5 ? pick() : undefined);
      else if (roll < 0.35) s.addStage();
      else if (roll < 0.45 && all.length > 3) s.remove(pick()!);
      else if (roll < 0.55) s.duplicate(pick()!);
      else if (roll < 0.62) s.move(pick()!, g() < 0.5 ? -1 : 1);
      else if (roll < 0.68) s.reorder(pick()!, Math.floor(g() * 4));
      else if (roll < 0.78) s.undo();
      else if (roll < 0.82) s.redo();
      else if (roll < 0.88) s.select(pick() ?? null);
      else {
        const id = pick(); if (!id) continue;
        const e = Array.from(walk(s.rocket)).find((x) => x.c.id === id)!;
        const nums = Object.entries(e.c).filter(([, v]) => typeof v === 'number').map(([k]) => k);
        if (!nums.length) continue;
        const k = nums[Math.floor(g() * nums.length)]!;
        const rg = rangeFor((e.c as { type: ComponentType }).type, k);
        s.edit(id, { [k]: rg ? (g() < 0.5 ? rg.min : rg.max) : g() });
      }
      const r = useDesign.getState().rocket;
      expect(r.stages.length).toBeGreaterThan(0);
      const all2 = ids(r);
      expect(new Set(all2).size, `unique ids at step ${step}`).toBe(all2.length);
      const a = analyze(r);
      expect(Number.isFinite(a.mass) && Number.isFinite(a.cg), `finite at step ${step}`).toBe(true);
      if (step % 25 === 0) simulateFlight(r, { ...DEFAULT_FLIGHT, apogeeOnly: true });
    }
    // all the way back, and forward again
    let n = 0; while (useDesign.getState().past.length && n++ < 1000) useDesign.getState().undo();
    expect(useDesign.getState().past.length).toBe(0);
    n = 0; while (useDesign.getState().future.length && n++ < 1000) useDesign.getState().redo();
    expect(useDesign.getState().future.length).toBe(0);
  }, 300000);
});
