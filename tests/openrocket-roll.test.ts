import { describe, expect, it } from 'vitest';
import type { FinSet, Rocket } from '../src/engine/model';
import { sampleTrack } from '../src/engine/playback';
import { buildStarter, STARTERS } from '../src/engine/starters';
import { haveOpenRocket, pct, runOpenRocketRoll, runTrajectory } from './helpers/orcheck';

/**
 * Rockets that spin because their fins are set at an angle, flown by OpenRocket 24.12 itself and by Trajectory: how fast they turn all the
 * way up, and how high they go. Needs the same three variables as tests/openrocket-roundtrip.test.ts; skipped without them.
 */
const canted = (r: Rocket, deg: number, change?: (f: FinSet) => void): Rocket => { for (const s of r.stages) for (const p of s.components) for (const c of p.children) if (c.type === 'fins') { c.cant = deg; change?.(c); } return r; };
const mid = (v: number[]) => [...v].sort((a, b) => a - b)[v.length >> 1]!;

describe.skipIf(!haveOpenRocket)('spinning rockets, flown by OpenRocket 24.12', () => {
  it('spin rate all the way up, fastest spin and height agree', () => {
    const cases = STARTERS.flatMap((s) => [
      ...[[1, 0], [3, 0], [3, 5], [-5, 4], [10, 0]].map(([deg, windSpeed]) => ({ name: `${s.id} cant ${deg}°, wind ${windSpeed}`, rocket: canted(buildStarter(s), deg!), cond: { railLength: 1, windSpeed: windSpeed!, launchAngle: 0 } })),
      { name: `${s.id} elliptical, 4 fins, cant 2°`, rocket: canted(buildStarter(s), 2, (f) => { f.shape = 'elliptical'; f.count = 4; }), cond: { railLength: 1, windSpeed: 0, launchAngle: 0 } },
    ]);
    const or = runOpenRocketRoll(cases), rows: string[] = [], rate: number[] = [], fastest: number[] = [], high: number[] = [];
    cases.forEach((c, k) => {
      const o = or[k]!, f = runTrajectory(c.rocket, c.cond, { track: true }).flight;
      if (o.error || !f.ok) { rows.push(`${c.name}: ${o.error ?? f.reason}`); return; }
      const tr = f.track!, peak = Math.max(...o.roll.map((v) => Math.abs(v ?? 0))), off: number[] = [];
      const at = (t: number) => { let i = 0; while (i < tr.t.length - 1 && tr.t[i + 1]! <= t) i++; return tr.spin![i]!; };
      o.t.forEach((t, i) => { if (o.roll[i] != null && t < Math.min(o.t[o.t.length - 1]!, f.apogeeTime) - 0.5) off.push(Math.abs(at(t) - o.roll[i]!) / peak); });
      const top = sampleTrack(tr, f.apogeeTime);
      rate.push(mid(off)); high.push(Math.abs(pct(f.apogee, o.apogee)));
      rows.push(`${c.name.padEnd(40)} spin ${f.maxSpin!.toFixed(1)} vs ${peak.toFixed(1)} rad/s (${pct(f.maxSpin!, peak).toFixed(1)}%), along the way median ${(mid(off) * 100).toFixed(1)}% worst ${(Math.max(...off) * 100).toFixed(1)}% | apogee ${f.apogee.toFixed(1)} vs ${o.apogee.toFixed(1)} (${pct(f.apogee, o.apogee).toFixed(2)}%) | top ${top.x.toFixed(1)}, ${top.y.toFixed(1)} vs ${(-o.xApogee).toFixed(1)}, ${o.yApogee.toFixed(1)} | Mach ${Math.max(...o.mach).toFixed(2)}`);
      fastest.push(Math.abs(pct(f.maxSpin!, peak)));
    });
    console.log(`\n${rows.join('\n')}\nN=${rate.length}: spin along the way median ${(mid(rate) * 100).toFixed(2)}%, fastest spin median ${mid(fastest).toFixed(2)}% worst ${Math.max(...fastest).toFixed(1)}%, apogee median ${mid(high).toFixed(2)}% worst ${Math.max(...high).toFixed(1)}%`);
    expect(rate.length).toBe(cases.length);
    expect(mid(rate)).toBeLessThan(0.02); expect(Math.max(...fastest)).toBeLessThan(4);
    expect(mid(high)).toBeLessThan(0.2); expect(Math.max(...high)).toBeLessThan(1);
    // In wind the top is not compared: OpenRocket leaves the gyroscopic term out, which is the same as giving a thin rocket the fastest of a ball, and it then drifts tens of metres sideways.
  }, 300000);
});
