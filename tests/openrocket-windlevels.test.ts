import { describe, expect, it } from 'vitest';
import { sampleTrack } from '../src/engine/playback';
import { buildStarter, STARTERS } from '../src/engine/starters';
import type { WindLevel } from '../src/engine/windprofile';
import { haveOpenRocket, pct, runOpenRocketLevels, runTrajectory } from './helpers/orcheck';

/**
 * Wind that changes its speed and direction with height, as a real forecast does, flown by OpenRocket 24.12 itself and by Trajectory: the
 * climb leaves the plane it starts in. Needs the same three variables as tests/openrocket-roundtrip.test.ts; skipped without them.
 */
const L = (...rows: number[][]): WindLevel[] => rows.map(([z, speed, toDeg]) => ({ z: z!, speed: speed!, toDeg: toDeg! }));
const WINDS: Record<string, WindLevel[]> = {
  veering: L([0, 4, 90], [150, 6, 90], [400, 8, 180], [6000, 8, 180]),
  shear: L([0, 2, 0], [100, 5, 40], [300, 7, 110], [900, 12, 150], [3000, 15, 160]),
  opposed: L([0, 5, 270], [200, 5, 90], [2000, 9, 60]),
};
const mid = (v: number[]) => [...v].sort((a, b) => a - b)[v.length >> 1]!;

describe.skipIf(!haveOpenRocket)('wind that turns with height, flown by OpenRocket 24.12', () => {
  it('height, the top of the climb and the landing point agree', () => {
    const cases = STARTERS.flatMap((s) => Object.entries(WINDS).map(([name, levels]) => ({ name: `${s.id} ${name}`, rocket: buildStarter(s), cond: { railLength: 1, windSpeed: 0, launchAngle: 0 }, levels })));
    const or = runOpenRocketLevels(cases), high: number[] = [], top: number[] = [], land: number[] = [], rows: string[] = [];
    cases.forEach((c, i) => {
      const o = or[i]!, f = runTrajectory(c.rocket, c.cond, { track: true, windProfile: c.levels }).flight;
      if (o.error || !f.ok) { rows.push(`${c.name}: ${o.error ?? f.reason}`); return; }
      const s = sampleTrack(f.track!, f.apogeeTime), b = (f.planeBearing * Math.PI) / 180, e = s.x * Math.sin(b) + s.y * Math.cos(b), n = s.x * Math.cos(b) - s.y * Math.sin(b);
      high.push(Math.abs(pct(f.apogee, o.apogee))); top.push(Math.hypot(e - o.eastTop, n - o.northTop) / o.apogee); land.push(Math.hypot(f.landingEast - o.eastLanding, f.landingNorth - o.northLanding) / o.apogee);
      rows.push(`${c.name.padEnd(18)} apogee ${f.apogee.toFixed(1)} vs ${o.apogee.toFixed(1)} | top E ${e.toFixed(1)} N ${n.toFixed(1)} vs E ${o.eastTop.toFixed(1)} N ${o.northTop.toFixed(1)} | landing E ${f.landingEast.toFixed(1)} N ${f.landingNorth.toFixed(1)} vs E ${o.eastLanding.toFixed(1)} N ${o.northLanding.toFixed(1)}`);
    });
    console.log(`\n${rows.join('\n')}\nN=${high.length}: apogee median ${mid(high).toFixed(2)}% worst ${Math.max(...high).toFixed(1)}%, top median ${(mid(top) * 100).toFixed(2)}% worst ${(Math.max(...top) * 100).toFixed(1)}%, landing median ${(mid(land) * 100).toFixed(2)}% worst ${(Math.max(...land) * 100).toFixed(1)}% of the height`);
    expect(high.length).toBe(cases.length);
    expect(Math.max(...high)).toBeLessThan(1); expect(mid(top)).toBeLessThan(0.01); expect(Math.max(...top)).toBeLessThan(0.03);
    expect(mid(land)).toBeLessThan(0.01); expect(Math.max(...land)).toBeLessThan(0.03);
  }, 300000);
});
