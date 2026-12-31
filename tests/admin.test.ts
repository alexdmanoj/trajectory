import { describe, expect, it, vi } from 'vitest';
import { encodeRocket } from '../src/auth/codec';
import { visitRecord, type AccountRecord, type OwnedDoc } from '../src/auth/records';
import { motorMounts, type Rocket } from '../src/engine/model';
import { addCustomMotors, customMotors, MOTORS } from '../src/engine/motors';
import { projectStatus, type ProjectStatus } from '../src/engine/projectStatus';
import { blankRocket, buildStarter, STARTERS } from '../src/engine/starters';
import { checkProjects } from '../src/ui/admin/checker';
import { ago, countLevels, inWords, peopleOf, startedPerWeek, titleOf, usedWithin } from '../src/ui/admin/summary';

const DAY = 86_400_000, NOW = Date.UTC(2026, 11, 31, 18);
const doc = (rocket: Rocket, name = 'Test', at = NOW) => encodeRocket({ id: 'r', name, tags: [], rocket, metrics: null, createdAt: at, updatedAt: at });
const status = (over: Partial<ProjectStatus> = {}): ProjectStatus => ({ id: 'r', level: 'go', name: 'A', why: '', more: 0, motor: 'C6', mass: 1, apogee: 1, margin: 1, createdAt: NOW, ...over });
const owned = (uid: string, id: string, updatedAt = NOW, data = '{}'): OwnedDoc => ({ uid, id, updatedAt, deleted: false, data });
const account = (uid: string, over: Partial<AccountRecord> = {}): AccountRecord => ({ uid, email: `${uid}@example.test`, name: '', joined: NOW - 40 * DAY, lastSeen: NOW, days: 3, app: 'web', ...over });

describe('noting that an account was used', () => {
  const who = { email: 'pat@example.test', name: 'Pat', joined: NOW - 9 * DAY };
  it('starts a record with the day the account was made', () => {
    expect(visitRecord(null, who, 'web', NOW)).toEqual({ email: who.email, name: 'Pat', joined: who.joined, days: 1, app: 'web' });
  });
  it('counts each day once, and writes nothing more that day', () => {
    const before = account('u', { ...who, lastSeen: NOW - 2 * 3_600_000, days: 4 });
    expect(visitRecord(before, who, 'web', NOW)).toBeNull();
    expect(visitRecord(before, who, 'web', NOW + DAY)).toMatchObject({ days: 5, joined: who.joined });
  });
  it('takes a new name the same day without counting the day again', () => {
    expect(visitRecord(account('u', { ...who, days: 4 }), { ...who, name: 'Patricia' }, 'web', NOW)).toMatchObject({ name: 'Patricia', days: 4 });
  });
});

describe('the status of a project', () => {
  it('says a starter rocket looks ready, with its motor and height', () => {
    const s = projectStatus(doc(buildStarter(STARTERS[1]!), 'My first'));
    expect(s).toMatchObject({ level: 'go', name: 'My first', more: 0 });
    expect(s.motor).toBeTruthy();
    expect(s.apogee).toBeGreaterThan(100);
  });
  it('says what is wrong with one that is not ready', () => {
    const r = buildStarter(STARTERS[1]!);
    for (const st of r.stages) for (const c of st.components) c.children = c.children.filter((x) => x.type !== 'parachute');
    expect(projectStatus(doc(r))).toMatchObject({ level: 'stop', why: 'No parachute' });
  });
  it('calls one without a motor not finished', () => {
    const r = buildStarter(STARTERS[1]!);
    for (const st of r.stages) for (const c of st.components) c.children = c.children.filter((x) => x.type !== 'motor');
    expect(projectStatus(doc(r))).toMatchObject({ level: 'started', apogee: null });
    expect(['started', 'stop']).toContain(projectStatus(doc(blankRocket())).level);
  });
  it.each(['', 'null', '{"rocket":5}', '{"rocket":{"stages":[]}}', '{'])('survives a rocket that is broken: %s', (data) => {
    expect(projectStatus({ id: 'x', updatedAt: 5, deleted: false, data })).toMatchObject({ id: 'x', level: 'unread', createdAt: 5 });
  });
  it('never mixes one person’s own motors with another’s', () => {
    const base = MOTORS.find((m) => m.maker !== 'Custom')!;
    const withMotor = (times: number) => {
      const r = buildStarter(STARTERS[1]!), motor = { ...base, id: 'mine', maker: 'Custom', curve: base.curve.map(([t, f]) => [t, f * times] as [number, number]) } as unknown as (typeof MOTORS)[number];
      for (const m of motorMounts(r)) m.mount.motorId = 'mine';
      const d = doc(r), x = JSON.parse(d.data) as Record<string, unknown>;
      return { ...d, data: JSON.stringify({ ...x, motors: [motor] }) };
    };
    addCustomMotors([], false);
    const weak = projectStatus(withMotor(1)).apogee!, strong = projectStatus(withMotor(1.5)).apogee!;
    expect(strong).not.toBeCloseTo(weak, 0);
    expect(projectStatus(withMotor(1)).apogee).toBeCloseTo(weak, 6);
    projectStatus(doc(buildStarter(STARTERS[1]!)));
    expect(customMotors()).toHaveLength(0);
  });
});

