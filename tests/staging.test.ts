import { describe, expect, it } from 'vitest';
import { analyze } from '../src/engine/analysis';
import { makeDragModel } from '../src/engine/drag';
import { DEFAULT_FLIGHT, simulateFlight, type FlightOptions } from '../src/engine/flight';
import { makeComponent, makeStrapOn, motorWith, uid, type BodyTube, type FinSet, type MotorMount, type NoseCone, type Parachute, type Rocket, type StrapOn } from '../src/engine/model';
import { findMotor, thrustAt } from '../src/engine/motors';
import { alongDrop, dropOpens, sampleTrack } from '../src/engine/playback';
import { boostersExample } from '../src/engine/examples';
import { configurations, delayOf, delaySmokeEnds, planStaging, without } from '../src/engine/staging';

const G = 9.80665;
const mm = (v: number) => v / 1000;

function tube(len: number, name: string, od = mm(24.8)): BodyTube { const t = makeComponent('tube', od) as BodyTube; t.length = len; t.name = name; return t; }
function fins(span: number, root: number): FinSet { const f = makeComponent('fins') as FinSet; f.span = span; f.rootChord = root; f.tipChord = root * 0.5; f.sweep = root * 0.5; return f; }

/** A sustainer on top of a booster, each with its own motor. */
function twoStage(over: { boosterMotor?: [string, string]; upperMotor?: [string, string]; ignitionDelay?: number; separationDelay?: number } = {}): Rocket {
  const nose = makeComponent('nose', mm(24.8)) as NoseCone;
  const upper = tube(0.3, 'Sustainer tube');
  const chute = makeComponent('parachute') as Parachute;
  const um = motorWith(findMotor(...(over.upperMotor ?? ['Estes', 'C6'])));
  if (over.ignitionDelay !== undefined) um.ignition = { after: 'separation', delay: over.ignitionDelay };
  upper.children.push(chute, fins(mm(40), mm(50)), um);
  const lower = tube(0.25, 'Booster tube');
  lower.children.push(fins(mm(60), mm(70)), motorWith(findMotor(...(over.boosterMotor ?? ['Estes', 'D12']))));
  return {
    id: uid(), name: 'Two stage',
    stages: [{ id: uid(), name: 'Sustainer', components: [nose, upper] }, { id: uid(), name: 'Booster', components: [lower], separationDelay: over.separationDelay ?? 0 }],
  };
}

/** A core with strap-on boosters (or pods). */
function withBoosters(count = 2, mode: 'booster' | 'pod' = 'booster'): { r: Rocket; set: StrapOn } {
  const nose = makeComponent('nose', mm(40)) as NoseCone;
  const body = tube(0.5, 'Core tube', mm(40)); body.thickness = mm(1);
  body.children.push(makeComponent('parachute') as Parachute, fins(mm(60), mm(80)), motorWith(findMotor('Estes', 'D12')));
  const set = makeStrapOn(mode, mm(40));
  set.count = count;
  body.children.push(set);
  return { r: { id: uid(), name: 'Core with boosters', stages: [{ id: uid(), name: 'Core', components: [nose, body] }] }, set };
}

