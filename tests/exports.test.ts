import { describe, expect, it } from 'vitest';
import { analyze } from '../src/engine/analysis';
import { designDrawing, outlineSvg } from '../src/engine/drawing';
import { buildGuide } from '../src/engine/guide';
import { gliderExample } from '../src/engine/examples';
import { exportObj, modelParts } from '../src/engine/io/objExport';
import { exportRasAero } from '../src/engine/io/rasaeroExport';
import { exportRockSim } from '../src/engine/io/rocksimExport';
import { densityOf, type FinSet } from '../src/engine/model';
import { shellVolume } from '../src/engine/stl';
import { everything, starter, twoStage } from './helpers/showcase';

/** Opening and closing tags pair up, and nothing in it is not a number. */
function wellFormed(xml: string): void {
  const stack: string[] = [];
  for (const m of xml.matchAll(/<(\/?)([A-Za-z][\w:-]*)([^>]*?)(\/?)>/g)) { if (m[1]) expect(stack.pop()).toBe(m[2]); else if (!m[4]) stack.push(m[2]!); }
  expect(stack).toEqual([]); expect(xml).not.toMatch(/NaN|Infinity|undefined/);
}
const all = () => [starter('mini'), starter('classic'), starter('l1'), twoStage(), everything()];
/** Every edge of a closed solid is used once in each direction. */
const closed = (s: number[]) => { const e = new Map<string, number>(), k = (i: number) => [0, 1, 2].map((q) => s[i + q]!.toFixed(4)).join(); for (let i = 0; i < s.length; i += 9) for (const [a, b] of [[0, 3], [3, 6], [6, 0]] as const) { const p = k(i + a), q = k(i + b); if (p === q) continue; e.set(`${p}|${q}`, (e.get(`${p}|${q}`) ?? 0) + 1); } return [...e].every(([q, n]) => { const [a, b] = q.split('|'); return e.get(`${b}|${a}`) === n; }); };

