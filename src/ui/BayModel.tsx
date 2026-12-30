import { useFrame } from '@react-three/fiber';
import { useMemo, useRef, type MutableRefObject } from 'react';
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { bayParts } from '../engine/electronics';
import type { BodyTube, MassObject } from '../engine/model';

/** What the electronics are doing now, for the lights in the bay and the tabs on the fins. A scene fills it in on every frame. */
export interface BayLive { /** index into STAGE_WORDS */ stage: number; /** how far the tabs are turned along the rocket's two fixed directions, degrees */ a: number; b: number; /** seconds, for the blinking */ t: number }

/** The clear part of a tube round its electronics bay, as distances along the tube, or null when the tube is drawn whole. */
export function clearPart(tube: BodyTube): { bay: MassObject; from: number; to: number } | null {
  const bay = tube.children.find((c): c is MassObject => c.type === 'mass' && c.kind === 'ebay');
  if (!bay || !bayParts(bay).clear) return null;
  const at = bay.anchor === 'top' ? bay.offset : tube.length - bay.length - bay.offset;
  const from = Math.min(Math.max(at, 0), tube.length), to = Math.min(Math.max(at + bay.length, 0), tube.length);
  return to - from > 0.012 ? { bay, from, to } : null;
}

type Box = [w: number, h: number, d: number, x: number, y: number, z: number, color: string];
const paint = (g: THREE.BufferGeometry, color: string) => {
  const c = new THREE.Color(color), n = g.getAttribute('position').count, out = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) { out[i * 3] = c.r; out[i * 3 + 1] = c.g; out[i * 3 + 2] = c.b; }
  g.setAttribute('color', new THREE.BufferAttribute(out, 3));
  return g.index ? g.toNonIndexed() : g;
};

/** Everything in the bay as one mesh: the plywood sled between its end discs, the rods, the battery and the boards. The bay's middle is at the origin and its front end is up. */
function contents(bay: MassObject, L: number, r: number): { geo: THREE.BufferGeometry; lights: Array<[number, number, number]>; r: number } {
  const p = bayParts(bay), disc = Math.min(L * 0.06, r * 0.16, 0.004), H = L - 2 * disc, W = r * 1.66, T = Math.min(r * 0.09, 0.0024), top = H / 2;
  const boxes: Box[] = [[W, H, T, 0, 0, 0, '#c9a36c']], parts: THREE.BufferGeometry[] = [], lights: Array<[number, number, number]> = [];
  const wood = '#c49a63', steel = '#aeb4bf';
  for (const s of [1, -1]) { const g = new THREE.CylinderGeometry(r * 0.985, r * 0.985, disc, 44); g.translate(0, s * (L - disc) / 2, 0); parts.push(paint(g, wood)); }
  for (const s of [1, -1]) { const g = new THREE.CylinderGeometry(r * 0.045, r * 0.045, H, 8); g.translate(s * r * 0.72, 0, T / 2 + r * 0.045); parts.push(paint(g, steel)); }
  // the battery, on the back: two cells in a sleeve, larger for more milliamp-hours, but never larger than there is room for
  if (p.battery > 0) {
    const size = Math.cbrt(Math.min(p.battery, 6000) / 500), w = Math.min(0.03 * size, W * 0.8), h = Math.min(0.048 * size, H * 0.8), d = Math.min(0.012 * size, r * 0.5);
    boxes.push([w, h, d, 0, 0, -T / 2 - d / 2, '#24324f'], [w * 1.01, h * 0.34, d * 1.01, 0, h * 0.16, -T / 2 - d / 2, '#e8e6df'], [w * 1.03, h * 0.05, d * 1.05, 0, -h * 0.3, -T / 2 - d / 2, '#14171d']);
  }
  // the boards, on the front, from the top down
  let y = top - H * 0.05;
  const z = T / 2 + r * 0.06, thin = Math.min(r * 0.05, 0.0016);
  const board = (share: number, color: string, chips: Array<[w: number, h: number, x: number, y: number, tall: number, color: string]>) => {
    const h = H * share, w = W * 0.62, cy = y - h / 2;
    boxes.push([w, h, thin, 0, cy, z, color]);
    for (const [cw, ch, cx, cyy, tall, col] of chips) boxes.push([w * cw, h * ch, r * tall, w * cx, cy + h * cyy, z + thin / 2 + (r * tall) / 2, col]);
    for (const [sx, sy] of [[1, 1], [1, -1], [-1, 1], [-1, -1]] as const) boxes.push([w * 0.07, w * 0.07, thin * 1.5, sx * w * 0.43, cy + sy * (h / 2 - w * 0.07), z, steel]);
    lights.push([w * 0.34, cy + h * 0.3, z + thin / 2 + r * 0.03]);
    y -= h + H * 0.045;
  };
  if (p.radio) board(0.3, '#1f3d73', [[0.46, 0.62, -0.16, 0.02, 0.13, '#d8c49a'], [0.2, 0.3, 0.27, -0.12, 0.08, '#c3c8d0']]);
  if (p.computer !== 'none') board(p.computer === 'computer' ? 0.32 : 0.22, '#1d5a41', [[0.3, 0.3, -0.12, 0.08, 0.06, '#16181d'], [0.16, 0.16, 0.2, -0.05, 0.05, '#c3c8d0'], [0.6, 0.12, 0, -0.38, 0.14, '#2f6fb5']]);
  if (p.receiver) board(0.17, '#23262d', [[0.7, 0.5, 0, 0, 0.12, '#30343d']]);
  if (p.radio || p.receiver) { const g = new THREE.CylinderGeometry(r * 0.018, r * 0.018, H * 0.86, 6); g.translate(-r * 0.6, H * 0.04, z + r * 0.05); parts.push(paint(g, '#15181e')); } // the aerial
  for (const [w, h, d, x, by, bz, color] of boxes) { const g = new THREE.BoxGeometry(w, h, d); g.translate(x, by, bz); parts.push(paint(g, color)); }
  const geo = mergeGeometries(parts.map((g) => { g.deleteAttribute('uv'); return g; }))!;
  return { geo, lights, r };
}

