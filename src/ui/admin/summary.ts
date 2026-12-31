/** Puts the account records and the saved rockets together for the admin panel. Nothing here talks to a server or the page. */
import { dayOf, type AccountRecord, type OwnedDoc } from '../../auth/records';
import type { ProjectLevel, ProjectStatus } from '../../engine/projectStatus';

export interface Project { key: string; uid: string; savedAt: number; status: ProjectStatus | null }
export interface Person {
  uid: string; name: string; email: string;
  /** null: this account has not been back since these records began, so only its rockets are known. */
  joined: number | null; days: number | null; app: AccountRecord['app'] | null;
  /** The last sign of life: a visit or a saved rocket, ms. */
  seen: number;
  projects: Project[];
}

export const LEVELS: Array<{ id: ProjectLevel; label: string }> = [
  { id: 'go', label: 'Looks ready' }, { id: 'check', label: 'Check first' }, { id: 'stop', label: 'Not ready' }, { id: 'started', label: 'Not finished' }, { id: 'unread', label: 'Can’t be opened' },
];
export const labelOf = (l: ProjectLevel): string => LEVELS.find((x) => x.id === l)!.label;
export const keyOf = (d: OwnedDoc): string => `${d.uid}/${d.id}`;

export function peopleOf(accounts: AccountRecord[], docs: OwnedDoc[], status: ReadonlyMap<string, ProjectStatus>): Person[] {
  const all = new Map<string, Person>();
  for (const a of accounts) all.set(a.uid, { uid: a.uid, name: a.name, email: a.email, joined: a.joined || null, days: a.days, app: a.app, seen: a.lastSeen, projects: [] });
  for (const d of docs) {
    let p = all.get(d.uid);
    if (!p) all.set(d.uid, (p = { uid: d.uid, name: '', email: '', joined: null, days: null, app: null, seen: 0, projects: [] }));
    p.projects.push({ key: keyOf(d), uid: d.uid, savedAt: d.updatedAt, status: status.get(keyOf(d)) ?? null });
    p.seen = Math.max(p.seen, d.updatedAt);
  }
  for (const p of all.values()) p.projects.sort((a, b) => b.savedAt - a.savedAt);
  return [...all.values()].sort((a, b) => b.seen - a.seen);
}

export const titleOf = (p: Person): string => p.name || p.email || `Account ${p.uid.slice(0, 6)}`;
/** Seen on one of the last `days` days, today included. */
export const usedWithin = (p: Person, days: number, now = Date.now()): boolean => dayOf(p.seen) > dayOf(now) - days;

export type Counts = Record<ProjectLevel, number>;
export function countLevels(list: Project[]): Counts {
  const n: Counts = { go: 0, check: 0, stop: 0, started: 0, unread: 0 };
  for (const p of list) if (p.status) n[p.status.level]++;
  return n;
}
/** "2 look ready, 1 not ready" */
export const inWords = (n: Counts): string => LEVELS.filter((l) => n[l.id]).map(({ id, label }) => `${n[id]} ${id === 'go' ? (n.go === 1 ? 'looks ready' : 'look ready') : id === 'check' ? 'to check first' : label.toLowerCase()}`).join(', ');

export interface Week { from: number; to: number; n: number }
/** How many projects were started in each of the last `weeks` weeks. The last one ends today. */
export function startedPerWeek(list: Project[], weeks = 12, now = Date.now()): Week[] {
  const DAY = 86_400_000, end = (dayOf(now) + 1) * DAY;
  const out = Array.from({ length: weeks }, (_, i): Week => ({ from: end - (weeks - i) * 7 * DAY, to: end - (weeks - 1 - i) * 7 * DAY, n: 0 }));
  for (const p of list) {
    const at = p.status?.createdAt;
    const w = at === undefined ? undefined : out.find((x) => at >= x.from && at < x.to);
    if (w) w.n++;
  }
  return out;
}

export const ago = (ms: number, now = Date.now()): string => {
  const d = dayOf(now) - dayOf(ms);
  if (d <= 0) return 'Today';
  if (d === 1) return 'Yesterday';
  if (d < 31) return `${d} days ago`;
  return new Date(ms).toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' });
};
