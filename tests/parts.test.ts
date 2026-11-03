import { describe, expect, it } from 'vitest';
import { analyze } from '../src/engine/analysis';
import { dragBase } from '../src/engine/sim';
import { ellipsePolygon, finOutline, finSpan, finTrapezoid, freeformFrom, polygonProps, scaleFin } from '../src/engine/geometry';
import { getMaterial, makeComponent as make, type BodyTube, type Child, type FinSet, type NoseCone, type Rocket } from '../src/engine/model';
import { partsList } from '../src/engine/buildsheet';
import { buildStarter, STARTERS } from '../src/engine/starters';

const makeComponent = (t: Parameters<typeof make>[0]) => make(t) as Child;
const rocket = (): Rocket => buildStarter(STARTERS[4]!);
const bodyOf = (r: Rocket) => r.stages[0]!.components.find((c) => c.type === 'tube')!;
const finsOf = (r: Rocket) => bodyOf(r).children.find((c): c is FinSet => c.type === 'fins')!;

describe('fin shapes', () => {
  it('a trapezoid is its own equivalent trapezoid', () => {
    const f = finsOf(rocket());
    const t = finTrapezoid(f);
    expect([t.rootChord, t.tipChord, t.span, t.sweep]).toEqual([f.rootChord, f.tipChord, f.span, f.sweep]);
  });
  it('an ellipse has the area of an ellipse, the span it was given, and a centred centre of area', () => {
    const f = { ...finsOf(rocket()), shape: 'elliptical' as const, rootChord: 0.06, span: 0.045 };
    const { area, cx } = polygonProps(finOutline(f));
    expect(area / ((Math.PI / 4) * 0.06 * 0.045)).toBeGreaterThan(0.99); expect(area / ((Math.PI / 4) * 0.06 * 0.045)).toBeLessThanOrEqual(1);
    expect(cx).toBeCloseTo(0.03, 4);
    const t = finTrapezoid(f);
    expect(t.span).toBe(0.045); expect(t.rootChord).toBe(0.06);
    expect(t.area).toBeCloseTo(area, 8);
    expect(polygonProps([[0, 0], [t.rootChord, 0], [t.sweep + t.tipChord, t.span], [t.sweep, t.span]]).cx).toBeCloseTo(cx, 6);
    expect(Math.max(...ellipsePolygon(0.06, 0.045).map((p) => p[1]))).toBeCloseTo(0.045, 6);
  });
  it('a freeform fin that traces a trapezoid flies exactly like that trapezoid', () => {
    const base = rocket(); const ff = rocket();
    const f = finsOf(ff);
    Object.assign(f, { shape: 'freeform', points: freeformFrom(finsOf(base)) });
    expect(finSpan(f)).toBeCloseTo(finsOf(base).span, 9);
    const a = analyze(base), b = analyze(ff);
    expect(b.margin).toBeCloseTo(a.margin, 6); expect(b.mass).toBeCloseTo(a.mass, 9); expect(b.cp).toBeCloseTo(a.cp, 6);
    expect(dragBase(ff)).toBeCloseTo(dragBase(base), 9);
  });
  it('an elliptical fin turns into freeform corners without moving', () => {
    const f = { ...finsOf(rocket()), shape: 'elliptical' as const, rootChord: 0.06, span: 0.045 };
    const pts = freeformFrom(f);
    expect(pts.length).toBeGreaterThan(10);
    const a = polygonProps(finOutline(f)).area, b = polygonProps(finOutline({ ...f, shape: 'freeform', points: pts })).area;
    expect(b).toBeCloseTo(a, 9);
  });
  it('a bigger elliptical fin adds stability, weight and drag', () => {
    const small = rocket(), big = rocket();
    for (const [r, k] of [[small, 1], [big, 1.5]] as const) { const f = finsOf(r); Object.assign(f, { shape: 'elliptical', rootChord: 0.05 * k, span: 0.04 * k }); }
    expect(analyze(big).margin).toBeGreaterThan(analyze(small).margin);
    expect(analyze(big).mass).toBeGreaterThan(analyze(small).mass);
    expect(dragBase(big)).toBeGreaterThan(dragBase(small));
  });
  it('scaling a fin scales every length, whatever its shape', () => {
    const f = { ...finsOf(rocket()), shape: 'freeform' as const, points: [[0.05, 0.02], [0.01, 0.04]] as Array<[number, number]> } as FinSet;
    const before = finSpan(f);
    scaleFin(f, 1.5);
    expect(finSpan(f)).toBeCloseTo(before * 1.5, 9);
    expect(f.points![0]![0]).toBeCloseTo(0.075, 9); expect(f.points![0]![1]).toBeCloseTo(0.03, 9);
  });
  it('edge shape changes drag only: square > rounded > airfoil', () => {
    const cd = (edge: 'square' | 'rounded' | 'airfoil') => { const r = rocket(); finsOf(r).crossSection = edge; return dragBase(r); };
    expect(cd('square')).toBeGreaterThan(cd('rounded')); expect(cd('rounded')).toBeGreaterThan(cd('airfoil'));
    const r1 = rocket(), r2 = rocket(); finsOf(r2).crossSection = 'square';
    expect(analyze(r1).cp).toBe(analyze(r2).cp); // the edge changes the weight of the fin a little (OpenRocket's volume factors) and the drag, not where the lift acts
    expect(analyze(r1).margin).toBeCloseTo(analyze(r2).margin, 1);
    expect(dragBase(rocket())).toBe(cd('rounded')); // a design with no edge setting is rounded, as before
  });
});

