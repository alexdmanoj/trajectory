import { describe, expect, it } from 'vitest';
import { analyze } from '../src/engine/analysis';
import { validateRocket } from '../src/engine/designfile';
import { diagnose } from '../src/engine/doctor';
import { cansatExample, landerExample } from '../src/engine/examples';
import { DEFAULT_FLIGHT, simulateFlight } from '../src/engine/flight';
import { exportOrk } from '../src/engine/io/orkExport';
import { fitLander, kitMass, landerOf, landerPreset, powerFor, pushForProp, realPush, reweigh } from '../src/engine/lander';
import { landingTrials } from '../src/engine/landingTrials';
import type { MassObject, Rocket } from '../src/engine/model';
import { DEFAULT_MC, runMonteCarlo } from '../src/engine/montecarlo';
import { duration, TOPPLE } from '../src/engine/playback';
import { useDesign } from '../src/store/design';

const kitOf = (r: Rocket) => landerOf(r)!.kit;
const fly = (r: Rocket, o = {}) => simulateFlight(r, { ...DEFAULT_FLIGHT, windSpeed: 3, ...o });
const changed = (patch: Partial<MassObject>) => { const r = landerExample(); Object.assign(kitOf(r), patch); return r; };

describe('propeller landing', () => {
  it('sets the example down on its legs, beside the pad, in calm air and in wind', () => {
    for (const wind of [0, 3, 6]) {
      const f = fly(landerExample(), { windSpeed: wind, track: true });
      expect(f.ok, f.reason).toBe(true);
      expect(f.landing!.outcome, `${wind} m/s: ${f.landing!.why}`).toBe('landed');
      expect(f.landing!.down).toBeLessThan(1.5);
      expect(f.landing!.distance).toBeLessThan(2);
      expect(f.drift).toBeGreaterThan(3); // off the launch rod
      expect(f.deployed).toBe(false);
      expect(f.track!.props.length).toBe(f.track!.t.length);
      expect(Math.max(...f.track!.props)).toBeLessThanOrEqual(1);
      for (const k of ['x', 'y', 'z', 'th', 'lean'] as const) expect(f.track![k].every(Number.isFinite), k).toBe(true);
    }
  });

  it('leaves the climb of a rocket without a kit exactly as it was', () => {
    const r = cansatExample(), a = fly(r), b = fly(r, { landingFault: 'prop', landingSeed: 7 });
    expect(a.landing).toBeUndefined();
    expect(b).toEqual(a);
  });

  it('follows momentum theory for the power, and energy for the battery', () => {
    // hovering 1 kg on four 10 inch propellers: ideal power T^1.5 / sqrt(2 rho A), and twice that at 50%
    const T = 9.80665, A = 4 * Math.PI * 0.127 ** 2;
    expect(powerFor(T, 4, 0.254, 1.225)).toBeCloseTo((2 * T ** 1.5) / Math.sqrt(2 * 1.225 * A), 6);
    const f = fly(landerExample()), l = f.landing!, air = f.flightTime - l.startT;
    const hover = powerFor(0.8 * T, 4, kitOf(landerExample()).landProp!, 1.225);
    expect(l.usedWh).toBeGreaterThan((0.3 * hover * air) / 3600);
    expect(l.usedWh).toBeLessThan((1.6 * hover * air) / 3600);
  });

  it('fails for the reason that was built in', () => {
    const weak = fly(changed({ landPush: 1.5 })).landing!;
    expect(weak.outcome).not.toBe('landed'); expect(weak.hover).toBeGreaterThan(1);
    const flat = fly(changed({ landBattery: 0.5, landPush: 5 }));
    expect(flat.landing!.outcome).not.toBe('landed');
    const late = fly(changed({ landStart: 'height', landHeight: 5 })).landing!;
    expect(late.outcome).not.toBe('landed');
    const narrow = fly(changed({ landFeet: 0.04 }), { windSpeed: 7 }).landing!;
    expect(narrow.outcome).toBe('tipped');
  });

  it('loses the landing when one of four propellers breaks, and keeps it with six', () => {
    const four = fly(landerExample(), { landingFault: 'prop' });
    expect(four.landing!.outcome).toBe('parachute'); expect(four.deployed).toBe(true); expect(four.descentSpeed).toBeLessThan(9);
    const r = changed({ landProps: 6 }); fitLander(r);
    expect(fly(r, { landingFault: 'prop' }).landing!.outcome).toBe('landed');
    const none = landerExample();
    for (const p of none.stages[0]!.components) p.children = p.children.filter((c) => c.type !== 'parachute');
    expect(fly(none, { landingFault: 'prop' }).landing!.outcome).toBe('crashed');
  });

  it('adds its weight and drag to the climb', () => {
    const bare = landerExample();
    for (const p of bare.stages[0]!.components) p.children = p.children.filter((c) => !(c.type === 'mass' && c.kind === 'lander'));
    expect(analyze(landerExample()).mass - analyze(bare).mass).toBeCloseTo(kitOf(landerExample()).mass, 9);
    const heavy = landerExample(), k = kitOf(heavy); k.kind = 'ballast';
    expect(fly(heavy).apogee).toBeGreaterThan(fly(landerExample()).apogee * 1.02); // the same weight without arms, propellers and legs in the wind goes higher
  });

  it('sizes a kit that can hover on about half its push, and weighs it from its parts until a weight is typed in', () => {
    const r = landerExample(), k = kitOf(r), l = fly(r).landing!;
    expect(l.hover).toBeLessThan(0.55);
    expect(k.mass).toBeCloseTo(kitMass(k), 3);
    expect(k.landPush!).toBeLessThanOrEqual(1.01 * pushForProp(k.landProp!));
    expect(realPush(k).fed).toBeGreaterThan(0.95 * realPush(k).rated);
    k.landBattery = 40; reweigh(k, ['landBattery']); expect(k.mass).toBeCloseTo(kitMass(k), 3);
    k.mass = 0.9; reweigh(k, ['mass']); k.landBattery = 10; reweigh(k, ['landBattery']); expect(k.mass).toBe(0.9);
  });

  it('is saved, opened, and written to an OpenRocket file as a weight', () => {
    const r = landerExample(), back = validateRocket(JSON.parse(JSON.stringify(r)));
    expect(back.ok).toBe(true);
    if (back.ok) { expect({ ...kitOf(back.rocket), id: '' }).toEqual({ ...kitOf(r), id: '' }); expect(fly(back.rocket).landing).toEqual(fly(r).landing); }
    expect(() => exportOrk(r)).not.toThrow();
  });

  it('never says an experimental landing is ready to fly, and explains a landing that fails', () => {
    const r = landerExample(), ids = diagnose(r, fly(r)).map((i) => i.id);
    expect(ids).toContain('land-note');
    expect(ids).not.toContain('no-chute'); expect(ids).not.toContain('no-deploy');
    const bad = changed({ landFeet: 0.04 }), issue = diagnose(bad, fly(bad, { windSpeed: 7 })).find((i) => i.id === 'land-tipped')!;
    expect(issue.severity).toBe('error'); expect(issue.fixes!.length).toBeGreaterThan(0);
  });

  it('gives the same trial results for the same seed, and hard ones for hard cases', () => {
    const r = landerExample(), base = { ...DEFAULT_FLIGHT, windSpeed: 3 }, a = landingTrials(r, base, 6), b = landingTrials(r, base, 6);
    expect(a).toEqual(b);
    const by = Object.fromEntries(a.map((t) => [t.id, t]));
    expect(by.normal!.landed).toBe(1);
    expect(by.gps!.landed).toBeLessThan(0.5);
    expect(by.prop!.counts.parachute).toBe(6);
    const mc = runMonteCarlo(r, base, { ...DEFAULT_MC, runs: 5 });
    expect(mc.runs.every((q) => q.landing)).toBe(true);
  });

  it('shows the fall when it tips over, after the touchdown', () => {
    const f = fly(changed({ landFeet: 0.04 }), { windSpeed: 7, track: true });
    expect(duration(f)).toBeGreaterThan(f.track!.t[f.track!.t.length - 1]! + TOPPLE);
  });

  it('goes on the part that comes back, once, and sized', () => {
    const d = useDesign.getState();
    d.replace(cansatExample());
    d.add('mass', undefined, { name: 'Propeller landing', ...landerPreset() });
    const first = kitOf(useDesign.getState().rocket);
    expect(first.landPush).not.toBe(10); // sized for this rocket
    d.select(null);
    d.add('mass', undefined, { name: 'Propeller landing', ...landerPreset() });
    const kits = useDesign.getState().rocket.stages.flatMap((s) => s.components.flatMap((p) => p.children)).filter((c) => c.type === 'mass' && c.kind === 'lander');
    expect(kits.length).toBe(1);
    expect(useDesign.getState().selectedId).toBe(first.id);
  });
});
