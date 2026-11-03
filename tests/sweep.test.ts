import { describe, expect, it } from 'vitest';
import { DEFAULT_FLIGHT } from '../src/engine/flight';
import { availableParams, bestPoint, defaultRange, evaluateMotor, isUsable, motorsThatFit, rankForApogee, runSweep, SWEEP_PARAMS } from '../src/engine/sweep';
import { blankRocket, buildStarter, STARTERS } from '../src/engine/starters';

const rocket = () => buildStarter(STARTERS[4]!);
const param = (id: string) => SWEEP_PARAMS.find((p) => p.id === id)!;

describe('parametric sweep', () => {
  it('only offers parameters the design has', () => {
    expect(availableParams(rocket()).map((p) => p.id)).toEqual(expect.arrayContaining(['fin-span', 'nose-length', 'tube-length', 'chute-diameter']));
    expect(availableParams(blankRocket()).some((p) => p.id === 'fin-span')).toBe(false);
  });
  it('bigger fins move the stability margin up and never change the original rocket', () => {
    const r = rocket(); const before = JSON.stringify(r);
    const p = param('fin-span');
    const pts = runSweep(r, p, defaultRange(p.get(r)!), 7, DEFAULT_FLIGHT);
    expect(JSON.stringify(r)).toBe(before);
    expect(pts[pts.length - 1]!.margin).toBeGreaterThan(pts[0]!.margin + 0.5); // not strictly rising: heavier fins also pull the balance point back
    expect(pts.every((x) => x.ok)).toBe(true);
  });
  it('a bigger parachute lands slower and does not change the height', () => {
    const r = rocket(); const p = param('chute-diameter');
    const pts = runSweep(r, p, defaultRange(p.get(r)!), 5, DEFAULT_FLIGHT);
    expect(pts[4]!.landingSpeed).toBeLessThan(pts[0]!.landingSpeed);
    expect(Math.abs(pts[4]!.apogee - pts[0]!.apogee) / pts[0]!.apogee).toBeLessThan(0.05); // a bigger parachute weighs a little more
  });
  it('picks the best acceptable point, and none when nothing is stable', () => {
    const r = rocket(); const p = param('fin-span');
    const pts = runSweep(r, p, defaultRange(p.get(r)!), 9, DEFAULT_FLIGHT);
    const i = bestPoint(pts, { kind: 'max-apogee' });
    if (i >= 0) {
      expect(pts[i]!.margin).toBeGreaterThanOrEqual(1); expect(pts[i]!.margin).toBeLessThanOrEqual(2.5);
      for (const q of pts) if (q.margin >= 1 && q.margin <= 2.5 && q.ok && (q.flutterMargin === null || q.flutterMargin >= 1.5)) expect(q.apogee).toBeLessThanOrEqual(pts[i]!.apogee + 1e-6);
    }
    expect(bestPoint(pts.map((x) => ({ ...x, margin: 0.1 })), { kind: 'max-apogee' })).toBe(-1);
  });
});

describe('motor comparison', () => {
  it('lists only motors that fit the tube and ranks the closest height first', () => {
    const r = rocket();
    const fit = motorsThatFit(r);
    expect(fit.length).toBeGreaterThan(10);
    const tube = r.stages[0]!.components.find((c) => c.type === 'tube') as { outerDiameter: number; thickness: number };
    for (const m of fit) expect(m.dia / 1000).toBeLessThanOrEqual(tube.outerDiameter - 2 * tube.thickness + 1e-6);
    const rows = fit.slice(0, 60).map((m) => evaluateMotor(r, m, DEFAULT_FLIGHT));
    const ranked = rankForApogee(rows, 300);
    const firstUsable = ranked.findIndex(isUsable);
    if (firstUsable >= 0 && ranked.filter(isUsable).length > 1) {
      const u = ranked.filter(isUsable);
      for (let i = 1; i < u.length; i++) expect(Math.abs(u[i]!.apogee - 300)).toBeGreaterThanOrEqual(Math.abs(u[i - 1]!.apogee - 300) - 1e-9);
    }
    // bigger motor, higher flight
    const bySize = [...rows].filter((x) => x.ok).sort((a, b) => a.motor.impNs - b.motor.impNs);
    expect(bySize[bySize.length - 1]!.apogee).toBeGreaterThan(bySize[0]!.apogee);
  });
  it('does not touch the rocket and reports the ideal delay', () => {
    const r = rocket(); const before = JSON.stringify(r);
    const m = motorsThatFit(r).find((x) => x.impNs > 5)!;
    const row = evaluateMotor(r, m, DEFAULT_FLIGHT);
    expect(JSON.stringify(r)).toBe(before);
    if (row.ok) { expect(row.coastTime).toBeGreaterThan(0); expect(row.coastTime).toBeLessThan(30); }
  });
});

