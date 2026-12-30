import { beforeEach, describe, expect, it } from 'vitest';
import { analyze } from '../src/engine/analysis';
import { EXAMPLES } from '../src/engine/examples';
import { diagnose } from '../src/engine/doctor';
import { finOutline, finSpan } from '../src/engine/geometry';
import { findById, type FinSet, type Rocket } from '../src/engine/model';
import { useDesign } from '../src/store/design';
import { alongLine, applyGrab, bestFin, gripsOf, reached, type V3 } from '../src/ui/grips';
import { pickedPart } from '../src/ui/RocketModel';
import * as THREE from 'three';

const load = (id: string) => { useDesign.getState().replace(EXAMPLES.find((x) => x.id === id)!.build()); return useDesign.getState().rocket; };
const now = () => useDesign.getState().rocket;
const finsOf = (r: Rocket) => r.stages[0]!.components.flatMap((p) => p.children).find((c): c is FinSet => c.type === 'fins')!;
const grips = (id: string) => gripsOf(now(), id, analyze(now()));
const drag = (id: string, key: string, along: number, out: number) => applyGrab(grips(id).find((g) => g.key === key)!.grab, along, out);
const unit = (v: V3): V3 => { const l = Math.hypot(...v); return [v[0] / l, v[1] / l, v[2] / l]; };

describe('resizing a part by its grips', () => {
  beforeEach(() => { load('radio'); });

  it('puts a length and a diameter grip on every body part', () => {
    const r = now(), a = analyze(r), tube = r.stages[0]!.components.find((p) => p.type === 'tube')!;
    const g = gripsOf(r, tube.id, a);
    expect(g.map((q) => q.key)).toEqual(['length', 'diameter']);
    expect(g[0]!.x).toBeCloseTo(a.layout[tube.id]!.x + tube.length, 9);
    expect(gripsOf(r, null, a)).toEqual([]);
  });

  it('leaves a grip where the pointer has taken it', () => {
    const tube = now().stages[0]!.components.find((p) => p.type === 'tube')!;
    for (const [key, along, out] of [['length', 0.03, 0], ['diameter', 0, 0.004]] as const) {
      const was = grips(tube.id).find((g) => g.key === key)!;
      drag(tube.id, key, along, out);
      const is = grips(tube.id).find((g) => g.key === key)!;
      expect(is.x - was.x).toBeCloseTo(along, 6); expect(is.r - was.r).toBeCloseTo(out, 6);
    }
    const fins = finsOf(now()).id;
    for (const [key, along, out] of [['fin', 0.006, 0.01], ['span', 0, 0.008], ['root', -0.01, 0]] as const) {
      const was = grips(fins).find((g) => g.key === key)!;
      drag(fins, key, along, out);
      const is = grips(fins).find((g) => g.key === key)!;
      expect(is.x - was.x, key).toBeCloseTo(key === 'span' ? is.x - was.x : along, 6); expect(is.r - was.r, key).toBeCloseTo(out, 6);
    }
  });

  it('moves one corner of a freeform fin and leaves the others', () => {
    const id = finsOf(now()).id;
    useDesign.getState().edit(id, { shape: 'freeform', points: [[0.01, 0.03], [0.04, 0.05], [0.06, 0.02]] });
    expect(grips(id).filter((g) => g.key.startsWith('point')).length).toBe(3);
    drag(id, 'point-1', 0.005, -0.01);
    const p = finsOf(now()).points!;
    expect(p[1]![0]).toBeCloseTo(0.045, 9); expect(p[1]![1]).toBeCloseTo(0.04, 9);
    expect(p[0]).toEqual([0.01, 0.03]); expect(p[2]).toEqual([0.06, 0.02]);
  });

  it('never lets a part shrink to nothing', () => {
    const tube = now().stages[0]!.components.find((p) => p.type === 'tube')!, fins = finsOf(now()).id;
    drag(tube.id, 'length', -9, 0); drag(tube.id, 'diameter', 0, -9); drag(fins, 'span', 0, -9);
    const c = findById(now(), tube.id)!.c as typeof tube;
    expect(c.length).toBeGreaterThan(0); expect(c.type === 'tube' && c.outerDiameter).toBeGreaterThan(0); expect(finSpan(finsOf(now()))).toBeGreaterThan(0);
  });

  it('works on the fins of strap-on boosters too, and one drag is one step to undo', () => {
    load('boosters');
    const fins = now().stages.flatMap((s) => s.components).flatMap((p) => p.children).flatMap((c) => (c.type === 'strapon' ? c.components.flatMap((p) => p.children) : [])).find((c): c is FinSet => c.type === 'fins')!;
    const g = grips(fins.id).find((q) => q.key === 'span')!, span = finSpan(fins);
    for (let i = 1; i <= 5; i++) applyGrab(g.grab, 0, i * 0.002);
    expect(finSpan(findById(now(), fins.id)!.c as FinSet)).toBeCloseTo(span + 0.01, 6);
    useDesign.getState().undo();
    expect(finSpan(findById(now(), fins.id)!.c as FinSet)).toBeCloseTo(span, 9);
  });
});