const LIGHT = ['#3a3f49', '#3ddc84', '#ffb020', '#4da3ff', '#f4f6fa'] as const; // by state: off, waiting, climbing, past the top, parachute out

/** An electronics bay behind a clear piece of tube. */
export function BayModel({ tube, at, live }: { tube: BodyTube; /** where the tube starts along the rocket */ at: number; live?: MutableRefObject<BayLive> }) {
  const part = clearPart(tube), R = tube.outerDiameter / 2, inside = Math.max(R - tube.thickness, R * 0.6);
  const L = part ? part.to - part.from : 0, bay = part?.bay;
  const g = useMemo(() => (bay ? contents(bay, L, Math.min(bay.diameter / 2, inside)) : null), [bay, L, inside]);
  const light = useRef<THREE.MeshBasicMaterial>(null);
  const lit = useMemo(() => LIGHT.map((c) => new THREE.Color(c)), []);
  useFrame(() => {
    if (!light.current || !live) return;
    const { stage, t } = live.current, blink = stage === 1 && t % 1 > 0.18; // a short blink once a second while it waits, as many real ones do
    light.current.color.copy(lit[blink ? 0 : stage] ?? lit[0]!);
  });
  if (!part || !g) return null;
  const y = -(at + (part.from + part.to) / 2);
  return (
    <group position={[0, y, 0]} rotation={[0, 0.35, 0]}>
      <mesh geometry={g.geo} castShadow receiveShadow><meshStandardMaterial vertexColors roughness={0.6} metalness={0.05} /></mesh>
      {g.lights.map((p, i) => <mesh key={i} position={p}><sphereGeometry args={[Math.max(g.r * 0.05, 0.0008), 10, 8]} />{i === 0 ? <meshBasicMaterial ref={light} color={live ? LIGHT[0] : LIGHT[1]} toneMapped={false} /> : <meshBasicMaterial color="#4a505c" />}</mesh>)}
      <mesh renderOrder={2}><cylinderGeometry args={[R, R, L, 48, 1, true]} /><meshPhysicalMaterial color="#e9f0f8" transparent opacity={0.16} roughness={0.06} clearcoat={1} clearcoatRoughness={0.05} side={THREE.DoubleSide} depthWrite={false} /></mesh>
      {[1, -1].map((s) => <mesh key={s} position={[0, (s * L) / 2, 0]}><cylinderGeometry args={[R * 1.004, R * 1.004, Math.max(R * 0.05, 0.0006), 48, 1, true]} /><meshStandardMaterial color="#2a2f39" roughness={0.6} side={THREE.DoubleSide} /></mesh>)}
      {bayParts(part.bay).armSwitch && (
        // the arming switch: a slotted disc in the tube, just behind the clear part
        <group position={[0, -L / 2 - R * 0.42, 0]} rotation={[0, 0.5, 0]}>
          <mesh position={[0, 0, R]} rotation={[Math.PI / 2, 0, 0]}><cylinderGeometry args={[R * 0.17, R * 0.17, R * 0.05, 20]} /><meshStandardMaterial color="#aeb4bf" metalness={0.85} roughness={0.35} /></mesh>
          <mesh position={[0, 0, R * 1.026]}><boxGeometry args={[R * 0.045, R * 0.24, R * 0.02]} /><meshStandardMaterial color="#15181e" /></mesh>
        </group>
      )}
    </group>
  );
}

// ---------- the tabs on the fins ----------
export interface TabPiece { geo: THREE.BufferGeometry; angle: number; key: string; color: string; /** a point of the hinge, and its direction, for a fin that stands on +X */ pivot: [number, number, number]; axis: [number, number, number] }