describe('putting accounts and projects together', () => {
  const people = peopleOf([account('a', { name: 'Ann', lastSeen: NOW - 20 * DAY }), account('b')], [owned('a', '1', NOW - 3 * DAY), owned('a', '2', NOW - 9 * DAY), owned('old', '3', NOW - DAY)], new Map([['a/1', status()], ['a/2', status({ level: 'stop' })]]));
  it('gives every project its owner, and lists owners without a record too', () => {
    expect(people.map((p) => [p.uid, p.projects.length])).toEqual([['b', 0], ['old', 1], ['a', 2]]);
    expect(people.map(titleOf)).toEqual(['b@example.test', 'Account old', 'Ann']);
    expect(people[1]).toMatchObject({ joined: null, days: null });
  });
  it('counts saving a rocket as using Trajectory', () => {
    expect(people.map((p) => usedWithin(p, 7, NOW))).toEqual([true, true, true]);
    expect(people.map((p) => usedWithin(p, 1, NOW))).toEqual([true, false, false]);
  });
  it('sums up in words', () => {
    expect(inWords(countLevels(people[2]!.projects))).toBe('1 looks ready, 1 not ready');
    expect(inWords({ go: 2, check: 1, stop: 0, started: 1, unread: 0 })).toBe('2 look ready, 1 to check first, 1 not finished');
    expect(countLevels(people[1]!.projects)).toEqual({ go: 0, check: 0, stop: 0, started: 0, unread: 0 });
  });
  it('sorts projects into the week they were started, today in the last one', () => {
    const at = (createdAt: number) => ({ key: 'k', uid: 'u', savedAt: NOW, status: status({ createdAt }) });
    const w = startedPerWeek([at(NOW), at(NOW - 6 * DAY), at(NOW - 7 * DAY), at(NOW - 80 * DAY), at(NOW - 400 * DAY)], 12, NOW);
    expect(w).toHaveLength(12);
    expect(w.map((x) => x.n)).toEqual([1, 0, 0, 0, 0, 0, 0, 0, 0, 0, 1, 2]);
  });
  it('says how long ago in days', () => {
    expect([NOW, NOW - DAY, NOW - 5 * DAY].map((t) => ago(t, NOW))).toEqual(['Today', 'Yesterday', '5 days ago']);
  });
});

describe('checking many projects in the background', () => {
  function helper(answer: (d: { id: string }) => ProjectStatus | null) {
    const h = { onmessage: null as ((e: MessageEvent<ProjectStatus>) => void) | null, onerror: null, terminate: vi.fn(), postMessage: (d: unknown) => { const s = answer(d as { id: string }); if (s) queueMicrotask(() => h.onmessage?.({ data: s } as MessageEvent<ProjectStatus>)); } };
    return h;
  }
  it('reports each one, and does not work out the same one twice', async () => {
    const asked: string[] = [], got: string[] = [], docs = [owned('a', 'c1'), owned('b', 'c1'), owned('a', 'c2')];
    const make = () => helper((d) => { asked.push(d.id); return status({ id: d.id }); });
    checkProjects(docs, (k) => got.push(k), make);
    await vi.waitFor(() => expect(got).toEqual(['a/c1', 'b/c1', 'a/c2']));
    checkProjects([...docs.slice(0, 2), owned('a', 'c2', NOW + 1)], (k) => got.push(k), make);
    await vi.waitFor(() => expect(got).toHaveLength(6));
    expect(asked).toEqual(['c1', 'c1', 'c2', 'c2']);
  });
  it('gives up on one that never finishes and goes on with the rest', async () => {
    const got: Array<[string, string]> = [], made: Array<ReturnType<typeof helper>> = [];
    checkProjects([owned('z', 'stuck'), owned('z', 'fine')], (k, s) => got.push([k, s.level]), () => { const h = helper((d) => (d.id === 'stuck' ? null : status({ id: d.id }))); made.push(h); return h; }, 30);
    await vi.waitFor(() => expect(got).toEqual([['z/stuck', 'unread'], ['z/fine', 'go']]));
    expect(made).toHaveLength(2);
    expect(made[0]!.terminate).toHaveBeenCalled();
  });
  it('stops when told to', async () => {
    const got: string[] = [], stop = checkProjects([owned('y', '1'), owned('y', '2')], (k) => got.push(k), () => helper(() => status()));
    stop();
    await new Promise((r) => setTimeout(r, 20));
    expect(got.length).toBeLessThan(2);
  });
});
