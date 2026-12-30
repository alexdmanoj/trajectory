import { describe, expect, it } from 'vitest';
import { XMLParser } from 'fast-xml-parser';
import { strFromU8, unzipSync } from 'fflate';
import { analyze } from '../src/engine/analysis';
import { DEFAULT_FLIGHT, simulateFlight } from '../src/engine/flight';
import { exportOrk, exportOrkXml } from '../src/engine/io/orkExport';
import { parseOrk } from '../src/engine/io/ork';
import { makeComponent, type BodyTube, type Child, type FinSet, type MotorMount, type NoseCone, type Parachute, type Rocket, type StrapOn } from '../src/engine/model';
import { buildStarter, STARTERS } from '../src/engine/starters';

const kidsOf = (r: Rocket) => r.stages.flatMap((s) => s.components.flatMap((p) => p.children));

function roundTrip(r: Rocket) {
  const back = parseOrk(exportOrk(r, { railLength: 1.2, launchAngle: 3, windSpeed: 2 }));
  return back;
}

describe('OpenRocket export', () => {
  it('writes a zip holding well-formed XML in the OpenRocket layout', () => {
    const r = buildStarter(STARTERS[2]!);
    const files = unzipSync(exportOrk(r));
    expect(Object.keys(files)).toEqual(['rocket.ork']);
    const xml = strFromU8(files['rocket.ork']!);
    expect(xml.startsWith('<?xml')).toBe(true);
    const doc = new XMLParser({ ignoreAttributes: false }).parse(xml) as { openrocket: { rocket: { name: string } } };
    expect(doc.openrocket.rocket.name).toBe(r.name);
    for (const t of ['<nosecone>', '<bodytube>', '<trapezoidfinset>', '<parachute>', '<motormount>', '<motorconfiguration']) expect(xml).toContain(t);
  });
  it('escapes names', () => {
    const r = buildStarter(STARTERS[0]!); r.name = 'A & B <"rocket">';
    expect(exportOrkXml(r)).toContain('A &amp; B &lt;&quot;rocket&quot;&gt;');
    expect(roundTrip(r).rocket.name).toBe('A & B <"rocket">');
  });
  it('comes back the same through the importer: weight, balance, stability and flight, for every starter', () => {
    for (const st of STARTERS) {
      const r = buildStarter(st);
      const back = roundTrip(r);
      expect(back.supported, st.id).toBe(true);
      const a = analyze(r), b = analyze(back.rocket);
      expect(b.mass, st.id).toBeCloseTo(a.mass, 4);
      expect(b.cg, st.id).toBeCloseTo(a.cg, 4);
      expect(b.cp, st.id).toBeCloseTo(a.cp, 4);
      expect(b.margin, st.id).toBeCloseTo(a.margin, 3);
      const f1 = simulateFlight(r, DEFAULT_FLIGHT), f2 = simulateFlight(back.rocket, DEFAULT_FLIGHT);
      expect(f2.ok, st.id).toBe(true);
      expect(f2.apogee / f1.apogee, st.id).toBeGreaterThan(0.995); expect(f2.apogee / f1.apogee, st.id).toBeLessThan(1.005);
      expect(back.sims[0]).toMatchObject({ railLength: 1.2, launchAngle: 3, windSpeed: 2 });
    }
  });
  it('keeps the motor and its delay', () => {
    const r = buildStarter(STARTERS[3]!);
    const m = kidsOf(r).find((c) => c.type === 'motor') as { designation: string; delay?: number; motorId?: string };
    m.delay = 6;
    const back = roundTrip(r); const bm = kidsOf(back.rocket).find((c) => c.type === 'motor') as { motorId?: string; delay?: number };
    expect(bm.motorId).toBe(m.motorId); expect(bm.delay).toBe(6);
  });
  it('carries freeform and elliptical fins, tube fins, lug, rail buttons, colours-free parts and rings through', () => {
    const r = buildStarter(STARTERS[4]!); const tube = r.stages[0]!.components.find((c) => c.type === 'tube')!;
    const fins = tube.children.find((c) => c.type === 'fins') as FinSet;
    Object.assign(fins, { shape: 'freeform', points: [[0.02, 0.01], [0.05, 0.04], [0.07, 0.04], [0.06, 0.0]], rootChord: 0.06, angle: 15, crossSection: 'airfoil' });
    for (const t of ['lug', 'railbutton', 'tubefins', 'ring', 'innertube', 'mass'] as const) tube.children.push(makeComponent(t) as Child);
    const a = analyze(r); const back = roundTrip(r); const b = analyze(back.rocket);
    expect(back.problems).toEqual([]);
    expect(b.mass).toBeCloseTo(a.mass, 4); expect(b.cnAlpha).toBeCloseTo(a.cnAlpha, 3); expect(b.cp).toBeCloseTo(a.cp, 3);
    const bf = kidsOf(back.rocket).find((c) => c.type === 'fins') as FinSet;
    expect(bf.shape).toBe('freeform'); expect(bf.points).toHaveLength(4); expect(bf.points![1]![0]).toBeCloseTo(0.05, 6); expect(bf.angle).toBe(15); expect(bf.crossSection).toBe('airfoil');
    const types = new Set(kidsOf(back.rocket).map((c) => c.type));
    for (const t of ['lug', 'railbutton', 'tubefins', 'fins']) expect(types.has(t as Child['type'])).toBe(true);
    const e = kidsOf(r).find((c) => c.type === 'fins') as FinSet; e.shape = 'elliptical';
    expect((kidsOf(roundTrip(r).rocket).find((c) => c.type === 'fins') as FinSet).shape).toBe('elliptical');
  });
});