describe('following the pointer in 3D', () => {
  const eye: V3 = [0.9, 0.4, 1.2], tail: V3 = [0, -1, 0];
  /** The ray from the eye to a point. */
  const to = (p: V3): V3 => unit([p[0] - eye[0], p[1] - eye[1], p[2] - eye[2]]);
  const move = (p: V3, out: V3, along: number, o: number): V3 => [p[0] + out[0] * o, p[1] - along, p[2] + out[2] * o];

  it('gives back the move that a pointer on the grip made, in every direction it can go', () => {
    for (const phi of [0.1, 0.9, 1.6, 4]) {
      const out: V3 = [Math.cos(phi), 0, -Math.sin(phi)], p = move([0, 0.1, 0], out, 0.2, 0.05);
      const both = reached(eye, to(move(p, out, 0.03, 0.02)), p, tail, out, 'both')!;
      expect(both.along).toBeCloseTo(0.03, 6); expect(both.out).toBeCloseTo(0.02, 6);
      expect(reached(eye, to(move(p, out, 0.03, 0)), p, tail, out, 'along')!.along).toBeCloseTo(0.03, 6);
      expect(reached(eye, to(move(p, out, 0, 0.02)), p, tail, out, 'out')!.out).toBeCloseTo(0.02, 6);
    }
  });

  it('still follows along the rocket when the fin is edge-on, and changes over nowhere within a drag', () => {
    const out: V3 = unit([eye[0], 0, eye[2]]), p = move([0, 0.1, 0], out, 0.2, 0.05);
    expect(reached(eye, to(move(p, out, 0.03, 0)), p, tail, out, 'both')!.along).toBeCloseTo(0.03, 6);
    for (const turn of [0.15, 0.2, 0.25, 0.3]) {
      const o: V3 = [out[0] * Math.cos(turn) - out[2] * Math.sin(turn), 0, out[0] * Math.sin(turn) + out[2] * Math.cos(turn)], q = move([0, 0.1, 0], o, 0.2, 0.05);
      let last = reached(eye, to(q), q, tail, o, 'both')!;
      for (let i = 1; i <= 60; i++) { const at = reached(eye, unit([q[0] - eye[0] + i * 0.001, q[1] - eye[1] - i * 0.0005, q[2] - eye[2]]), q, tail, o, 'both')!; expect(Math.hypot(at.along - last.along, at.out - last.out)).toBeLessThan(0.02); last = at; }
    }
  });

  it('does not jump when a line is looked at end-on', () => { expect(alongLine([0, 1, 0], [0, -1, 0], [0, 0, 0], tail)).toBeNull(); });

  it('puts the fin grips on a fin that is seen from the side, and keeps them there through a small turn', () => {
    for (let k = 0; k < 24; k++) {
      const t = (k / 24) * 2 * Math.PI, look: [number, number] = [Math.cos(t), Math.sin(t)];
      for (const n of [3, 4, 6]) { const phi = 0.3 + (2 * Math.PI * bestFin(n, 0.3, look)) / n; expect(Math.abs(Math.cos(phi) * look[1] + Math.sin(phi) * look[0])).toBeGreaterThan(0.6); }
    }
    const was = bestFin(4, 0, [1, 0.9]); expect(bestFin(4, 0, [0.95, 1], was)).toBe(was);
  });
});

describe('what a click in 3D means', () => {
  const of = (part?: string, more = {}) => { const g = new THREE.Group(), m = new THREE.Mesh(); if (part) g.userData = { part, ...more }; g.add(m); return { object: m }; };
  it('takes the nearest part, and passes over marker balls', () => {
    expect(pickedPart([of(), of('tube', { body: true }), of('motor', { inner: true })], false)).toBe('tube');
    expect(pickedPart([of()], false)).toBeNull();
  });
  it('reaches through a glass body to what is inside, but not through a fin', () => {
    const inside = [of('tube', { body: true }), of('chute', { inner: true })];
    expect(pickedPart(inside, true)).toBe('chute');
    expect(pickedPart([of('fins'), ...inside], true)).toBe('fins');
    expect(pickedPart([of('tube', { body: true })], true)).toBe('tube');
  });
});

it('a rocket with every part deleted can still be looked over', () => {
  for (const p of load('radio').stages.flatMap((s) => s.components.map((c) => c.id))) useDesign.getState().remove(p);
  const r = now();
  expect(r.stages.flatMap((s) => s.components)).toEqual([]);
  expect(diagnose(r, null as never).some((i) => i.id === 'order')).toBe(false);
});

it('draws the corner grip on the corner of the fin outline', () => {
  load('radio');
  const f = finsOf(now()), a = analyze(now()), x = a.parts.find((p) => p.id === f.id)!.x, g = grips(f.id).find((q) => q.key === 'fin')!;
  expect(g.x).toBeCloseTo(x + finOutline(f)[3]![0], 9);
});
