import { describe, expect, it } from 'vitest';
import { randomDesign, type Design } from './helpers/designs';
import { buildStarter, STARTERS } from '../src/engine/starters';
import { haveOpenRocket, pct, runOpenRocket, runTrajectory } from './helpers/orcheck';

/**
 * Designs made in Trajectory, exported as .ork, flown by OpenRocket 24.12 itself, and compared with Trajectory's own numbers for the
 * same design and conditions: weight, balance point, centre of pressure, stability, height, speeds and landing speed.
 * Needs OPENROCKET_JAR, OPENROCKET_JAVA and OPENROCKET_MOTORDB (see tests/helpers/orcheck.ts); skipped without them.
 * OPENROCKET_RUNS sets how many random designs (default 60).
 */
const RUNS = Number(process.env.OPENROCKET_RUNS ?? 60);
const ALL_WINDY = process.env.OPENROCKET_WINDY === '1';
const median = (xs: number[]) => { const s = [...xs].sort((a, b) => a - b); return s.length ? (s.length % 2 ? s[(s.length - 1) / 2]! : (s[s.length / 2 - 1]! + s[s.length / 2]!) / 2) : NaN; };

function designs(): Design[] {
  const out: Design[] = STARTERS.map((s) => ({ name: s.id, rocket: buildStarter(s), cond: { railLength: 1, windSpeed: 0, launchAngle: 0 } }));
  for (let i = 0; i < RUNS; i++) out.push({ ...randomDesign(1000 + i, { extras: i % 2 === 1, advanced: i % 5 < 3, windy: ALL_WINDY || i % 3 === 2 }), name: `random-${i}${i % 2 ? '+' : ''}${ALL_WINDY || i % 3 === 2 ? 'w' : ''}` });
  return out;
}

describe.skipIf(!haveOpenRocket)('Trajectory designs flown by OpenRocket 24.12', () => {
  it('weight, balance, centre of pressure and flight agree', () => {
    const ds = designs();
    const or = runOpenRocket(ds);
    const rows: string[] = [];
    const e = { mass: [] as number[], cg: [] as number[], cp: [] as number[], apogee: [] as number[], vmax: [] as number[], rod: [] as number[], land: [] as number[], tApo: [] as number[], driftX: [] as number[], lean: [] as number[], bothStop: 0 };
    const worst: Array<{ name: string; err: number }> = [];
    ds.forEach((d, i) => {
      const o = or[i]!;
      const t = runTrajectory(d.rocket, d.cond);
      const f = t.flight;
      if ((o.error || !Number.isFinite(o.apogee) || o.apogee < 5) && !f.ok) { rows.push(`${d.name.padEnd(14)} both OpenRocket and Trajectory stop this flight (it tumbles under thrust in this wind)`); e.bothStop++; return; }
      if (o.error || !Number.isFinite(o.apogee)) { rows.push(`${d.name.padEnd(14)} OpenRocket: ${o.error ?? 'aborted'} | Trajectory: ${f.ok ? f.apogee.toFixed(0) + ' m' : f.reason?.slice(0, 50)}`); return; }
      if (!f.ok) { rows.push(`${d.name.padEnd(14)} Trajectory could not fly it: ${f.reason?.slice(0, 80)} (OpenRocket ${o.apogee.toFixed(0)} m)`); worst.push({ name: d.name, err: 99 }); return; }
      const m = pct(t.mass, o.mass0), cg = (t.cg - o.cg0) * 1000, cp = (t.cp - o.cp0) * 1000, a = pct(f.apogee, o.apogee), v = pct(f.maxVelocity, o.vmax), rod = pct(f.railExitSpeed, o.rodVelocity);
      const land = pct(f.landingSpeed, o.ground);
      e.mass.push(Math.abs(m)); e.cg.push(Math.abs(cg)); if (d.cond.windSpeed === 0) e.cp.push(Math.abs(cp)); // with wind, OpenRocket's first sample is at zero speed, where the angle of attack is a right angle
      e.apogee.push(Math.abs(a)); e.vmax.push(Math.abs(v)); e.rod.push(Math.abs(rod)); e.land.push(Math.abs(land)); e.tApo.push(Math.abs(pct(f.apogeeTime, o.tApogee)));
      worst.push({ name: d.name, err: Math.abs(a) });
      let dx = NaN, lean = NaN;
      if (d.cond.windSpeed > 0 && f.range.length) {
        const k = f.t.findIndex((tt) => tt >= f.apogeeTime);
        const landX = f.range[f.range.length - 1]!, topX = f.range[Math.max(k, 0)]!;
        dx = Math.abs(landX + o.xLanding) / Math.max(Math.abs(o.xLanding), 30) * 100; lean = Math.abs(topX + o.xApogee); // OpenRocket counts distance upwind as positive
        e.driftX.push(dx); e.lean.push(lean);
      }
      rows.push(`${d.name.padEnd(14)} mass ${m.toFixed(1).padStart(5)}% | cg ${cg.toFixed(1).padStart(5)} mm | cp ${cp.toFixed(1).padStart(5)} mm | apogee ${f.apogee.toFixed(0).padStart(5)} vs ${o.apogee.toFixed(0).padStart(5)} (${a.toFixed(1).padStart(5)}%) | vmax ${v.toFixed(1).padStart(5)}% | rail ${rod.toFixed(1).padStart(5)}% | landing ${land.toFixed(1).padStart(5)}% | wind ${d.cond.windSpeed}${Number.isFinite(dx) ? ` | landing point off ${dx.toFixed(0)}% (${f.range[f.range.length - 1]!.toFixed(0)} vs ${(-o.xLanding).toFixed(0)} m), top of climb ${f.range[Math.max(f.t.findIndex((tt) => tt >= f.apogeeTime), 0)]!.toFixed(0)} vs ${(-o.xApogee).toFixed(0)} m` : ''}`);
    });
    console.log('\n' + rows.join('\n'));
    const line = (k: Exclude<keyof typeof e, 'bothStop'>, unit: string) => `${k} median ${median(e[k]).toFixed(2)}${unit}, max ${Math.max(...e[k]).toFixed(2)}${unit}`;
    console.log(`\nN=${e.apogee.length} designs flown by OpenRocket.\n${line('mass', '%')}\n${line('cg', ' mm')}\n${line('cp', ' mm')}\n${line('apogee', '%')}\n${line('vmax', '%')}\n${line('rod', '%')}\n${line('land', '%')}\nwindy flights: landing point ${e.driftX.length ? `median off ${median(e.driftX).toFixed(1)}%, worst ${Math.max(...e.driftX).toFixed(0)}%` : 'none'}; top-of-climb position ${e.lean.length ? `median off ${median(e.lean).toFixed(1)} m` : 'none'}\nflights both programs stop: ${e.bothStop}\nwithin 5% on apogee: ${e.apogee.filter((x) => x <= 5).length}/${e.apogee.length}`);
    expect(e.apogee.length + e.bothStop).toBeGreaterThan(RUNS * 0.9);
    expect(median(e.mass)).toBeLessThan(0.5);
    expect(Math.max(...e.mass)).toBeLessThan(2);
    expect(median(e.cp)).toBeLessThan(1);
    expect(median(e.apogee)).toBeLessThan(1);
    expect(e.apogee.filter((x) => x <= 5).length / e.apogee.length).toBeGreaterThan(0.95);
    expect(median(e.land)).toBeLessThan(2);
    if (e.driftX.length) expect(median(e.driftX)).toBeLessThan(5);
  }, 1800000);
});
