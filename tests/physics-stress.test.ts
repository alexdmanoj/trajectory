import { describe, expect, it } from 'vitest';
import { analyze } from '../src/engine/analysis';
import { makeDragModel } from '../src/engine/drag';
import { DEFAULT_FLIGHT, simulateFlight, type FlightOptions } from '../src/engine/flight';
import { makeComponent, type BodyTube, type Child, type FinSet, type MotorMount, type NoseCone, type Parachute, type Rocket } from '../src/engine/model';
import { applyMotor, MOTORS, type Motor } from '../src/engine/motors';
import { buildStarter, STARTERS } from '../src/engine/starters';

/** Small seeded generator so every failure can be reproduced from its seed. */
function rng(seed: number) {
  let a = seed >>> 0;
  return () => { a = (a + 0x6d2b79f5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}
const between = (r: () => number, lo: number, hi: number) => lo + (hi - lo) * r();
const pick = <T,>(r: () => number, xs: readonly T[]): T => xs[Math.floor(r() * xs.length)]!;

const kids = (r: Rocket) => r.stages.flatMap((s) => s.components.flatMap((p) => p.children));
const parts = (r: Rocket) => r.stages.flatMap((s) => s.components);

/** A random but buildable design, the kind someone could make with the editor (sizes within what the fields allow). */
function randomDesign(seed: number): { rocket: Rocket; opt: FlightOptions; motor: Motor } {
  const r = rng(seed);
  const rocket = buildStarter(pick(r, STARTERS));
  const tube = parts(rocket).find((p): p is BodyTube => p.type === 'tube')!;
  const nose = parts(rocket).find((p): p is NoseCone => p.type === 'nose')!;
  const dia = between(r, 0.013, 0.16);
  tube.outerDiameter = dia; tube.length = between(r, 3, 14) * dia; tube.thickness = Math.min(dia * 0.1, between(r, 0.0003, 0.004));
  nose.baseDiameter = dia; nose.length = between(r, 1.5, 6) * dia;
  nose.shape = pick(r, ['ogive', 'conical', 'ellipsoid', 'parabolic', 'power', 'haack'] as const);
  nose.param = nose.shape === 'power' ? between(r, 0.3, 1) : nose.shape === 'parabolic' ? between(r, 0, 1) : between(r, 0, 0.4);
  const fin = kids(rocket).find((c): c is FinSet => c.type === 'fins')!;
  fin.count = pick(r, [3, 3, 4, 4, 5, 6]);
  const shape = pick(r, ['trapezoid', 'trapezoid', 'elliptical', 'freeform'] as const);
  const root = between(r, 1, 3.5) * dia, span = between(r, 0.5, 2.5) * dia;
  Object.assign(fin, { shape, rootChord: root, span, tipChord: root * between(r, 0, 1), sweep: root * between(r, -0.1, 1), thickness: between(r, 0.001, 0.006), crossSection: pick(r, ['square', 'rounded', 'airfoil'] as const), angle: between(r, 0, 90) });
  if (shape === 'freeform') fin.points = [[root, span * 0.4], [root * 0.7, span], [root * 0.2, span], [0, span * 0.3]];
  if (r() < 0.4) { const t = makeComponent('tubefins') as Child; Object.assign(t, { count: pick(r, [3, 4, 6]), length: between(r, 1, 3) * dia, outerDiameter: between(r, 0.5, 1) * dia, thickness: 0.0004, anchor: 'bottom', offset: 0 }); tube.children.push(t); }
  if (r() < 0.5) tube.children.push(makeComponent('railbutton') as Child);
  if (r() < 0.3) tube.children.push(makeComponent('ring') as Child, makeComponent('innertube') as Child);
  const chute = kids(rocket).find((c): c is Parachute => c.type === 'parachute')!;
  chute.diameter = between(r, 0.1, 2.5); chute.cd = between(r, 0.5, 1.2);
  chute.deploy = pick(r, [{ event: 'apogee', value: 0 }, { event: 'ejection', value: 0 }, { event: 'altitude', value: between(r, 30, 400) }, { event: 'delay', value: between(r, 0.5, 8) }] as const) as Parachute['deploy'];
  const motor = pick(r, MOTORS);
  const mount = kids(rocket).find((c): c is MotorMount => c.type === 'motor')!;
  applyMotor(mount, motor);
  mount.delay = between(r, 1, 20);
  const opt: FlightOptions = { ...DEFAULT_FLIGHT, railLength: between(r, 0.5, 4), windSpeed: between(r, 0, 20), launchAngle: between(r, 0, 15), windExponent: pick(r, [0, 1 / 7]), siteAltitude: pick(r, [0, 0, 300, 1500]) };
  return { rocket, opt, motor };
}

const finite = (...xs: number[]) => xs.every((x) => Number.isFinite(x));

describe('physics stress: random designs, motors and winds', () => {
  it('600 random flights never crash and never report impossible numbers', () => {
    const bad: string[] = [];
    let ok = 0, failedToFly = 0;
    for (let seed = 1; seed <= 600; seed++) {
      const { rocket, opt, motor } = randomDesign(seed);
      let res;
      try { res = simulateFlight(rocket, opt); } catch (e) { bad.push(`seed ${seed}: threw ${(e as Error).message}`); continue; }
      const a = analyze(rocket);
      if (!finite(a.mass, a.cg, a.cp, a.margin, a.cnAlpha)) bad.push(`seed ${seed}: analysis not finite (${a.mass} ${a.cg} ${a.cp} ${a.margin})`);
      if (!res.ok) { failedToFly++; continue; }
      ok++;
      const { apogee, maxVelocity, flightTime, landingSpeed, drift, maxAccel, maxMach } = res;
      if (!finite(apogee, maxVelocity, flightTime, landingSpeed, drift, maxAccel, maxMach)) { bad.push(`seed ${seed}: non-finite result ${JSON.stringify({ apogee, maxVelocity, flightTime, landingSpeed, drift })}`); continue; }
      if (apogee < 0 || maxVelocity < 0 || drift < 0 || landingSpeed < 0) bad.push(`seed ${seed}: negative result ${JSON.stringify({ apogee, maxVelocity, landingSpeed, drift })}`);
      // physical ceiling: all the impulse delivered at once to the dry mass, then a free climb, plus the climb during the burn
      const dry = a.mass - (motor.propG / 1000) * 0.999;
      const v0 = motor.impNs / Math.max(dry, 0.001);
      const ceiling = (v0 * v0) / (2 * 9.80665) + v0 * motor.burn + 5;
      if (apogee > ceiling * 1.02) bad.push(`seed ${seed}: apogee ${apogee.toFixed(0)} m beats the physical ceiling ${ceiling.toFixed(0)} m`);
      if (maxVelocity > v0 * 1.02 + 5) bad.push(`seed ${seed}: max speed ${maxVelocity.toFixed(0)} m/s beats the ceiling ${v0.toFixed(0)} m/s`);
      if (res.t.some((t, i) => i > 0 && t < res.t[i - 1]!)) bad.push(`seed ${seed}: time goes backwards`);
      if (res.alt.some((z) => z < -1e-6)) bad.push(`seed ${seed}: below the ground`);
    }
    expect(bad.slice(0, 12)).toEqual([]);
    expect(ok).toBeGreaterThan(200);
    console.log(`random flights: ${ok} flew, ${failedToFly} could not lift`);
  }, 120000);

  it('drag is finite, positive and has no jumps from Mach 0 to 3 for random designs', () => {
    const bad: string[] = [];
    for (let seed = 1; seed <= 150; seed++) {
      const { rocket } = randomDesign(seed * 7);
      const cd = makeDragModel(rocket);
      let prev = NaN;
      for (let m = 0.02; m <= 3; m += 0.02) {
        const v = cd({ speed: m * 340, altitude: 0, mach: m, density: 1.225, temperature: 288.15 });
        if (!Number.isFinite(v) || v <= 0 || v > 25) { bad.push(`seed ${seed}: Cd ${v} at Mach ${m.toFixed(2)}`); break; }
        if (Number.isFinite(prev) && Math.abs(v - prev) / prev > 0.22) { bad.push(`seed ${seed}: Cd jumps ${prev.toFixed(3)} to ${v.toFixed(3)} at Mach ${m.toFixed(2)}`); break; }
        prev = v;
      }
    }
    expect(bad.slice(0, 10)).toEqual([]);
  });
});

describe('physics stress: things that must move the right way', () => {
  const base = () => buildStarter(STARTERS[4]!);
  const fly = (r: Rocket, o: Partial<FlightOptions> = {}) => simulateFlight(r, { ...DEFAULT_FLIGHT, ...o });
  const withMotor = (r: Rocket, scale: number) => {
    const mount = kids(r).find((c): c is MotorMount => c.type === 'motor')!;
    const m = MOTORS.find((x) => x.id === mount.motorId)!;
    return { ...m, curve: m.curve.map(([t, f]) => [t, f * scale] as [number, number]), impNs: m.impNs * scale, avgN: m.avgN * scale, maxN: m.maxN * scale };
  };

  it('more thrust, more height; more weight, less height', () => {
    const r = base();
    const lo = fly(r, { motor: withMotor(r, 0.8) }).apogee, mid = fly(r).apogee, hi = fly(r, { motor: withMotor(r, 1.25) }).apogee;
    expect(lo).toBeLessThan(mid); expect(mid).toBeLessThan(hi);
    const heavy = base(); const mass = kids(heavy).find((c) => c.type === 'mass')!; if (mass.type === 'mass') mass.mass *= 3;
    const h = fly(heavy);
    if (analyze(heavy).margin >= 1) expect(h.apogee).toBeLessThan(mid);
  });
  it('a bigger parachute lands slower, and wind never makes it land closer', () => {
    const speeds = [0.2, 0.3, 0.45, 0.7].map((d) => { const r = base(); kids(r).find((c): c is Parachute => c.type === 'parachute')!.diameter = d; return fly(r).landingSpeed; });
    for (let i = 1; i < speeds.length; i++) expect(speeds[i]!).toBeLessThan(speeds[i - 1]!);
    const drift = [0, 2, 5, 8].map((w) => fly(base(), { windSpeed: w, windExponent: 0 }).drift);
    for (let i = 1; i < drift.length; i++) expect(drift[i]!).toBeGreaterThanOrEqual(drift[i - 1]! - 1e-6);
    expect(drift[0]!).toBeLessThan(2);
  });
  it('thinner air at a high launch site gives a higher flight', () => {
    expect(fly(base(), { siteAltitude: 1500 }).apogee).toBeGreaterThan(fly(base()).apogee);
  });
  it('fast mode agrees with the full-accuracy run to within 1%', () => {
    for (let seed = 1; seed <= 25; seed++) {
      const { rocket, opt } = randomDesign(seed * 13);
      if (analyze(rocket).margin < 1.2) continue; // unstable designs are chaotic by nature
      const a = simulateFlight(rocket, { ...opt, windSpeed: 0, launchAngle: 0 }), b = simulateFlight(rocket, { ...opt, windSpeed: 0, launchAngle: 0, fast: true });
      if (a.ok && b.ok && a.apogee > 20) expect(Math.abs(a.apogee - b.apogee) / a.apogee, `seed ${seed}`).toBeLessThan(0.01);
    }
  });
  it('no wind and a vertical rail: a stable rocket lands where it started', () => {
    const res = fly(base(), { windSpeed: 0, launchAngle: 0 });
    expect(res.drift).toBeLessThan(3);
    expect(Math.abs(res.landingEast) + Math.abs(res.landingNorth)).toBeLessThan(4);
  });
  it('stability moves the way a designer expects', () => {
    const r = base(); const a0 = analyze(r);
    const weighted = structuredClone(r); const w = kids(weighted).find((c) => c.type === 'mass')!; if (w.type === 'mass') w.mass += 0.02;
    expect(analyze(weighted).margin).toBeGreaterThan(a0.margin);          // nose weight moves the balance point forward
    const longer = structuredClone(r); const f = kids(longer).find((c): c is FinSet => c.type === 'fins')!; f.span *= 1.3;
    expect(analyze(longer).cnAlpha).toBeGreaterThan(a0.cnAlpha);          // bigger fins steer harder
    expect(analyze(longer).cp).toBeGreaterThan(a0.cp - 0.02);             // and the centre of pressure does not move forward
  });
  it('the flight does not depend on how the parts are stored: undo-style clones fly identically', () => {
    const r = base(); const c = structuredClone(r);
    expect(fly(c).apogee).toBe(fly(r).apogee);
  });
});

describe('physics stress: extreme but allowed inputs', () => {
  it('very small and very large parts do not produce NaN anywhere in the analysis', () => {
    const bad: string[] = [];
    for (let seed = 1; seed <= 200; seed++) {
      const r = rng(seed * 31);
      const rocket = buildStarter(pick(r, STARTERS));
      const tube = parts(rocket).find((p): p is BodyTube => p.type === 'tube')!;
      tube.outerDiameter = pick(r, [0.002, 0.003, 0.5, 1]); tube.length = pick(r, [0.005, 0.01, 8]); tube.thickness = pick(r, [1e-4, 0.001, 0.2]);
      const fin = kids(rocket).find((c): c is FinSet => c.type === 'fins')!;
      Object.assign(fin, { rootChord: pick(r, [0.002, 0.05, 2]), tipChord: pick(r, [0, 0.01, 2]), span: pick(r, [0.002, 0.05, 2]), sweep: pick(r, [-0.2, 0, 1]), thickness: pick(r, [1e-4, 0.002, 0.1]), count: pick(r, [1, 3, 12]) });
      const a = analyze(rocket);
      if (!finite(a.mass, a.cg, a.cp, a.margin, a.cnAlpha, a.length)) { bad.push(`seed ${seed}: ${JSON.stringify({ m: a.mass, cg: a.cg, cp: a.cp, mg: a.margin })}`); continue; }
      let res; try { res = simulateFlight(rocket, DEFAULT_FLIGHT); } catch (e) { bad.push(`seed ${seed}: threw ${(e as Error).message}`); continue; }
      if (res.ok && !finite(res.apogee, res.maxVelocity, res.flightTime)) bad.push(`seed ${seed}: non-finite flight`);
      if (!res.ok && !res.reason) bad.push(`seed ${seed}: failed without saying why`);
    }
    expect(bad.slice(0, 10)).toEqual([]);
  }, 120000);
});
