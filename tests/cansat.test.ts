import { describe, expect, it } from 'vitest';
import { analyze } from '../src/engine/analysis';
import { canChecks, canChuteFor, canPreset, canRulesOf, canSatsOf, canSpace, makeRoomForCan, placeCan } from '../src/engine/cansat';
import { diagnose } from '../src/engine/doctor';
import { validateRocket } from '../src/engine/designfile';
import { cansatExample } from '../src/engine/examples';
import { DEFAULT_FLIGHT, simulateFlight } from '../src/engine/flight';
import { makeComponent, type BodyTube, type MassObject, type Rocket } from '../src/engine/model';
import { STARTERS, buildStarter } from '../src/engine/starters';
import { descentRate } from '../src/engine/recovery';
import { exportOrkXml } from '../src/engine/io/orkExport';

const fmt = { len: (v: number) => `${(v * 1000).toFixed(0)} mm`, mass: (v: number) => `${(v * 1000).toFixed(0)} g`, speed: (v: number) => `${v.toFixed(1)} m/s` };
const level = (r: Rocket, id: string, f = simulateFlight(r)) => canChecks(r, canSatsOf(r)[0]!, f, fmt).find((c) => c.id === id)?.level;
const withCan = (k: number): Rocket => {
  const r = buildStarter(STARTERS[k]!), tube = r.stages[0]!.components.find((c): c is BodyTube => c.type === 'tube')!;
  const can = Object.assign(makeComponent('mass') as MassObject, { name: 'CanSat', ...canPreset('esa') });
  tube.children.push(can); placeCan(r, can);
  return r;
};