describe('hardware and inner parts', () => {
  it('rail buttons weigh what their volume says, and add a little drag but no lift', () => {
    const r = rocket(); const a0 = analyze(r), cd0 = dragBase(r);
    const b = makeComponent('railbutton') as Extract<Child, { type: 'railbutton' }>;
    b.count = 2;
    bodyOf(r).children.push(b);
    const a1 = analyze(r);
    const ht = b.height ?? b.baseHeight + b.flangeHeight;
    const each = getMaterial(b.material).density * (Math.PI / 4) * (b.outerDiameter ** 2 * (b.baseHeight + b.flangeHeight) + b.innerDiameter ** 2 * (ht - b.baseHeight - b.flangeHeight)); // base and flange discs, narrower neck between (OpenRocket's volumes)
    expect(a1.mass - a0.mass).toBeCloseTo(2 * each, 9);
    expect(a1.cnAlpha).toBe(a0.cnAlpha);
    const dCd = dragBase(r) - cd0;
    expect(dCd).toBeGreaterThan(0); expect(dCd).toBeLessThan(0.05);
  });
  it('tube fins steer like OpenRocket says: six tubes of the example design give its normal-force slope', () => {
    const r = rocket(); const a0 = analyze(r), cd0 = dragBase(r);
    const t = makeComponent('tubefins') as Extract<Child, { type: 'tubefins' }>;
    bodyOf(r).children.push(t);
    const a1 = analyze(r);
    expect(a1.mass).toBeGreaterThan(a0.mass); expect(a1.cnAlpha).toBeGreaterThan(a0.cnAlpha);
    expect(dragBase(r)).toBeGreaterThan(cd0);
    // OpenRocket's "Tube fin rocket" example: 6 tubes, outer diameter 24.79 mm, wall 0.33 mm, length 76.2 mm, body diameter 24.79 mm: CNα 37.85
    const body = make('tube') as BodyTube;
    Object.assign(body, { outerDiameter: 0.02479, length: 0.4 });
    const nose = make('nose', 0.02479) as NoseCone;
    const tf = makeComponent('tubefins') as Extract<Child, { type: 'tubefins' }>;
    Object.assign(tf, { count: 6, outerDiameter: 0.02479, thickness: 0.00033, length: 0.0762, anchor: 'bottom', offset: 0 });
    body.children.push(tf);
    const only = analyze({ id: 'x', name: 'x', stages: [{ id: 's', name: 's', components: [nose, body] }] });
    const noseCn = 2;
    expect(only.cnAlpha - noseCn).toBeGreaterThan(37.5); expect(only.cnAlpha - noseCn).toBeLessThan(38.2);
  });
  it('a rocket with only tube fins is as stable as OpenRocket says it is, not automatically unstable', () => {
    const r = rocket();
    bodyOf(r).children = bodyOf(r).children.filter((c) => c.type !== 'fins');
    const noFins = analyze(r).margin;
    bodyOf(r).children.push(makeComponent('tubefins'));
    expect(analyze(r).margin).toBeGreaterThan(noFins);
  });
  it('rings and inner tubes weigh like rings and tubes, and move the balance point', () => {
    const r = rocket(); const a0 = analyze(r);
    const ring = makeComponent('ring') as Extract<Child, { type: 'ring' }>;
    const inner = makeComponent('innertube') as Extract<Child, { type: 'innertube' }>;
    bodyOf(r).children.push(ring, inner);
    const a1 = analyze(r);
    const mRing = getMaterial(ring.material).density * (Math.PI / 4) * (ring.outerDiameter ** 2 - ring.innerDiameter ** 2) * ring.length;
    const ro = inner.outerDiameter / 2, ri = ro - inner.thickness;
    const mTube = getMaterial(inner.material).density * Math.PI * (ro * ro - ri * ri) * inner.length;
    expect(a1.mass - a0.mass).toBeCloseTo(mRing + mTube, 9);
    expect(a1.cg).not.toBe(a0.cg);
  });
  it('the parts list names every new part with a sensible quantity', () => {
    const r = rocket();
    bodyOf(r).children.push(makeComponent('railbutton'), makeComponent('tubefins'), makeComponent('ring'), makeComponent('innertube'));
    const kinds = partsList(r, 'metric').map((x) => x.kind);
    expect(kinds).toEqual(expect.arrayContaining(['Rail button', 'Tube fins', 'Centering ring', 'Inner tube']));
  });
});

