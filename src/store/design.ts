import { isCanSat, placeCan } from '../engine/cansat';
import { bayOf, canSteer, isBay, placeBay, reweighBay, steeredFins } from '../engine/electronics';
import { addGlidePart, type GlidePart } from '../engine/gliderkit';
import { fitLander, isLander, landerOf, placeLander, reweigh } from '../engine/lander';
import { fitNewSet } from '../engine/strapon';
import { create } from 'zustand';
import { clampPatch } from '../engine/limits';
import { followWidth } from '../engine/links';
import { useSettings } from './settings';
import {
  cloneWithNewIds, defaultRocket, findById, findStage, isParent, makeComponent, makeStrapOn, motorWith, siblingsOf, uid, walk,
  type BodyTube, type Component, type ComponentType, type FinSet, type Parent, type Rocket, type Stage,
} from '../engine/model';
import { defaultMotorFor } from '../engine/motors';

const STORAGE_KEY = 'liftoff.design.v1';
const HISTORY_LIMIT = 200;
const COALESCE_MS = 900;

function load(): Rocket {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (raw) return JSON.parse(raw) as Rocket;
  } catch { /* storage unavailable or corrupt: fall back */ }
  return defaultRocket();
}

interface DesignState {
  rocket: Rocket;
  selectedId: string | null;
  past: Rocket[];
  future: Rocket[];
  lastKey: string | null;
  lastTime: number;
  /** Apply an edit to a cloned rocket. Edits with the same `key` in quick succession merge into one undo step. */
  update: (fn: (draft: Rocket) => void, key?: string) => void;
  edit: (id: string, patch: Record<string, unknown>) => void;
  select: (id: string | null) => void;
  undo: () => void;
  redo: () => void;
  /** Add a part. `preset` overrides fields of the new part (for example, an elliptical fin set). */
  add: (type: ComponentType, parentId?: string, preset?: Record<string, unknown>) => void;
  /** Add another stage below the ones there are: a tube with fins and a motor, as wide as the body above it. */
  addStage: () => void;
  /** Give every part that has a material (not weights or motors) the same one. */
  setAllMaterials: (material: string) => void;
  remove: (id: string) => void;
  duplicate: (id: string) => void;
  move: (id: string, delta: -1 | 1) => void;
  reorder: (id: string, toIndex: number) => void;
  replace: (r: Rocket) => void;
  /** Open a rocket in the editor so that Undo brings back the one before. */
  openDesign: (r: Rocket) => void;
  reset: () => void;
}

