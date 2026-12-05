/**
 * How the saved rockets in this browser and the ones kept with an account are brought into step.
 * Nothing here talks to a server; it only decides what has to move, so it can be tested on its own.
 *
 * The newer change wins. A deletion is remembered (here and on the server) so that a rocket removed on one
 * device does not come back from another. Rockets that belong to a different account on a shared computer
 * are never sent to this one.
 */
export interface RemoteDoc { id: string; updatedAt: number; deleted: boolean; data: string }
export interface LocalItem { id: string; createdAt: number; updatedAt?: number }
export interface Meta {
  /** Which account each rocket in this browser is kept with. Not listed: made while signed out. */
  owners: Record<string, string>;
  /** Rockets deleted here that the account has not been told about yet. */
  gone: Record<string, { uid: string; at: number }>;
}
export interface Plan {
  take: RemoteDoc[];
  send: string[];
  sendGone: Array<{ id: string; at: number }>;
  drop: string[];
  meta: Meta;
}

export const emptyMeta = (): Meta => ({ owners: {}, gone: {} });
export const changedAt = (t: LocalItem): number => t.updatedAt ?? t.createdAt;

export function planSync(local: LocalItem[], remote: RemoteDoc[], before: Meta, uid: string): Plan {
  const meta: Meta = { owners: { ...before.owners }, gone: { ...before.gone } };
  const plan: Plan = { take: [], send: [], sendGone: [], drop: [], meta };
  const here = new Map(local.map((t) => [t.id, t]));
  const there = new Set<string>();
  const send = (id: string) => { plan.send.push(id); meta.owners[id] = uid; };
  const take = (d: RemoteDoc) => { plan.take.push(d); meta.owners[d.id] = uid; };

  for (const d of remote) {
    there.add(d.id);
    const mine = here.get(d.id);
    const owner = meta.owners[d.id];
    if (mine && owner && owner !== uid) continue;
    const gone = meta.gone[d.id]?.uid === uid ? meta.gone[d.id] : undefined;
    if (d.deleted) {
      if (gone) delete meta.gone[d.id];
      if (!mine) continue;
      if (owner === uid && changedAt(mine) <= d.updatedAt) { plan.drop.push(d.id); delete meta.owners[d.id]; }
      else send(d.id);
      continue;
    }
    if (gone && gone.at >= d.updatedAt && !mine) { plan.sendGone.push({ id: d.id, at: gone.at }); continue; }
    if (gone) delete meta.gone[d.id];
    if (!mine || changedAt(mine) < d.updatedAt) take(d);
    else if (changedAt(mine) > d.updatedAt) send(d.id);
    else meta.owners[d.id] = uid;
  }
  for (const t of local) {
    if (there.has(t.id)) continue;
    const owner = meta.owners[t.id];
    if (!owner || owner === uid) send(t.id);
  }
  // a deletion of something the server never had needs no telling
  for (const [id, g] of Object.entries(meta.gone)) if (g.uid === uid && !there.has(id)) delete meta.gone[id];
  return plan;
}

/** Note what the person just did to their saved rockets. `uid` is who is signed in, if anyone. */
export function trackLocal(prev: LocalItem[], next: LocalItem[], before: Meta, uid: string | null, now = Date.now()): Meta {
  const meta: Meta = { owners: { ...before.owners }, gone: { ...before.gone } };
  const was = new Map(prev.map((t) => [t.id, t]));
  const is = new Set(next.map((t) => t.id));
  for (const t of prev) {
    if (is.has(t.id)) continue;
    const owner = meta.owners[t.id];
    if (owner) meta.gone[t.id] = { uid: owner, at: now };
    delete meta.owners[t.id];
  }
  for (const t of next) {
    const old = was.get(t.id);
    if (old && changedAt(old) === changedAt(t)) continue;
    delete meta.gone[t.id];
    if (uid) meta.owners[t.id] = uid;
  }
  return meta;
}

/** Forget that anything here belongs to an account (after the account is deleted, or its rockets are removed). */
export function forgetAccount(before: Meta, uid: string): Meta {
  return {
    owners: Object.fromEntries(Object.entries(before.owners).filter(([, who]) => who !== uid)),
    gone: Object.fromEntries(Object.entries(before.gone).filter(([, g]) => g.uid !== uid)),
  };
}
