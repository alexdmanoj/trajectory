/** What is noted about an account so that an admin can see how much Trajectory is used. Nothing here talks to a server. */
import type { RemoteDoc } from './sync';

export interface AccountRecord {
  uid: string;
  email: string;
  name: string;
  /** When the account was made, ms. */
  joined: number;
  /** The first visit on the last day it was used, ms. */
  lastSeen: number;
  /** On how many different days it was used, counted from when this record began. */
  days: number;
  app: 'web' | 'desktop';
}
export type OwnedDoc = RemoteDoc & { uid: string };

const DAY = 86_400_000;
/** The day a moment falls on, the same everywhere in the world. */
export const dayOf = (ms: number): number => Math.floor(ms / DAY);

interface Who { email: string; name: string; joined?: number }

/** The record to write for a visit now, or null when today's visit is already in it. */
export function visitRecord(before: AccountRecord | null, who: Who, app: AccountRecord['app'], now = Date.now()): Omit<AccountRecord, 'uid' | 'lastSeen'> | null {
  const name = who.name.slice(0, 200);
  const today = !!before && dayOf(before.lastSeen) >= dayOf(now);
  if (today && before.email === who.email && before.name === name) return null;
  return { email: who.email, name, joined: before?.joined || Math.round(who.joined ?? now), days: before ? before.days + (today ? 0 : 1) : 1, app };
}
