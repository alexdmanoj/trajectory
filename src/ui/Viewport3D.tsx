import { OrbitControls } from '@react-three/drei';
import { Canvas, useFrame, useThree } from '@react-three/fiber';
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type MutableRefObject, type ReactNode, type RefObject } from 'react';
import * as THREE from 'three';
import type { OrbitControls as Controls } from 'three-stdlib';
import { analyze, type Analysis } from '../engine/analysis';
import { finSpan } from '../engine/geometry';
import { isGlider } from '../engine/glider';
import { findById, type Rocket } from '../engine/model';
import { useDesign } from '../store/design';
import { beginDrag, endDrag } from '../store/drag';
import { useSettings } from '../store/settings';
import { EmptyRocket } from './EmptyRocket';
import { applyGrab, bestFin, endGrab, gripsOf, reached, type Grip, type V3 } from './grips';
import { Reflections } from './lifelike';
import { RocketModel } from './RocketModel';
import { Outline } from './Outline3D';

const DEG = Math.PI / 180, FOV = 35, TALL = 2 * Math.tan((FOV * DEG) / 2), START = new THREE.Vector3(0.7, 0, 1).normalize();
/** The first look at a glider is at its back, where the wing and the pod show. */
const BACK = new THREE.Vector3(0.62, 0.34, -0.88).normalize();
const TAIL: V3 = [0, -1, 0];
const still = () => document.hidden || !!window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
/** Parts nobody can see from outside: picking one in the list turns the body to glass. */
const HIDDEN = new Set(['parachute', 'ring', 'innertube', 'motor', 'mass']);

/** What the picture has to share with the buttons and grips drawn over it. */
interface Stage {
  /** Height of the nose tip in the scene now. It holds still during a drag, so the rocket does not slide away under the pointer. */
  top: number;
  camera: THREE.PerspectiveCamera | null; controls: Controls | null;
  /** The distance from which the whole rocket fits. */
  fit: number;
  /** The person turned to a view of their own by zooming or panning: it is left alone until they ask for the whole rocket again. */
  own: boolean;
  /** A part to glide in on, and how far away to stop. */
  goal: { to: V3; away: number } | null;
  /** Where each grip is now and which way is out for it, by its key. */
  at: Map<string, { p: V3; out: V3 }>;
}

/** Keeps the whole rocket in the middle and in view, gliding there after a change, but never while a grip is held. */
function Framing({ a, rocket, held, stage, onOwn, children }: { a: Analysis; rocket: Rocket; held: boolean; stage: MutableRefObject<Stage>; onOwn: (own: boolean) => void; children: ReactNode }) {
  const group = useRef<THREE.Group>(null), { size, camera } = useThree(), s = stage.current, mid = a.length / 2, first = useRef(true);
  // turning the rocket keeps it framed; zooming or moving it sideways is the person's own view from then on
  const began = useRef({ busy: false, d: 0, t: new THREE.Vector3() });
  const place = useCallback(() => { if (group.current) group.current.position.y = stage.current.top - mid; }, [mid, stage]);
  useLayoutEffect(() => {
    const g = group.current;
    if (!g) return;
    s.camera = camera as THREE.PerspectiveCamera;
    if (first.current || (!held && still())) s.top = mid;
    place(); g.updateWorldMatrix(true, true);
    if (held) return;
    const box = new THREE.Box3().setFromObject(g), y = s.top, tall = 2 * Math.max(box.max.y - y + mid, y - mid - box.min.y), wide = 2 * Math.max(box.max.x, -box.min.x, box.max.z, -box.min.z);
    s.fit = Math.max(a.length * 1.95, (tall * 1.08) / TALL, (wide * 1.12) / (TALL * Math.max(size.width / Math.max(size.height, 1), 0.2)), 0.36);
    if (first.current) { first.current = false; camera.position.copy(isGlider(rocket) ? BACK : START).multiplyScalar(s.fit); }
  }, [rocket, a, held, mid, size.width, size.height, camera, place, s]);
  useFrame((_, dt) => {
    if (held) return;
    const k = still() ? 1 : 1 - Math.exp(-Math.min(dt, 0.1) * 12);
    if (s.top !== mid) { s.top = Math.abs(s.top - mid) < 1e-6 ? mid : s.top + (mid - s.top) * k; place(); }
    const c = s.controls;
    if (!c || began.current.busy) return;
    const goal = s.goal ?? (s.own ? null : { to: [0, 0, 0] as V3, away: s.fit });
    if (!goal) return;
    const away = camera.position.distanceTo(c.target), to = new THREE.Vector3(...goal.to), off = c.target.distanceTo(to);
    if (Math.abs(away - goal.away) <= goal.away * 1e-3 && off <= goal.away * 1e-4) { s.goal = null; return; }
    const from = camera.position.clone().sub(c.target).normalize();
    if (off < goal.away * 1e-4) c.target.copy(to); else c.target.lerp(to, k);
    camera.position.copy(c.target).addScaledVector(from, away + (goal.away - away) * k);
  });
  const controls = useCallback((c: Controls | null) => { stage.current.controls = c; }, [stage]);
  return (
    <>
      <group ref={group}>{children}</group>
      <OrbitControls ref={controls as never} enabled={!held} zoomToCursor target={[0, 0, 0]} minDistance={Math.max(a.refDiameter * 1.5, 0.03)} maxDistance={Math.max(a.length * 1.6, 0.3) * 6} zoomSpeed={1.4}
        onStart={() => { const c = s.controls; s.goal = null; if (c) began.current = { busy: true, d: camera.position.distanceTo(c.target), t: c.target.clone() }; }}
        onEnd={() => { const c = s.controls, { d, t } = began.current; began.current.busy = false; if (c && (Math.abs(camera.position.distanceTo(c.target) - d) > d * 0.01 || c.target.distanceTo(t) > d * 0.005) && !s.own) { s.own = true; onOwn(true); } }} />
    </>
  );
}

