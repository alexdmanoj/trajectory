import { createPortal } from 'react-dom';
import { Fragment, useEffect, useState } from 'react';
import { typeLabel, type Component, type ComponentType } from '../engine/model';
import { useDesign } from '../store/design';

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
  { title: 'Hardware', items: [{ label: 'Launch lug', type: 'lug' }, { label: 'Rail button', type: 'railbutton' }] },
  { title: 'Inside the body', items: [{ label: 'Motor mount', type: 'motor' }, { label: 'Inner tube', type: 'innertube' }, { label: 'Centering ring', type: 'ring' }, { label: 'Bulkhead', type: 'ring', preset: { kind: 'bulkhead', name: 'Bulkhead', innerDiameter: 0, anchor: 'top', offset: 0.02 } }, { label: 'Engine block', type: 'ring', preset: { kind: 'engineblock', name: 'Engine block', length: 0.005, anchor: 'bottom', offset: 0.07 } }, { label: 'Mass object', type: 'mass' }] },
  { title: 'Recovery', items: [{ label: 'Parachute', type: 'parachute' }] },
  { title: 'Stages, boosters and pods', items: [
    { label: 'Stage (a new one below)', type: 'tube', action: 'stage' },
    { label: 'Boosters (strap-on)', type: 'strapon', preset: { mode: 'booster' } },
    { label: 'Pods (strap-on)', type: 'strapon', preset: { mode: 'pod', name: 'Pods' } },
  ] },
];

interface Menu { x: number; y: number; id: string }

export function ComponentTree() {
  const rocket = useDesign((s) => s.rocket);
  const selectedId = useDesign((s) => s.selectedId);
  const { select, add, addStage, remove, duplicate, move, reorder } = useDesign.getState();
  const [menu, setMenu] = useState<Menu | null>(null);
  const [addOpen, setAddOpen] = useState(false);
  const [dragId, setDragId] = useState<string | null>(null);
  const [overId, setOverId] = useState<string | null>(null);

  useEffect(() => {
    const close = () => { setMenu(null); setAddOpen(false); };
    window.addEventListener('click', close);
    window.addEventListener('keydown', (e) => e.key === 'Escape' && close());
    return () => window.removeEventListener('click', close);
  }, []);

  const row = (c: Component, depth: number, index: number, topLevel: boolean) => (
    <li key={c.id} role="treeitem" aria-selected={selectedId === c.id}>
      <div
        className={`tree-row${selectedId === c.id ? ' selected' : ''}${overId === c.id ? ' drop' : ''}`}
        style={{ paddingLeft: 12 + depth * 16 }}
        tabIndex={0}
        draggable={topLevel}
        onDragStart={() => setDragId(c.id)}
        onDragOver={(e) => { if (topLevel && dragId) { e.preventDefault(); setOverId(c.id); } }}
        onDragLeave={() => setOverId(null)}
        onDrop={() => { if (dragId && topLevel) reorder(dragId, index); setDragId(null); setOverId(null); }}
        onDragEnd={() => { setDragId(null); setOverId(null); }}
        onClick={(e) => { e.stopPropagation(); select(c.id); }}
        onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); select(c.id); } }}
        onContextMenu={(e) => { e.preventDefault(); select(c.id); setMenu({ x: e.clientX, y: e.clientY, id: c.id }); }}
      >
        <span className="tree-type">{typeLabel(c)}</span>
        <span className="tree-name">{c.name}</span>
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
            >{st.name}{rocket.stages.length > 1 && <span className="tree-stage-note">{rocket.stages.indexOf(st) === 0 ? 'top: keeps flying' : st.neverSeparates ? 'stays on' : 'lets go'}</span>}</div>
            <ul role="group">
              {st.components.map((p, i) => (
                <ParentRows key={p.id} render={row} p={p} i={i} />
              ))}
            </ul>
          </li>
        ))}
      </ul>
      <p className="muted small">Drag body parts to reorder. Right-click for more. A stage is a section that lets go: add one from “+ Add part”.</p>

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

function ParentRows({ p, i, render, depth = 0 }: { p: import('../engine/model').Parent; i: number; render: (c: Component, depth: number, index: number, top: boolean) => JSX.Element; depth?: number }) {
  return (
    <>
      {render(p, depth, i, true)}
      {p.children.length > 0 && (
        <li role="none"><ul role="group">
          {p.children.map((c, j) => (
            <Fragment key={c.id}>
              {render(c, depth + 1, j, false)}
              {c.type === 'strapon' && <li role="none"><ul role="group">{c.components.map((sp, k) => <ParentRows key={sp.id} render={render} p={sp} i={k} depth={depth + 2} />)}</ul></li>}
            </Fragment>
          ))}
        </ul></li>
      )}
    </>
  );
}