describe('CanSat', () => {
  it('flies down by itself at the speed its parachute gives, and passes every European rule in the example', () => {
    const r = cansatExample(), f = simulateFlight(r, { ...DEFAULT_FLIGHT, windSpeed: 4 }), can = canSatsOf(r)[0]!, d = f.staging!.drops.find((x) => x.canId === can.id)!;
    expect(f.events.some((e) => e.label === 'CanSat let out')).toBe(true);
    expect(Math.abs(d.descentSpeed! - descentRate(can.mass, 0.8, can.canChute!))).toBeLessThan(0.7); // the can's own drag slows it a little more
    expect(d.descentSpeed!).toBeLessThan(descentRate(can.mass, 0.8, can.canChute!));
    expect(d.landingX).toBeGreaterThan(50); // carried along by the wind
    expect(canChecks(r, can, f, fmt).map((c) => `${c.id} ${c.level}`)).toEqual(['size ok', 'mass ok', 'fit ok', 'descent ok', 'shock ok']);
  });
  it('makes the rocket lighter once it is out, so the rocket lands more slowly than with the same weight left inside', () => {
    const r = cansatExample(), kept = structuredClone(r); canSatsOf(kept)[0]!.kind = 'payload';
    const a = simulateFlight(r), b = simulateFlight(kept);
    expect(a.descentSpeed).toBeLessThan(b.descentSpeed * 0.85);
    const m0 = analyze(r).mass, can = canSatsOf(r)[0]!.mass, spent = 0.0625; // roughly: the speed goes with the square root of what is left
    expect(a.descentSpeed / b.descentSpeed).toBeCloseTo(Math.sqrt((m0 - can - spent) / (m0 - spent)), 1);
    expect(a.liftoffMass).toBeCloseTo(b.liftoffMass, 9);
    expect(a.maxVelocity).toBeCloseTo(b.maxVelocity, 9); // the climb is the same
  });
  it('can wait for a height on the way down', () => {
    const r = cansatExample(); Object.assign(canSatsOf(r)[0]!, { canRelease: 'height', canHeight: 150 });
    const f = simulateFlight(r, { ...DEFAULT_FLIGHT, track: true }), d = f.staging!.drops[0]!;
    expect(d.t).toBeGreaterThan(f.apogeeTime);
    expect(d.path[0]!.z).toBeGreaterThan(148); expect(d.path[0]!.z).toBeLessThan(151);
    for (const v of f.track!.z) expect(Number.isFinite(v)).toBe(true);
  });
  it('never leaves a rocket that never opens', () => {
    const r = cansatExample(); for (const p of r.stages[0]!.components) for (const c of p.children) if (c.type === 'parachute') c.deploy = { event: 'timer', value: 9999 };
    const f = simulateFlight(r);
    expect(f.staging!.drops).toEqual([]);
    expect(level(r, 'release', f)).toBe('fail');
  });
  it('is caught when it is too big, too heavy, falls too fast or does not fit, and the fixes work', () => {
    const r = cansatExample(), can = canSatsOf(r)[0]!;
    can.mass = 0.4; expect(level(r, 'mass')).toBe('fail');
    can.mass = 0.33; can.length = 0.12; expect(level(r, 'size')).toBe('fail');
    can.length = 0.115; can.canChute = 0.15; expect(level(r, 'descent')).toBe('warn');
    can.canChute = canChuteFor(can); expect(level(r, 'descent')).toBe('ok');
    for (let k = 0; k < STARTERS.length; k++) {
      const s = withCan(k), c = canSatsOf(s)[0]!;
      expect(level(s, 'fit'), STARTERS[k]!.id).toBe('fail'); // none of the starters is wide enough for a drinks can
      const issue = diagnose(s, simulateFlight(s)).find((i) => i.id.startsWith('can-fit'))!;
      issue.fixes![0]!.apply!(s);
      expect(level(s, 'fit'), STARTERS[k]!.id).toBe('ok');
      const q = canSpace(s, c)!;
      expect(q.inside).toBeGreaterThan(c.diameter + 0.002); expect(q.have).toBeGreaterThanOrEqual(q.need);
      expect(c.offset + c.length).toBeLessThan(q.chute!.offset); // its parachute, the can, then the rocket's parachute
    }
  });
  it('the US rules set a 1 kg can that comes down at 12 to 15 m/s', () => {
    const r = cansatExample(), can = canSatsOf(r)[0]!; Object.assign(can, canPreset('us')); makeRoomForCan(r, can.id);
    const v = descentRate(can.mass, 0.8, can.canChute!);
    expect(v).toBeGreaterThan(12); expect(v).toBeLessThan(15);
    expect(level(r, 'mass')).toBe('ok'); expect(level(r, 'fit')).toBe('ok');
  });
  it('survives saving, and goes to OpenRocket as a payload', () => {
    const r = cansatExample(), back = validateRocket(JSON.parse(JSON.stringify(r)));
    expect(back.ok).toBe(true);
    if (back.ok) { const { id: _a, ...x } = canSatsOf(back.rocket)[0]!, { id: _b, ...y } = canSatsOf(r)[0]!; expect(x).toEqual(y); }
    expect(exportOrkXml(r)).toMatch(/<name>CanSat<\/name>[^]*?<masscomponenttype>payload</);
  });
});

describe('a CanSat in the air of the launch', () => {
  it('is given a parachute that brings it down as fast at a hot, high site as at sea level', () => {
    const down = (surface?: { T0: number; p0: number }) => {
      const opt = { ...DEFAULT_FLIGHT, ...(surface ? { surface } : {}) }, r = cansatExample(), can = canSatsOf(r)[0]!; can.canChute = 0.1;
      const fix = diagnose(r, simulateFlight(r, opt)).find((i) => i.id === `can-descent-${can.id}`)?.fixes?.[0]; expect(fix).toBeDefined();
      fix!.apply!(r); return { width: can.canChute!, speed: simulateFlight(r, opt).staging!.drops.find((d) => d.canId === can.id)!.descentSpeed! };
    };
    const sea = down(), high = down({ T0: 313, p0: 75000 }), rules = canRulesOf(canSatsOf(cansatExample())[0]!)!;
    expect(high.width).toBeGreaterThan(sea.width * 1.15); expect(Math.abs(high.speed - sea.speed)).toBeLessThan(0.25);
    for (const v of [sea.speed, high.speed]) { expect(v).toBeGreaterThan(rules.slow); expect(v).toBeLessThan(rules.fast); }
  });
});
