import { isCanSat } from '../engine/cansat';
import { armRadius, isLander, kitFeet, kitProp } from '../engine/lander';
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { analyze } from '../engine/analysis';
import { finOutline, finSpan, parentRadius, profile, setFinSpan, extendFinRoot } from '../engine/geometry';
import type { Child, FinSet, Parent, StrapOn } from '../engine/model';
import { useDesign } from '../store/design';
import { beginDrag, endDrag } from '../store/drag';

const K = 1000; // draw in millimetres

const walkFins = (r: import('../engine/model').Rocket): FinSet[] => r.stages.flatMap((st) => st.components.flatMap((p) => p.children)).filter((c): c is FinSet => c.type === 'fins');

type Drag =
  | { kind: 'length'; id: string; startX: number; start: number }
  | { kind: 'diameter'; id: string; field: string; startY: number; start: number; sign: 1 | -1 }
  | { kind: 'fin'; id: string; startX: number; startY: number; sweep: number; span: number }
  | { kind: 'finpoint'; id: string; index: number; startX: number; startY: number; points: Array<[number, number]> }
  | { kind: 'ellipse'; id: string; startY: number; span: number }
  /** The grip on the tip edge: changes only how far the fin sticks out. `sign` is -1 on the lower copy of the fin. */
  | { kind: 'span'; id: string; startY: number; span: number; sign: 1 | -1 }
  /** The grip where the fin meets the body, toward the nose: lengthens the fin along the body. */
  | { kind: 'root'; id: string; startX: number; snap: FinSet };

/**
 * The visible area follows the size of the rocket, but never while a handle is being dragged (the picture would rescale under the pointer
 * and the drag would feed back on itself). When the drag ends, or the design changes some other way, the view glides to its new size.
 */
function useSmoothView(target: number[], hold: boolean): number[] {
  const key = target.join(' ');
  const [view, setView] = useState<number[]>(target);
  const shown = useRef<number[]>(target);
  const frame = useRef(0);
  useEffect(() => {
    cancelAnimationFrame(frame.current);
    if (hold) return;
    const from = shown.current, to = target;
    const still = from.every((v, i) => Math.abs(v - to[i]!) < 1e-6);
    const reduce = typeof window !== 'undefined' && window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    if (still) return;
    if (reduce || document.hidden) { shown.current = to; setView(to); return; }
    const t0 = performance.now(), dur = 280;
    const step = (now: number) => {
      const k = Math.min((now - t0) / dur, 1), e = 1 - Math.pow(1 - k, 3);
      const v = from.map((f, i) => f + (to[i]! - f) * e);
      shown.current = v; setView(v);
      if (k < 1) frame.current = requestAnimationFrame(step);
    };
    frame.current = requestAnimationFrame(step);
    return () => cancelAnimationFrame(frame.current);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key, hold]);
  return view;
}

/** What the ? beside each marker says. */
const MARK_HELP: Record<'cg' | 'cp', string[]> = {
  cg: ['CG, the center of gravity: the rocket’s balance point.', 'For a stable flight it sits ahead of the CP, toward the nose.'],
  cp: ['CP, the center of pressure: where the air pushes on the rocket.', 'For a stable flight it sits behind the CG, toward the fins.'],
};

/** The explanation box shown while the pointer is over a marker’s ?, kept inside the visible area. */
function MarkerTip({ x, y, below, fs, lines, view }: { x: number; y: number; below: boolean; fs: number; lines: string[]; view: number[] }) {
  const ref = useRef<SVGTextElement>(null);
  const [w, setW] = useState(0);
  useLayoutEffect(() => { setW(ref.current?.getBBox().width ?? 0); }, [fs, lines]);
  const size = fs * 0.82;
  const lh = size * 1.35;
  const p = size * 0.7;
  const boxW = w + p * 2;
  const boxH = lh * (lines.length - 1) + size + p * 2;
  const [vx, vy, vw, vh] = view as [number, number, number, number];
  const cx = Math.min(Math.max(x, vx + boxW / 2 + fs * 0.3), vx + vw - boxW / 2 - fs * 0.3);
  let top = below ? y + fs * 0.6 : y - fs * 0.6 - boxH;
  top = Math.min(Math.max(top, vy + fs * 0.2), vy + vh - boxH - fs * 0.2);
  return (
    <g className="marker-tip" role="tooltip" pointerEvents="none" style={{ visibility: w ? 'visible' : 'hidden' }}>
      <rect x={cx - boxW / 2} y={top} width={boxW} height={boxH} rx={size * 0.35} />
      <text ref={ref} x={cx} fontSize={size} textAnchor="middle">
        {lines.map((l, i) => <tspan key={i} x={cx} y={top + p + size * 0.8 + i * lh}>{l}</tspan>)}
      </text>
    </g>
  );
}