describe('files for other programs', () => {
  it('RockSim and RASAero II files are whole, with names made safe', () => {
    for (const r of all()) { r.name = 'A & B <3 "test"'; wellFormed(exportRockSim(r).text); const c = exportRasAero(r); expect('text' in c).toBe(true); if ('text' in c) wellFormed(c.text); }
  });
  it('says what RASAero II has no room for, and refuses what it cannot hold', () => {
    const c = exportRasAero(everything()); if (!('text' in c)) throw new Error(c.reason);
    expect(c.notes.join(' ')).toMatch(/pods/); expect(c.notes.join(' ')).toMatch(/cant/i);
    const r = starter('classic'); r.stages[0]!.components.shift(); expect(exportRasAero(r)).toHaveProperty('reason');
  });
  it('the 3D model is made of closed solids with the volume the parts have', () => {
    for (const r of all()) for (const p of modelParts(r)) for (const s of p.shells) { expect(closed(s), p.name).toBe(true); expect(shellVolume(s), p.name).toBeGreaterThan(0); }
    const r = starter('classic'), a = analyze(r), parts = modelParts(r), vol = (n: string) => parts.filter((p) => p.name.startsWith(n)).reduce((s, p) => s + p.shells.reduce((q, z) => q + shellVolume(z), 0), 0) / 1e9;
    for (const c of r.stages[0]!.components) if (c.type === 'tube') expect(vol(c.name) / (a.parts.find((p) => p.id === c.id)!.mass / densityOf(c))).toBeCloseTo(1, 2);
    const fins = r.stages[0]!.components.flatMap((p) => p.children).find((c): c is FinSet => c.type === 'fins')!;
    expect(vol(fins.name) / (fins.count * ((fins.rootChord + fins.tipChord) / 2) * fins.span * fins.thickness)).toBeCloseTo(1, 1);
  });
  it('writes the 3D model nose up, in millimetres, one object for each part', () => {
    const r = everything(), obj = exportObj(r), vs = [...obj.matchAll(/^v (\S+) (\S+) (\S+)$/gm)].map((m) => [+m[1]!, +m[2]!, +m[3]!]), a = analyze(r);
    const names = [...obj.matchAll(/^o (.+)$/gm)].map((m) => m[1]!); expect(new Set(names).size).toBe(names.length); expect(names.length).toBeGreaterThan(15);
    const top = Math.max(...vs.map((v) => v[1]!)), nose = vs.filter((v) => v[1]! > top - 0.01); expect(top).toBeGreaterThanOrEqual(a.length * 1000 - 0.01); expect(nose.every((v) => Math.hypot(v[0]!, v[2]!) < 1)).toBe(true);
    for (const m of obj.matchAll(/^f (\d+) (\d+) (\d+)$/gm)) for (const k of [1, 2, 3]) expect(+m[k]! <= vs.length && +m[k]! > 0).toBe(true);
  });
  it('outlines are drawn at their true size', () => {
    const svg = outlineSvg([[[0, 0], [54.5, 0], [40, 30]]], 'Fin'); wellFormed(svg.replace(/^<\?.*\?>/, ''));
    expect(svg).toContain('width="58.5mm" height="34mm" viewBox="0 0 58.5 34"');
    for (const p of buildGuide(everything()).parts) if (p.dxf) { expect(p.outline, p.title).toBeDefined(); wellFormed(p.outline!.text.replace(/^<\?.*\?>/, '')); }
  });
  it('the design drawing fits its sheet for rockets of every size', () => {
    for (const r of all()) {
      const svg = designDrawing(r, '2026-12-30'); wellFormed(svg.replace(/^<\?.*\?>/, ''));
      for (const m of svg.matchAll(/[ML](-?[\d.]+) (-?[\d.]+)/g)) { expect(+m[1]!).toBeGreaterThan(10); expect(+m[1]!).toBeLessThan(410); expect(+m[2]!).toBeGreaterThan(10); expect(+m[2]!).toBeLessThan(195); }
    }
  });
  it('knows a glider: seen from above on the drawing, its real wing in the 3D model, and no RASAero II file', () => {
    const r = gliderExample(), wing = r.stages[0]!.components.flatMap((p) => p.children).find((c): c is FinSet => c.type === 'fins' && c.glide === 'wing')!, svg = designDrawing(r, '2026-12-30');
    wellFormed(svg.replace(/^<\?.*\?>/, '')); expect(svg).toMatch(/[\d.]+ wide</);
    for (const m of svg.matchAll(/[ML](-?[\d.]+) (-?[\d.]+)/g)) { expect(+m[1]!).toBeGreaterThan(10); expect(+m[1]!).toBeLessThan(410); expect(+m[2]!).toBeGreaterThan(10); expect(+m[2]!).toBeLessThan(195); }
    const halves = modelParts(r).filter((p) => p.name.startsWith(wing.name)); expect(halves.map((p) => p.name)).toEqual([`${wing.name} right`, `${wing.name} left`]);
    const xs = halves.map((p) => p.shells[0]!.filter((_, i) => i % 3 === 0)), ys = halves.flatMap((p) => p.shells[0]!.filter((_, i) => i % 3 === 1));
    expect(Math.max(...xs[0]!)).toBeGreaterThan(wing.span * 950); expect(Math.min(...xs[1]!)).toBeCloseTo(-Math.max(...xs[0]!), 1); // a left and a right half
    expect(Math.max(...ys)).toBeGreaterThan(wing.span * 1000 * Math.sin(((wing.dihedral ?? 0) * Math.PI) / 180) * 0.9); // with raised tips
    expect(exportObj(r)).not.toMatch(/NaN|Infinity/); expect(exportRasAero(r)).toHaveProperty('reason'); expect(exportRockSim(r).notes.join(' ')).toMatch(/glider/);
  });
});
