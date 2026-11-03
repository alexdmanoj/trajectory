import { deflateSync, inflateSync, strFromU8, strToU8 } from 'fflate';
import { clampPatch } from './limits';
import { uid, type Component, type Parent, type Rocket } from './model';

export const DESIGN_FORMAT = 'trajectory-design';
/** Files saved before the app was renamed. */
const OLD_DESIGN_FORMAT = 'liftoff-design';
const PARENTS = new Set(['nose', 'tube', 'transition']);
const CHILDREN = new Set(['fins', 'lug', 'railbutton', 'tubefins', 'ring', 'innertube', 'mass', 'parachute', 'motor', 'strapon']);

export interface DesignFile { format: typeof DESIGN_FORMAT; version: 1; saved: string; app: string; rocket: Rocket }
export type ParseResult = { ok: true; rocket: Rocket } | { ok: false; reason: string };

export const serializeDesign = (rocket: Rocket): string => JSON.stringify({ format: DESIGN_FORMAT, version: 1, saved: new Date().toISOString(), app: 'Trajectory', rocket } satisfies DesignFile, null, 1);

const finiteNumbers = (v: unknown): boolean => {
  if (typeof v === 'number') return Number.isFinite(v);
  if (Array.isArray(v)) return v.every(finiteNumbers);
  if (v && typeof v === 'object') return Object.values(v).every(finiteNumbers);
  return true;
};

const DAMAGED_PART = 'The design is damaged: it contains a part that Trajectory does not know.';

/** Check a rocket from a file or a link, bring every size inside the allowed range, and give every part a fresh id. Nothing from the file is trusted. */
export function validateRocket(raw: unknown): ParseResult {
  const r = raw as Partial<Rocket> | null;
  if (!r || typeof r !== 'object' || !Array.isArray(r.stages) || r.stages.length === 0) return { ok: false, reason: 'This file has no rocket in it.' };
  if (!finiteNumbers(r)) return { ok: false, reason: 'The design contains numbers that are not valid.' };
  const out: Rocket = { id: uid(), name: typeof r.name === 'string' ? r.name.slice(0, 80) : 'Shared rocket', stages: [] };
  let parts = 0;
  let damaged = false;

  const cleanChild = (ch: Component, insideSet: boolean): Component | null => {
    if (!ch || typeof ch !== 'object' || !CHILDREN.has(ch.type)) { damaged = true; return null; }
    parts++;
    const base = { ...(clampPatch(ch.type, ch as unknown as Record<string, unknown>) as unknown as Component), id: uid() } as Component;
    if (base.type === 'motor') {
      const ig = (ch as { ignition?: { after?: unknown; delay?: unknown } }).ignition;
      if (ig && typeof ig === 'object') base.ignition = { after: ig.after === 'separation' ? 'separation' : ig.after === 'never' ? 'never' : 'launch', delay: typeof ig.delay === 'number' ? Math.min(Math.max(ig.delay, 0), 600) : 0 };
      else delete base.ignition;
    }
    for (const k of ['aftShoulder', 'foreShoulder'] as const) {
      const sh = (ch as unknown as Record<string, unknown>)[k] as { length?: unknown; diameter?: unknown; thickness?: unknown; capped?: unknown } | undefined;
      if (sh && typeof sh === 'object' && typeof sh.length === 'number' && typeof sh.diameter === 'number' && typeof sh.thickness === 'number') {
        const clamp = (v: number, lo: number, hi: number) => Math.min(Math.max(v, lo), hi);
        (base as unknown as Record<string, unknown>)[k] = { length: clamp(sh.length, 0, 1), diameter: clamp(sh.diameter, 0.002, 0.6), thickness: clamp(sh.thickness, 0.0001, 0.3), capped: sh.capped === true };
      } else delete (base as unknown as Record<string, unknown>)[k];
    }
    if (base.type === 'strapon') {
      // a set of boosters or pods holds parts of its own (never another set)
      const raw = (ch as { components?: unknown }).components;
      if (insideSet || !Array.isArray(raw) || raw.length === 0) { damaged = true; return null; }
      base.mode = (ch as { mode?: unknown }).mode === 'pod' ? 'pod' : 'booster';
      base.components = raw.map((p) => cleanParent(p as Component, true)).filter((p): p is Parent => !!p);
      if ((ch as { neverSeparates?: unknown }).neverSeparates === true) base.neverSeparates = true; else delete base.neverSeparates;
    }
    return base;
  };
  const cleanParent = (p: Component, insideSet: boolean): Parent | null => {
    const c = p as Component & { children?: unknown };
    if (!c || typeof c !== 'object' || !PARENTS.has(c.type)) { damaged = true; return null; }
    parts++;
    const kids = Array.isArray(c.children) ? c.children : [];
    const clean = { ...(clampPatch(c.type, c as unknown as Record<string, unknown>) as unknown as Component), id: uid(), children: [] as Component[] } as Component & { children: Component[] };
    for (const k of kids) { const ch = cleanChild(k as Component, insideSet); if (ch) clean.children.push(ch); }
    return clean as Parent;
  };

  for (const st of r.stages) {
    if (!st || typeof st !== 'object' || !Array.isArray((st as { components?: unknown }).components)) return { ok: false, reason: 'The design is damaged: a stage has no parts.' };
    const comps: Parent[] = [];
    for (const p of (st as { components: unknown[] }).components) { const c = cleanParent(p as Component, false); if (c) comps.push(c); }
    if (damaged) return { ok: false, reason: DAMAGED_PART };
    const stageName = (st as { name?: unknown }).name;
    const sd = (st as { separationDelay?: unknown }).separationDelay;
    out.stages.push({ id: uid(), name: typeof stageName === 'string' ? stageName.slice(0, 60) : 'Stage', components: comps, ...(typeof sd === 'number' ? { separationDelay: Math.min(Math.max(sd, 0), 60) } : {}), ...((st as { neverSeparates?: unknown }).neverSeparates === true ? { neverSeparates: true } : {}) });
  }
  if (parts > 200) return { ok: false, reason: 'This design has too many parts.' };
  return { ok: true, rocket: out };
}

