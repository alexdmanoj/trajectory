import { describe, expect, it } from 'vitest';
import { limitsFrom, optimizeDesign, optVars } from '../src/engine/designOptimizer';
import { DEFAULT_FLIGHT } from '../src/engine/flight';
import { buildStarter, STARTERS } from '../src/engine/starters';
import { haveOpenRocket, pct, runOpenRocket } from './helpers/orcheck';

/** A design the optimizer made must really fly higher, also in OpenRocket: otherwise it would only have found a weak spot in our own sums. Skipped without OpenRocket. */
describe.skipIf(!haveOpenRocket)('optimized designs, flown by OpenRocket 24.12', () => {
  it('gain the height the optimizer says they do', () => {
    const flight = { ...DEFAULT_FLIGHT, idealStability: true }, cond = { railLength: 1, windSpeed: 0, launchAngle: 0 };
    const made = STARTERS.slice(0, 4).map((s) => { const r = buildStarter(s); return { id: s.id, r, o: optimizeDesign({ rocket: r, vars: optVars(r).filter((v) => v.usual).map((v) => v.id), goal: { kind: 'height' }, limits: limitsFrom(), flight, budget: 350 }) }; });
    const or = runOpenRocket(made.flatMap((m) => [{ rocket: m.r, cond }, { rocket: m.o.rocket, cond }]));
    const rows = made.map((m, i) => { const a = or[2 * i]!, b = or[2 * i + 1]!, ours = pct(m.o.after.apogee, m.o.before.apogee), theirs = pct(b.apogee, a.apogee); return { row: `${m.id.padEnd(8)} Trajectory ${m.o.before.apogee.toFixed(0)} -> ${m.o.after.apogee.toFixed(0)} m (+${ours.toFixed(1)}%), OpenRocket ${a.apogee.toFixed(0)} -> ${b.apogee.toFixed(0)} m (+${theirs.toFixed(1)}%), its stability ${b.stability0.toFixed(2)}`, ours, theirs, margin: b.stability0 }; });
    console.log(rows.map((r) => r.row).join('\n'));
    for (const r of rows) { expect(r.theirs).toBeGreaterThan(0); expect(Math.abs(r.theirs - r.ours)).toBeLessThan(3); expect(r.margin).toBeGreaterThan(0.95); }
  }, 300000);
});
