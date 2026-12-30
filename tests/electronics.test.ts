import { stickToRocket } from '../src/store/pilot';
import { describe, expect, it } from 'vitest';
import { analyze } from '../src/engine/analysis';
import { bayChecks, bayFaults, bayOf, bayParts, bayPower, bayPreset, BAY_DEFAULT, canSteer, FAILSAFE, makeRoomForBay, reweighBay, signalAt, steeredFins, tabEffect, trimAngle, type StickLog } from '../src/engine/electronics';
import { boostersExample, EXAMPLES, landerExample, radioExample } from '../src/engine/examples';
import { DEFAULT_FLIGHT, simulateFlight, startFlight, type FlightOptions } from '../src/engine/flight';
import type { FinSet, MassObject, Parachute, Rocket } from '../src/engine/model';
import { fromPadLive, leavesRail, sampleTrack } from '../src/engine/playback';
import before from './fixtures/flights-before-electronics.json';

const kids = (r: Rocket) => r.stages.flatMap((s) => s.components.flatMap((p) => p.children));
const theBay = (r: Rocket) => bayOf(r)!.bay;
const theChute = (r: Rocket) => kids(r).find((c): c is Parachute => c.type === 'parachute')!;
const fly = (r: Rocket, o: Partial<FlightOptions> = {}) => simulateFlight(r, { ...DEFAULT_FLIGHT, windSpeed: 3, ...o });
const rocket = (patch: Partial<MassObject> = {}, deploy?: Parachute['deploy']) => { const r = radioExample(); Object.assign(theBay(r), patch); if (deploy) theChute(r).deploy = deploy; return r; };
const computerOnly = { bayReceiver: false, bayServos: false } as const;
const say = { far: (v: number) => `${v.toFixed(0)} m`, speed: (v: number) => `${v.toFixed(1)} m/s`, len: (v: number) => `${(v * 1000).toFixed(0)} mm` };
const held = (a: number, b: number, chute: 0 | 1 = 0): StickLog => [[0, a, b, chute]];

describe('rockets without an electronics bay', () => {
  it('fly exactly as they did before there were any electronics', () => {
    const cases: Record<string, Partial<FlightOptions>> = { calm: {}, wind: { windSpeed: 5, track: true }, across: { windSpeed: 3, launchAngle: 8, launchDirection: 70, track: true }, tilt: { windSpeed: 2, launchAngle: 20 }, fast: { fast: true, windSpeed: 4 } };
    const events: Array<Parachute['deploy']> = [{ event: 'apogee', value: 0 }, { event: 'altitude', value: 60 }, { event: 'delay', value: 2 }, { event: 'timer', value: 9 }, { event: 'ejection', value: 0 }];
    let k = 0, seen = 0;
    for (const e of EXAMPLES.filter((q) => q.id !== 'radio' && q.id !== 'glider')) for (const [name, o] of Object.entries(cases)) {
      const r = e.build();
      for (const c of r.stages.flatMap((s) => s.components.flatMap((p) => p.children))) if (c.type === 'parachute' && k % 3) c.deploy = { ...events[k % 5]! };
      k++;
      const f = simulateFlight(r, { ...DEFAULT_FLIGHT, ...o }), want = (before as Record<string, number[]>)[`${e.id}|${name}`]!;
      [f.apogee, f.apogeeTime, f.maxVelocity, f.flightTime, f.landingSpeed, f.drift].forEach((v, i) => expect(Math.abs(v - want[i]!), `${e.id} ${name} ${i}`).toBeLessThanOrEqual(1e-9 * Math.max(1, Math.abs(want[i]!))));
      expect(f.bay).toBeUndefined();
      seen++;
    }
    expect(seen).toBe(Object.keys(before).length);
  });
  it('take no notice of sticks or faults', () => {
    const r = EXAMPLES.find((e) => e.id === 'cansat')!.build();
    expect(fly(r, { sticks: held(1, 1, 1), bayFault: 'switch', track: true })).toEqual(fly(r, { track: true }));
  });
});