export function Viewport2D() {
  const rocket = useDesign((s) => s.rocket);
  const selectedId = useDesign((s) => s.selectedId);
  const select = useDesign((s) => s.select);
  const edit = useDesign((s) => s.edit);
  const a = useMemo(() => analyze(rocket), [rocket]);
  const svgRef = useRef<SVGSVGElement>(null);
  const [dragging, setDragging] = useState(false);
  /** Which marker's explanation is showing, from hovering or focusing its ?. */
  const [tip, setTip] = useState<'cg' | 'cp' | null>(null);

  /** How far a strap-on set reaches out from the middle of the body, with its widest part and its fins. */
  const strapReach = (c: StrapOn) => c.radialOffset + Math.max(0, ...c.components.map((p) => (p.type === 'tube' ? p.outerDiameter / 2 : p.type === 'nose' ? p.baseDiameter / 2 : Math.max(p.foreDiameter, p.aftDiameter) / 2) + Math.max(0, ...p.children.map((ch) => (ch.type === 'fins' ? finSpan(ch) : 0)))));
  const finSpanMax = Math.max(0, ...rocket.stages.flatMap((s) => s.components.flatMap((p) => p.children.map((c) => (c.type === 'fins' ? finSpan(c) + a.refDiameter / 2 : isLander(c) ? Math.max(kitFeet(c), armRadius(c, a.refDiameter / 2) + kitProp(c) / 2) : c.type === 'tubefins' ? c.outerDiameter + a.refDiameter / 2 : c.type === 'strapon' ? strapReach(c) : 0)))));
  const halfH = Math.max(a.refDiameter / 2, finSpanMax) * K;
  const Lmm = Math.max(a.length, ...a.parts.map((p) => p.x + p.length)) * K; // boosters can hang below the tail
  const pad = Math.max(Lmm * 0.06, 12);
  const extra = rocket.stages.length > 1 ? pad * 0.3 : 0; // room for the stage names above the markers
  const fit = [-pad, -halfH - pad * 1.4 - extra, Lmm + pad * 2, halfH * 2 + pad * 2.8 + extra];
  const autoView = useSmoothView(fit, dragging);
  /** A view the person set with the scroll wheel or by panning. While it is set the picture stays where they put it. */
  const [userView, setUserView] = useState<number[] | null>(null);
  const view = userView ?? autoView;
  const viewRef = useRef(view); viewRef.current = view;
  const fitRef = useRef(fit); fitRef.current = fit;
  const vb = view.map((v) => +v.toFixed(3)).join(' ');
  const fs = Math.max(view[2]! / 61, 3.2); // handle size follows what is on screen, so it holds still while dragging

  /** Convert a pointer event to SVG user units (mm). */
  const toSvg = (e: { clientX: number; clientY: number }) => {
    const svg = svgRef.current!;
    const pt = svg.createSVGPoint();
    pt.x = e.clientX; pt.y = e.clientY;
    const m = svg.getScreenCTM()!.inverse();
    const p = pt.matrixTransform(m);
    return { x: p.x, y: p.y };
  };

  const startDrag = (e: React.PointerEvent, d: Drag) => {
    e.stopPropagation();
    e.preventDefault();
    document.body.classList.add('dragging'); // no text selection while dragging
    setDragging(true);
    beginDrag();
    // The picture holds still during a drag, so a handle can only be taken as far as the edge of what is on screen. Let go, and the view
    // glides out to fit; drag again to go further.
    const box = [...viewRef.current];
    const move = (ev: PointerEvent) => {
      const raw = toSvg(ev);
      const p = { x: Math.min(Math.max(raw.x, box[0]!), box[0]! + box[2]!), y: Math.min(Math.max(raw.y, box[1]!), box[1]! + box[3]!) };
      if (d.kind === 'length') edit(d.id, { length: Math.max(0.005, d.start + (p.x - d.startX) / K) });
      else if (d.kind === 'diameter') edit(d.id, { [d.field]: Math.max(0.003, d.start + (2 * d.sign * (d.startY - p.y)) / K) });
      else if (d.kind === 'finpoint') {
        const pts = d.points.map((q) => [...q] as [number, number]);
        const q = pts[d.index]!;
        q[0] = d.points[d.index]![0] + (p.x - d.startX) / K;
        q[1] = Math.max(0.001, d.points[d.index]![1] + (d.startY - p.y) / K);
        edit(d.id, { points: pts });
      } else if (d.kind === 'ellipse') edit(d.id, { span: Math.max(0.002, d.span + (d.startY - p.y) / K) });
      else if (d.kind === 'root') {
        const f = structuredClone(d.snap);
        extendFinRoot(f, (d.startX - p.x) / K);
        useDesign.getState().update((r) => { const t = walkFins(r).find((x) => x.id === d.id); if (t) Object.assign(t, { rootChord: f.rootChord, sweep: f.sweep, points: f.points, offset: f.offset }); }, `fin-root-${d.id}`);
      } else if (d.kind === 'span') {
        const target = Math.max(0.002, d.span + (d.sign * (d.startY - p.y)) / K);
        useDesign.getState().update((r) => { const f = walkFins(r).find((x) => x.id === d.id); if (f) setFinSpan(f, target); }, `fin-span-${d.id}`);
      }
      else edit(d.id, { sweep: d.sweep + (p.x - d.startX) / K, span: Math.max(0.002, d.span + (d.startY - p.y) / K) });
    };
    const up = () => { document.body.classList.remove('dragging'); setDragging(false); endDrag(); window.removeEventListener('pointermove', move); window.removeEventListener('pointerup', up); window.removeEventListener('pointercancel', up); };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
    window.addEventListener('pointercancel', up);
  };

  // Scroll wheel zoom around the pointer. The listener is added by hand because React's wheel handler cannot stop the page from scrolling.
  useEffect(() => {
    const svg = svgRef.current;
    if (!svg) return;
    const onWheel = (e: WheelEvent) => {
      e.preventDefault();
      const cur = viewRef.current, fitW = fitRef.current[2]!;
      const p = toSvg(e);
      const want = Math.exp(Math.max(-60, Math.min(60, e.deltaY)) * 0.0016);
      const w = Math.min(Math.max(cur[2]! * want, 12), fitW * 6), f = w / cur[2]!;
      const next = [p.x - (p.x - cur[0]!) * f, p.y - (p.y - cur[1]!) * f, w, cur[3]! * f];
      viewRef.current = next; // several wheel events can arrive before the next paint
      setUserView(next);
    };
    svg.addEventListener('wheel', onWheel, { passive: false });
    return () => svg.removeEventListener('wheel', onWheel);
  });
  const zoomBy = (f: number) => {
    const cur = viewRef.current, w = Math.min(Math.max(cur[2]! * f, 12), fitRef.current[2]! * 6), k = w / cur[2]!;
    const cx = cur[0]! + cur[2]! / 2, cy = cur[1]! + cur[3]! / 2;
    setUserView([cx - (cur[2]! * k) / 2, cy - (cur[3]! * k) / 2, w, cur[3]! * k]);
  };
  /** Drag the empty background to move the picture around (only useful once it is zoomed). */
  const panned = useRef(false);
  const startPan = (e: React.PointerEvent<SVGSVGElement>) => {
    if (e.target !== e.currentTarget || e.button !== 0) return;
    const start = { x: e.clientX, y: e.clientY, view: [...viewRef.current] };
    const scale = svgRef.current!.getScreenCTM()!.a || 1;
    panned.current = false;
    const move = (ev: PointerEvent) => {
      const dx = ev.clientX - start.x, dy = ev.clientY - start.y;
      if (!panned.current && Math.hypot(dx, dy) < 4) return;
      panned.current = true;
      setUserView([start.view[0]! - dx / scale, start.view[1]! - dy / scale, start.view[2]!, start.view[3]!]);
    };
    const up = () => { window.removeEventListener('pointermove', move); window.removeEventListener('pointerup', up); };
    window.addEventListener('pointermove', move); window.addEventListener('pointerup', up);
  };

  const sel = (id: string) => (ev: React.MouseEvent) => { ev.stopPropagation(); select(id); };
  const cls = (id: string, base: string) => `${base}${selectedId === id ? ' sel' : ''}`;

  const renderParent = (p: Parent) => {
    const x0 = (a.layout[p.id]?.x ?? 0) * K;
    const pts = profile(p);
    const top = pts.map(([x, r]) => `${x0 + x * K},${-r * K}`);
    const bot = [...pts].reverse().map(([x, r]) => `${x0 + x * K},${r * K}`);
    const isSel = selectedId === p.id;
    const endX = x0 + p.length * K;
    const rEnd = parentRadius(p, p.length) * K;
    const diaField = p.type === 'tube' ? 'outerDiameter' : p.type === 'nose' ? 'baseDiameter' : 'aftDiameter';
    const diaStart = p.type === 'tube' ? p.outerDiameter : p.type === 'nose' ? p.baseDiameter : p.aftDiameter;
    const hx = p.type === 'tube' ? x0 + (p.length * K) / 2 : endX;
    return (
      <g key={p.id}>
        <polygon className={cls(p.id, 'body')} style={p.color ? { fill: p.color } : undefined} points={[...top, ...bot].join(' ')} onClick={sel(p.id)} />
        {isSel && (
          <>
            <circle className="handle" cx={endX} cy={0} r={fs * 0.6} onPointerDown={(e) => startDrag(e, { kind: 'length', id: p.id, startX: toSvg(e).x, start: p.length })}>
              <title>Drag to change length</title>
            </circle>
            <circle className="handle" cx={hx} cy={-rEnd} r={fs * 0.6} onPointerDown={(e) => startDrag(e, { kind: 'diameter', id: p.id, field: diaField, startY: toSvg(e).y, start: diaStart, sign: 1 })}>
              <title>Drag to change diameter</title>
            </circle>
          </>
        )}
      </g>
    );
  };

  const renderChild = (parent: Parent, c: Child) => {
    const part = a.parts.find((q) => q.id === c.id);
    if (!part) return null;
    const x = part.x * K;
    const len = part.length * K;
    const pr = (xx: number) => parentRadius(parent, Math.min(Math.max(xx - (a.layout[parent.id]?.x ?? 0), 0), parent.length));
    if (c.type === 'fins') {
      const R = pr(part.x + c.rootChord / 2) * K;
      const poly = finOutline(c).map(([px, py]) => [x + px * K, R + py * K] as const);
      const up = poly.map(([px, py]) => `${px},${-py}`).join(' ');
      const dn = poly.map(([px, py]) => `${px},${py}`).join(' ');
      const selected = selectedId === c.id;
      const shape = c.shape ?? 'trapezoid';
      const sides: Array<1 | -1> = c.count <= 1 ? [1] : [1, -1]; // one fin is drawn once; two or more show on both sides of the body
      return (
        <g key={c.id}>
          {sides.length > 1 && <polygon className={cls(c.id, 'fin')} style={c.color ? { fill: c.color } : undefined} points={dn} onClick={sel(c.id)} />}
          <polygon className={cls(c.id, 'fin')} style={c.color ? { fill: c.color } : undefined} points={up} onClick={sel(c.id)} />
          {selected && shape === 'trapezoid' && (
            <circle className="handle" cx={poly[3]![0]} cy={-poly[3]![1]} r={fs * 0.6}
              onPointerDown={(e) => { const p = toSvg(e); startDrag(e, { kind: 'fin', id: c.id, startX: p.x, startY: p.y, sweep: c.sweep, span: c.span }); }}>
              <title>Drag to change fin sweep and span</title>
            </circle>
          )}
          {selected && shape === 'elliptical' && (
            <circle className="handle" cx={x + (c.rootChord / 2) * K} cy={-(R + c.span * K)} r={fs * 0.6}
              onPointerDown={(e) => startDrag(e, { kind: 'ellipse', id: c.id, startY: toSvg(e).y, span: c.span })}>
              <title>Drag to change the span</title>
            </circle>
          )}
          {selected && shape !== 'elliptical' && (() => {
            // a wide grip in the middle of the outer edge: drag it straight out or in to change the fin length, nothing else moves
            const outline = finOutline(c).map(([px, py]) => [x + px * K, R + py * K] as const);
            const top = Math.max(...outline.map((q) => q[1]));
            const edge = outline.filter((q) => q[1] > top - 0.01);
            const gx = edge.reduce((t, q) => t + q[0], 0) / edge.length;
            const w = fs * 2.6, h = fs * 1.05;
            return sides.map((sg) => (
              <g key={sg} className="grip" transform={`translate(${gx} ${-sg * top})`} onPointerDown={(e) => { const pt = toSvg(e); startDrag(e, { kind: 'span', id: c.id, startY: pt.y, span: finSpan(c), sign: sg as 1 | -1 }); }}>
                <title>Drag up or down to change the fin length</title>
                <rect x={-w / 2} y={-h / 2} width={w} height={h} rx={h / 2} />
                <path d={`M0 ${-h * 0.28} L${h * 0.32} ${h * 0.02} L${-h * 0.32} ${h * 0.02} Z M0 ${h * 0.28} L${h * 0.32} ${-h * 0.02} L${-h * 0.32} ${-h * 0.02} Z`} />
              </g>
            ));
          })()}
          {selected && sides.map((sg) => {
            const w = fs * 1.05, h = fs * 2.6;
            return (
              <g key={`root${sg}`} className="grip grip-root" transform={`translate(${x} ${-sg * R})`} onPointerDown={(e) => { const pt = toSvg(e); startDrag(e, { kind: 'root', id: c.id, startX: pt.x, snap: structuredClone(c) }); }}>
                <title>Drag left or right to make the fin longer or shorter where it meets the body</title>
                <rect x={-w / 2} y={-h / 2} width={w} height={h} rx={w / 2} />
                <path d={`M${-h * 0.28} 0 L${-h * 0.02} ${w * 0.32} L${-h * 0.02} ${-w * 0.32} Z M${h * 0.28} 0 L${h * 0.02} ${w * 0.32} L${h * 0.02} ${-w * 0.32} Z`} />
              </g>
            );
          })}
          {selected && shape === 'freeform' && (c.points ?? []).map(([px, py], i) => (
            <circle key={i} className="handle" cx={x + px * K} cy={-(R + py * K)} r={fs * 0.6}
              onPointerDown={(e) => { const p = toSvg(e); startDrag(e, { kind: 'finpoint', id: c.id, index: i, startX: p.x, startY: p.y, points: c.points ?? [] }); }}>
              <title>Drag to move this corner of the fin</title>
            </circle>
          ))}
        </g>
      );
    }
    if (c.type === 'railbutton') {
      const R = pr(part.x + c.outerDiameter / 2) * K;
      const out = [];
      for (let k = 0; k < Math.max(1, Math.round(c.count)); k++) {
        const bx = x + k * c.separation * K, w = c.outerDiameter * K;
        out.push(
          <g key={k} className={cls(c.id, 'lug')} onClick={sel(c.id)}>
            <rect x={bx + (w - c.innerDiameter * K) / 2} y={-R - c.baseHeight * K} width={c.innerDiameter * K} height={c.baseHeight * K} />
            <rect x={bx} y={-R - (c.baseHeight + c.flangeHeight) * K} width={w} height={c.flangeHeight * K} />
          </g>,
        );
      }
      return <g key={c.id}>{out}</g>;
    }
    if (c.type === 'tubefins') {
      const R = pr(part.x + c.length / 2) * K;
      const w = c.outerDiameter * K;
      return (
        <g key={c.id} className={cls(c.id, 'lug')} onClick={sel(c.id)}>
          <rect x={x} y={-R - w} width={len} height={w} /><rect x={x} y={R} width={len} height={w} />
        </g>
      );
    }
    if (c.type === 'lug') {
      const R = pr(part.x + c.length / 2) * K;
      return <rect key={c.id} className={cls(c.id, 'lug')} x={x} y={-R - c.outerDiameter * K} width={len} height={c.outerDiameter * K} onClick={sel(c.id)} />;
    }
    if (c.type === 'mass' && c.kind === 'lander') {
      // the arms and propellers stand out from the body, and the legs reach down to the level of its tail
      const mid = part.x + c.length / 2, R = pr(mid), arm = armRadius(c, R) * K, half = (kitProp(c) / 2) * K, foot = Math.max(kitFeet(c), R) * K, X = x + len / 2, up = X - Math.max(half * 0.22, 5), end = a.length * K;
      return (
        <g key={c.id} className={cls(c.id, 'lander')} onClick={sel(c.id)}>
          {[-1, 1].map((s) => <path key={s} d={`M${X} ${s * R * K}V${s * arm}H${up}M${up} ${s * (arm - half)}V${s * (arm + half)}M${X} ${s * R * K}L${end} ${s * foot}`} />)}
          <rect x={x} y={-R * K} width={len} height={2 * R * K} />
        </g>
      );
    }
    const h = c.type === 'mass' ? c.diameter * K : c.type === 'motor' ? c.motorDiameter * K : c.type === 'ring' ? c.outerDiameter * K : c.type === 'innertube' ? c.outerDiameter * K : pr(part.x) * K * 1.3;
    if (c.type === 'mass' && c.kind === 'ebay') {
      // the sled with the battery on one side and the boards on the other, between two end discs
      const w = Math.min(len * 0.03, 3), y = h / 2, q = (f: number) => x + len * f;
      return (
        <g key={c.id} className={cls(c.id, 'internal mass cansat')} onClick={sel(c.id)}>
          <rect x={x} y={-y} width={len} height={h} />
          <path d={`M${x + w} ${-y}V${y}M${x + len - w} ${-y}V${y}M${x + w} 0H${x + len - w}M${q(0.12)} 0v${y * 0.55}H${q(0.6)}V0M${q(0.14)} 0v${-y * 0.3}H${q(0.46)}V0M${q(0.56)} 0v${-y * 0.3}H${q(0.84)}V0`} />
        </g>
      );
    }
    return <rect key={c.id} className={cls(c.id, `internal ${c.type}${isCanSat(c) ? ' cansat' : ''}`)} x={x} y={-h / 2} width={len} height={h} onClick={sel(c.id)} />;
  };

  /** Strap-on boosters and pods: drawn beside the body, one above and (with two or more) one below, each with its own parts. */
  const renderStrapOn = (c: StrapOn) => {
    const lay = a.layout[c.id];
    if (!lay) return null;
    const sides = Math.round(c.count) >= 2 ? [-1, 1] : [-1];
    return (
      <g key={c.id} className={`strapon${selectedId === c.id ? ' sel' : ''}`}>
        {sides.map((sd) => (
          <g key={sd} transform={`translate(0 ${sd * c.radialOffset * K})`} onClick={sel(c.id)}>
            {c.components.map((sp) => (
              <g key={sp.id}>
                {renderParent(sp)}
                {sp.children.map((ch) => renderChild(sp, ch))}
              </g>
            ))}
          </g>
        ))}
        <text className="strapon-label" x={lay.x * K} y={-strapReach(c) * K - fs * 0.8} fontSize={fs * 0.9}>{c.name} ×{Math.round(c.count)}{c.mode === 'pod' ? '' : ' (let go)'}</text>
      </g>
    );
  };

  const markR = Math.max(a.refDiameter * K * 0.25, fs * 0.95);
  /** The small ? sits inside the ball, under the letters. */
  const helpAt = (kind: 'cg' | 'cp') => ({ x: (kind === 'cg' ? a.cg : a.cp) * K, y: markR * 0.42, q: markR * 0.21 });
  const marker = (xm: number, kind: 'cg' | 'cp') => {
    const x = xm * K;
    const r = markR;
    const h = helpAt(kind);
    const name = kind === 'cg' ? 'CG, the balance point' : 'CP, where the air pushes';
    return (
      <g key={kind} className={`marker ${kind}`}>
        <circle className="ball" cx={x} cy={0} r={r} />
        {kind === 'cg' && <path d={`M${x},${-r} A${r},${r} 0 0 1 ${x + r},0 L${x},0 Z M${x},${r} A${r},${r} 0 0 1 ${x - r},0 L${x},0 Z`} />}
        {/* the CG symbol's quarters stay as a ring; its middle is plain so the letters read */}
        {kind === 'cg' && <circle className="ball-core" cx={x} cy={0} r={r * 0.66} />}
        <text className="mark-label" x={x} y={-r * 0.14} fontSize={r * 0.5} textAnchor="middle" dominantBaseline="central" aria-hidden="true">{kind.toUpperCase()}</text>
        <g className="mark-help" role="button" tabIndex={0} aria-label={`What is ${name}?`} aria-expanded={tip === kind}
          onPointerEnter={() => setTip(kind)} onPointerLeave={() => setTip((t) => (t === kind ? null : t))}
          onFocus={() => setTip(kind)} onBlur={() => setTip((t) => (t === kind ? null : t))}
          onPointerDown={(e) => e.stopPropagation()} onClick={(e) => { e.stopPropagation(); setTip((t) => (t === kind ? null : kind)); }}
          onKeyDown={(e) => { if (e.key === 'Escape') setTip(null); }}>
          <circle cx={h.x} cy={h.y} r={h.q} />
          <text x={h.x} y={h.y} fontSize={h.q * 1.5} textAnchor="middle" dominantBaseline="central">?</text>
        </g>
      </g>
    );
  };

  if (a.parts.length === 0 || a.length <= 0) {
    return (
      <div className="empty-view">
        <div className="empty-card">
          <strong>This rocket has no parts yet.</strong>
          <p className="muted">Start with a nose cone and a body tube, then add fins, a parachute and a motor.</p>
          <div className="mc-actions"><button className="btn primary" onClick={() => { useDesign.getState().add('nose'); useDesign.getState().add('tube'); }}>Add a nose cone and body tube</button></div>
        </div>
      </div>
    );
  }

  return (
    <>
    <svg ref={svgRef} className={`viewport2d${userView ? ' zoomed' : ''}`} viewBox={vb} preserveAspectRatio="xMidYMid meet" role="img"
      aria-label="Side view of the rocket with center of gravity and center of pressure marked" onPointerDown={startPan}
      onClick={() => { if (panned.current) { panned.current = false; return; } select(null); }} onDoubleClick={(e) => { if (e.target === e.currentTarget) setUserView(null); }}>
      <line className="axis" x1={-pad} x2={Lmm + pad} y1={0} y2={0} />
      {rocket.stages.flatMap((s) => s.components).map((p) => (
        <g key={p.id}>
          {renderParent(p)}
          {p.children.map((c) => renderChild(p, c))}
        </g>
      ))}
      {rocket.stages.flatMap((s) => s.components.flatMap((p) => p.children)).filter((c): c is StrapOn => c.type === 'strapon').map(renderStrapOn)}
      {rocket.stages.slice(1).map((st) => {
        const first = st.components[0];
        const sx = first ? (a.layout[first.id]?.x ?? 0) * K : 0;
        return (
          <g key={`cut-${st.id}`} className="stage-line">
            <line x1={sx} x2={sx} y1={-halfH - pad * 1.25} y2={halfH + pad * 0.3} />
            <text x={sx + fs * 0.6} y={-halfH - pad * 1.35} fontSize={fs * 0.9}>{st.name}</text>
          </g>
        );
      })}
      {marker(a.cg, 'cg')}
      {marker(a.cp, 'cp')}
      {tip && <MarkerTip x={(tip === 'cg' ? a.cg : a.cp) * K} y={tip === 'cg' ? markR : -markR} below={tip === 'cg'} fs={fs} lines={MARK_HELP[tip]} view={view} />}
    </svg>
    <div className="vp-zoom" role="group" aria-label="Zoom">
      <button className="btn small" onClick={() => zoomBy(1 / 1.35)} aria-label="Zoom in" title="Zoom in (or scroll up over the picture)">+</button>
      <button className="btn small" onClick={() => zoomBy(1.35)} aria-label="Zoom out" title="Zoom out (or scroll down over the picture)">−</button>
      {userView && <button className="btn small" onClick={() => setUserView(null)} title="Fit the whole rocket (or double-click the background)">Fit</button>}
    </div>
    </>
  );
}
