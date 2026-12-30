import { useSettledRocket } from '../store/drag';
import { createPortal } from 'react-dom';
import { Fragment, useEffect, useRef, useState, type CSSProperties } from 'react';
import { typeLabel, type Component, type ComponentType } from '../engine/model';
import { canPreset } from '../engine/cansat';
import { bayPreset } from '../engine/electronics';
import { landerPreset } from '../engine/lander';
import { useDesign } from '../store/design';
import { iconOf, PartIcon } from './PartIcon';
import { useIssues } from './useIssues';

export interface AddItem { label: string; type: ComponentType; preset?: Record<string, unknown>; /** The item adds a whole stage instead of a part. */ action?: 'stage' }
/** The Add menu, grouped like OpenRocket's palette. */
export const ADD_GROUPS: Array<{ title: string; items: AddItem[] }> = [
  { title: 'Body', items: [{ label: 'Nose cone', type: 'nose' }, { label: 'Body tube', type: 'tube' }, { label: 'Transition', type: 'transition' }] },
  { title: 'Fins', items: [
    { label: 'Trapezoidal fins', type: 'fins' },
    { label: 'Elliptical fins', type: 'fins', preset: { shape: 'elliptical', name: 'Elliptical fins', rootChord: 0.06, span: 0.045, tipChord: 0, sweep: 0 } },
    { label: 'Freeform fins', type: 'fins', preset: { shape: 'freeform', name: 'Freeform fins', rootChord: 0.06, points: [[0.06, 0.02], [0.05, 0.05], [0.015, 0.05], [0, 0.015]] } },
    { label: 'Tube fins', type: 'tubefins' },
  ] },
  { title: 'Glider', items: [{ label: 'Wing', type: 'fins', preset: { glidePart: 'wing' } }, { label: 'Tailplane', type: 'fins', preset: { glidePart: 'tail' } }, { label: 'Upright fin', type: 'fins', preset: { glidePart: 'fin' } }, { label: 'Engine pod that drops off', type: 'strapon', preset: { glidePart: 'pod' } }] },
  { title: 'Hardware', items: [{ label: 'Launch lug', type: 'lug' }, { label: 'Rail button', type: 'railbutton' }] },
  { title: 'Inside the body', items: [{ label: 'Motor mount', type: 'motor' }, { label: 'Inner tube', type: 'innertube' }, { label: 'Centering ring', type: 'ring' }, { label: 'Bulkhead', type: 'ring', preset: { kind: 'bulkhead', name: 'Bulkhead', innerDiameter: 0, anchor: 'top', offset: 0.02 } }, { label: 'Engine block', type: 'ring', preset: { kind: 'engineblock', name: 'Engine block', length: 0.005, anchor: 'bottom', offset: 0.07 } }, { label: 'Mass object', type: 'mass' }, { label: 'CanSat', type: 'mass', preset: { name: 'CanSat', ...canPreset('esa') } }] },
  { title: 'Recovery', items: [{ label: 'Parachute', type: 'parachute' }, { label: 'Streamer', type: 'parachute', preset: { shape: 'streamer', name: 'Streamer', stripLength: 0.5, stripWidth: 0.05, packedLength: 0.03 } }, { label: 'Propeller landing (experimental)', type: 'mass', preset: { name: 'Propeller landing', ...landerPreset() } }] },
  { title: 'Electronics', items: [{ label: 'Electronics bay', type: 'mass', preset: { name: 'Electronics bay', ...bayPreset() } }, { label: 'Radio control (experimental)', type: 'mass', preset: { name: 'Electronics bay', ...bayPreset(true) } }] },
  { title: 'Stages, boosters and pods', items: [
    { label: 'Stage (a new one below)', type: 'tube', action: 'stage' },
    { label: 'Boosters (strap-on)', type: 'strapon', preset: { mode: 'booster' } },
    { label: 'Pods (strap-on)', type: 'strapon', preset: { mode: 'pod', name: 'Pods' } },
  ] },
];

interface Menu { x: number; y: number; id: string }

