import { describe, expect, it } from 'vitest';
import { analyze } from '../src/engine/analysis';
import { decodeShare, encodeShare, parseDesign, serializeDesign } from '../src/engine/designfile';
import { diagnose } from '../src/engine/doctor';
import { makeDragModel } from '../src/engine/drag';
import { gliderExample } from '../src/engine/examples';
import { DEFAULT_FLIGHT, simulateFlight, type FlightOptions } from '../src/engine/flight';
import { airframe, glideOf, glideParts, isGlider, podOf, trimGlider, wingBreaks, type Flow } from '../src/engine/glider';
import { gliderChecks } from '../src/engine/gliderdoctor';
import { addGlidePart } from '../src/engine/gliderkit';
import { makeComponent, motorMounts, uid, type BodyTube, type FinSet, type NoseCone, type Rocket } from '../src/engine/model';
import { crashOf, duration, sampleAttitude, sampleTrack } from '../src/engine/playback';
import { buildStarter, STARTERS } from '../src/engine/starters';
import { designGap } from '../src/engine/strapon';
import { DEFAULT_THRESHOLDS } from '../src/engine/thresholds';
import { coefficients, finiteSlope, slopeFactor, surfaceOf } from '../src/engine/wing';
import { gliderBody, GliderPose } from '../src/ui/player/gliderPose';

const mm = (v: number) => v / 1000, DEG = Math.PI / 180, G = 9.80665, RHO = 1.225, MU = 1.79e-5;
const fly = (r: Rocket, o: Partial<FlightOptions> = {}) => simulateFlight(r, { ...DEFAULT_FLIGHT, ...o });
const part = (r: Rocket, k: 'wing' | 'tail' | 'fin') => glideParts(r).find((g) => g.f.glide === k)!;
const without = (r: Rocket, k: 'tail' | 'fin') => { const g = part(r, k); g.host.children = g.host.children.filter((c) => c !== g.f) as typeof g.host.children; };
const issues = (r: Rocket) => diagnose(r, fly(r), DEFAULT_THRESHOLDS, 'metric').filter((i) => i.severity !== 'info');
const example = gliderExample(), calm = fly(example, { track: true });

/** The two small balsa gliders whose free flights were measured with cameras: Uhlig and Selig, AIAA 2011-3659. Flat sheets, so with square edges. */
function measured(big: boolean): Rocket {
  const d = mm(5), nose = makeComponent('nose', d) as NoseCone, t = makeComponent('tube', d) as BodyTube, tip = big ? 50.8 : 52.1;
  Object.assign(nose, { length: mm(17.5), material: 'balsa' }); Object.assign(t, { length: mm(300), filled: true, material: 'balsa' });
  const fin = (o: Partial<FinSet>) => t.children.push(Object.assign(makeComponent('fins') as FinSet, { anchor: 'top', crossSection: 'square', angle: 0, count: 2, sweep: 0 }, o));
  fin({ glide: 'wing', rootChord: mm(66), tipChord: mm(tip), span: mm((big ? 304 : 244) / 2 - 2.5), sweep: mm((66 - tip) / 2), thickness: mm(1.78), dihedral: 4.5, camber: 0, offset: mm(80) });
  fin({ glide: 'tail', rootChord: mm(25.4), tipChord: mm(25.4), span: mm(76.2 / 2 - 2.5), thickness: mm(1), offset: mm(240) - mm(25.4) / 4 });
  fin({ glide: 'fin', count: 1, angle: 90, rootChord: mm(30), tipChord: mm(25), span: mm(34), sweep: mm(5), thickness: mm(1), anchor: 'bottom', offset: 0 });
  return { id: uid(), name: 'Measured glider', stages: [{ id: uid(), name: 'g', components: [nose, t] }] };
}
function polar(r: Rocket, V: number, balance = 0.42) {
  const a = analyze(r), air = airframe(r, a)!, w = air.wing, cd0 = makeDragModel(r)({ speed: V, altitude: 0, mach: V / 340, density: RHO, temperature: 288.15 }), cg = w.x - w.mac / 4 + balance * w.mac;
  const at = (deg: number) => {
    const al = deg * DEG, f: Flow = { nose: V * Math.cos(al), back: -V * Math.sin(al), right: 0, pitch: 0, yaw: 0, rho: RHO, mu: MU, mach: V / 340, cg, high: 0, popped: true, cd0 }, x = air.act(f), q = 0.5 * RHO * V * V * w.S;
    return { L: (x.back * Math.cos(al) + x.nose * Math.sin(al)) / q, D: (x.back * Math.sin(al) - x.nose * Math.cos(al)) / q, M: x.pitch / q / w.mac };
  };
  return { at, w, balance };
}