export function parseDesign(text: string): ParseResult {
  let data: unknown;
  try { data = JSON.parse(text); } catch { return { ok: false, reason: 'That file could not be read: it is not a Trajectory design.' }; }
  const f = data as Partial<DesignFile> | null;
  if (!f || f.format !== DESIGN_FORMAT && f.format !== OLD_DESIGN_FORMAT) return { ok: false, reason: 'That file is not a Trajectory design.' };
  if (f.version !== 1) return { ok: false, reason: 'This design was made by a newer version of Trajectory.' };
  return validateRocket(f.rocket);
}

// ---- share links: the design, squeezed and written in letters and digits that survive a URL ----
const toB64Url = (u: Uint8Array): string => { let s = ''; u.forEach((b) => { s += String.fromCharCode(b); }); return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, ''); };
const fromB64Url = (t: string): Uint8Array => { const s = atob(t.replace(/-/g, '+').replace(/_/g, '/')); const u = new Uint8Array(s.length); for (let i = 0; i < s.length; i++) u[i] = s.charCodeAt(i); return u; };

export function encodeShare(rocket: Rocket): string {
  // ids are not worth sending: they are made again on the other side
  const slim = JSON.stringify(rocket, (k, v) => (k === 'id' ? undefined : v));
  return toB64Url(deflateSync(strToU8(slim), { level: 9 }));
}

export function decodeShare(code: string): ParseResult {
  try {
    if (code.length > 200000) return { ok: false, reason: 'This link is too long to be a design.' };
    return validateRocket(JSON.parse(strFromU8(inflateSync(fromB64Url(code)))));
  } catch { return { ok: false, reason: 'This link does not hold a valid design. It may have been cut short when it was copied.' }; }
}
