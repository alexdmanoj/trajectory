import { describe, expect, it } from 'vitest';
import { analyze, stabilityVerdict } from '../src/engine/analysis';
import { noseRadius } from '../src/engine/geometry';
import { defaultRocket, makeComponent, uid, type BodyTube, type FinSet, type NoseCone, type Rocket } from '../src/engine/model';
import { evalExpression, parseQuantity } from '../src/engine/units';

const noseOnly = (shape: NoseCone['shape'], param = 0.5): Rocket => {
  const n = makeComponent('nose') as NoseCone;
  n.shape = shape; n.param = param; n.length = 0.1; n.baseDiameter = 0.04;
  return { id: uid(), name: 't', stages: [{ id: uid(), name: 's', components: [n] }] };
};

describe('nose cone Barrowman CP', () => {
  it('cone: CN=2, CP at 2/3 L', () => {
    const a = analyze(noseOnly('conical'));
    expect(a.cnAlpha).toBeCloseTo(2, 6);
    expect(a.cp / 0.1).toBeCloseTo(2 / 3, 2);
  });
  it('ellipsoid: CP at 1/3 L', () => expect(analyze(noseOnly('ellipsoid')).cp / 0.1).toBeCloseTo(1 / 3, 2));
  it('half-power (parabola) : CP at 1/2 L', () => expect(analyze(noseOnly('power', 0.5)).cp / 0.1).toBeCloseTo(0.5, 2));
  it('tangent ogive: CP near 0.466 L', () => expect(analyze(noseOnly('ogive', 1)).cp / 0.1).toBeCloseTo(0.466, 1));
  it('profile reaches base radius at the base and 0 at the tip', () => {
    for (const shape of ['conical', 'ogive', 'ellipsoid', 'parabolic', 'power', 'haack'] as const) {
      const n = { shape, length: 0.1, baseDiameter: 0.04, param: shape === 'power' ? 0.5 : shape === 'haack' ? 0 : 0.5 };
      expect(noseRadius(n, 0)).toBeCloseTo(0, 6);
      expect(noseRadius(n, 0.1)).toBeCloseTo(0.02, 6);
    }
  });
});

describe('fin normal force (hand-calculated)', () => {
  it('4 trapezoidal fins on a 40 mm body', () => {
    const tube = makeComponent('tube', 0.04) as BodyTube;
    const f = makeComponent('fins') as FinSet;
    Object.assign(f, { count: 4, rootChord: 0.1, tipChord: 0.05, span: 0.06, sweep: 0.04, anchor: 'bottom', offset: 0 });
    tube.length = 0.3;
    tube.children = [f];
    const a = analyze({ id: uid(), name: 't', stages: [{ id: uid(), name: 's', components: [tube] }] });
    // Kfb=1.25, 4N(s/d)^2=36, denominator 1+sqrt(1+(2*0.06185/0.15)^2)=2.2962 → 19.60
    expect(a.cnAlpha).toBeCloseTo(19.6, 1);
    // CP from root LE: Xs/3*(Cr+2Ct)/(Cr+Ct) + 1/6*(Cr+Ct-CrCt/(Cr+Ct)) = 0.017778+0.019444 = 0.037222; fins start at 0.3-0.1
    expect(a.cp).toBeCloseTo(0.2 + 0.037222, 4);
  });
});

describe('whole-rocket analysis', () => {
  it('default rocket is stable between 1 and 3 calibers', () => {
    const a = analyze(defaultRocket());
    expect(a.margin).toBeGreaterThan(1);
    expect(a.margin).toBeLessThan(3);
    expect(a.cp).toBeGreaterThan(a.cg);
    expect(a.mass).toBeGreaterThan(0.03);
    expect(a.mass).toBeLessThan(0.15);
  });
  it('mass override replaces computed mass', () => {
    const r = defaultRocket();
    const nose = r.stages[0]!.components[0]!;
    nose.massOverride = 0.5;
    expect(analyze(r).parts.find((p) => p.id === nose.id)!.mass).toBe(0.5);
  });
  it('verdict thresholds', () => {
    expect(stabilityVerdict(0.2).color).toBe('red');
    expect(stabilityVerdict(0.8).color).toBe('yellow');
    expect(stabilityVerdict(1.5).color).toBe('green');
    expect(stabilityVerdict(3).color).toBe('yellow');
    expect(stabilityVerdict(6).color).toBe('red');
  });
});

describe('units & math input', () => {
  it('evaluates expressions', () => {
    expect(evalExpression('2*25.4')).toBeCloseTo(50.8);
    expect(evalExpression('(1+2)*3-4/2')).toBe(7);
    expect(evalExpression('2^3')).toBe(8);
    expect(evalExpression('2+')).toBeNull();
    expect(evalExpression('abc')).toBeNull();
  });
  it('parses unit suffixes', () => {
    expect(parseQuantity('3 in', 'length', 'metric')).toBeCloseTo(0.0762);
    expect(parseQuantity('2*25.4', 'length', 'metric')).toBeCloseTo(0.0508);
    expect(parseQuantity('2*25.4', 'length', 'imperial')).toBeCloseTo(1.2916);
    expect(parseQuantity('10 g', 'mass', 'imperial')).toBeCloseTo(0.01);
    expect(parseQuantity('10 g', 'length', 'metric')).toBeNull();
  });
});