describe('against gliders that were measured', () => {
  for (const [big, slope, k, cd0] of [[true, 3.26, 0.196, 0.072], [false, 3.14, 0.217, 0.063]] as const) {
    it(`${big ? 'the large' : 'the small'} wing of Uhlig and Selig: lift, drag, best glide and neutral point`, () => {
      const r = measured(big), mac = airframe(r)!.wing.mac, V = ((big ? 14100 : 15600) * 1.81e-5) / RHO / mac, p = polar(r, V), F0 = p.at(0), F6 = p.at(6);
      expect((F6.L - F0.L) / (6 * DEG) / slope).toBeGreaterThan(0.93); expect((F6.L - F0.L) / (6 * DEG) / slope).toBeLessThan(1.07);
      const K = (F6.D - F0.D) / F6.L ** 2; expect(K / k).toBeGreaterThan(0.9); expect(K / k).toBeLessThan(1.1);
      expect(Math.abs(F0.D - cd0)).toBeLessThan(0.008);
      const best = Math.max(...[3, 4, 5, 6, 7, 8, 9, 10, 12].map((d) => p.at(d).L / p.at(d).D)); expect(best).toBeGreaterThan(3.8); expect(best).toBeLessThan(4.7);
      const margin = -(p.at(5).M - p.at(3).M) / (p.at(5).L - p.at(3).L), chord = (p.w.quarter - mac / 4 + (p.balance + margin) * mac) / mm(66); // from the front of the root
      expect(chord).toBeGreaterThan(0.35); expect(chord).toBeLessThan(0.6);
    });
  }
  it('small wings lift less than the textbook says, large fast ones about as much', () => {
    expect(finiteSlope(1e6, 0)).toBeCloseTo(2 * Math.PI, 3); // an endless wing
    expect(slopeFactor(14100)).toBeLessThan(0.75); expect(slopeFactor(22300)).toBeGreaterThan(0.75); expect(slopeFactor(500000)).toBeGreaterThan(0.95);
    const f = Object.assign(makeComponent('fins') as FinSet, { glide: 'wing', span: 0.5, rootChord: 0.1, tipChord: 0.1, sweep: 0, dihedral: 0, camber: 0, crossSection: 'airfoil' }), s = surfaceOf(f, 0);
    expect(s.S).toBeCloseTo(0.1, 9); expect(s.AR).toBeCloseTo(10, 9);
    // the usual estimate 2 pi / (1 + 2 / AR), within 10%
    const slope = coefficients(s, 2 * DEG, 5e5).cl / (2 * DEG); expect(slope / ((2 * Math.PI) / 1.2)).toBeGreaterThan(0.9); expect(slope / ((2 * Math.PI) / 1.2)).toBeLessThan(1.05);
    // the drag that comes with the lift is at least the induced drag, and an upside-down wing without an arch does the mirror image
    for (const d of [1, 3, 6, 10]) { const c = coefficients(s, d * DEG, 3e4), m = coefficients(s, -d * DEG, 3e4); expect(c.cd).toBeGreaterThanOrEqual((c.cl ** 2 / (Math.PI * 10)) * 0.999); expect(m.cd).toBeCloseTo(c.cd, 1); expect(Math.sign(m.cl)).toBe(-Math.sign(c.cl)); }
  });
  it('the neutral point agrees with the rule of thumb of MIT\'s basic aircraft design rules', () => {
    const d = glideOf(example)!, h = surfaceOf(part(example, 'tail').f, 0), w = surfaceOf(part(example, 'wing').f, 0);
    const rule = 0.25 + ((1 + 2 / w.AR) / (1 + 2 / h.AR)) * (1 - 4 / (w.AR + 2)) * d.tailVolume;
    expect(Math.abs(d.neutral - rule)).toBeLessThan(0.12); // parts of the chord
    expect(d.tailVolume).toBeGreaterThan(0.3); expect(d.finVolume).toBeGreaterThan(0.02);
  });
});

