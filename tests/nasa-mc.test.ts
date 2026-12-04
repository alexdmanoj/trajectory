import { describe, expect, it } from 'vitest';
import { azimuthFor, BODIES, getSite, inclinationFor, spinBoost } from '../src/events/nasa-space-apps/mc/data/bodies';
import { ENGINES, getEngine } from '../src/events/nasa-space-apps/mc/data/engines';
import { MISSIONS } from '../src/events/nasa-space-apps/mc/data/missions';
import { MODULES } from '../src/events/nasa-space-apps/mc/data/modules';
import { TEMPLATES } from '../src/events/nasa-space-apps/mc/data/templates';
import { DEFAULT_ASCENT } from '../src/events/nasa-space-apps/mc/sim/flight';
import { planRocket, type RocketSpec } from '../src/events/nasa-space-apps/mc/sim/rocket';
import { runMission } from '../src/events/nasa-space-apps/mc/sim/run';
import { emptySat, evaluateSat, type SatDesign } from '../src/events/nasa-space-apps/mc/sim/satellite';
import { careerTitle, rankFor } from '../src/events/nasa-space-apps/mc/sim/score';
import { isEngineOpen, isMissionOpen, isModuleOpen, maxDone, totalStars } from '../src/events/nasa-space-apps/mc/state';

const mk = (d: number, st: Array<[string, number, number]>, boosters: RocketSpec['boosters'] = null, grade: RocketSpec['grade'] = 'standard'): RocketSpec => ({ diameter: d, grade, boosters, stages: st.map(([engineId, count, propellantKg]) => ({ engineId, count, propellantKg })) });
const tpl = (id: string) => TEMPLATES.find((t) => t.id === id)!.spec;
const mission = (id: number) => MISSIONS.find((m) => m.id === id)!;

const sat3: SatDesign = { size: '3U', parts: { obc: 1, eps: 1, sband: 1, 'adcs-mag': 1, 'solar-body': 2, 'batt-20': 1, 'p-radiation': 1, 'p-magnetometer': 1 } };
const sat6: SatDesign = { size: '6U', parts: { obc: 1, eps: 1, xband: 1, 'adcs-wheels': 1, 'solar-wings': 1, 'batt-40': 1, 'p-camera': 1, 'p-gps': 1, 'p-polarimeter': 1, 'drag-sail': 1 } };
const sat12: SatDesign = { size: '6U', parts: { obc: 1, eps: 1, 'deep-radio': 1, 'adcs-wheels': 1, 'solar-wings': 1, 'batt-40': 1, 'p-xray': 1, 'rad-hard': 1 } };

function fly(id: number, spec: RocketSpec, sat: SatDesign | null = null, tune = true) {
  const m = mission(id);
  const siteId = m.sites[0]!, site = getSite(siteId);
  const az = m.incl ? Math.round(azimuthFor(site.lat, m.incl.deg)!) : site.az[1] - site.az[0] >= 360 ? 90 : Math.round((site.az[0] + site.az[1]) / 2);
  return runMission(m, spec, sat, siteId, az, DEFAULT_ASCENT, tune);
}

/** A reference design for each mission: proof that every one of the twelve can be won with the engines you have by then. */
const REFERENCE: Array<[number, RocketSpec, SatDesign | null, number]> = [
  [1, tpl('sounding'), null, 3],
  [2, tpl('electron'), null, 2],
  [3, tpl('electron'), sat3, 3],
  [4, tpl('electron'), sat6, 3],
  [5, mk(3.66, [['merlin1d', 5, 150_000], ['rl10', 1, 14_000]]), null, 3],
  [6, tpl('falcon9'), null, 3],
  [7, mk(3.8, [['rd180', 1, 284_000], ['rl10', 2, 30_000]]), null, 3],
  [8, tpl('lm'), null, 3],
  [9, tpl('fheavy'), null, 3],
  [10, tpl('atlas-srb'), null, 3],
  [11, tpl('mav'), null, 3],
  [12, tpl('falcon9'), sat12, 3],
];