/** The middle lines a part is drawn on: the rocket's own, or one for each booster of a set. */
interface Axis { x: number; z: number; turn: number }
function axesOf(rocket: Rocket, id: string): { axes: Axis[]; fins: { n: number; first: number; /** how far the tips of a wing's two halves are raised */ up: number } } {
  const e = findById(rocket, id), set = e?.strapOn, n = set ? Math.max(1, Math.round(set.count)) : 1;
  const axes = Array.from({ length: n }, (_, k) => { const phi = set ? (set.angle ?? 0) * DEG + (k * Math.PI * 2) / n : 0, R = set?.radialOffset ?? 0; return { x: Math.cos(phi) * R, z: -Math.sin(phi) * R, turn: phi }; });
  return { axes, fins: e?.c.type === 'fins' ? { n: Math.max(1, Math.round(e.c.count)), first: (e.c.angle ?? 0) * DEG, up: e.c.glide && e.c.glide !== 'fin' ? (e.c.dihedral ?? 0) * DEG : 0 } : { n: 1, first: 0, up: 0 } };
}

/** Works out, for every picture, where the grips are, and moves the ones drawn over the picture there. */
function GripPlaces({ rocket, id, grips, stage, held, marks, room, part }: { rocket: Rocket; id: string; grips: Grip[]; /** its size, m: on a small one the grips are drawn smaller, so that they do not hide it */ part: number; stage: MutableRefObject<Stage>; held: string | null; marks: RefObject<SVGSVGElement>; /** size of a grip, px */ room: number }) {
  const where = useMemo(() => axesOf(rocket, id), [rocket, id]), was = useRef({ axis: -1, fin: -1 });
  const { camera, size } = useThree();
  useFrame(() => {
    const s = stage.current, eye = camera.position, w = was.current, v = new THREE.Vector3(), drawn: Array<{ g: Grip; el: SVGGElement; x: number; y: number; turn: string }> = [];
    // the booster nearest to the eye, and of its fins the one that is seen best. Both stay the same while a grip is held.
    if (!held || w.axis < 0) w.axis = where.axes.reduce((b, q, i) => (Math.hypot(eye.x - q.x, eye.z - q.z) < Math.hypot(eye.x - where.axes[b]!.x, eye.z - where.axes[b]!.z) - (i === w.axis ? 0 : 1e-6) ? i : b), 0);
    const ax = where.axes[Math.min(w.axis, where.axes.length - 1)]!, look: [number, number] = [eye.x - ax.x, eye.z - ax.z];
    if (!held || w.fin < 0) w.fin = bestFin(where.fins.n, where.fins.first + ax.turn, look, w.fin);
    const phi = where.fins.first + ax.turn + (2 * Math.PI * w.fin) / where.fins.n + (w.fin ? -1 : 1) * where.fins.up, L = Math.hypot(look[0], look[1]) || 1;
    const small = Math.min(Math.max((part * size.height) / (TALL * Math.hypot(eye.x - ax.x, eye.y - (s.top - (grips[0]?.x ?? 0)), eye.z - ax.z)) / (room * 5), 0.68), 1);
    for (const g of grips) {
      const el = marks.current?.querySelector<SVGGElement>(`[data-grip="${g.key}"]`);
      const held0 = held ? s.at.get(g.key)?.out : undefined;
      const out: V3 = held0 && g.on === 'edge' ? held0 : g.on === 'fin' ? [Math.cos(phi), 0, -Math.sin(phi)] : [look[1] / L, 0, -look[0] / L];
      const p: V3 = [ax.x + out[0] * g.r, s.top - g.x, ax.z + out[2] * g.r];
      s.at.set(g.key, { p, out });
      if (!el) continue;
      const at = v.set(...p).project(camera), x = ((at.x + 1) / 2) * size.width, y = ((1 - at.y) / 2) * size.height, shown = at.z < 1 && x > -40 && y > -40 && x < size.width + 40 && y < size.height + 40;
      // which way it goes, as seen on the screen: a wide grip lies across that
      const step = eye.distanceTo(v.set(...p)) * 0.01, d = g.goes === 'along' ? TAIL : out, q = v.set(p[0] + d[0] * step, p[1] + d[1] * step, p[2] + d[2] * step).project(camera);
      const dx = ((q.x + 1) / 2) * size.width - x, dy = ((1 - q.y) / 2) * size.height - y, flat = Math.hypot(dx, dy) < size.height * 0.01 * 0.12;
      drawn.push({ g, el, x, y, turn: g.bar && !flat ? ` rotate(${(Math.atan2(dy, dx) / DEG + 90).toFixed(1)})` : '' });
      // looked at end-on there is nothing to drag it along
      el.style.display = shown && (!flat || g.goes === 'both' || held === g.key) ? '' : 'none';
    }
    // on a small picture a corner's dot would lie under the wide grip beside it: it is drawn a little further along the edge
    const tip = drawn.find((q) => q.g.key === 'span');
    for (const q of drawn) {
      if (tip && q.g.key === 'fin') {
        const need = room * small * 2.1, dx = q.x - tip.x, dy = q.y - tip.y, far = Math.hypot(dx, dy);
        if (far < need) {
          const p = s.at.get('fin')!.p, one = (y: number) => { v.set(p[0], y, p[2]).project(camera); return [((v.x + 1) / 2) * size.width, ((1 - v.y) / 2) * size.height] as const; };
          const [x0, y0] = one(p[1]), [x1, y1] = one(p[1] + s.fit * 0.01), ux = far > 3 ? dx : x1 - x0, uy = far > 3 ? dy : y1 - y0, l = Math.hypot(ux, uy) || 1;
          q.x = tip.x + (ux / l) * need; q.y = tip.y + (uy / l) * need;
        }
      }
      q.el.setAttribute('transform', `translate(${q.x.toFixed(2)} ${q.y.toFixed(2)})${q.turn} scale(${small.toFixed(3)})`);
    }
  });
  return null;
}

