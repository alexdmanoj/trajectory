import { describe, expect, it } from 'vitest';
import { sampleTrack } from '../src/engine/playback';
import { buildStarter, STARTERS } from '../src/engine/starters';
import { haveOpenRocket, pct, runOpenRocket, runTrajectory } from './helpers/orcheck';

/**
 * Launch rods that lean in every direction, flown by OpenRocket 24.12 itself and by Trajectory. OpenRocket's x is east and y is north;
 * the exported wind comes from the east, so "along the wind" here is minus x and "right of it" is y.
 * Needs the same three variables as tests/openrocket-roundtrip.test.ts; skipped without them.
 */
describe.skipIf(!haveOpenRocket)('rods leaning any way, flown by OpenRocket 24.12', () => {
  it('height, the top of the climb and the landing point agree', () => {
    const flights = STARTERS.flatMap((s) => [[0, 45], [0, 90], [4, 0], [4, 45], [4, 90], [4, 135], [4, 180], [4, 270], [8, 90]].map(([windSpeed, launchDirection]) => ({ name: s.id, rocket: buildStarter(s), cond: { railLength: 1, windSpeed: windSpeed!, launchAngle: 8, launchDirection } })));
    const or = runOpenRocket(flights), far: number[] = [], high: number[] = [], rows: string[] = [];
    flights.forEach((d, i) => {
      const o = or[i]!, f = runTrajectory(d.rocket, d.cond, { track: true }).flight;
      if (o.error || !Number.isFinite(o.apogee) || !f.ok) { rows.push(`${d.name} ${d.cond.windSpeed} m/s ${d.cond.launchDirection}°: OpenRocket ${o.error ?? o.apogee}, Trajectory ${f.ok ? 'flew' : f.reason}`); return; }
      const top = sampleTrack(f.track!, f.apogeeTime), x = f.range[f.range.length - 1]!, y = f.lateral[f.lateral.length - 1]!;
      const offTop = Math.hypot(top.x + o.xApogee, top.y - o.yApogee), offLand = Math.hypot(x + o.xLanding, y - o.yLanding);
      far.push(offTop / o.apogee, offLand / Math.max(Math.hypot(o.xLanding, o.yLanding), o.apogee / 2)); high.push(Math.abs(pct(f.apogee, o.apogee)));
      rows.push(`${d.name.padEnd(12)} wind ${d.cond.windSpeed} lean ${String(d.cond.launchDirection).padStart(3)}° | apogee ${f.apogee.toFixed(0)} vs ${o.apogee.toFixed(0)} (${pct(f.apogee, o.apogee).toFixed(1)}%) | top ${top.x.toFixed(0)}, ${top.y.toFixed(0)} vs ${(-o.xApogee).toFixed(0)}, ${o.yApogee.toFixed(0)} m | landing ${x.toFixed(0)}, ${y.toFixed(0)} vs ${(-o.xLanding).toFixed(0)}, ${o.yLanding.toFixed(0)} m`);
    });
    const mid = (v: number[]) => [...v].sort((a, b) => a - b)[v.length >> 1]!;
    console.log(`\n${rows.join('\n')}\nN=${high.length}: apogee median ${mid(high).toFixed(2)}%, worst ${Math.max(...high).toFixed(1)}%; position median ${(mid(far) * 100).toFixed(1)}%, worst ${(Math.max(...far) * 100).toFixed(1)}%`);
    expect(high.length).toBeGreaterThan(flights.length * 0.9);
    expect(mid(high)).toBeLessThan(1); expect(Math.max(...high)).toBeLessThan(5);
    expect(mid(far)).toBeLessThan(0.03); expect(Math.max(...far)).toBeLessThan(0.12);
  }, 300000);
});
