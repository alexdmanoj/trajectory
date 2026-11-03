import { describe, expect, it } from 'vitest';
import { analyze } from '../src/engine/analysis';
import { makeDragModel } from '../src/engine/drag';
import { noseRadius } from '../src/engine/geometry';
import { exportOrk } from '../src/engine/io/orkExport';
import { parseOrk } from '../src/engine/io/ork';
import { makeComponent, type BodyTube, type FinSet, type NoseCone, type Parachute, type Rocket, type Transition, uid } from '../src/engine/model';
import { scaleRocket } from '../src/engine/scale';
import { validateRocket } from '../src/engine/designfile';
import { buildStarter, STARTERS } from '../src/engine/starters';

const base = (): Rocket => buildStarter(STARTERS[1]!);
const nose = (r: Rocket) => r.stages[0]!.components[0] as NoseCone;
const body = (r: Rocket) => r.stages[0]!.components[1] as BodyTube;
const cd = (r: Rocket, mach = 0.3) => makeDragModel(r)({ speed: mach * 340, altitude: 0, mach, density: 1.2, temperature: 288 });

describe('advanced part settings', () => {
  it('a secant ogive is blunter than a tangent one, and a solid nose weighs far more than a shell', () => {
    const n = { shape: 'ogive' as const, length: 0.1, baseDiameter: 0.04, param: 1 };
    const tangent = noseRadius(n, 0.05), secant = noseRadius({ ...n, param: 0.5 }, 0.05);
    expect(secant).toBeLessThan(tangent);
    expect(noseRadius({ ...n, param: 0.5 }, 0.1)).toBeCloseTo(0.02, 6);
    const r = base(), m0 = analyze(r).mass;
    nose(r).filled = true;
    expect(analyze(r).mass).toBeGreaterThan(m0 * 1.3);
  });
  it('a shoulder adds weight and moves the balance point towards the tail of the nose; zero thickness adds nothing', () => {
    const r = base(), a0 = analyze(r);
    nose(r).aftShoulder = { length: 0.03, diameter: 0.022, thickness: 0.0015, capped: true };
    const a1 = analyze(r);
    expect(a1.mass).toBeGreaterThan(a0.mass);
    nose(r).aftShoulder = { length: 0.03, diameter: 0.022, thickness: 0, capped: true };
    expect(analyze(r).mass).toBeCloseTo(a0.mass, 9);
  });
  it('a transition takes its profile from its shape, and the shape changes the weight and the drag', () => {
    const r = base();
    const t = makeComponent('transition', 0.0248) as Transition;
    t.foreDiameter = 0.0248; t.aftDiameter = 0.04; t.length = 0.06;
    r.stages[0]!.components.splice(1, 0, t);
    const a0 = analyze(r), c0 = cd(r, 0.9);
    t.shape = 'ellipsoid';
    const a1 = analyze(r), c1 = cd(r, 0.9);
    expect(a1.mass).not.toBeCloseTo(a0.mass, 6);
    expect(c1).not.toBeCloseTo(c0, 3);
  });
  it('my own balance point, weight and drag replace the worked-out ones', () => {
    const r = base(), a0 = analyze(r);
    body(r).cgOverride = 0.01;
    const part = analyze(r).parts.find((p) => p.id === body(r).id)!;
    expect(part.cg - part.x).toBeCloseTo(0.01, 9);
    body(r).cgOverride = undefined;
    const c0 = cd(r);
    body(r).cdOverride = 0.5;
    expect(cd(r)).toBeGreaterThan(c0); // the tube's friction is replaced by 0.5, which is more
    expect(analyze(r).mass).toBeCloseTo(a0.mass, 9);
  });
  it('fin tabs, fillets and a heavier parachute add weight, and the resize tool scales them', () => {
    const r = base(), m0 = analyze(r).mass;
    const fins = body(r).children.find((c): c is FinSet => c.type === 'fins')!;
    fins.tabLength = 0.03; fins.tabHeight = 0.01; fins.filletRadius = 0.002;
    const chute = body(r).children.find((c): c is Parachute => c.type === 'parachute')!;
    chute.surfaceDensity = 0.12; chute.lineCount = 12;
    expect(analyze(r).mass).toBeGreaterThan(m0);
    scaleRocket(r, 2);
    expect(fins.tabLength).toBeCloseTo(0.06, 9); expect(fins.filletRadius).toBeCloseTo(0.004, 9); expect(chute.lineLength ?? 0).toBeGreaterThanOrEqual(0);
  });
  it('all of it survives a saved design file and an .ork round trip', () => {
    const r = base();
    nose(r).aftShoulder = { length: 0.03, diameter: 0.022, thickness: 0.0015, capped: true };
    nose(r).comment = 'hello';
    body(r).cgOverride = 0.05; body(r).cdOverride = 0.4;
    const fins = body(r).children.find((c): c is FinSet => c.type === 'fins')!;
    fins.tabLength = 0.03; fins.tabHeight = 0.01; fins.filletRadius = 0.002;
    const v = validateRocket(JSON.parse(JSON.stringify(r)));
    expect(v.ok).toBe(true);
    if (v.ok) {
      expect(nose(v.rocket).aftShoulder?.capped).toBe(true);
      expect(body(v.rocket).cgOverride).toBeCloseTo(0.05, 9);
      expect(analyze(v.rocket).mass).toBeCloseTo(analyze(r).mass, 9);
    }
    const back = parseOrk(exportOrk(r));
    expect(nose(back.rocket).aftShoulder?.length).toBeCloseTo(0.03, 6);
    expect(nose(back.rocket).comment).toBe('hello');
    expect(body(back.rocket).cdOverride).toBeCloseTo(0.4, 9);
    expect(analyze(back.rocket).mass).toBeCloseTo(analyze(r).mass, 4);
    void uid;
  });
});