/** The few words beside a part's name: what a motor is, or what kind of part it is when the name does not already say. */
function aside(c: Component): string {
  if (c.type === 'motor') return c.designation;
  if (c.type === 'mass') return ''; // "Nose weight" needs no "mass object" beside it
  const kind = typeLabel(c);
  const words = (s: string) => s.toLowerCase().replace(/[^a-z]+/g, ' ').trim().split(' ');
  const name = words(c.name);
  return words(kind).some((w) => name.includes(w)) ? '' : kind;
}

export function ComponentTree() {
  const rocket = useSettledRocket();
  const selectedId = useDesign((s) => s.selectedId);
  const { select, add, addStage, remove, duplicate, move, reorder } = useDesign.getState();
  const [menu, setMenu] = useState<Menu | null>(null);
  const [addOpen, setAddOpen] = useState(false);
  // the worst thing the Design Doctor has to say about each part, marked in the list
  const flags = new Map<string, { level: 'fail' | 'warn'; title: string }>();
  for (const i of useIssues()) {
    if (!i.partId || (i.severity !== 'error' && i.severity !== 'warn') || flags.get(i.partId)?.level === 'fail') continue;
    flags.set(i.partId, { level: i.severity === 'error' ? 'fail' : 'warn', title: i.title });
  }
  const flag = (id: string) => { const x = flags.get(id); return x ? <span className={`tree-flag ${x.level}`} role="img" aria-label={`Problem: ${x.title}`} title={x.title} /> : null; };
  // Reordering: the row you pick up floats under the pointer, the others slide out of its way, and when you let go it settles into its place.
  interface Lift { id: string; type: Component['type']; name: string; left: number; top: number; width: number; height: number; shift: Record<string, number>; }
  const [lift, setLift] = useState<Lift | null>(null);
  const ghost = useRef<HTMLDivElement>(null);
  const swallowClick = useRef(false);

  const press = (e: React.PointerEvent<HTMLElement>, c: Component) => {
    if (lift || e.button !== 0 || !e.isPrimary || (e.target as HTMLElement).closest('button, input, a')) return;
    const rowEl = e.currentTarget;
    const blockEl = rowEl.closest('li.tree-block') as HTMLElement | null;
    const listEl = blockEl?.parentElement;
    if (!blockEl || !listEl) return;
    const touch = e.pointerType === 'touch';
    const x0 = e.clientX, y0 = e.clientY;
    let started = false, ended = false, to = -1;
    let timer: ReturnType<typeof setTimeout> | null = null;
    let blocks: HTMLElement[] = [], rects: DOMRect[] = [], ids: string[] = [], from = 0, rowRect = rowEl.getBoundingClientRect();
    const reduce = window.matchMedia('(prefers-reduced-motion: reduce)').matches;

    const shiftsFor = (t: number) => {
      const h = rects[from]!.height, out: Record<string, number> = {};
      const offset = t > from ? rects[t]!.bottom - rects[from]!.bottom : t < from ? rects[t]!.top - rects[from]!.top : 0;
      ids.forEach((id, k) => { if (k === from) out[id] = offset; else if (t > from && k > from && k <= t) out[id] = -h; else if (t < from && k >= t && k < from) out[id] = h; });
      return { out, offset };
    };
    const begin = () => {
      started = true;
      blocks = [...listEl.children].filter((el): el is HTMLElement => el instanceof HTMLElement && el.classList.contains('tree-block'));
      rects = blocks.map((b) => b.getBoundingClientRect());
      ids = blocks.map((b) => b.dataset.block ?? '');
      from = blocks.indexOf(blockEl); to = from;
      rowRect = rowEl.getBoundingClientRect();
      document.body.classList.add('tree-dragging');
      setLift({ id: c.id, type: c.type, name: c.name, left: rowRect.left, top: rowRect.top, width: rowRect.width, height: rowRect.height, shift: shiftsFor(from).out });
    };
    const move = (ev: PointerEvent) => {
      if (!started) {
        if (Math.hypot(ev.clientX - x0, ev.clientY - y0) > (touch ? 8 : 4)) { if (touch) cleanup(); else begin(); }
        if (!started) return;
      }
      ev.preventDefault();
      const y = ev.clientY;
      if (ghost.current) ghost.current.style.transform = `translate3d(${(ev.clientX - x0) * 0.15}px, ${y - y0}px, 0) scale(1.035) rotate(-0.6deg)`;
      let t = 0;
      rects.forEach((r, k) => { if (k !== from && r.top + r.height / 2 < y) t++; });
      if (t !== to) { to = t; setLift((l) => (l ? { ...l, shift: shiftsFor(t).out } : l)); }
    };
    const finish = (commit: boolean) => {
      if (ended) return;
      cleanup();
      if (!started) return;
      swallowClick.current = true; setTimeout(() => { swallowClick.current = false; }, 0);
      const target = commit ? to : from;
      const dy = shiftsFor(target).offset;
      const g = ghost.current;
      const done = () => {
        listEl.classList.add('tree-noanim');
        if (commit && target !== from) reorder(c.id, target);
        setLift(null);
        document.body.classList.remove('tree-dragging');
        requestAnimationFrame(() => requestAnimationFrame(() => listEl.classList.remove('tree-noanim')));
      };
      if (g && !reduce) {
        // settle into the gap
        g.style.transition = 'transform .2s cubic-bezier(.2,.9,.3,1.1), box-shadow .2s';
        g.style.transform = `translate3d(0, ${dy}px, 0) scale(1) rotate(0deg)`;
        g.classList.add('settling');
        setTimeout(done, 200);
      } else done();
    };
    const up = () => finish(true);
    const cancel = () => finish(false);
    const key = (ev: KeyboardEvent) => { if (ev.key === 'Escape') finish(false); };
    const cleanup = () => {
      ended = true;
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', up);
      window.removeEventListener('pointercancel', cancel);
      window.removeEventListener('keydown', key);
      if (timer) clearTimeout(timer);
    };
    window.addEventListener('pointermove', move, { passive: false });
    window.addEventListener('pointerup', up);
    window.addEventListener('pointercancel', cancel);
    window.addEventListener('keydown', key);
    if (touch) timer = setTimeout(() => { if (!ended) { begin(); navigator.vibrate?.(8); } }, 260);
  };

  const block = (id: string): { className: string; style?: CSSProperties } => {
    const sh = lift?.shift[id];
    return { className: `tree-block${lift?.id === id ? ' lifted' : ''}${lift && sh && lift.id !== id ? ' sliding' : ''}`, style: sh ? { transform: `translate3d(0, ${sh}px, 0)` } : undefined };
  };

  useEffect(() => {
    const close = () => { setMenu(null); setAddOpen(false); };
    window.addEventListener('click', close);
    window.addEventListener('keydown', (e) => e.key === 'Escape' && close());
    return () => window.removeEventListener('click', close);
  }, []);

  const row = (c: Component, depth: number, index: number, topLevel: boolean) => (
    <li key={c.id} role="treeitem" aria-selected={selectedId === c.id}>
      <div
        className={`tree-row${selectedId === c.id ? ' selected' : ''}${topLevel ? ' grab' : ''}`}
        style={{ paddingLeft: 8 + depth * 18 }}
        tabIndex={0}
        onPointerDown={topLevel ? (e) => press(e, c) : undefined}
        onClick={(e) => { e.stopPropagation(); if (!swallowClick.current) select(c.id); }}
        onKeyDown={(e) => {
          if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); select(c.id); }
          else if (topLevel && e.altKey && (e.key === 'ArrowUp' || e.key === 'ArrowDown')) { e.preventDefault(); move(c.id, e.key === 'ArrowUp' ? -1 : 1); }
        }}
        onContextMenu={(e) => { e.preventDefault(); select(c.id); setMenu({ x: e.clientX, y: e.clientY, id: c.id }); }}
      >
        <PartIcon type={iconOf(c.type, c.type === 'mass' ? c.kind : c.type === 'fins' ? c.glide : c.type === 'strapon' && c.atEjection ? 'pod' : undefined)} />
        <span className="tree-name">{c.name}</span>
        {aside(c) && <span className="tree-kind">{aside(c)}</span>}
        {flag(c.id)}
      </div>
    </li>
  );

  return (
    <div className="panel-body">
      <div className="panel-head">
        <h2 className="panel-title">Parts</h2>
        <div className="add-wrap" onClick={(e) => e.stopPropagation()}>
          <button className="btn small" aria-haspopup="menu" aria-expanded={addOpen} onClick={() => setAddOpen((v) => !v)}>+ Add part</button>
          {addOpen && (
            <ul className="menu add-menu" role="menu">
              {ADD_GROUPS.map((g) => (
                <li key={g.title} role="none">
                  <div className="menu-group">{g.title}</div>
                  <ul role="none" className="menu-sub">
                    {g.items.map((it) => (
                      <li key={it.label} role="menuitem"><button onClick={() => { if (it.action === 'stage') addStage(); else add(it.type, selectedId ?? undefined, it.preset); setAddOpen(false); }}>{it.label}</button></li>
                    ))}
                  </ul>
                </li>
              ))}
            </ul>
          )}
        </div>
      </div>
      <ul role="tree" className="tree" aria-label="Rocket parts" onClick={() => select(null)}>
        {rocket.stages.map((st) => (
          <li key={st.id} role="none">
            <div
              className={`tree-stage${rocket.stages.length > 1 ? ' pick' : ''}${selectedId === st.id ? ' selected' : ''}`}
              onClick={(e) => { if (rocket.stages.length > 1) { e.stopPropagation(); select(st.id); } }}
              onContextMenu={(e) => { if (rocket.stages.length > 1) { e.preventDefault(); select(st.id); setMenu({ x: e.clientX, y: e.clientY, id: st.id }); } }}
              title={rocket.stages.length > 1 ? 'Click to set how this stage lets go and when its motor lights' : undefined}
            >{st.name}{rocket.stages.length > 1 && <span className="tree-stage-note">{rocket.stages.indexOf(st) === 0 ? 'top: keeps flying' : st.neverSeparates ? 'stays on' : 'lets go'}</span>}{flag(st.id)}</div>
            <ul role="group">
              {st.components.map((p, i) => (
                <ParentRows key={p.id} render={row} block={block} p={p} i={i} />
              ))}
            </ul>
          </li>
        ))}
      </ul>
      <p className="muted small tree-hint" title="You can also press Alt with the arrow keys to reorder. A stage is a section that lets go: add one from “+ Add part”.">Drag body parts to reorder. Right-click for more.</p>

      {lift && createPortal(
        <div ref={ghost} className="tree-row selected tree-ghost" style={{ left: lift.left, top: lift.top, width: lift.width, height: lift.height }} aria-hidden="true">
          <PartIcon type={lift.type} /><span className="tree-name">{lift.name}</span>
        </div>,
        document.body,
      )}
      {menu && createPortal( // in the page itself, so it opens at the pointer whatever animations the panels have
        <ul className="menu context" style={{ left: Math.min(menu.x, window.innerWidth - 190), top: Math.min(menu.y, window.innerHeight - 180) }} role="menu" onClick={(e) => e.stopPropagation()}>
          <li role="menuitem"><button onClick={() => { duplicate(menu.id); setMenu(null); }}>Duplicate</button></li>
          <li role="menuitem"><button onClick={() => { move(menu.id, -1); setMenu(null); }}>Move up</button></li>
          <li role="menuitem"><button onClick={() => { move(menu.id, 1); setMenu(null); }}>Move down</button></li>
          <li role="menuitem"><button className="danger" onClick={() => { remove(menu.id); setMenu(null); }}>Delete</button></li>
        </ul>,
        document.body,
      )}
    </div>
  );
}

function ParentRows({ p, i, render, block, depth = 0 }: { p: import('../engine/model').Parent; i: number; render: (c: Component, depth: number, index: number, top: boolean) => JSX.Element; block: (id: string) => { className: string; style?: CSSProperties }; depth?: number }) {
  const b = block(p.id);
  return (
    <li role="none" className={b.className} style={b.style} data-block={p.id}>
      <ul role="group">
        {render(p, depth, i, true)}
        {p.children.length > 0 && (
          <li role="none"><ul role="group">
            {p.children.map((c, j) => (
              <Fragment key={c.id}>
                {render(c, depth + 1, j, false)}
                {c.type === 'strapon' && <li role="none"><ul role="group">{c.components.map((sp, k) => <ParentRows key={sp.id} render={render} block={block} p={sp} i={k} depth={depth + 2} />)}</ul></li>}
              </Fragment>
            ))}
          </ul></li>
        )}
      </ul>
    </li>
  );
}