export default function Viewport3D() {
  const dark = useSettings((s) => s.dark), accent = useSettings((s) => s.accent), look = useSettings((s) => s.editorStyle);
  const showMarkers = useSettings((s) => s.showMarkers3D);
  const quality = useSettings((s) => s.quality);
  const rocket = useDesign((s) => s.rocket), selected = useDesign((s) => s.selectedId), select = useDesign((s) => s.select);
  const a = useMemo(() => analyze(rocket), [rocket]);
  const box = useRef<HTMLDivElement>(null), marks = useRef<SVGSVGElement>(null);
  const [held, setHeld] = useState<string | null>(null), [own, setOwn] = useState(false), [glass, setGlass] = useState(false), [hover, setHover] = useState<string | null>(null), [area, setArea] = useState({ w: 900, h: 400 });
  const stage = useRef<Stage>({ top: a.length / 2, camera: null, controls: null, fit: 1, own: false, goal: null, at: new Map() });
  const part = useMemo(() => (selected ? findById(rocket, selected)?.c : undefined), [rocket, selected]);
  const inside = !!part && HIDDEN.has(part.type) && !(part.type === 'mass' && part.kind === 'lander'), through = glass || inside;
  const side = useMemo(() => (isGlider(rocket) ? -1 : 1), [rocket]);
  const grips = useMemo(() => gripsOf(rocket, selected, a), [rocket, selected, a]);
  const colour = useMemo(() => getComputedStyle(document.documentElement).getPropertyValue('--accent').trim() || '#1d4a86', [dark, accent, look]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    const el = box.current;
    if (!el) return;
    const see = new ResizeObserver(() => setArea({ w: el.clientWidth, h: el.clientHeight }));
    see.observe(el);
    return () => see.disconnect();
  }, []);
  useEffect(() => { document.body.style.removeProperty('cursor'); if (box.current) box.current.style.cursor = hover ? 'pointer' : ''; }, [hover]);

  const fit = () => { stage.current.own = false; stage.current.goal = null; setOwn(false); };
  const zoomBy = (f: number) => {
    const { camera, controls } = stage.current;
    if (!camera || !controls) return;
    const d = camera.position.distanceTo(controls.target), to = Math.min(Math.max(d * f, controls.minDistance), controls.maxDistance);
    camera.position.sub(controls.target).multiplyScalar(to / d).add(controls.target);
    controls.update(); stage.current.goal = null; stage.current.own = true; setOwn(true);
  };
  /** Glide in on one part, wherever the view is from. */
  const focus = (id: string) => {
    const p = a.parts.find((q) => q.id === id), s = stage.current;
    if (!p) return;
    const { axes } = axesOf(rocket, id), eye = s.camera?.position, ax = axes.reduce((b, q) => (eye && Math.hypot(eye.x - q.x, eye.z - q.z) < Math.hypot(eye.x - b.x, eye.z - b.z) ? q : b)), wide = part?.type === 'fins' && part.id === id ? 2 * (a.refDiameter / 2 + finSpan(part)) : a.refDiameter;
    s.goal = { to: [ax.x, s.top - (p.x + p.length / 2), ax.z], away: Math.max((Math.max(p.length, wide) * 1.5) / TALL, a.refDiameter * 2, 0.05) };
    s.own = true; setOwn(true);
  };

  /** The line of sight through the pointer, which is kept inside the picture as in the side view. */
  const sight = (e: { clientX: number; clientY: number }): { eye: V3; ray: V3 } => {
    const c = stage.current.camera!, q = box.current!.getBoundingClientRect(), x = Math.min(Math.max((e.clientX - q.left) / q.width, 0), 1), y = Math.min(Math.max((e.clientY - q.top) / q.height, 0), 1);
    const r = new THREE.Vector3(x * 2 - 1, 1 - y * 2, 0.5).unproject(c).sub(c.position).normalize();
    return { eye: c.position.toArray() as V3, ray: r.toArray() as V3 };
  };
  const grab = (e: React.PointerEvent, g: Grip) => {
    const at = stage.current.at.get(g.key);
    if (!at || e.button !== 0) return;
    e.stopPropagation(); e.preventDefault();
    const { p, out } = at, read = (ev: { clientX: number; clientY: number }) => { const s = sight(ev); return reached(s.eye, s.ray, p, TAIL, out, g.goes); };
    const from = read(e);
    if (!from) return;
    document.body.classList.add('dragging');
    setHeld(g.key); beginDrag();
    // several moves can arrive between two pictures: only the newest counts
    let next: PointerEvent | null = null, frame = 0;
    const go = () => { frame = 0; const now = next && read(next); next = null; if (now) applyGrab(g.grab, now.along - from.along, now.out - from.out); };
    const move = (ev: PointerEvent) => { next = ev; if (!frame) frame = requestAnimationFrame(go); };
    const up = () => { cancelAnimationFrame(frame); go(); endGrab(); document.body.classList.remove('dragging'); setHeld(null); endDrag(); window.removeEventListener('pointermove', move); window.removeEventListener('pointerup', up); window.removeEventListener('pointercancel', up); };
    window.addEventListener('pointermove', move); window.addEventListener('pointerup', up); window.addEventListener('pointercancel', up);
  };

  if (a.parts.length === 0 || a.length <= 0) return <EmptyRocket />;
  const fs = Math.min(Math.max(Math.min(area.w / 61, area.h / 30), 11), 20), w = fs * 2.6, h = fs * 1.05;
  return (
    <>
      <div className="sky" ref={box}>
        <Canvas shadows={quality !== 'low'} camera={{ position: [1, 0, 1.4], fov: FOV, near: 0.01, far: 50 }} dpr={quality === 'low' ? 1 : quality === 'high' ? [1.5, 3] : [1, 2]} gl={{ alpha: true, antialias: quality !== 'low' }}
          onPointerMissed={(e) => { if (e.type === 'dblclick') fit(); else if (e.type === 'click') select(null); }}>
          <Reflections strength={dark ? 0.6 : 0.8} />
          <ambientLight intensity={dark ? 0.25 : 0.35} />
          <directionalLight position={[2, 3, 4 * side]} intensity={2.6} castShadow shadow-mapSize={[1024, 1024]} shadow-normalBias={a.length * 0.007} shadow-bias={-0.0004}
            shadow-camera-left={-a.length * 0.7} shadow-camera-right={a.length * 0.7} shadow-camera-top={a.length * 0.7} shadow-camera-bottom={-a.length * 0.7} shadow-camera-near={0.1} shadow-camera-far={5.4 + a.length * 2} />
          <directionalLight position={[-3, -1, -2 * side]} intensity={0.5} color="#bcd8ff" />
          <Framing a={a} rocket={rocket} held={held !== null} stage={stage} onOwn={setOwn}>
            <Outline id={selected} colour={colour} through={through} redo={rocket}>
              <RocketModel rocket={rocket} showMarkers={showMarkers} through={through} onPick={select} onHover={setHover} onFocus={focus} />
            </Outline>
          </Framing>
          {selected && grips.length > 0 && <GripPlaces rocket={rocket} id={selected} grips={grips} stage={stage} held={held} marks={marks} room={fs} part={part?.type === 'fins' ? Math.min(part.rootChord, finSpan(part)) : 1} />}
        </Canvas>
        <svg ref={marks} className="viewport2d grips3d" aria-hidden="true">
          {grips.map((g) => (
            <g key={`${selected}-${g.key}`} data-grip={g.key} className={g.bar ? 'grip' : undefined} style={{ display: 'none' }} onPointerDown={(e) => grab(e, g)}>
              <title>{g.title}</title>
              {g.bar ? <><rect x={-w / 2} y={-h / 2} width={w} height={h} rx={h / 2} /><path d={`M0 ${-h * 0.28} L${h * 0.32} ${h * 0.02} L${-h * 0.32} ${h * 0.02} Z M0 ${h * 0.28} L${h * 0.32} ${-h * 0.02} L${-h * 0.32} ${-h * 0.02} Z`} /></> : <circle className="handle" r={fs * 0.6} />}
            </g>
          ))}
        </svg>
      </div>
      <div className="vp-zoom" role="group" aria-label="View">
        <button className="btn small" aria-pressed={through} disabled={inside} onClick={() => setGlass(!glass)} title={inside ? 'On while a part inside the body is selected' : 'Show the parts inside the body, so you can click them'}>See inside</button>
        <button className="btn small" onClick={() => zoomBy(1 / 1.35)} aria-label="Zoom in" title="Zoom in (or scroll up over the picture, or double-click a part)">+</button>
        <button className="btn small" onClick={() => zoomBy(1.35)} aria-label="Zoom out" title="Zoom out (or scroll down over the picture)">−</button>
        {own && <button className="btn small" onClick={fit} title="Fit the whole rocket (or double-click the background)">Fit</button>}
      </div>
    </>
  );
}
