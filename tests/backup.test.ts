import { describe, expect, it } from 'vitest';
import { clearAll, collectBackup, restoreBackup, storageUsed, type KeyValueStore } from '../src/engine/backup';

function fake(initial: Record<string, string> = {}): KeyValueStore & { map: Map<string, string> } {
  const map = new Map(Object.entries(initial));
  return { map, get length() { return map.size; }, key: (i) => [...map.keys()][i] ?? null, getItem: (k) => map.get(k) ?? null, setItem: (k, v) => { map.set(k, v); }, removeItem: (k) => { map.delete(k); } };
}

describe('backup', () => {
  const seed = { 'liftoff.design.v1': '{"name":"x"}', 'liftoff.settings.v1': '{"units":"imperial"}', 'liftoff.countdown.v1': 'off', 'liftoff.weather.cache.v1': '{"big":1}', 'other.app': 'keep me' };
  it('collects only Trajectory data and leaves out caches', () => {
    const b = collectBackup(fake(seed));
    expect(Object.keys(b.data).sort()).toEqual(['liftoff.countdown.v1', 'liftoff.design.v1', 'liftoff.settings.v1']);
    expect(b.format).toBe('trajectory-backup');
  });
  it('round-trips into an empty browser', () => {
    const b = JSON.parse(JSON.stringify(collectBackup(fake(seed))));
    const target = fake();
    expect(restoreBackup(target, b)).toEqual({ ok: true, restored: 3 });
    expect(target.getItem('liftoff.design.v1')).toBe('{"name":"x"}');
  });
  it('refuses anything that is not a valid backup, and writes nothing', () => {
    const t = fake({ 'liftoff.design.v1': 'mine' });
    for (const bad of [null, 5, 'x', {}, { format: 'liftoff-backup', version: 2, data: {} }, { format: 'liftoff-backup', version: 1 }, { format: 'liftoff-backup', version: 1, data: { 'evil.key': 'x' } }, { format: 'liftoff-backup', version: 1, data: { 'liftoff.design.v1': '{not json' } }, { format: 'liftoff-backup', version: 1, data: { 'liftoff.design.v1': '{"ok":1}', 'liftoff.x': 5 } }]) {
      expect(restoreBackup(t, bad).ok).toBe(false);
    }
    expect(t.map.size).toBe(1); expect(t.getItem('liftoff.design.v1')).toBe('mine');
  });
  it('clears only its own data and measures the space it uses', () => {
    const t = fake(seed);
    expect(storageUsed(t)).toBeGreaterThan(0);
    expect(clearAll(t)).toBe(4);
    expect([...t.map.keys()]).toEqual(['other.app']);
  });
});