describe('Mission Control: reference designs win every mission', () => {
  for (const [id, spec, sat, minStars] of REFERENCE) {
    it(`mission ${id}: ${mission(id).short}`, () => {
      const r = fly(id, spec, sat);
      expect(r.result?.outcome, r.result?.reason).toBe('success');
      expect(r.grade.success).toBe(true);
      expect(r.grade.stars).toBeGreaterThanOrEqual(minStars);
      expect(r.grade.spend).toBeLessThanOrEqual(mission(id).budget);
      expect(r.grade.score).toBeLessThanOrEqual(1000);
      expect(r.grade.score).toBeGreaterThan(500);
    }, 120_000);
  }
});

describe('Mission Control: the physics says no when it should', () => {
  it('a rocket that is too weak for a mission fails and earns nothing', () => {
    const r = fly(6, mk(1.2, [['rutherford', 3, 8_000]]));
    expect(r.grade.success).toBe(false);
    expect(r.grade.stars).toBe(0);
  }, 60_000);

  it('crushing the payload with too many g is a failure with a reason', () => {
    const r = fly(5, mk(3.66, [['merlin1d', 4, 120_000], ['merlin-vac', 1, 25_000]]));
    expect(r.result?.outcome).toBe('overload');
    expect(r.grade.success).toBe(false);
  }, 60_000);

  it('a heavier payload leaves less speed in the tank for the same rocket', () => {
    const base = tpl('lm');
    const m = mission(8);
    const light = runMission(m, base, null, m.sites[0]!, 90, DEFAULT_ASCENT, false);
    const heavyMission = { ...m, payload: { kind: 'fixed' as const, kg: 3000, label: 'heavy' } };
    const heavy = runMission(heavyMission, base, null, m.sites[0]!, 90, DEFAULT_ASCENT, false);
    expect(heavy.plan.dvTotal).toBeLessThan(light.plan.dvTotal);
  });

  it('the same inputs always give the same flight', () => {
    const a = fly(8, tpl('lm'), null, false), b = fly(8, tpl('lm'), null, false);
    expect(a.result?.duration).toBe(b.result?.duration);
    expect(a.grade.score).toBe(b.grade.score);
  });

  it('the Moon has no air: no drag losses and no max-Q', () => {
    const r = fly(8, tpl('lm'));
    expect(r.result?.lossDrag ?? 1).toBeLessThan(5);
    expect(BODIES.moon.airTop).toBe(0);
  });

  it('flight paths and the final state are recorded for the animation', () => {
    const r = fly(8, tpl('lm'), null, false);
    expect(r.result?.path.length).toBeGreaterThan(10);
    expect(r.result?.pathT.length).toBe(r.result?.path.length);
    expect(Number.isFinite(r.result?.final.x)).toBe(true);
  });

  it('the rocket equation: a single vacuum stage adds up to Isp × g0 × ln(m0/m1)', () => {
    const m = mission(8);
    const spec = mk(1, [['lm-ascent', 1, 2_000]]);
    const plan = planRocket(spec, 100, BODIES.moon, m.gLimit);
    const e = getEngine('lm-ascent');
    const s = plan.stages[0]!;
    const expected = e.ispVac * 9.80665 * Math.log((s.dry + 2_000 + 100 + plan.fairing) / (s.dry + 100 + plan.fairing));
    expect(Math.abs(plan.dvTotal - expected) / expected).toBeLessThan(0.08);
  });
});

