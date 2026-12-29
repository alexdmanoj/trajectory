import { describe, expect, it } from 'vitest';
import { boostersExample, twoStageExample } from '../src/engine/examples';
import { STARTERS, buildStarter } from '../src/engine/starters';
import { DEFAULT_PRINT, printPieces, type Shell } from '../src/engine/stl';
import { designGap, fitNewSet } from '../src/engine/strapon';
import { makeStrapOn, type BodyTube, type Rocket, type StrapOn } from '../src/engine/model';
import { diagnose } from '../src/engine/doctor';
import { simulateFlight } from '../src/engine/flight';
import { Solids, type V3 } from './helpers/printaudit';

const tube = (r: Rocket) => r.stages[0]!.components.find((c): c is BodyTube => c.type === 'tube')!;
const setOf = (r: Rocket) => r.stages.flatMap((s) => s.components.flatMap((p) => p.children)).find((c): c is StrapOn => c.type === 'strapon')!;
const withSet = (mode: 'booster' | 'pod', count: number, k: number): Rocket => {
  const r = buildStarter(STARTERS[k]!), set = makeStrapOn(mode, tube(r).outerDiameter);
  set.count = count; tube(r).children.push(set); fitNewSet(r, set);
  return r;
};

/** Points all over the skin of a solid: every corner, and the middle of every face. */
function* skin(s: Shell): Generator<V3> {
  for (let i = 0; i < s.length; i += 9) {
    yield [s[i]!, s[i + 1]!, s[i + 2]!];
    yield [(s[i]! + s[i + 3]! + s[i + 6]!) / 3, (s[i + 1]! + s[i + 4]! + s[i + 7]!) / 3, (s[i + 2]! + s[i + 5]! + s[i + 8]!) / 3];
  }
}

/**
 * Put the printed pieces together in rocket coordinates (z up, 0 at the nose tip) and count the points of one that lie inside the other, with the
 * booster pushed `out` mm away from the body and `back` mm toward the tail.
 */
function clash(r: Rocket, which: number, out: number, back: number): number {
  const { hosts, mounts } = printPieces(r, DEFAULT_PRINT);
  const m = mounts[0]!, phi = m.angles[which]!, turn = phi + Math.PI - m.psi, d = m.dist + out;
  const core = new Solids(hosts.flatMap((h) => h.piece.shells.map((s) => s.map((v, i) => (i % 3 === 2 ? v - h.zRef : v)))));
  const c = Math.cos(turn), n = Math.sin(turn);
  const boost = m.hosts.flatMap((h) => h.piece.shells.map((s) => {
    const t: number[] = [];
    for (let i = 0; i < s.length; i += 3) t.push(s[i]! * c - s[i + 1]! * n + d * Math.cos(phi), s[i]! * n + s[i + 1]! * c + d * Math.sin(phi), s[i + 2]! - (h.zRef + m.dx) - back);
    return t;
  }));
  let hits = 0;
  for (const s of boost) for (const p of skin(s)) if (core.inside(p).size) hits++;
  const bs = new Solids(boost);
  for (const h of hosts) for (const s of h.piece.shells) for (const p of skin(s)) if (Math.hypot(p[0] - d * Math.cos(phi), p[1] - d * Math.sin(phi)) < 45 && bs.inside([p[0], p[1], p[2] - h.zRef]).size) hits++;
  return hits;
}

describe('the print kit of a rocket with boosters', () => {
  it('prints every booster, in full, and says which is which', () => {
    const r = boostersExample(), { pieces, warnings } = printPieces(r, DEFAULT_PRINT);
    for (const part of ['Booster nose', 'fin can', 'motor cap']) for (const i of [1, 2]) expect(pieces.filter((p) => p.name.startsWith('Strap-on boosters:') && p.name.includes(part) && p.name.endsWith(`booster ${i} of 2`)), `${part} ${i}`).toHaveLength(1);
    expect(warnings).toEqual([]);
  });
  for (const [name, make] of [['two boosters', boostersExample], ['three boosters on a small rocket', () => withSet('booster', 3, 1)], ['two pods', () => withSet('pod', 2, 3)]] as const) {
    it(`${name}: the block slides onto the rail from behind, cannot be pulled off sideways, and cannot go too far forward`, () => {
      const r = make(), { mounts } = printPieces(r, DEFAULT_PRINT);
      expect(mounts).toHaveLength(1);
      expect(mounts[0]!.z1 - mounts[0]!.z0).toBeGreaterThanOrEqual(15);
      for (let k = 0; k < mounts[0]!.angles.length; k++) expect(clash(r, k, 0, 0.3), `booster ${k + 1} in place`).toBe(0);
      const len = mounts[0]!.z1 - mounts[0]!.z0;
      for (const back of [3, len * 0.4, len * 0.7, len + 1]) expect(clash(r, 0, 0, back), `${back} mm on the way off`).toBe(0);
      expect(clash(r, 0, 2, 0.3), 'pulled outward').toBeGreaterThan(0);
      expect(clash(r, 0, 0, -1.5), 'pushed forward past the stop').toBeGreaterThan(0);
    });
  }
  it('joins two stages with a tube on the upper motor cap, and says so when it cannot', () => {
    const r = twoStageExample(), a = printPieces(r, DEFAULT_PRINT);
    expect(a.pieces.filter((p) => /stage joint/.test(p.name))).toHaveLength(1);
    expect(a.warnings).toEqual([]);
    const wide = twoStageExample(); for (const c of wide.stages[1]!.components) if (c.type === 'tube') c.outerDiameter = 0.05;
    const b = printPieces(wide, DEFAULT_PRINT);
    expect(b.pieces.some((p) => /stage joint/.test(p.name))).toBe(false);
    expect(b.warnings.join(' ')).toMatch(/Nothing in the print joins Booster to Sustainer/);
  });
});

describe('where boosters go', () => {
  it('puts new boosters clear of the fins and the launch rod on every starter rocket', () => {
    STARTERS.forEach((st, k) => { for (const n of [2, 3]) { const r = withSet('booster', n, k); const p = printPieces(r, DEFAULT_PRINT); expect(designGap(r, setOf(r))!, `${st.id} with ${n}`).toBeGreaterThan(-0.1); expect(p.warnings.filter((w) => /run into|turned/.test(w)), `${st.id} with ${n}`).toEqual([]); } });
  });
  it('points out boosters that pass through a fin', () => {
    const r = boostersExample();
    expect(diagnose(r, simulateFlight(r)).some((i) => i.id.startsWith('clash-'))).toBe(false);
    setOf(r).offset = 0;
    expect(designGap(r, setOf(r))!).toBeLessThan(-5);
    expect(diagnose(r, simulateFlight(r)).some((i) => i.id.startsWith('clash-'))).toBe(true);
  });
});