describe('the example glider', () => {
  it('climbs under power, drops its pod with the ejection charge, glides and lands', () => {
    expect(calm.ok, calm.reason).toBe(true);
    expect(calm.apogee).toBeGreaterThan(50); expect(calm.apogee).toBeLessThan(150);
    const g = calm.glide!, drop = calm.staging!.drops[0]!;
    expect(g.outcome).toBe('landed'); expect(g.t).toBeCloseTo(drop.t, 2); expect(drop.hasChute).toBe(true); expect(drop.landingSpeed).toBeLessThan(6);
    expect(Math.abs(g.t - calm.apogeeTime)).toBeLessThan(1.5);
    expect(calm.events.map((e) => e.label)).toContain('Starts to glide'); expect(crashOf(calm)).toBeNull();
    expect(g.load).toBeLessThan(wingBreaks(example)! / 3);
    expect(duration(calm)).toBeGreaterThan(calm.flightTime + 1);
  });
  it('gives no warning, and every glide check is good', () => {
    expect(issues(example).map((i) => i.title)).toEqual([]);
    expect(gliderChecks(example, calm, 'metric' as never).filter((c) => c.level !== 'ok').map((c) => c.id)).toEqual([]);
    expect(designGap(example, podOf(example)!)!).toBeGreaterThan(0); // mm between the pod and the rest
  });
  it('is the same glider after it is saved, or sent as a link', () => {
    const file = parseDesign(serializeDesign(example)), link = decodeShare(encodeShare(example));
    for (const b of [file, link]) { expect(b.ok).toBe(true); if (!b.ok) continue; const f = fly(b.rocket); expect(f.apogee).toBeCloseTo(calm.apogee, 6); expect(f.glide!.ratio).toBeCloseTo(calm.glide!.ratio, 6); expect(podOf(b.rocket)?.atEjection).toBe(true); }
  });
  it('comes down in wind too, carried along with the air', () => {
    const f = fly(example, { windSpeed: 4, windExponent: 0 }), g = f.glide!;
    expect(g.outcome).toBe('landed'); expect(g.ratio).toBeGreaterThan(calm.glide!.ratio * 0.85); expect(g.ratio).toBeLessThan(calm.glide!.ratio * 1.15); // through the air it glides as well as in calm
    expect(f.drift / (4 * g.time)).toBeGreaterThan(0.7); expect(f.drift / (4 * g.time)).toBeLessThan(1.3);
  });
});