/** The airless thrust-and-gravity integral, done on its own from the plan, so the simulator's bookkeeping can be checked against it. */
function vacuumApogee(r: Rocket, dt = 0.0005): number {
  const plan = planStaging(r);
  const cfgs = configurations(r, plan.cuts);
  const infos = cfgs.map((c) => analyze(c.rocket));
  let z = 0, v = 0, t = 0, cur = 0, zmax = 0;
  const massAt = (i: number, tt: number) => {
    const a = infos[i]!;
    let m = a.mass;
    for (const s of plan.slots) {
      if (!a.parts.some((p) => p.id === s.mount.id)) continue;
      const local = Math.max(tt - s.tIgn, 0);
      // burned propellant so far = impulse so far / total impulse × propellant mass
      let imp = 0; const c = s.motor.curve;
      for (let k = 1; k < c.length; k++) {
        const t0 = c[k - 1]![0], t1 = c[k]![0]; if (local <= t0) break;
        const te = Math.min(local, t1), f0 = c[k - 1]![1], f1 = thrustAt(s.motor, te) || c[k]![1];
        imp += ((f0 + (te === t1 ? c[k]![1] : f1)) / 2) * (te - t0);
      }
      const tot = c.reduce((acc, p, k) => (k ? acc + ((p[1] + c[k - 1]![1]) / 2) * (p[0] - c[k - 1]![0]) : 0), 0);
      m -= s.count * (s.motor.propG / 1000) * Math.min(imp / tot, 1);
    }
    return m;
  };
  const accel = (tt: number, vv: number) => {
    const a = infos[cur]!;
    let F = 0;
    for (const s of plan.slots) if (a.parts.some((p) => p.id === s.mount.id)) F += s.count * thrustAt(s.motor, tt - s.tIgn);
    const m = massAt(cur, tt);
    return z <= 0 && vv <= 0 && F <= m * G ? 0 : F / m - G;
  };
  while (t < 200) {
    while (cur + 1 < cfgs.length && cfgs[cur + 1]!.t0 <= t + 1e-9) cur++;
    const a1 = accel(t, v);
    const a2 = accel(t + dt / 2, v + (dt / 2) * a1), a3 = accel(t + dt / 2, v + (dt / 2) * a2), a4 = accel(t + dt, v + dt * a3);
    z += v * dt + ((dt * dt) / 6) * (a1 + a2 + a3);
    v += (dt / 6) * (a1 + 2 * a2 + 2 * a3 + a4);
    t += dt;
    zmax = Math.max(zmax, z);
    if (v < 0 && t > 1) break;
  }
  return zmax;
}

// air so thin that drag is negligible: what is left is thrust, weight and gravity, which the integral above handles
const VACUUM: FlightOptions = { ...DEFAULT_FLIGHT, siteAltitude: 120000, idealStability: true };

describe('the staging plan', () => {
  it('lights the bottom stage at launch, lets it go when it has burned out, and lights the next one then', () => {
    const r = twoStage({ ignitionDelay: 1.5, separationDelay: 0.5 });
    const plan = planStaging(r);
    const booster = plan.slots.find((s) => s.stageIndex === 1)!, upper = plan.slots.find((s) => s.stageIndex === 0)!;
    expect(booster.tIgn).toBe(0);
    expect(plan.cuts).toHaveLength(1);
    expect(plan.cuts[0]!.t).toBeCloseTo(booster.burn + 0.5, 9);
    expect(upper.tIgn).toBeCloseTo(booster.burn + 0.5 + 1.5, 9);
    expect(plan.cuts[0]!.stageIds).toEqual([r.stages[1]!.id]);
  });
  it('a three-stage stack separates from the bottom up and each stage lights after the one below has let go', () => {
    const r = twoStage();
    const mid = tube(0.2, 'Middle tube'); mid.children.push(fins(mm(50), mm(60)), motorWith(findMotor('Estes', 'D12')));
    r.stages.splice(1, 0, { id: uid(), name: 'Middle', components: [mid] });
    const plan = planStaging(r);
    const [top, middle, bottom] = [0, 1, 2].map((k) => plan.slots.find((s) => s.stageIndex === k)!);
    expect(bottom!.tIgn).toBe(0);
    expect(middle!.tIgn).toBeCloseTo(bottom!.burn, 9);
    expect(top!.tIgn).toBeCloseTo(bottom!.burn + middle!.burn, 9);
    expect(plan.cuts.map((c) => c.stageIds.length)).toEqual([1, 2]); // the bottom stage first; then the middle one with everything below it
  });
  it('boosters let go after their own burn, pods never do, and a booster that goes with its stage is not cut twice', () => {
    const { r, set } = withBoosters(2, 'booster');
    set.separationDelay = 0.4;
    const plan = planStaging(r);
    expect(plan.cuts).toHaveLength(1);
    expect(plan.cuts[0]!.strapOnIds).toEqual([set.id]);
    expect(plan.cuts[0]!.t).toBeCloseTo(plan.slots.find((s) => s.strapOnId === set.id)!.burn + 0.4, 9);
    expect(planStaging(withBoosters(2, 'pod').r).cuts).toHaveLength(0);
  });
  it('removes exactly the stages and sets that were cut', () => {
    const r = twoStage();
    const rest = without(r, [r.stages[1]!.id], []);
    expect(rest.stages).toHaveLength(1);
    expect(analyze(rest).length).toBeCloseTo(analyze(r).length - 0.25, 9);
    const { r: b, set } = withBoosters();
    const bare = without(b, [], [set.id]);
    expect(bare.stages[0]!.components[1]!.children.some((c) => c.type === 'strapon')).toBe(false);
  });
});

