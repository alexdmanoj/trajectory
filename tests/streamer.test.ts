import { describe, expect, it } from 'vitest';
import { analyze } from '../src/engine/analysis';
import { DEFAULT_FLIGHT, simulateFlight } from '../src/engine/flight';
import { exportOrk } from '../src/engine/io/orkExport';
import { parseOrk } from '../src/engine/io/ork';
import { makeComponent, recoveryCdA, recoveryMass, streamerCd, type Parachute, type Rocket } from '../src/engine/model';
import { buildStarter, STARTERS } from '../src/engine/starters';

const chuteOf = (r: Rocket) => r.stages.flatMap((s) => s.components.flatMap((p) => p.children)).find((c): c is Parachute => c.type === 'parachute')!;
const streamer = (L: number, W: number, rho?: number): Parachute => {
  const c = makeComponent('parachute') as Parachute;
  return Object.assign(c, { shape: 'streamer' as const, stripLength: L, stripWidth: W, surfaceDensity: rho });
};

describe('streamers', () => {
  it('use OpenRocket’s streamer drag formula on the strip’s area', () => {
    // OpenRocket Streamer.getComponentCD: 0.034 × ((ρ + 0.025) / 0.105) × (L + 1) / L, at most 0.4
    const c = streamer(0.5, 0.05, 0.035);
    const cd = 0.034 * ((0.035 + 0.025) / 0.105) * (1.5 / 0.5);
    expect(streamerCd(c)).toBeCloseTo(cd, 12);
    expect(recoveryCdA(c)).toBeCloseTo(cd * 0.5 * 0.05, 12);
    expect(recoveryMass(c)).toBeCloseTo(0.5 * 0.05 * 0.035, 12);
  });

  it('cap the drag coefficient at 0.4, as OpenRocket does', () => {
    expect(streamerCd(streamer(0.05, 0.05, 0.1))).toBe(0.4);
  });

  it('leave a round parachute exactly as before', () => {
    const c = makeComponent('parachute') as Parachute;
    expect(recoveryCdA(c)).toBeCloseTo(c.cd * Math.PI * (c.diameter / 2) ** 2, 12);
  });

  it('slow a rocket down, but much less than its parachute', () => {
    const r = buildStarter(STARTERS[0]!);
    const withChute = simulateFlight(r, DEFAULT_FLIGHT);
    const s = structuredClone(r);
    Object.assign(chuteOf(s), { shape: 'streamer', stripLength: 0.6, stripWidth: 0.06 });
    const withStreamer = simulateFlight(s, DEFAULT_FLIGHT);
    expect(withChute.ok && withStreamer.ok).toBe(true);
    expect(withStreamer.descentSpeed).toBeGreaterThan(withChute.descentSpeed * 1.5);
    expect(withStreamer.descentSpeed).toBeLessThan(40);
    // the strip weighs less than a canopy with lines, so the rocket gets lighter
    expect(analyze(s).mass).toBeLessThan(analyze(r).mass);
  });

  it('round-trip through an OpenRocket file as a <streamer>', () => {
    const r = buildStarter(STARTERS[0]!);
    Object.assign(chuteOf(r), { shape: 'streamer', stripLength: 0.7, stripWidth: 0.04, surfaceDensity: 0.025, name: 'Streamer' });
    const back = parseOrk(exportOrk(r)).rocket;
    const c = chuteOf(back);
    expect(c.shape).toBe('streamer');
    expect(c.stripLength).toBeCloseTo(0.7, 6);
    expect(c.stripWidth).toBeCloseTo(0.04, 6);
    expect(c.surfaceDensity).toBeCloseTo(0.025, 6);
    expect(recoveryCdA(c)).toBeCloseTo(recoveryCdA(chuteOf(r)), 9);
  });
});