describe('unstable rockets stay physical', () => {
  it('clearly unstable rockets never fly higher or faster than the same rocket made stable', () => {
    const r = rocket(); const p = param('fin-span');
    const pts = runSweep(r, p, { min: p.get(r)! * 0.2, max: p.get(r)! * 1.6 }, 25, DEFAULT_FLIGHT);
    const stable = pts.filter((x) => x.margin >= 1 && x.margin <= 2.5);
    const bestStable = Math.max(...stable.map((x) => x.apogee)), fastest = Math.max(...stable.map((x) => x.maxVelocity));
    expect(pts.some((x) => x.margin < -1)).toBe(true); // before the fix these flew to several kilometres at thousands of m/s
    for (const x of pts.filter((y) => y.margin < -1)) { expect(x.apogee).toBeLessThan(bestStable); expect(x.maxVelocity).toBeLessThan(fastest * 1.5); } // smaller fins also mean less drag early on, but never by much
  });
});

describe('barely stable rockets do not fly perfectly', () => {
  it('a margin of about 0.1 caliber swings well off the flight path, and a margin of 1 or more is unaffected', async () => {
    const { simulateFlight } = await import('../src/engine/flight');
    const { analyze } = await import('../src/engine/analysis');
    const r = rocket();
    const stable = simulateFlight(r, DEFAULT_FLIGHT);
    expect(analyze(r).margin).toBeGreaterThanOrEqual(1);
    // shrink the fins until the margin is about 0.1
    const p = structuredClone(r); const fin = p.stages[0]!.components.flatMap((c) => c.children).find((c) => c.type === 'fins') as { span: number };
    for (let i = 0; i < 200 && analyze(p).margin > 0.1; i++) fin.span *= 0.98;
    const margin = analyze(p).margin;
    expect(margin).toBeLessThan(0.3); expect(margin).toBeGreaterThan(-0.2);
    const bad = simulateFlight(p, DEFAULT_FLIGHT);
    expect(bad.maxAoA).toBeGreaterThan(15);            // it swings well off the flight path
    expect(bad.maxAoA).toBeGreaterThan(stable.maxAoA * 3);
    const again = simulateFlight(r, DEFAULT_FLIGHT);
    expect(again.apogee).toBe(stable.apogee);           // stable designs are untouched
  });
});

describe('nose weight sweep', () => {
  it('adds and removes weight, moving stability forward and apogee down', async () => {
    const { analyze } = await import('../src/engine/analysis');
    const p = param('ballast');
    const r = rocket();
    expect(availableParams(r).map((x) => x.id)).toContain('ballast');
    const range = defaultRange(p.get(r)!, r, p);
    expect(range.min).toBe(0); expect(range.max).toBeGreaterThan(p.get(r)!);
    const pts = runSweep(r, p, range, 7, DEFAULT_FLIGHT);
    expect(pts[0]!.value).toBe(0);
    for (let i = 1; i < pts.length; i++) { expect(pts[i]!.margin).toBeGreaterThan(pts[i - 1]!.margin); expect(pts[i]!.mass).toBeGreaterThan(pts[i - 1]!.mass); }
    expect(pts[pts.length - 1]!.apogee).toBeLessThan(pts[0]!.apogee);
    const probe = structuredClone(r); p.set(probe, 0);
    expect(p.get(probe)).toBe(0); expect(analyze(probe).mass).toBeLessThan(analyze(r).mass + 1e-9);
    p.set(probe, 0.01); expect(p.get(probe)).toBeCloseTo(0.01, 9);
    const nose = probe.stages[0]!.components.find((c) => c.type === 'nose')!;
    expect(nose.children.filter((c) => c.type === 'mass').length).toBe(1); // adding again does not stack parts
    p.set(probe, 0.02); expect(nose.children.filter((c) => c.type === 'mass').length).toBe(1);
  });
});
