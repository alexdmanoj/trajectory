/**
 * Export and import of everything Trajectory keeps in the browser: the design, settings, saved templates, checklist ticks, build-sheet prices,
 * weather and so on. Every key starts with "liftoff.". The file is plain JSON so it can be kept, emailed or moved to another computer.
 */
export const BACKUP_PREFIX = 'liftoff.';
export const BACKUP_FORMAT = 'trajectory-backup';
/** Backups made before the app was renamed. */
const OLD_BACKUP_FORMAT = 'liftoff-backup';

export interface Backup { format: typeof BACKUP_FORMAT; version: 1; exported: string; app: string; data: Record<string, string> }

/** Minimal piece of the Storage interface, so tests can use a plain object. */
export interface KeyValueStore { length: number; key(i: number): string | null; getItem(k: string): string | null; setItem(k: string, v: string): void; removeItem(k: string): void }

/** Keys that are only a cache and not worth carrying to another computer. */
const SKIP = new Set(['liftoff.weather.cache.v1']);

export function collectBackup(store: KeyValueStore, app = 'Trajectory'): Backup {
  const data: Record<string, string> = {};
  for (let i = 0; i < store.length; i++) {
    const k = store.key(i);
    if (k && k.startsWith(BACKUP_PREFIX) && !SKIP.has(k)) { const v = store.getItem(k); if (v !== null) data[k] = v; }
  }
  return { format: BACKUP_FORMAT, version: 1, exported: new Date().toISOString(), app, data };
}

export type RestoreResult = { ok: true; restored: number } | { ok: false; reason: string };

/** Check a parsed file and write its keys. Nothing is written unless the whole file is valid. Keys outside the app's own prefix are refused. */
export function restoreBackup(store: KeyValueStore, parsed: unknown): RestoreResult {
  const b = parsed as Partial<Backup> | null;
  if (!b || typeof b !== 'object' || b.format !== BACKUP_FORMAT && b.format !== OLD_BACKUP_FORMAT) return { ok: false, reason: 'This is not a Trajectory backup file.' };
  if (b.version !== 1) return { ok: false, reason: 'This backup was made by a newer version of Trajectory.' };
  if (!b.data || typeof b.data !== 'object') return { ok: false, reason: 'The backup file has no data in it.' };
  const entries = Object.entries(b.data);
  for (const [k, v] of entries) {
    if (!k.startsWith(BACKUP_PREFIX)) return { ok: false, reason: `The file contains something that is not Trajectory data (${k.slice(0, 30)}).` };
    if (typeof v !== 'string') return { ok: false, reason: 'The backup file is damaged.' };
    if (k.endsWith('.v1') || k.endsWith('.v2')) { try { JSON.parse(v); } catch { if (!/^(on|off|\d+(\.\d+)?)$/.test(v)) return { ok: false, reason: `The backup file is damaged (${k}).` }; } }
  }
  for (const [k, v] of entries) store.setItem(k, v);
  return { ok: true, restored: entries.length };
}

/** Remove every key Trajectory owns. */
export function clearAll(store: KeyValueStore): number {
  const keys: string[] = [];
  for (let i = 0; i < store.length; i++) { const k = store.key(i); if (k && k.startsWith(BACKUP_PREFIX)) keys.push(k); }
  keys.forEach((k) => store.removeItem(k));
  return keys.length;
}

/** Bytes the app uses in the browser's storage (a text length, close enough for a "how much space" line). */
export function storageUsed(store: KeyValueStore): number {
  let n = 0;
  for (let i = 0; i < store.length; i++) { const k = store.key(i); if (k && k.startsWith(BACKUP_PREFIX)) n += k.length + (store.getItem(k)?.length ?? 0); }
  return n * 2; // browsers store text as two bytes a character
}