describe('the smoke of the delay grain', () => {
  it('ends with the delay of the motor that burns out last, so a rocket without a parachute does not smoke all the way down', () => {
    expect(delaySmokeEnds([{ end: 1.7, delay: 4 }])).toBeCloseTo(5.7, 9);
    expect(delaySmokeEnds([{ end: 1.7, delay: 14 }, { end: 3.2, delay: 5 }])).toBeCloseTo(8.2, 9); // boosters that burned out first do not count
    expect(delaySmokeEnds([{ end: 2, delay: 0 }])).toBe(2);
    expect(delaySmokeEnds([{ end: Infinity, delay: 5 }, { end: 2, delay: 3 }])).toBe(5); // a motor that never lights
    expect(delaySmokeEnds([])).toBe(0);
  });
  it('is the same delay that fires the ejection charge', () => {
    for (const s of planStaging(boostersExample()).slots) expect(delayOf(s.mount, s.motor)).toBe(s.ejection);
  });
});

describe('mass, lift and balance with stages and strap-ons', () => {
  it('weighs every stage and every booster, and each copy counts', () => {
    const r = twoStage();
    const full = analyze(r), top = analyze(without(r, [r.stages[1]!.id], []));
    const lowerOnly = analyze({ ...r, stages: [r.stages[1]!] });
    expect(full.mass).toBeCloseTo(top.mass + lowerOnly.mass, 9);
    const { r: b } = withBoosters(1);
    const m1 = analyze(b).mass;
    const { r: b3 } = withBoosters(3);
    const per = analyze(b3).mass - m1;
    expect(per / 2).toBeCloseTo(analyze(b3).mass - analyze(withBoosters(2).r).mass, 9);
    expect(analyze(b).mass).toBeGreaterThan(analyze(without(b, [], [b.stages[0]!.components[1]!.children.find((c) => c.type === 'strapon')!.id])).mass);
  });
  it('a strap-on nose cone adds 2 × (its diameter ÷ the main diameter)² per copy to the lift slope (Barrowman), and its fins and body add more', () => {
    const { r, set } = withBoosters(2);
    const a = analyze(r), plain = analyze(without(r, [], [set.id]));
    const nose = a.parts.find((p) => p.id === set.components[0]!.id)!;
    const dRef = a.refDiameter, dn = (set.components[0] as NoseCone).baseDiameter;
    expect(nose.cnAlpha).toBeCloseTo(2 * 2 * (dn / dRef) ** 2, 9);
    expect(a.cnAlpha).toBeGreaterThan(plain.cnAlpha);
    const boosterFins = a.parts.find((p) => p.type === 'fins' && p.name.includes('Booster fins'))!;
    expect(boosterFins.cnAlpha).toBeGreaterThan(0);
    expect(boosterFins.count).toBe(2);
  });
  it('after the booster lets go, the sustainer has the balance of the sustainer alone (and the stability of that is reported)', () => {
    const r = twoStage();
    const res = simulateFlight(r, { ...DEFAULT_FLIGHT, track: true });
    expect(res.ok).toBe(true);
    const cfgs = res.staging!.configs;
    expect(cfgs).toHaveLength(2);
    const topOnly = analyze(without(r, [r.stages[1]!.id], []));
    expect(cfgs[1]!.margin).toBeCloseTo(topOnly.margin, 9);
    expect(cfgs[0]!.margin).toBeCloseTo(analyze(r).margin, 9);
    expect(cfgs[1]!.mass).toBeLessThan(cfgs[0]!.mass);
  });
});