describe('the battery', () => {
  it('lasts by its size and by what it feeds, and is used up while the rocket waits', () => {
    const b = theBay(rocket()), p = bayPower(b, 4);
    expect(p.minutes).toBeCloseTo((500 * 0.8 / (45 + 120 + 60 + 32)) * 60, 6);
    expect(p.left).toBeCloseTo(1 - 20 / p.minutes, 6);
    expect(bayPower({ ...b, bayBattery: 1000 }, 4).minutes).toBeCloseTo(2 * p.minutes, 6);
    expect(bayPower({ ...b, bayRadio: false }, 4).minutes).toBeGreaterThan(p.minutes);
  });
  it('runs for longer before the launch without an arming switch', () => {
    const b = theBay(rocket());
    expect(bayPower({ ...b, baySwitch: false }, 4).onFor).toBeGreaterThan(bayPower(b, 4).onFor);
  });
  it('that is flat before launch leaves the parachute shut', () => {
    const f = fly(rocket({ bayWait: 200 }));
    expect(f.bay!.on).toBe(false);
    expect(f.deployed).toBe(false);
    expect(f.bay!.why).toMatch(/flat before launch/);
    expect(f.landingSpeed).toBeGreaterThan(30);
  });
  it('can run flat on the way up, and then nothing opens', () => {
    const b = theBay(rocket()), minutes = bayPower(b, 4).minutes, f = fly(rocket({ bayWait: minutes - 0.05 }), { track: true }); // 3 seconds left
    expect(f.bay!.on).toBe(true);
    expect(f.deployed).toBe(false);
    expect(f.bay!.why).toMatch(/flat in flight/);
    expect(f.track!.bay!.stage[f.track!.bay!.stage.length - 1]).toBe(0);
  });
  it('is needed at all', () => { const f = fly(rocket({ bayBattery: 0 })); expect(f.deployed).toBe(false); expect(f.bay!.why).toMatch(/no battery/); });
});

describe('the flight computer and the altimeter', () => {
  it('open the parachute just after the top, the computer sooner than the altimeter', () => {
    const c = fly(rocket(computerOnly)), a = fly(rocket({ ...computerOnly, bayComputer: 'altimeter' }));
    for (const f of [c, a]) { expect(f.deployed).toBe(true); expect(f.bay!.by).toBe('computer'); expect(f.landingSpeed).toBeLessThan(7); }
    expect(c.bay!.openT - c.apogeeTime).toBeGreaterThan(0.05); expect(c.bay!.openT - c.apogeeTime).toBeLessThan(0.3);
    expect(a.bay!.openT - a.apogeeTime).toBeGreaterThan(0.4); expect(a.bay!.openT - a.apogeeTime).toBeLessThan(1.5);
  });
  it('open it at a set height, a time after the top, or a time after launch', () => {
    const at = (deploy: Parachute['deploy']) => { const f = fly(rocket(computerOnly, deploy), { track: true }); return { f, z: sampleTrack(f.track!, f.bay!.openT).z, t: f.bay!.openT }; };
    const low = at({ event: 'altitude', value: 150 });
    expect(low.z).toBeLessThan(155); expect(low.z).toBeGreaterThan(120); expect(low.t).toBeGreaterThan(low.f.apogeeTime);
    const later = at({ event: 'delay', value: 2 }); expect(later.t - later.f.bay!.topT).toBeCloseTo(2, 1);
    const timed = at({ event: 'timer', value: 6 }); expect(timed.t - timed.f.bay!.liftT).toBeCloseTo(6, 1);
  });
  it('leave the parachute shut with the switch off or with nothing connected, and say why', () => {
    for (const [bayFault, why] of [['switch', /arming switch/], ['wire', /not connected/], ['flat', /flat/]] as const) {
      const f = fly(rocket(computerOnly), { bayFault });
      expect(f.deployed, bayFault).toBe(false); expect(f.bay!.by).toBe(''); expect(f.bay!.why).toMatch(why); expect(f.landingSpeed).toBeGreaterThan(15);
    }
    expect(fly(rocket(computerOnly), { bayFault: 'wire' }).events.some((e) => /nothing connected/.test(e.label))).toBe(true);
  });
  it('do nothing in a hop too low to notice', () => {
    const r = rocket({ ...computerOnly, bayComputer: 'altimeter' }); // held down by a very heavy load
    theBay(r).mass = 4.6;
    const f = fly(r, { windSpeed: 0 });
    expect(f.ok, f.reason).toBe(true); expect(f.apogee).toBeLessThan(20);
    expect(f.deployed).toBe(false); expect(f.bay!.why).toMatch(/never noticed the launch/);
  });
  it('leave a parachute alone that the motor opens', () => {
    const f = fly(rocket(computerOnly, { event: 'ejection', value: 0 }), { bayFault: 'switch' });
    expect(f.deployed).toBe(true); expect(f.bay!.by).toBe('motor'); expect(f.bay!.why).toBe('');
  });
  it('are needed: a bay with only a radio in it cannot tell where the top is', () => {
    const f = fly(rocket({ ...computerOnly, bayComputer: 'none' }));
    expect(f.deployed).toBe(false); expect(f.bay!.why).toMatch(/Nothing in the bay/);
  });
});