describe('changing fin length', () => {
  it('sets the span of every fin shape and leaves the rest of the shape alone', async () => {
    const { setFinSpan } = await import('../src/engine/geometry');
    const t = { ...finsOf(rocket()) } as FinSet;
    const sweep = t.sweep, tip = t.tipChord;
    setFinSpan(t, 0.05);
    expect(t.span).toBe(0.05); expect(t.sweep).toBe(sweep); expect(t.tipChord).toBe(tip);
    const e = { ...t, shape: 'elliptical' as const } as FinSet;
    setFinSpan(e, 0.03); expect(e.span).toBe(0.03);
    const f = { ...t, shape: 'freeform' as const, points: [[0.05, 0.02], [0.01, 0.04]] as Array<[number, number]> } as FinSet;
    setFinSpan(f, 0.08);
    expect(finSpan(f)).toBeCloseTo(0.08, 9);
    expect(f.points![0]![0]).toBe(0.05); expect(f.points![1]![0]).toBe(0.01); // corners keep their place along the body
    expect(f.points![0]![1]).toBeCloseTo(0.04, 9);                              // and the shape is stretched in proportion
  });
});

describe('extending a fin where it meets the body', () => {
  it('keeps the back corner of the root and the tip of the fin where they are, for every shape and anchor', async () => {
    const { extendFinRoot, finOutline } = await import('../src/engine/geometry');
    // absolute position (from the nose) of the root's back corner and of the outermost point
    const absolute = (r: Rocket, f: FinSet) => {
      const a = analyze(r); const part = a.parts.find((p) => p.id === f.id)!;
      const out = finOutline(f).map(([x, y]) => [part.x + x, y] as [number, number]);
      const tip = out.reduce((b, q) => (q[1] > b[1] ? q : b), out[0]!);
      return { back: part.x + f.rootChord, tip: tip[0], tipY: tip[1] };
    };
    for (const anchor of ['bottom', 'top'] as const) for (const shape of ['trapezoid', 'freeform'] as const) {
      const r = rocket(); const f = finsOf(r);
      f.anchor = anchor; f.offset = 0.02;
      if (shape === 'freeform') Object.assign(f, { shape, points: freeformFrom(f) });
      const before = absolute(r, f), rc0 = f.rootChord;
      extendFinRoot(f, 0.02);
      const after = absolute(r, f);
      expect(after.back).toBeCloseTo(before.back, 9);
      expect(after.tip).toBeCloseTo(before.tip, 9);
      expect(after.tipY).toBeCloseTo(before.tipY, 9);
      expect(f.rootChord).toBeCloseTo(rc0 + 0.02, 9);
    }
  });
  it('makes a longer root heavier, and never shorter than 4 mm', async () => {
    const { extendFinRoot } = await import('../src/engine/geometry');
    const r = rocket(); const m0 = analyze(r).mass; const f = finsOf(r);
    extendFinRoot(f, 0.03); expect(analyze(r).mass).toBeGreaterThan(m0);
    extendFinRoot(f, -1); expect(f.rootChord).toBeCloseTo(0.004, 9);
  });
});