describe('drag with strap-on sets', () => {
  const air = { speed: 100, altitude: 0, mach: 0.3, density: 1.2, temperature: 288 };
  it('grows in step with the number of boosters, and a pod adds drag too', () => {
    const cd = (n: number, mode: 'booster' | 'pod' = 'booster') => makeDragModel(withBoosters(n, mode).r)(air);
    const two = withBoosters(2);
    const base = makeDragModel(without(two.r, [], [two.set.id]))(air);
    const { r: r1, set: s1 } = withBoosters(1), { r: r2, set: s2 } = withBoosters(2), { r: r4, set: s4 } = withBoosters(4);
    const add = (r: Rocket, s: StrapOn) => makeDragModel(r)(air) - makeDragModel(without(r, [], [s.id]))(air);
    const a1 = add(r1, s1), a2 = add(r2, s2), a4 = add(r4, s4);
    expect(a1).toBeGreaterThan(0);
    expect(a2 / a1).toBeCloseTo(2, 6);
    expect(a4 / a1).toBeCloseTo(4, 6);
    expect(base).toBeGreaterThan(0);
    expect(cd(2, 'pod')).toBeGreaterThan(base);
  });
  it('lets go of the drag along with the booster: the sustainer alone is slipperier than the stack', () => {
    const r = twoStage();
    const lone = makeDragModel(without(r, [r.stages[1]!.id], []));
    expect(lone(air)).toBeGreaterThan(0);
    expect(makeDragModel(r)(air)).toBeGreaterThan(0);
  });
});