describe('fin cant', () => {
  it('is kept through an OpenRocket file and a design file, and (as in OpenRocket) does not change stability or height', async () => {
    const { parseDesign, serializeDesign } = await import('../src/engine/designfile');
    const r = buildStarter(STARTERS[2]!);
    const before = { a: analyze(r), f: simulateFlight(r, DEFAULT_FLIGHT) };
    (r.stages[0]!.components.flatMap((p) => p.children).find((c) => c.type === 'fins') as FinSet).cant = 4.5;
    expect(analyze(r).margin).toBe(before.a.margin);
    expect(simulateFlight(r, DEFAULT_FLIGHT).apogee).toBe(before.f.apogee);
    const viaOrk = parseOrk(exportOrk(r)).rocket;
    expect((kidsOf(viaOrk).find((c) => c.type === 'fins') as FinSet).cant).toBeCloseTo(4.5, 6);
    const res = parseDesign(serializeDesign(r));
    expect(res.ok && (kidsOf(res.rocket).find((c) => c.type === 'fins') as FinSet).cant).toBeCloseTo(4.5, 6);
  }, 30_000); // loading the design file reader can take seconds on a busy computer
});

describe('stages and strap-on sets through an OpenRocket file', () => {
  const near = (a: number, b: number, tol = 1e-4) => expect(Math.abs(a - b) / Math.max(Math.abs(b), 1e-9)).toBeLessThan(tol);
  const mm = (v: number) => v / 1000;
  it('keeps every stage, the separation delay and when each motor lights', async () => {
    const { motorWith, makeComponent: mk, uid: id } = await import('../src/engine/model');
    const { findMotor } = await import('../src/engine/motors');
    const nose = mk('nose', mm(24.8)) as NoseCone;
    const up = mk('tube', mm(24.8)) as BodyTube; up.length = 0.3; const um = motorWith(findMotor('Estes', 'C6')); um.ignition = { after: 'separation', delay: 1.2 }; up.children.push(mk('fins') as FinSet, mk('parachute') as Parachute, um);
    const low = mk('tube', mm(24.8)) as BodyTube; low.length = 0.25; low.children.push(mk('fins') as FinSet, motorWith(findMotor('Estes', 'D12')));
    const r: Rocket = { id: id(), name: 'Two', stages: [{ id: id(), name: 'Sustainer', components: [nose, up] }, { id: id(), name: 'Booster', components: [low], separationDelay: 0.7 }] };
    const back = parseOrk(exportOrk(r));
    expect(back.supported).toBe(true);
    expect(back.rocket.stages.map((s) => s.name)).toEqual(['Sustainer', 'Booster']);
    expect(back.rocket.stages[1]!.separationDelay).toBeCloseTo(0.7, 9);
    const a = analyze(r), b = analyze(back.rocket);
    near(b.mass, a.mass); near(b.cg, a.cg); near(b.cp, a.cp); near(b.margin, a.margin, 1e-3);
    const mounts = back.rocket.stages.flatMap((s) => s.components.flatMap((p) => p.children)).filter((c) => c.type === 'motor') as MotorMount[];
    expect(mounts.map((m) => m.motorId).sort()).toEqual([um.motorId, (low.children.find((c) => c.type === 'motor') as MotorMount).motorId].sort());
    const upperBack = (back.rocket.stages[0]!.components[1] as BodyTube).children.find((c) => c.type === 'motor') as MotorMount;
    expect(upperBack.ignition).toEqual({ after: 'separation', delay: 1.2 });
    const f1 = simulateFlight(r, DEFAULT_FLIGHT), f2 = simulateFlight(back.rocket, DEFAULT_FLIGHT);
    expect(f2.ok).toBe(true);
    near(f2.apogee, f1.apogee, 5e-3);
    expect(f2.staging!.configs).toHaveLength(2);
  });
  it('keeps boosters and pods: how many, how far out, when they let go', async () => {
    const { makeStrapOn, makeComponent: mk, motorWith, uid: id } = await import('../src/engine/model');
    const { findMotor } = await import('../src/engine/motors');
    const nose = mk('nose', mm(40)) as NoseCone;
    const core = mk('tube', mm(40)) as BodyTube; core.length = 0.5; core.thickness = mm(1);
    const boost = makeStrapOn('booster', mm(40)); boost.count = 3; boost.separationDelay = 0.4; boost.angle = 20;
    const pods = makeStrapOn('pod', mm(40)); pods.count = 2; pods.anchor = 'top'; pods.offset = 0.05;
    core.children.push(mk('parachute') as Parachute, mk('fins') as FinSet, motorWith(findMotor('Estes', 'D12')), boost, pods);
    const r: Rocket = { id: id(), name: 'Heavy', stages: [{ id: id(), name: 'Core', components: [nose, core] }] };
    const back = parseOrk(exportOrk(r));
    expect(back.supported).toBe(true);
    const sets = (back.rocket.stages[0]!.components[1] as BodyTube).children.filter((c): c is StrapOn => c.type === 'strapon');
    expect(sets.map((s) => s.mode).sort()).toEqual(['booster', 'pod']);
    const b2 = sets.find((s) => s.mode === 'booster')!, p2 = sets.find((s) => s.mode === 'pod')!;
    expect(b2.count).toBe(3); expect(b2.separationDelay).toBeCloseTo(0.4, 9); expect(b2.angle).toBeCloseTo(20, 9); near(b2.radialOffset, boost.radialOffset);
    expect(p2.count).toBe(2); expect(p2.anchor).toBe('top'); near(p2.offset, 0.05);
    const a = analyze(r), b = analyze(back.rocket);
    near(b.mass, a.mass); near(b.cg, a.cg); near(b.cp, a.cp); near(b.cnAlpha, a.cnAlpha);
    const f1 = simulateFlight(r, DEFAULT_FLIGHT), f2 = simulateFlight(back.rocket, DEFAULT_FLIGHT);
    near(f2.apogee, f1.apogee, 5e-3);
  });
});