describe('the glide obeys mechanics', () => {
  const tr = calm.track!, from = tr.t.findIndex((t) => t > calm.glide!.t + 15), n = tr.t.length - 2;
  it('loses height as fast as its drag takes energy: no lift for free', () => {
    const e = (i: number) => G * tr.z[i]! + (tr.vx[i]! ** 2 + tr.vy![i]! ** 2 + tr.vz[i]! ** 2) / 2;
    const burnout = tr.t.findIndex((t, i) => t > 0.5 && tr.thrust[i]! < 0.01);
    for (let i = burnout + 1; i <= n; i++) if (Math.abs(tr.t[i]! - calm.glide!.t) > 0.1) expect(e(i), `at ${tr.t[i]}`).toBeLessThan(e(i - 1) + 0.02);
  });
  it('flies the circle that is asked for, at the bank that turns it', () => {
    let turned = 0, way = 0;
    for (let i = from; i < n; i++) { const a = Math.atan2(tr.vy![i]!, tr.vx[i]!), b = Math.atan2(tr.vy![i + 1]!, tr.vx[i + 1]!); turned += Math.atan2(Math.sin(b - a), Math.cos(b - a)); way += Math.hypot(tr.x[i + 1]! - tr.x[i]!, tr.y[i + 1]! - tr.y[i]!); }
    expect((2 * way) / Math.abs(turned)).toBeGreaterThan(30); expect((2 * way) / Math.abs(turned)).toBeLessThan(52); // 40 m wide
    const mid = Math.floor((from + n) / 2), w = sampleAttitude(tr, tr.t[mid]!)!, v = Math.hypot(tr.vx[mid]!, tr.vy![mid]!), bank = Math.acos(Math.min(w.back[2]! / Math.sqrt(1 - w.nose[2]! ** 2), 1));
    expect(bank / DEG).toBeCloseTo(Math.atan((v * v) / (G * 20)) / DEG, -0.7);
  });
  it('going straight, it glides as the design panel said', () => {
    const r = gliderExample(); part(r, 'wing').f.circle = 0;
    const d = glideOf(r)!, g = fly(r).glide!;
    expect(g.ratio / d.ratio).toBeGreaterThan(0.93); expect(g.ratio / d.ratio).toBeLessThan(1.05);
    expect(g.speed / d.speed).toBeGreaterThan(0.95); expect(g.speed / d.speed).toBeLessThan(1.06);
    expect(d.ratio).toBeCloseTo(1 / Math.tan(Math.asin(d.sink / d.speed)), 6);
  });
  it('keeps its nose and its back square to each other, and starts nose up', () => {
    for (const t of [0, 0.4, 2, calm.glide!.t, calm.glide!.t + 0.5, 30, 60]) { const w = sampleAttitude(tr, t)!, dot = w.nose[0]! * w.back[0]! + w.nose[1]! * w.back[1]! + w.nose[2]! * w.back[2]!; expect(Math.hypot(...(w.nose as number[]))).toBeCloseTo(1, 2); expect(Math.abs(dot)).toBeLessThan(0.02); }
    expect(sampleAttitude(tr, 0)!.nose[2]).toBeGreaterThan(0.99);
  });
});

describe('what goes wrong, and the way out', () => {
  const cases: Array<[string, (r: Rocket) => void]> = [
    ['no tailplane', (r) => without(r, 'tail')], ['no upright fin', (r) => without(r, 'fin')], ['too much up elevator', (r) => { part(r, 'tail').f.tilt = 5; }], ['down elevator', (r) => { part(r, 'tail').f.tilt = -4; }],
    ['the wing too far forward', (r) => { part(r, 'wing').f.offset -= 0.03; }], ['a flat wing', (r) => { part(r, 'wing').f.dihedral = 3; }],
    ['a delay that is too short', (r) => { for (const m of podOf(r)!.components.flatMap((p) => p.children)) if (m.type === 'motor') m.delay = 2; }]
  ];
  for (const [name, spoil] of cases) it(`${name}: is pointed out, and a one-click fix clears it`, () => {
    const r = gliderExample(); spoil(r);
    const bad = issues(r); expect(bad.length).toBeGreaterThan(0);
    const cured = bad.some((i) => (i.fixes ?? []).some((x) => { if (!x.apply) return false; const c = structuredClone(r); x.apply(c); return !issues(c).some((z) => z.id === i.id) && fly(c).glide?.outcome === 'landed'; }));
    expect(cured, bad.map((i) => i.title).join(' / ')).toBe(true);
  });
  it('a delay that is too long only gets a tip: it falls for a while first', () => {
    const r = gliderExample(); for (const m of podOf(r)!.components.flatMap((p) => p.children)) if (m.type === 'motor') m.delay = 7;
    const f = fly(r), tip = diagnose(r, f, DEFAULT_THRESHOLDS, 'metric').find((i) => i.id === 'delay')!;
    expect(f.glide!.t - f.apogeeTime).toBeGreaterThan(2); expect(tip.severity).toBe('info'); tip.fixes![0]!.apply!(r); expect(podOf(r)!.components.flatMap((p) => p.children).find((m) => m.type === 'motor')).toMatchObject({ delay: 4 });
  });
  it('a badly balanced glider is trimmed to a steady glide, with weight in the nose', () => {
    const r = gliderExample(); part(r, 'tail').f.tilt = 0; part(r, 'wing').f.offset -= 0.02;
    expect(trimGlider(r)).toBe(true); const d = glideOf(r)!;
    expect(d.state).toBe('good'); expect(d.margin).toBeCloseTo(0.08, 1); expect(fly(r).glide!.outcome).toBe('landed');
  });
  it('a glider with nothing to hold its nose does not pretend to glide', () => {
    const r = gliderExample(); without(r, 'tail'); expect(glideOf(r)!.state).not.toBe('good');
  });
});