export const useDesign = create<DesignState>()((set, get) => ({
  rocket: load(),
  selectedId: null,
  past: [],
  future: [],
  lastKey: null,
  lastTime: 0,

  update: (fn, key) => {
    const s = get();
    const next = structuredClone(s.rocket);
    fn(next);
    const now = Date.now();
    const merge = key !== undefined && key === s.lastKey && now - s.lastTime < COALESCE_MS;
    set({
      rocket: next,
      past: merge ? s.past : [...s.past, s.rocket].slice(-HISTORY_LIMIT),
      future: [],
      lastKey: key ?? null,
      lastTime: now,
    });
  },

  edit: (id, patch) => {
    const key = `${id}:${Object.keys(patch).join(',')}`;
    const link = useSettings.getState().linkWidths;
    get().update((r) => {
      const stage = findStage(r, id);
      if (stage) { Object.assign(stage, clampPatch('stage', patch)); return; }
      const e = findById(r, id);
      if (!e) return;
      const clean = clampPatch(e.c.type, patch);
      const before: Record<string, number> = {};
      if (link && isParent(e.c)) for (const k of ['baseDiameter', 'outerDiameter', 'foreDiameter', 'aftDiameter']) if (typeof clean[k] === 'number') before[k] = (e.c as unknown as Record<string, number>)[k]!;
      Object.assign(e.c, clean);
      if (isLander(e.c)) reweigh(e.c, Object.keys(clean));
      if (isBay(e.c)) reweighBay(e.c, Object.keys(clean), steeredFins(r)?.count);
      // the nose cone and tubes next to it follow a width change, so the rocket stays one smooth shape
      if (link && isParent(e.c)) {
        const list = siblingsOf(e) as Parent[];
        const at = list.findIndex((p) => p.id === id);
        for (const [k, old] of Object.entries(before)) if (at >= 0 && Math.abs(old - (clean[k] as number)) > 1e-12) followWidth(list, at, k, old, clean[k] as number);
      }
    }, key);
  },

  select: (id) => set({ selectedId: id }),

  undo: () => {
    const s = get();
    const prev = s.past[s.past.length - 1];
    if (!prev) return;
    set({ rocket: prev, past: s.past.slice(0, -1), future: [s.rocket, ...s.future], lastKey: null });
  },
  redo: () => {
    const s = get();
    const next = s.future[0];
    if (!next) return;
    set({ rocket: next, past: [...s.past, s.rocket], future: s.future.slice(1), lastKey: null });
  },

  add: (type, parentId, preset) => {
    let newId = '';
    if (preset?.glidePart) { // a wing, a tailplane, a fin or an engine pod: sized for the glider they go on
      get().update((r) => { newId = addGlidePart(r, preset.glidePart as GlidePart) ?? ''; });
      if (newId) set({ selectedId: newId });
      return;
    }
    if (preset?.kind === 'lander') { // a rocket has one landing kit, on the part that comes back
      const has = landerOf(get().rocket);
      if (has) { set({ selectedId: has.kit.id }); return; }
    }
    const bay = preset?.kind === 'ebay' ? bayOf(get().rocket)?.bay : undefined;
    if (bay) { // one bay for the whole rocket: adding radio control puts the receiver and the servos in it
      if (preset!.bayReceiver && !canSteer(bay)) get().edit(bay.id, { bayReceiver: true, bayServos: true });
      set({ selectedId: bay.id });
      return;
    }
    get().update((r) => {
      const sel = parentId ? findById(r, parentId) : null;
      const selStage = parentId ? findStage(r, parentId) : null;
      const stage = selStage ?? sel?.stage ?? r.stages[r.stages.length - 1]!;
      const tubes = stage.components;
      const dia = Math.max(0.0001, ...tubes.map((p) => (p.type === 'tube' ? p.outerDiameter : p.type === 'nose' ? p.baseDiameter : p.aftDiameter)));
      const c = type === 'strapon' ? makeStrapOn(preset?.mode === 'pod' ? 'pod' : 'booster', dia) : makeComponent(type, dia);
      if (preset) Object.assign(c, preset);
      newId = c.id;
      if (isParent(c)) {
        // a body part goes into the strap-on set that is selected, else the stage that is selected, else the last stage
        if (sel?.strapOn) sel.strapOn.components.push(c); else stage.components.push(c);
        return;
      }
      // a part added while another part is selected goes on the selected body part, or on the body part that holds the selected one
      let parent: Parent | undefined = sel ? (isParent(sel.c) ? sel.c : sel.parent ?? undefined) : undefined;
      // with a strap-on set itself selected, a new fin, motor or the like goes on the set's own tube, not on the main body
      if (sel && sel.c.type === 'strapon' && type !== 'strapon') parent = [...sel.c.components].reverse().find((p) => p.type === 'tube') ?? sel.c.components[sel.c.components.length - 1];
      // strap-on sets hang on a main body tube, never on a part of another set
      if (type === 'strapon' && sel?.strapOn) parent = undefined;
      parent = parent || [...tubes].reverse().find((p) => p.type === 'tube') || tubes[tubes.length - 1]!;
      if ((isLander(c) || isBay(c)) && !r.stages[0]!.components.includes(parent)) parent = [...r.stages[0]!.components].reverse().find((p) => p.type === 'tube') ?? r.stages[0]!.components[0]!;
      parent.children.push(c);
      if (isLander(c)) { placeLander(r); fitLander(r); }
      if (isBay(c)) { placeBay(r); reweighBay(c, ['diameter'], steeredFins(r)?.count); }
      if (isCanSat(c)) placeCan(r, c); // behind the nose, ahead of the parachute
      if (c.type === 'strapon') fitNewSet(r, c); // clear of the fins and the launch rod
    });
    set({ selectedId: newId });
  },

  addStage: () => {
    let newId = '';
    get().update((r) => {
      const last = r.stages[r.stages.length - 1]!;
      const tubes = last.components.filter((p): p is BodyTube => p.type === 'tube');
      const above = tubes.length ? tubes[tubes.length - 1]! : null;
      const dia = above ? above.outerDiameter : 0.0248;
      const body = makeComponent('tube', dia) as BodyTube;
      body.length = Math.max(0.2, dia * 8); body.name = 'Booster tube'; body.thickness = above ? above.thickness : 0.0005; body.material = above ? above.material : 'cardboard';
      const fins = makeComponent('fins') as FinSet;
      fins.name = 'Booster fins'; fins.rootChord = dia * 2.4; fins.tipChord = dia * 1.2; fins.span = dia * 1.8; fins.sweep = dia * 1.2; fins.thickness = Math.max(0.002, dia * 0.1);
      body.children.push(fins, motorWith(defaultMotorFor(body.outerDiameter - 2 * body.thickness)));
      const n = r.stages.length;
      const stage: Stage = { id: uid(), name: n === 1 ? 'Booster' : `Stage ${n + 1}`, components: [body], separationDelay: 0 };
      newId = stage.id;
      r.stages.push(stage);
    });
    set({ selectedId: newId });
  },

  setAllMaterials: (material) => {
    get().update((r) => {
      for (const e of walk(r)) {
        const c = e.c as unknown as Record<string, unknown>;
        if ('material' in c && e.c.type !== 'mass' && e.c.type !== 'motor') { c.material = material; delete c.density; } // a new material brings its own density
      }
    });
  },

  remove: (id) => {
    get().update((r) => {
      const si = r.stages.findIndex((st) => st.id === id);
      if (si >= 0) { if (r.stages.length > 1) r.stages.splice(si, 1); return; } // a rocket always keeps at least one stage
      const e = findById(r, id);
      if (!e) return;
      const list = siblingsOf(e);
      const i = list.findIndex((c) => c.id === id);
      if (i >= 0) list.splice(i, 1);
    });
    if (get().selectedId === id) set({ selectedId: null });
  },

  duplicate: (id) => {
    let newId: string | null = null;
    get().update((r) => {
      const si = r.stages.findIndex((st) => st.id === id);
      if (si >= 0) {
        const copy = structuredClone(r.stages[si]!);
        copy.id = uid(); copy.name = `${copy.name} copy`;
        copy.components = copy.components.map((p) => cloneWithNewIds(p));
        newId = copy.id;
        r.stages.splice(si + 1, 0, copy);
        return;
      }
      const e = findById(r, id);
      if (!e) return;
      const copy = cloneWithNewIds(e.c as Component);
      copy.name = `${e.c.name} copy`;
      newId = copy.id;
      const list = siblingsOf(e);
      const i = list.findIndex((c) => c.id === id);
      list.splice(i + 1, 0, copy as never);
    });
    if (newId) set({ selectedId: newId });
  },

  move: (id, delta) => {
    get().update((r) => {
      const si = r.stages.findIndex((st) => st.id === id);
      if (si >= 0) {
        const j = si + delta;
        if (j >= 0 && j < r.stages.length) [r.stages[si], r.stages[j]] = [r.stages[j]!, r.stages[si]!];
        return;
      }
      const e = findById(r, id);
      if (!e) return;
      const list = siblingsOf(e);
      const i = list.findIndex((c) => c.id === id);
      const j = i + delta;
      if (j < 0 || j >= list.length) return;
      [list[i], list[j]] = [list[j]!, list[i]!];
    });
  },

  reorder: (id, toIndex) => {
    get().update((r) => {
      const e = findById(r, id);
      if (!e) return;
      const list = siblingsOf(e);
      const i = list.findIndex((c) => c.id === id);
      if (i < 0) return;
      const [item] = list.splice(i, 1);
      list.splice(Math.max(0, Math.min(toIndex, list.length)), 0, item!);
    });
  },

  openDesign: (r) => { get().update((d) => { d.id = r.id; d.name = r.name; d.stages = structuredClone(r.stages); }); set({ selectedId: null }); },
  replace: (r) => set({ rocket: r, selectedId: null, past: [], future: [], lastKey: null }),
  reset: () => set({ rocket: { ...defaultRocket(), id: uid() }, selectedId: null, past: [], future: [], lastKey: null }),
}));

/** Whether the design here is one the person made or opened, rather than the sample every new visitor starts with. */
let touched = (() => { try { return !!localStorage.getItem(STORAGE_KEY); } catch { return false; } })();
export const designTouched = (): boolean => touched;

// Autosave (debounced). Phase 3 swaps this for IndexedDB.
let timer: ReturnType<typeof setTimeout> | undefined;
useDesign.subscribe((s, prev) => {
  if (s.rocket === prev.rocket) return;
  touched = true;
  clearTimeout(timer);
  timer = setTimeout(() => {
    if (!useSettings.getState().autosave) return;
    try { localStorage.setItem(STORAGE_KEY, JSON.stringify(s.rocket)); } catch { /* ignore */ }
  }, 400);
});