describe('Mission Control: worlds and launch sites', () => {
  it('launching due east from Cape Canaveral gives the 408 m/s that the Earth’s spin really offers', () => {
    const ksc = getSite('ksc');
    expect(spinBoost(BODIES.earth, ksc.lat, 90)).toBeGreaterThan(400);
    expect(spinBoost(BODIES.earth, ksc.lat, 90)).toBeLessThan(415);
    expect(Math.abs(spinBoost(BODIES.earth, ksc.lat, 0))).toBeLessThan(1);
  });

  it('the launch heading and the orbit tilt convert both ways, and the tilt cannot be below the latitude', () => {
    const lat = getSite('ksc').lat;
    const az = azimuthFor(lat, 51.6)!;
    expect(inclinationFor(lat, az)).toBeCloseTo(51.6, 1);
    expect(azimuthFor(lat, lat - 5)).toBeNull();
  });

  it('every mission names real sites and has a sensible target', () => {
    for (const m of MISSIONS) {
      for (const s of m.sites) expect(getSite(s).id).toBe(s);
      expect(m.budget).toBeGreaterThan(0);
      expect(m.facts.length).toBeGreaterThanOrEqual(2);
      expect(m.stars).toHaveLength(3);
    }
    expect(MISSIONS.map((m) => m.id)).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12]);
  });
});

describe('Mission Control: progression', () => {
  const done = { 1: { stars: 3, score: 900 }, 2: { stars: 1, score: 600 } };
  it('mission k opens after mission k-1 succeeds', () => {
    expect(isMissionOpen(1, {}, false)).toBe(true);
    expect(isMissionOpen(2, {}, false)).toBe(false);
    expect(isMissionOpen(2, done, false)).toBe(true);
    expect(isMissionOpen(4, done, false)).toBe(false);
    expect(isMissionOpen(12, {}, true)).toBe(true);
  });
  it('a failed attempt with no stars does not count as finished', () => {
    expect(maxDone({ 1: { stars: 0, score: 40 } })).toBe(0);
    expect(maxDone(done)).toBe(2);
    expect(totalStars(done)).toBe(4);
  });
  it('bigger engines and better parts open as missions are finished, and sandbox opens all', () => {
    const raptor = ENGINES.find((e) => e.id === 'raptor2')!;
    expect(raptor.unlock).toBeGreaterThan(2);
    expect(isEngineOpen('raptor2', done, false)).toBe(false);
    expect(isEngineOpen('rutherford', {}, false)).toBe(true);
    for (const e of ENGINES) expect(isEngineOpen(e.id, {}, true)).toBe(true);
    for (const p of MODULES) expect(isModuleOpen(p.id, {}, true)).toBe(true);
  });
  it('every engine and module is unlocked by a mission that exists', () => {
    for (const e of ENGINES) expect(e.unlock).toBeLessThanOrEqual(MISSIONS.length);
    for (const p of MODULES) expect(p.unlock).toBeLessThanOrEqual(MISSIONS.length);
  });
  it('titles and ranks rise with stars and score', () => {
    expect(careerTitle(0)).not.toBe(careerTitle(36));
    expect(rankFor(950, true, 3)).not.toBe(rankFor(300, false, 0));
  });
});

describe('Mission Control: the CubeSat', () => {
  it('a satellite with no computer, power board or radio cannot fly, and the starter kit can', () => {
    expect(evaluateSat({ size: '3U', parts: {} }, mission(3)).invalid).toBe(true);
    expect(evaluateSat(emptySat(), mission(3)).invalid).toBe(false);
  });
  it('parts that do not fit the cube or exceed its mass are refused', () => {
    const fat: SatDesign = { size: '1U', parts: { obc: 1, eps: 1, 'batt-80': 3, 'solar-wings-big': 2, 'p-camera': 2 } };
    expect(evaluateSat(fat, mission(3)).invalid).toBe(true);
  });
  it('the reference 3U meets both science goals, and a bigger radio moves more data', () => {
    const ev = evaluateSat(sat3, mission(3));
    expect(ev.invalid).toBe(false);
    expect(ev.science).toBeGreaterThan(0.7);
    const slow = evaluateSat({ ...sat3, parts: { ...sat3.parts, sband: 0, uhf: 1 } }, mission(3));
    expect(slow.science).toBeLessThan(ev.science);
  });
  it('the Mars CubeSat needs a deep-space radio', () => {
    const noRadio = evaluateSat({ ...sat12, parts: { ...sat12.parts, 'deep-radio': 0, uhf: 1 } }, mission(12));
    expect(noRadio.science).toBeLessThan(evaluateSat(sat12, mission(12)).science);
  });
});