/**
 * A fin's outline with a tab cut out of its back edge. Works on outlines that have one front and one back edge at each height, which is nearly all of
 * them; for any other the fin is left whole and the answer is null. Outline points are (along the root from the front, out from the body).
 */
export function cutTab(outline: Array<[number, number]>, share: number): { fin: Array<[number, number]>; tab: Array<[number, number]>; hinge: [[number, number], [number, number]] } | null {
  const span = Math.max(...outline.map((q) => q[1])), n = outline.length;
  if (!(span > 0)) return null;
  const edges = (y: number): [number, number] | null => {
    const xs: number[] = [];
    for (let i = 0; i < n; i++) { const [x1, y1] = outline[i]!, [x2, y2] = outline[(i + 1) % n]!; if ((y1 <= y && y2 > y) || (y2 <= y && y1 > y)) xs.push(x1 + ((y - y1) / (y2 - y1)) * (x2 - x1)); }
    return xs.length === 2 ? [Math.min(...xs), Math.max(...xs)] : null;
  };
  const from = 0.12 * span, to = 0.86 * span, steps = 14, gap = span * 0.012;
  const rows: Array<[y: number, front: number, back: number]> = [];
  for (let i = 0; i <= steps; i++) { const y = from + ((to - from) * i) / steps, e = edges(y); if (!e) return null; rows.push([y, e[0], e[1]]); }
  const s = Math.min(Math.max(share, 0.05), 0.6), first = rows[0]!, last = rows[rows.length - 1]!;
  const h1 = first[2] - s * (first[2] - first[1]), h2 = last[2] - s * (last[2] - last[1]);
  const hingeAt = (y: number) => h1 + ((h2 - h1) * (y - from)) / (to - from);
  if (rows.some(([y, f, b]) => hingeAt(y) <= f || hingeAt(y) >= b - gap)) return null; // a strongly curved edge
  // the fin: its outline up to the notch, round the notch, and on. The outline runs from the root's front to its back and up the back edge, or the other way round.
  const back = (y: number) => edges(y)![1], fin: Array<[number, number]> = [];
  const isBack = (q: [number, number]) => q[1] > from && q[1] < to && Math.abs(q[0] - back(q[1])) < 1e-9;
  const up = [[back(from), from], [h1, from], [h2, to], [back(to), to]] as Array<[number, number]>;
  let done = false;
  for (let i = 0; i < n; i++) {
    const p = outline[i]!, q = outline[(i + 1) % n]!;
    if (!isBack(p)) fin.push(p);
    if (done) continue;
    // the back edge is crossed at the notch's two ends; whichever end comes first in this direction starts it
    const crosses = (y: number) => (p[1] - y) * (q[1] - y) <= 0 && p[1] !== q[1] && Math.abs(p[0] + ((y - p[1]) / (q[1] - p[1])) * (q[0] - p[0]) - back(y)) < 1e-9;
    if (q[1] > p[1] && crosses(from)) { fin.push(...up); done = true; }
    else if (q[1] < p[1] && crosses(to)) { fin.push(...[...up].reverse()); done = true; }
  }
  if (!done) return null;
  const tab: Array<[number, number]> = [[h1 + gap, from + gap], ...rows.filter(([y]) => y > from + gap && y < to - gap).map(([y, , b]) => [b, y] as [number, number]), [h2 + gap, to - gap]];
  tab.splice(1, 0, [back(from + gap), from + gap]); tab.splice(tab.length - 1, 0, [back(to - gap), to - gap]);
  return { fin, tab, hinge: [[h1, from], [h2, to]] };
}

/** How far each tab of a set is turned for the two directions the sticks give, radians, as a turn about its hinge. A tab moves its back edge to the side the nose is to turn to. */
export const tabTurn = (finAngle: number, a: number, b: number): number => -((a * Math.sin(finAngle) + b * Math.cos(finAngle)) * Math.PI) / 180;

export function FinTabs({ tabs, live, children }: { tabs: TabPiece[]; live?: MutableRefObject<BayLive>; children: (t: TabPiece) => React.ReactNode }) {
  const turn = useRef<Array<THREE.Group | null>>([]);
  const axes = useMemo(() => tabs.map((t) => new THREE.Vector3(...t.axis).normalize()), [tabs]);
  useFrame(() => { if (live) tabs.forEach((t, i) => { turn.current[i]?.quaternion.setFromAxisAngle(axes[i]!, tabTurn(t.angle, live.current.a, live.current.b)); }); });
  return <>{tabs.map((t, i) => <group key={t.key} rotation={[0, t.angle, 0]}><group position={t.pivot}><group ref={(g) => { turn.current[i] = g; }}>{children(t)}</group></group></group>)}</>;
}