describe('building one from an ordinary rocket', () => {
  const plain = () => structuredClone(buildStarter(STARTERS[0]!));
  it('a rocket without a wing is no glider', () => { const r = plain(), f = fly(r, { track: true }); expect(isGlider(r)).toBe(false); expect(glideOf(r)).toBeNull(); expect(f.glide).toBeUndefined(); expect(f.track!.att).toBeUndefined(); expect(gliderChecks(r, f, 'metric' as never)).toEqual([]); });
  it('with its parachute still in, the advice says that it does not glide, and only offers what helps', () => {
    const r = plain(); for (const p of ['wing', 'tail', 'fin', 'pod'] as const) addGlidePart(r, p);
    const said = issues(r); expect(said.map((i) => i.id)).toContain('glide-chute'); expect(said.map((i) => i.id)).not.toContain('glide-loop');
    said.find((i) => i.id === 'glide-chute')!.fixes![0]!.apply!(r);
    const kinds = r.stages.flatMap((s) => s.components).flatMap((p) => p.children).map((c) => c.type); expect(kinds).not.toContain('parachute'); expect(kinds).not.toContain('motor'); expect(podOf(r)!.components.flatMap((p) => p.children).some((c) => c.type === 'parachute')).toBe(true);
    // every fix it offers now changes the design, and none leads round in a circle
    for (let i = 0; i < 8; i++) { const next = issues(r).flatMap((x) => x.fixes ?? []).find((x) => x.apply); if (!next) return; const was = JSON.stringify(r); next.apply!(r); expect(JSON.stringify(r), next.label).not.toBe(was); }
    throw new Error('the fixes never end');
  });
  it('each part is added once, and the flight always comes to an end', () => {
    const r = plain();
    for (const p of ['wing', 'tail', 'fin', 'pod'] as const) { const id = addGlidePart(r, p); expect(id).toBeTruthy(); expect(addGlidePart(r, p)).toBe(id); const f = fly(r); expect(Number.isFinite(f.flightTime)).toBe(true); expect(f.ok ? f.apogee > 0 : f.reason!.length > 0).toBe(true); }
    expect(isGlider(r)).toBe(true); expect(glideParts(r)).toHaveLength(3); expect(motorMounts(r).length).toBeGreaterThan(1);
  });
});

describe('drawing it', () => {
  it('no part of it goes into the ground, and it ends up lying still on its belly', () => {
    const tr = calm.track!, end = tr.t[tr.t.length - 1]!, body = gliderBody(glideOf(example)!.rocket), b = sampleTrack(tr, end - 0.1), pose = new GliderPose(body, tr, end, { x: b.vx, y: b.vy });
    const low = (t: number) => { pose.at(t, sampleTrack(tr, t), 0); return Math.min(...body.points.map((p) => p.clone().applyQuaternion(pose.q).add(pose.tail).y)); };
    for (let t = end - 2; t < end + 3; t += 0.1) expect(low(t)).toBeGreaterThan(-1e-6);
    expect(low(end + 2)).toBeLessThan(1e-6);
    const still = pose.tail.clone(), up = pose.nose.clone().set(0, 0, -1).applyQuaternion(pose.q); low(end + 5); expect(pose.tail.distanceTo(still)).toBeLessThan(1e-6);
    expect(up.y).toBeGreaterThan(0.85); // the right way up
    expect(body.wide).toBeGreaterThan(0.35);
  });
});