describe('the radio', () => {
  it('weakens with distance and is gone at the end of its reach', () => {
    expect(signalAt(1, 800)).toBe(1); expect(signalAt(800, 800)).toBe(0); expect(signalAt(200, 800)).toBeGreaterThan(signalAt(400, 800)); expect(signalAt(799, 800)).toBeGreaterThan(0);
  });
  it('opens the parachute by the switch, but not while the motor pushes', () => {
    const early = fly(rocket({ bayComputer: 'none' }), { sticks: [[0, 0, 0, 1]] }), late = fly(rocket({ bayComputer: 'none' }), { sticks: [[0, 0, 0, 0], [8, 0, 0, 1]] });
    expect(early.bay!.by).toBe('radio'); expect(early.bay!.openT).toBeGreaterThan(early.burnout - 0.3); expect(early.bay!.openT).toBeLessThan(early.burnout + 0.1);
    expect(late.bay!.openT).toBeCloseTo(8, 1);
  });
  it('that is out of reach opens nothing and centres the tabs', () => {
    const f = fly(rocket({ bayComputer: 'none', bayRcRange: 150 }), { sticks: [[0, 0, 1, 0], [9, 0, 1, 1]], track: true }), b = f.track!.bay!, lost = f.bay!.rcLost;
    expect(lost).toBeGreaterThan(1); expect(f.deployed).toBe(false); expect(f.bay!.why).toMatch(/lost the rocket/);
    const at = (t: number) => b.b[f.track!.t.findIndex((q) => q >= t)]!;
    expect(at(lost + FAILSAFE - 0.1)).toBeCloseTo(BAY_DEFAULT.bayThrow, 6); // it holds the last position for a moment
    expect(at(lost + FAILSAFE + 0.3)).toBe(0);
  });
  it('is taken to be used just after the top when nobody is at the sticks', () => {
    const f = fly(rocket({ bayComputer: 'none' }));
    expect(f.bay!.by).toBe('pilot'); expect(f.bay!.openT - f.apogeeTime).toBeCloseTo(0.5, 1);
    expect(fly(rocket({ bayComputer: 'none' }), { sticks: held(0, 0) }).deployed).toBe(false); // with a pilot who never uses it, it stays shut
  });
});