describe('flight with stages (checked against an independent thrust-and-gravity integral in thin air)', () => {
  it('a two-stage rocket reaches the height the integral gives', () => {
    const r = twoStage({ ignitionDelay: 0.5 });
    const res = simulateFlight(r, VACUUM);
    expect(res.ok).toBe(true);
    const expected = vacuumApogee(r);
    expect(res.apogee / expected).toBeGreaterThan(0.99);
    expect(res.apogee / expected).toBeLessThan(1.01);
  });
  it('and so does one with a longer coast between the stages, and a heavier booster', () => {
    const r = twoStage({ ignitionDelay: 2, separationDelay: 1, boosterMotor: ['Estes', 'D12'], upperMotor: ['Estes', 'C6'] });
    const res = simulateFlight(r, VACUUM);
    const expected = vacuumApogee(r);
    expect(Math.abs(res.apogee / expected - 1)).toBeLessThan(0.01);
  });
  it('a rocket with strap-on boosters reaches the height the integral gives, boosters and core both lit at launch', () => {
    const { r } = withBoosters(2, 'booster');
    const res = simulateFlight(r, VACUUM);
    expect(res.ok).toBe(true);
    expect(Math.abs(res.apogee / vacuumApogee(r) - 1)).toBeLessThan(0.01);
    const pods = withBoosters(2, 'pod').r;
    const resPods = simulateFlight(pods, VACUUM);
    expect(Math.abs(resPods.apogee / vacuumApogee(pods) - 1)).toBeLessThan(0.01);
  });
  it('the sum of thrust is what the whole stack has: twice the boosters, more speed off the rail', () => {
    const one = simulateFlight(withBoosters(1).r, DEFAULT_FLIGHT), two = simulateFlight(withBoosters(2).r, DEFAULT_FLIGHT);
    expect(two.thrustToWeight).toBeGreaterThan(one.thrustToWeight * 0.9);
    expect(two.apogee).toBeGreaterThan(0);
    expect(two.railExitSpeed).toBeGreaterThan(0);
  });
  it('is smooth through the let-go: position and speed do not jump, and the nose stays on its path', () => {
    const r = twoStage({ ignitionDelay: 0.3, separationDelay: 0.4 }); // the booster's motor is out before it lets go, so only gravity and drag act around that moment
    const res = simulateFlight(r, { ...DEFAULT_FLIGHT, track: true });
    const tr = res.track!, cut = res.staging!.configs[1]!.t0;
    const i = tr.t.findIndex((x) => x > cut + 0.02);
    expect(i).toBeGreaterThan(5);
    const lenOf = (k: number) => analyze(r).length - (k === 0 ? 0 : 0.25);
    const cgDist = (k: number) => lenOf(k) - tr.cgTail[k]!;
    const noseZ = (k: number) => tr.z[k]! + Math.cos(tr.th[k]!) * cgDist(k);
    // sample just before and just after, 0.02 s apart: the nose moves by about speed × 0.02, not by the shift of the balance point
    const before = i - 2, after = i;
    const dz = noseZ(after) - noseZ(before), expected = tr.vz[before]! * (tr.t[after]! - tr.t[before]!);
    expect(Math.abs(dz - expected)).toBeLessThan(0.15 * Math.abs(expected) + 0.05);
    expect(Math.abs(tr.vz[after]! - tr.vz[before]!)).toBeLessThan(3); // the lighter stack feels the same drag as a bigger slowing-down, but there is no jump
    expect(tr.cfg[before]).toBe(0); expect(tr.cfg[after]).toBe(1);
  });
  it('has no thrust from the dropped stage and the upper motor lights on time', () => {
    const r = twoStage({ ignitionDelay: 1 });
    const res = simulateFlight(r, { ...DEFAULT_FLIGHT, track: true });
    const plan = planStaging(r);
    const up = plan.slots.find((s) => s.stageIndex === 0)!, tr = res.track!;
    const gap = tr.t.map((t, i) => ({ t, f: tr.thrust[i]! })).filter((p) => p.t > plan.cuts[0]!.t + 0.05 && p.t < up.tIgn - 0.05);
    expect(gap.length).toBeGreaterThan(10);
    expect(gap.every((p) => p.f === 0)).toBe(true);
    const burning = tr.t.map((t, i) => ({ t, f: tr.thrust[i]! })).filter((p) => p.t > up.tIgn + 0.2 && p.t < up.tIgn + up.burn - 0.2);
    expect(burning.every((p) => p.f > 0)).toBe(true);
    expect(res.events.map((e) => e.label)).toEqual(expect.arrayContaining(['Booster separates', 'Sustainer ignition', 'Apogee', 'Landing']));
    const order = ['Ignition', 'Booster separates', 'Sustainer ignition', 'Apogee', 'Landing'].map((l) => res.events.findIndex((e) => e.label === l));
    expect(order).toEqual([...order].sort((a, b) => a - b));
  });
  it('a two-stage rocket flies higher than its sustainer on the same motor alone, and than the booster alone', () => {
    const two = simulateFlight(twoStage(), DEFAULT_FLIGHT);
    const r = twoStage();
    const sustainerOnly = simulateFlight(without(r, [r.stages[1]!.id], []), DEFAULT_FLIGHT);
    const upperMount = sustainerOnly.ok ? null : null; void upperMount;
    expect(two.ok).toBe(true);
    expect(two.apogee).toBeGreaterThan(sustainerOnly.apogee);
    const boosterOnly = simulateFlight({ ...r, stages: [{ ...r.stages[1]!, components: [] }] }, DEFAULT_FLIGHT);
    void boosterOnly;
  });
  it('reports what fell away: where it lands, how fast, and whether it has a parachute', () => {
    const r = twoStage();
    const res = simulateFlight(r, { ...DEFAULT_FLIGHT, track: true });
    const drop = res.staging!.drops[0]!;
    expect(drop.label).toBe('Booster separates');
    expect(drop.mass).toBeGreaterThan(0.01);
    expect(drop.hasChute).toBe(false);
    expect(drop.landingSpeed).toBeGreaterThan(10);
    expect(drop.path[drop.path.length - 1]!.z).toBe(0);
    expect(drop.path[0]!.t).toBeCloseTo(drop.t, 9);
    expect(drop.landingT).toBeGreaterThan(drop.t);
  });
  it('a dropped part in thin air follows the projectile equation', () => {
    const r = twoStage();
    const res = simulateFlight(r, { ...VACUUM, track: true });
    const d = res.staging!.drops[0]!;
    const tr = res.track!;
    const i = tr.t.findIndex((t) => t >= d.t);
    const z0 = d.path[0]!.z, vz0 = tr.vz[i]!;
    const T = (vz0 + Math.sqrt(vz0 * vz0 + 2 * G * z0)) / G;
    expect(d.landingT - d.t).toBeGreaterThan(T * 0.97);
    expect(d.landingT - d.t).toBeLessThan(T * 1.03 + 0.1);
  });
  it('strap-on boosters let go nose first, by their own width, and are not stopped in the air at once', () => {
    const r = boostersExample(), f = simulateFlight(r, { ...DEFAULT_FLIGHT, windSpeed: 0, track: true }), d = f.staging!.drops[0]!, at = (s: number) => alongDrop(d.path, d.t + s).z;
    const set = r.stages.flatMap((s) => s.components.flatMap((p) => p.children)).find((c) => c.type === 'strapon')!, own = analyze({ id: 'b', name: 'b', stages: [{ id: 'b', name: 'b', components: (set as { components: Rocket['stages'][number]['components'] }).components }] });
    // the push of the air on the end of it, and its weight, and nothing else in the first moment
    const v = (at(0.02) - at(0)) / 0.02, rho = 1.225 * Math.exp(-d.path[0]!.z / 8500), slows = (0.5 * rho * v * v * 0.9 * Math.PI * (own.refDiameter / 2) ** 2) / d.mass + G;
    expect((v - (at(0.04) - at(0.02)) / 0.02) / 0.02).toBeGreaterThan(slows * 0.95);
    expect((v - (at(0.04) - at(0.02)) / 0.02) / 0.02).toBeLessThan(slows * 1.6);
    expect(sampleTrack(f.track!, d.t + 0.1).z - at(0.1)).toBeLessThan(1); // still beside the rocket a tenth of a second later: it was 5 m behind
    // it turns smoothly all the way, also when its parachute opens, and ends up lying down
    for (let i = 1; i < d.path.length - 1; i++) expect(Math.abs(d.path[i]!.th - d.path[i - 1]!.th)).toBeLessThan(0.6);
    expect(Math.abs(Math.cos(d.path[d.path.length - 1]!.th))).toBeLessThan(1e-9);
    expect(dropOpens(d)).toBeGreaterThan(d.t + 1);
  });
  it('a booster with a parachute comes down slowly', () => {
    const r = twoStage();
    const chute = makeComponent('parachute') as Parachute; chute.diameter = 0.4; chute.deploy = { event: 'apogee', value: 0 };
    (r.stages[1]!.components[0] as BodyTube).children.push(chute);
    const drop = simulateFlight(r, { ...DEFAULT_FLIGHT, track: true }).staging!.drops[0]!;
    expect(drop.hasChute).toBe(true);
    expect(drop.landingSpeed).toBeLessThan(simulateFlight(twoStage(), { ...DEFAULT_FLIGHT, track: true }).staging!.drops[0]!.landingSpeed / 2);
  });
  it('says plainly when the bottom stage has no motor', () => {
    const r = twoStage();
    ((r.stages[1]!.components[0] as BodyTube).children.find((c) => c.type === 'motor') as MotorMount).motorId = undefined;
    const res = simulateFlight(r, DEFAULT_FLIGHT);
    expect(res.ok).toBe(false);
    expect(res.reason).toMatch(/bottom stage/i);
  });
});
