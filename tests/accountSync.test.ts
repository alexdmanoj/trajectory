import { describe, expect, it } from 'vitest';
import { decodeRocket, encodeRocket } from '../src/auth/codec';
import { emptyMeta, forgetAccount, planSync, trackLocal, type Meta, type RemoteDoc } from '../src/auth/sync';
import { motorMounts } from '../src/engine/model';
import { addCustomMotors, applyMotor, getMotor, MOTORS, removeCustomMotor, type Motor } from '../src/engine/motors';
import { buildStarter, STARTERS } from '../src/engine/starters';
import type { UserTemplate } from '../src/store/templates';

const item = (id: string, at: number) => ({ id, createdAt: 1, updatedAt: at });
const doc = (id: string, at: number, deleted = false): RemoteDoc => ({ id, updatedAt: at, deleted, data: deleted ? '' : '{}' });
const meta = (owners: Meta['owners'] = {}, gone: Meta['gone'] = {}): Meta => ({ owners, gone });

describe('planning a sync', () => {
  it('sends rockets made before signing in, and fetches the ones only the account has', () => {
    const p = planSync([item('here', 10)], [doc('there', 20)], emptyMeta(), 'ann');
    expect(p.send).toEqual(['here']);
    expect(p.take.map((d) => d.id)).toEqual(['there']);
    expect(p.meta.owners).toEqual({ here: 'ann', there: 'ann' });
  });
  it('lets the newer change win', () => {
    expect(planSync([item('a', 10)], [doc('a', 20)], meta({ a: 'ann' }), 'ann').take.length).toBe(1);
    expect(planSync([item('a', 30)], [doc('a', 20)], meta({ a: 'ann' }), 'ann').send).toEqual(['a']);
    const same = planSync([item('a', 20)], [doc('a', 20)], emptyMeta(), 'ann');
    expect([same.take.length, same.send.length, same.meta.owners.a]).toEqual([0, 0, 'ann']);
  });
  it('removes here what was deleted elsewhere, unless it was changed here afterwards', () => {
    expect(planSync([item('a', 10)], [doc('a', 20, true)], meta({ a: 'ann' }), 'ann').drop).toEqual(['a']);
    expect(planSync([item('a', 30)], [doc('a', 20, true)], meta({ a: 'ann' }), 'ann').send).toEqual(['a']);
    // brought back from a backup file: it is not owned yet, so it returns to the account
    expect(planSync([item('a', 10)], [doc('a', 20, true)], emptyMeta(), 'ann').send).toEqual(['a']);
  });
  it('tells the account about a deletion made here, and does not fetch the rocket back', () => {
    const p = planSync([], [doc('a', 10)], meta({}, { a: { uid: 'ann', at: 20 } }), 'ann');
    expect(p.sendGone).toEqual([{ id: 'a', at: 20 }]);
    expect(p.take).toEqual([]);
    // unless it was edited on another device after being deleted here
    expect(planSync([], [doc('a', 30)], meta({}, { a: { uid: 'ann', at: 20 } }), 'ann').take.length).toBe(1);
  });
  it('never sends one person’s rockets into another account on a shared computer', () => {
    const p = planSync([item('anns', 10), item('new', 11)], [], meta({ anns: 'ann' }, { old: { uid: 'ann', at: 5 } }), 'bob');
    expect(p.send).toEqual(['new']);
    expect(p.meta.owners.anns).toBe('ann');
    expect(p.meta.gone.old).toEqual({ uid: 'ann', at: 5 });
    expect(p.drop).toEqual([]);
  });
  it('sends again anything of yours the account has lost', () => {
    expect(planSync([item('a', 10)], [], meta({ a: 'ann' }), 'ann').send).toEqual(['a']);
  });
});

describe('noting what the person did', () => {
  it('remembers a deletion of a rocket an account holds, and nothing for one it does not', () => {
    const after = trackLocal([item('a', 1), item('b', 1)], [], meta({ a: 'ann' }), null, 99);
    expect(after.gone).toEqual({ a: { uid: 'ann', at: 99 } });
    expect(after.owners).toEqual({});
  });
  it('gives new and edited rockets to whoever is signed in, and leaves untouched ones alone', () => {
    const after = trackLocal([item('a', 1), item('b', 1)], [item('a', 1), item('b', 2), item('c', 3)], emptyMeta(), 'ann');
    expect(after.owners).toEqual({ b: 'ann', c: 'ann' });
  });
  it('forgets one account without touching another', () => {
    const left = forgetAccount(meta({ a: 'ann', b: 'bob' }, { c: { uid: 'ann', at: 1 }, d: { uid: 'bob', at: 1 } }), 'ann');
    expect(left).toEqual(meta({ b: 'bob' }, { d: { uid: 'bob', at: 1 } }));
  });
});

describe('the document an account keeps', () => {
  const saved = (rocket = buildStarter(STARTERS[1]!)): UserTemplate => ({ id: 't1', name: 'My first', tags: ['L1'], rocket, metrics: null, createdAt: 5, updatedAt: 9 });

  it('comes back as the same rocket', () => {
    const t = saved();
    const back = decodeRocket(encodeRocket(t))!;
    expect([back.id, back.name, back.tags, back.createdAt, back.updatedAt]).toEqual(['t1', 'My first', ['L1'], 5, 9]);
    const shape = (r: UserTemplate['rocket']) => JSON.stringify(r, (k, v) => (k === 'id' ? undefined : v));
    expect(shape(back.rocket)).toBe(shape(t.rocket));
    expect(back.metrics!.apogee).toBeGreaterThan(50);
  });
  it('carries an imported motor to a computer that does not have it', () => {
    const custom: Motor = { ...structuredClone(MOTORS[0]!), id: 'custom-test-motor', maker: 'Custom', name: 'T1' };
    addCustomMotors([custom], false);
    const r = buildStarter(STARTERS[1]!);
    applyMotor(motorMounts(r)[0]!.mount, custom);
    const sent = encodeRocket(saved(r));
    removeCustomMotor('custom-test-motor');
    expect(getMotor('custom-test-motor')).toBeUndefined();
    const back = decodeRocket(sent)!;
    expect(motorMounts(back.rocket)[0]!.mount.motorId).toBe('custom-test-motor');
    expect(getMotor('custom-test-motor')).toBeDefined();
    removeCustomMotor('custom-test-motor');
  });
  it('refuses anything that is not a rocket', () => {
    for (const data of ['', 'nonsense', '{}', '{"rocket":{"stages":[]}}']) expect(decodeRocket({ id: 'x', updatedAt: 1, deleted: false, data })).toBeNull();
  });
});