describe('steering', () => {
  const r = rocket();
  const end = (sticks?: StickLog) => { const f = fly(r, { sticks, track: true, windSpeed: 0 }), s = sampleTrack(f.track!, f.apogeeTime); return { f, x: s.x, y: s.y }; };
  it('turns the rocket the way the stick points, each way alike', () => {
    const none = end(), right = end(held(0, 1)), left = end(held(0, -1)), on = end(held(1, 0)), back = end(held(-1, 0));
    expect(right.y - none.y).toBeGreaterThan(60); expect(on.x - none.x).toBeGreaterThan(60);
    expect(left.y).toBeCloseTo(-right.y, 0); expect(back.x).toBeCloseTo(-on.x, 0); expect(on.x).toBeCloseTo(right.y, 0);
    expect(right.f.apogee).toBeLessThan(none.f.apogee); // height is what a turn costs
    const at3 = (b: number) => sampleTrack(fly(r, { sticks: held(0, b), track: true, windSpeed: 0 }).track!, 2.5).y;
    expect(at3(0.5)).toBeGreaterThan(5); expect(at3(1)).toBeGreaterThan(at3(0.5) * 1.5);
  });
  it('needs a receiver, servos and fins', () => {
    for (const patch of [{ bayReceiver: false }, { bayServos: false }]) { const q = rocket(patch); expect(canSteer(theBay(q)) && !!steeredFins(q)).toBe(false); expect(fly(q, { sticks: held(0, 1) })).toEqual(fly(q, { sticks: held(0, 0) })); }
  });
  it('leaves a rocket with its sticks centred on the path it would fly without tabs', () => {
    const plain = rocket(computerOnly); // the same weight
    const a = fly(r, { sticks: held(0, 0) }), b = fly(plain);
    expect(Math.abs(a.apogee - b.apogee) / b.apogee).toBeLessThan(0.002);
  });
  it('moves the servos no faster and no further than they can', () => {
    const f = fly(rocket({ bayServo: 0.5, bayThrow: 12 }), { sticks: [[0, 0, 0, 0], [2, 0, 3, 0]], track: true }), b = f.track!.bay!, t = f.track!.t; // 120 degrees a second, and a stick beyond its stop
    for (let i = 1; i < t.length; i++) expect(Math.abs(b.b[i]! - b.b[i - 1]!)).toBeLessThanOrEqual(120 * (t[i]! - t[i - 1]!) + 1e-6);
    expect(Math.max(...b.b)).toBeCloseTo(12, 6);
  });
  it('is stronger with larger tabs and a larger angle', () => {
    expect(tabEffect(0)).toBeCloseTo(0, 6); expect(tabEffect(1)).toBeCloseTo(0.7, 6); expect(tabEffect(0.3)).toBeGreaterThan(tabEffect(0.2));
    expect(trimAngle(rocket({ bayThrow: 20 }))).toBeCloseTo(2 * trimAngle(r), 6);
    // held in the climb, the nose settles near the angle where tabs and fins balance
    const q = rocket({ bayThrow: 15 }), f = fly(q, { sticks: [[0, 0, 0, 0], [3, 0, 1, 0]], track: true, windSpeed: 0 }), aoa = sampleTrack(f.track!, 4).aoa;
    expect(aoa).toBeGreaterThan(trimAngle(q) * 0.5); expect(aoa).toBeLessThan(trimAngle(q) * 1.4);
  });
  it('keeps working on the way down until the parachute is out', () => {
    const q = rocket({}, { event: 'altitude', value: 60 }), a = fly(q, { sticks: [[0, 0, 0, 0]] }), b = fly(q, { sticks: [[0, 0, 0, 0], [12, 0, 1, 0]] });
    expect(b.apogee).toBe(a.apogee); expect(Math.abs(b.drift - a.drift)).toBeGreaterThan(5);
  });
  it('that is far too hard does not stop the flight', () => {
    const f = fly(rocket({ bayThrow: 30, bayTab: 0.5 }), { sticks: Array.from({ length: 40 }, (_, i) => [0.3 + i * 0.25, i % 2 ? 1 : -1, i % 3 ? 1 : -1, 0] as [number, number, number, 0]), track: true, windSpeed: 8 });
    expect(f.ok, f.reason).toBe(true);
    for (const k of ['x', 'y', 'z', 'vx', 'vz', 'th', 'lean'] as const) expect(f.track![k].every(Number.isFinite), k).toBe(true);
  });
  it('works together with a propeller landing', () => {
    const q = landerExample(), tube = q.stages[0]!.components[1]!;
    for (const c of tube.children) if (c.type === 'fins') (c as FinSet).count = 4;
    tube.children.push({ id: 'bay', type: 'mass', name: 'Electronics bay', anchor: 'top', offset: 0.2, ...bayPreset(true) } as MassObject);
    const f = fly(q, { sticks: held(0, 0.3), track: true });
    expect(f.ok, f.reason).toBe(true); expect(f.landing).toBeTruthy(); expect(f.bay!.on).toBe(true);
  });
});

describe('a flight steered live', () => {
  it('is repeated exactly by its recorded sticks', () => {
    const r = rocket(), log: StickLog = [], o = { ...DEFAULT_FLIGHT, windSpeed: 4, sticks: log };
    const run = startFlight(r, o);
    expect(run.result.apogeeTime).toBe(Infinity);
    let t = 0, k = 0;
    while (!run.done) {
      // frames of uneven length, with the sticks read once in each, as on a screen
      k++; t += 0.008 + 0.02 * Math.abs(Math.sin(k * 1.7));
      if (k % 3 === 0 && t < 12) log.push([run.t + 1e-6, Math.sin(k * 0.31), Math.cos(k * 0.17), t > 8.4 ? 1 : 0]);
      run.to(t + 0.02);
    }
    expect(log.length).toBeGreaterThan(100);
    const again = simulateFlight(r, { ...o, sticks: JSON.parse(JSON.stringify(log)) as StickLog, track: true });
    expect(again).toEqual(run.result);
    expect(again.bay!.by).toBe('radio');
    expect(simulateFlight(r, { ...o, sticks: log.slice(0, 20), track: true }).apogee).not.toBe(again.apogee);
  });
  it('is the flight that was predicted when nobody touches the sticks', () => {
    const r = rocket(), o = { ...DEFAULT_FLIGHT, windSpeed: 4 }, run = startFlight(r, { ...o, sticks: [] });
    run.to(1e9);
    expect(run.result).toEqual(simulateFlight(r, { ...o, track: true }));
  });
});

