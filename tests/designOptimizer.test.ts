import { describe, expect, it } from 'vitest';
import { analyze } from '../src/engine/analysis';
import { limitsFrom, measureDesign, optimizeDesign, optVars } from '../src/engine/designOptimizer';
import { DEFAULT_FLIGHT, simulateFlight } from '../src/engine/flight';
import { buildStarter, STARTERS } from '../src/engine/starters';

const starter = (id: string) => buildStarter(STARTERS.find((s) => s.id === id)!), limits = limitsFrom();
const usual = (r: ReturnType<typeof starter>) => optVars(r).filter((v) => v.usual).map((v) => v.id);

describe('optimizer for the user\'s own design', () => {
  it('flies higher, stays inside every limit, and leaves the original alone', () => {
    for (const id of ['classic', 'mid']) {
      const r = starter(id), was = JSON.stringify(r), t = performance.now();
      const o = optimizeDesign({ rocket: r, vars: usual(r), goal: { kind: 'height' }, limits, flight: { ...DEFAULT_FLIGHT, windSpeed: 2 }, budget: 400 });
      console.log(`${id}: ${o.before.apogee.toFixed(0)} -> ${o.after.apogee.toFixed(0)} m, margin ${o.after.margin.toFixed(2)}, flutter ${o.after.flutter?.toFixed(2)}, rail ${o.after.rail.toFixed(1)}, ${o.flights} flights in ${((performance.now() - t) / 1000).toFixed(1)} s; ${o.changes.map((c) => `${c.id.slice(0, 9)} ${(c.from * 1000).toFixed(1)}>${(c.to * 1000).toFixed(1)}`).join(', ')}; ${o.after.breaks.join(' ')}`);
      expect(JSON.stringify(r)).toBe(was);
      expect(o.better).toBe(true); expect(o.after.breaks).toEqual([]);
      expect(o.after.apogee).toBeGreaterThan(o.before.apogee * 1.02);
      const again = simulateFlight(o.rocket, { ...DEFAULT_FLIGHT, windSpeed: 2 }), a = analyze(o.rocket);
      expect(again.apogee).toBeCloseTo(o.after.apogee, 6); // the figures it reports are those of the design it hands over
      expect(a.margin).toBeGreaterThanOrEqual(limits.minMargin); expect(a.margin).toBeLessThanOrEqual(limits.maxMargin);
    }
  }, 180000);
  it('hits a target height', () => {
    const r = starter('classic'), want = simulateFlight(r, DEFAULT_FLIGHT).apogee * 0.85;
    const o = optimizeDesign({ rocket: r, vars: usual(r), goal: { kind: 'target', metres: want }, limits, flight: DEFAULT_FLIGHT, budget: 400 });
    expect(Math.abs(o.after.apogee - want) / want).toBeLessThan(0.01); expect(o.after.breaks).toEqual([]);
  }, 120000);
  it('makes an unstable design stable', () => {
    const r = starter('classic');
    for (const p of r.stages[0]!.components) for (const c of p.children) if (c.type === 'fins') { c.span *= 0.45; c.rootChord *= 0.6; c.tipChord *= 0.6; }
    expect(measureDesign(r, DEFAULT_FLIGHT, limits, false).penalty).toBeGreaterThan(0);
    const o = optimizeDesign({ rocket: r, vars: usual(r), goal: { kind: 'height' }, limits, flight: DEFAULT_FLIGHT, budget: 500 });
    expect(o.after.breaks).toEqual([]); expect(o.better).toBe(true);
  }, 120000);
  it('never shortens the body past what is inside it, and picks the smoothest finish when height is all that counts', () => {
    const r = starter('classic'), o = optimizeDesign({ rocket: r, vars: ['tube-length', 'finish', 'nose-shape'], goal: { kind: 'height' }, limits: { ...limits, minMargin: 0.5, maxMargin: 5 }, flight: DEFAULT_FLIGHT, budget: 300 });
    const a = analyze(o.rocket), body = o.rocket.stages[0]!.components[1]!, box = a.layout[body.id]!;
    for (const c of body.children) { const p = a.parts.find((q) => q.id === c.id)!; expect(p.x).toBeGreaterThanOrEqual(box.x - 1e-4); }
    expect(o.rocket.stages[0]!.components[0]!.finish).toBe('polished');
  }, 120000);
  it('says so when there is nothing to gain or nothing to change', () => {
    const r = starter('classic'), o = optimizeDesign({ rocket: r, vars: [], goal: { kind: 'height' }, limits, flight: DEFAULT_FLIGHT });
    expect(o.changes).toEqual([]); expect(o.better).toBe(false);
  });
  it('keeps the landing speed limit in the warm, thin air of an applied forecast', () => {
    const windProfile = [0, 10, 120, 400, 1500].map((z, i) => ({ z, speed: 2 + i, toDeg: 70 + 15 * i })), flight = { ...DEFAULT_FLIGHT, windSpeed: 2, windProfile, surface: { T0: 313, p0: 75000 } };
    const r = starter('classic'), lim = limitsFrom(), vars = optVars(r).filter((v) => /^(span|chute)/.test(v.id)).map((v) => v.id); expect(vars).toHaveLength(2);
    const g = optimizeDesign({ rocket: r, vars, goal: { kind: 'light' }, limits: lim, flight, budget: 150 }), f = simulateFlight(g.rocket, flight);
    expect(g.after.apogee).toBeCloseTo(f.apogee, 6); // the numbers it shows are the ones the rest of the app gets in that forecast
    expect(g.after.breaks).toEqual([]); expect(f.descentSpeed).toBeLessThanOrEqual(lim.maxDescent); expect(f.descentSpeed).toBeGreaterThan(lim.maxDescent - 0.7);
  });
});