describe('the bay in the design', () => {
  it('weighs what is in it, until a weight is typed in', () => {
    const b = theBay(rocket()), m = b.mass;
    b.bayBattery = 1000; reweighBay(b, ['bayBattery'], 4); expect(b.mass).toBeGreaterThan(m + 0.02);
    b.mass = 0.2; reweighBay(b, ['mass'], 4); b.bayRadio = false; reweighBay(b, ['bayRadio'], 4); expect(b.mass).toBe(0.2);
  });
  it('is put behind the parachute and in front of the motor, and the rocket stays stable', () => {
    const r = rocket(), b = theBay(r), c = theChute(r);
    expect(b.offset).toBeGreaterThanOrEqual(c.offset + c.packedLength);
    b.length = 0.4; makeRoomForBay(r);
    expect(bayChecks(r, null, say).find((q) => q.id === 'fit')!.level).toBe('ok');
    expect(analyze(radioExample()).margin).toBeGreaterThan(1);
  });
  it('says what is wrong with it', () => {
    const level = (q: Rocket, id: string, f = fly(q)) => bayChecks(q, f, say).find((c) => c.id === id)?.level;
    for (const c of bayChecks(rocket(), fly(rocket()), say)) expect(c.level, `${c.id}: ${c.text}`).not.toBe('fail');
    expect(level(rocket({ bayWait: 300 }), 'power')).toBe('fail');
    expect(level(rocket({ ...computerOnly, bayComputer: 'none' }), 'chute')).toBe('fail');
    expect(level(rocket({ bayReceiver: false }), 'steer')).toBe('fail');
    expect(level(rocket({ bayThrow: 30, bayTab: 0.5 }), 'steer')).toBe('warn');
    expect(level(rocket({ bayRcRange: 100 }), 'rc')).toBe('warn');
    expect(level(rocket({ bayRadioRange: 100 }), 'tele')).toBe('warn');
  });
  it('offers only faults that its parts can have', () => {
    expect(bayFaults(theBay(rocket())).map((f) => f.id)).toEqual(['none', 'switch', 'flat', 'wire', 'radio']);
    expect(bayFaults(theBay(rocket({ ...computerOnly, bayRadio: false, baySwitch: false }))).map((f) => f.id)).toEqual(['none', 'flat', 'wire']);
    expect(bayParts({} as MassObject).computer).toBe('computer');
  });
});

describe('the directions the tabs work in', () => {
  it('stay with the rocket while it turns over the top, so the drawn tabs and the sticks point the right way', () => {
    // fly over the top with the nose turning right round, then compare the push of the tabs with the way the nose really turns
    const r = rocket({}, { event: 'altitude', value: 40 }), t0 = 13, base = fly(r, { sticks: [[0, 0, 0, 0]], track: true }), pushed = fly(r, { sticks: [[0, 0, 0, 0], [t0, 1, 0, 0]], track: true });
    const nose = (f: ReturnType<typeof fly>, t: number) => { const s = sampleTrack(f.track!, t); return [Math.sin(s.th) * Math.cos(s.lean), Math.sin(s.lean), Math.cos(s.th) * Math.cos(s.lean)] as const; };
    const s = sampleTrack(base.track!, t0), i = base.track!.t.findIndex((q) => q >= t0), tw = base.track!.bay!.twist[i]!;
    expect(s.vz).toBeLessThan(-5); // it is on its way down
    const x = [Math.cos(s.th), 0, -Math.sin(s.th)], n = nose(base, t0), z = [n[1] * x[2]! - n[2] * x[1]!, n[2] * x[0]! - n[0] * x[2]!, n[0] * x[1]! - n[1] * x[0]!]; // the drawn rocket's own axes
    const a = x.map((v, k) => v * Math.cos(tw) + z[k]! * Math.sin(tw)); // the first stick direction, from the recorded twist
    const n0 = nose(base, t0 + 0.4), n1 = nose(pushed, t0 + 0.4), went = [n1[0] - n0[0], n1[1] - n0[1], n1[2] - n0[2]], size = Math.hypot(...went);
    expect(size).toBeGreaterThan(0.01);
    expect((went[0]! * a[0]! + went[1]! * a[1]! + went[2]! * a[2]!) / size).toBeGreaterThan(0.95);
  });
});

describe('the stick in the hands of the pilot', () => {
  const up = [0, 1, 0] as const, X = [1, 0, 0] as const, Z = [0, 0, 1] as const;
  it('tips the nose the way it is pushed, from any side the camera looks', () => {
    expect(stickToRocket(1, 0, [1, 0, 0], X, Z, up)).toEqual([1, 0]);            // camera to the south: right is +x
    const [a, b] = stickToRocket(0, 1, [1, 0, 0], X, Z, up); expect(a).toBeCloseTo(0); expect(b).toBeCloseTo(-1); // up on the stick is away from the viewer: -z
    const [c, d] = stickToRocket(1, 0, [0, 0, -1], X, Z, up); expect(c).toBeCloseTo(0); expect(d).toBeCloseTo(-1); // seen from the other side
    expect(stickToRocket(0, 0, [1, 0, 0], X, Z, up)).toEqual([0, 0]);
  });
  it('takes a rocket that already lies over further down, and lifts it when pulled back', () => {
    // nose level and pointing away from the viewer; its own two directions are then right and up
    const nose = [0, 0, -1] as const, over = stickToRocket(0, 1, [1, 0, 0], X, up, nose), back = stickToRocket(0, -1, [1, 0, 0], X, up, nose);
    expect(over[1]).toBeCloseTo(-1); expect(back[1]).toBeCloseTo(1);
  });
  it('never asks for more than the whole way over', () => {
    const s = Math.SQRT1_2, r = stickToRocket(1, 1, [1, 0, 0], X, [0, s, -s], [0, s, s]); expect(Math.hypot(...r)).toBeLessThanOrEqual(1 + 1e-9);
  });
});

describe('a flight steered by hand, standing on its pad', () => {
  it('is drawn along the same path while it is flown and when it is watched again, and comes down where it was simulated to', () => {
    const r = radioExample(), sticks: StickLog = [[0.3, 1, 0, 0], [2.2, -0.5, 0.4, 0]], opt = { ...DEFAULT_FLIGHT, launchAngle: 6, sticks }, left = leavesRail(simulateFlight(r, { ...opt, sticks: undefined, track: true }));
    expect(left).toBeGreaterThan(0.05);
    const live = startFlight(r, opt); live.to(0.06);
    const shown = fromPadLive(live.result, 0.3, false, left), to = shown.result.track!;
    for (let t = 0.1; !live.done; t += 0.016 + (t > 15 ? 2 : 0)) {
      live.to(t); shown.more();
      expect(to.x.length).toBe(to.t.length);
    }
    const again = fromPadLive(live.result, 0.3, false, left).result.track!, raw = live.result.track!, n = raw.t.length - 1;
    for (const k of ['x', 'y', 'z'] as const) { expect(to[k]).toEqual(again[k]); expect(to[k][n]).toBe(raw[k][n]); }
    const s = sampleTrack(to, 0), c = Math.cos(s.lean); // the tail stands over the middle of the pad, at its height
    expect(Math.hypot(s.x - Math.sin(s.th) * c * s.cgTail, s.z - Math.cos(s.th) * c * s.cgTail - 0.3, s.y - Math.sin(s.lean) * s.cgTail)).toBeLessThan(1e-6);
  });
  it('shows the boosters that let go while it is still in the air', () => {
    const r = radioExample(), tube = r.stages[0]!.components.find((p) => p.children.some((c) => c.type === 'fins'))!, set = kids(boostersExample()).find((c) => c.type === 'strapon')!;
    tube.children.push(set);
    const sticks: StickLog = [[0.3, 0.4, 0, 0]], opt = { ...DEFAULT_FLIGHT, sticks }, left = leavesRail(simulateFlight(r, { ...opt, sticks: undefined, track: true }));
    const live = startFlight(r, opt); live.to(0.06);
    const shown = fromPadLive(live.result, 0.3, false, left);
    expect(shown.result.staging!.drops).toEqual([]);
    let seen = Infinity;
    for (let t = 0.1; !live.done; t += t > 15 ? 2 : 0.02) { live.to(t); shown.more(); if (shown.result.staging!.drops.length) seen = Math.min(seen, t); }
    const d = live.result.staging!.drops[0]!;
    expect(seen - d.t).toBeLessThan(0.05);
    expect(shown.result.staging!.drops).toEqual(fromPadLive(live.result, 0.3, false, left).result.staging!.drops);
  });
});
