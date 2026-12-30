import { useFrame, type ThreeEvent } from '@react-three/fiber';
import { useEffect, useMemo, useRef } from 'react';
import * as THREE from 'three';
import { analyze } from '../engine/analysis';
import { finOutline, parentRadius, profile, whistleFor } from '../engine/geometry';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { bayOf, bayParts, steeredFins } from '../engine/electronics';
import { armRadius, kitFeet, kitProp, kitProps, landerOf } from '../engine/lander';
import { motorMounts, type Child, type FinSet, type Parent, type Rocket } from '../engine/model';
import { getMotor } from '../engine/motors';
import { caseKind, clusterSpots, motorEnd } from '../engine/plume';
import { BayModel, clearPart, cutTab, FinTabs, type BayLive, type TabPiece } from './BayModel';
import { glidePieces } from './gliderShape';
import { Paint } from './lifelike';

const DEG = Math.PI / 180;
export const DEFAULT_BODY_COLOR = '#f6f5f2';
export const DEFAULT_FIN_COLOR = '#d9552b';

/** Angle (radians) round the body where a lug or rail button sits: the one given, or halfway between two fins. */
function hardwareAngle(angle: number | undefined, parent: Parent): number {
  if (angle !== undefined) return angle * DEG;
  const fins = parent.children.find((c): c is FinSet => c.type === 'fins');
  return fins ? (fins.angle ?? 0) * DEG + Math.PI / fins.count : 0;
}

export interface HardwarePiece {
  key: string;
  /** The part of the design it belongs to. */
  id: string;
  kind: 'lug' | 'rail' | 'tube';
  angle: number; // radians round the body
  y: number; // axial position (rocket axis is Y, nose tip at 0, going down), metres
  /** Distance of the part's axis from the body axis. */
  radius: number;
  // lug / tube
  length?: number; outer?: number; inner?: number;
  // rail button
  baseHeight?: number; flangeHeight?: number; surface?: number;
}

interface Pieces {
  bodies: Array<{ id: string; geo: THREE.BufferGeometry; color: string }>;
  fins: Array<{ geo: THREE.BufferGeometry; angle: number; key: string; id: string; color: string }>;
  /** The tabs that servos turn, cut out of the fins' back edges. */
  tabs: TabPiece[];
  hardware: HardwarePiece[];
}

/** The smooth curve of glue along both sides of a fin's root, for a fin that stands on +X. */
function fillet(R: number, thick: number, x: number, root: number, span: number): THREE.BufferGeometry {
  const f = Math.min(Math.max(thick * 1.3, R * 0.07), R * 0.3, span * 0.25), n = 5;
  const pos: number[] = [], nor: number[] = [], uv: number[] = [];
  for (const side of [1, -1]) {
    const at = (i: number) => {
      const t = (i / n) * (Math.PI / 2), z = thick / 2 + f * (1 - Math.sin(t)), flat = R + f * (1 - Math.cos(t));
      return { p: [flat - (R - Math.sqrt(Math.max(R * R - z * z, 0))) * Math.cos(t), side * z], n: [Math.cos(t), side * Math.sin(t)] };
    };
    for (let i = 0; i < n; i++) {
      const a = at(i), b = at(i + 1), y0 = -x, y1 = -(x + root);
      const v = (q: typeof a, y: number) => { pos.push(q.p[0]!, y, q.p[1]!); nor.push(q.n[0]!, 0, q.n[1]!); uv.push(0, 0); };
      if (side > 0) { v(a, y0); v(a, y1); v(b, y1); v(a, y0); v(b, y1); v(b, y0); } else { v(a, y0); v(b, y1); v(a, y1); v(a, y0); v(b, y0); v(b, y1); }
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  return g;
}

/** The lathe bodies, fin meshes and small hardware for a list of body parts, using the positions worked out for the whole rocket. */
function piecesFor(parents: Parent[], a: ReturnType<typeof analyze>, steered?: { id: string; share: number }): Pieces {
  // one surface per body part, so each can have its own colour
  const bodies: Pieces['bodies'] = [];
  for (const p of parents) {
    const x0 = a.layout[p.id]?.x ?? 0;
    const spec = p.type === 'nose' && p.whistle && !p.filled ? whistleFor(p, Math.max(p.thickness, 0.0012)) : null;
    if (spec && p.type === 'nose') {
      // a whistling nose: open at the tip, with a window in the side (on the +X side) over a sharp lower edge
      const rAt = (x: number) => parentRadius(p, x);
      const band = (xa: number, xb: number) => {
        const n = Math.max(2, Math.ceil(((xb - xa) / p.length) * 60));
        return Array.from({ length: n + 1 }, (_, i) => { const x = xa + ((xb - xa) * i) / n; return new THREE.Vector2(Math.max(rAt(x), 1e-5), -(x0 + x)); }).reverse();
      };
      const g = spec.halfAngle;
      const parts = [
        new THREE.LatheGeometry(band(spec.xTip, spec.xWinTop), 48),
        new THREE.LatheGeometry(band(spec.xWinTop, spec.xWinBot), 48, Math.PI / 2 + g, 2 * Math.PI - 2 * g),
        new THREE.LatheGeometry(band(spec.xWinBot, p.length), 48),
      ];
      bodies.push({ id: p.id, geo: mergeGeometries(parts) ?? parts[0]!, color: p.color ?? DEFAULT_BODY_COLOR });
      continue;
    }
    const clear = p.type === 'tube' ? clearPart(p) : null;
    if (clear && p.type === 'tube') {
      // a gap in the tube where the electronics show through a clear piece (drawn by BayModel)
      const R = p.outerDiameter / 2, bands = ([[0, clear.from], [clear.to, p.length]] as const).filter(([f, t]) => t - f > 1e-5);
      const geos = bands.map(([f, t]) => new THREE.LatheGeometry([new THREE.Vector2(R, -(x0 + t)), new THREE.Vector2(R, -(x0 + f))], 48));
      if (geos.length) { bodies.push({ id: p.id, geo: mergeGeometries(geos) ?? geos[0]!, color: p.color ?? DEFAULT_BODY_COLOR }); continue; }
    }
    const pts = profile(p, 40).map(([x, r]) => new THREE.Vector2(Math.max(r, 1e-5), -(x0 + x))).reverse(); // from the tail up, so the surface faces outwards
    bodies.push({ id: p.id, geo: new THREE.LatheGeometry(pts, 48), color: p.color ?? DEFAULT_BODY_COLOR });
  }

  const fins: Pieces['fins'] = [], tabs: TabPiece[] = [];
  for (const p of parents) for (const c of p.children) {
    if (c.type !== 'fins') continue;
    const part = a.parts.find((q) => q.id === c.id);
    if (!part) continue;
    const R = parentRadius(p, Math.min(Math.max(part.x + c.rootChord / 2 - (a.layout[p.id]?.x ?? 0), 0), p.length));
    if (c.glide) { for (const g of glidePieces(c, R, part.x)) fins.push({ ...g, id: c.id, color: c.color ?? DEFAULT_FIN_COLOR }); continue; }
    const cut = steered?.id === c.id && !c.cant ? cutTab(finOutline(c), steered.share) : null;
    const shapeOf = (outline: Array<[number, number]>) => {
      const s = new THREE.Shape();
      outline.forEach(([px, py], i) => {
        const X = py === 0 ? R * 0.9 : R + py;
        const Y = -(part.x + px);
        if (i === 0) s.moveTo(X, Y); else s.lineTo(X, Y);
      });
      return s;
    };
    const shape = shapeOf(cut?.fin ?? finOutline(c));
    // edges a little rounded, inside the fin's own outline, and a fillet where it is glued to the body
    const round = Math.min(c.thickness * 0.35, 0.0015);
    let geo: THREE.BufferGeometry = new THREE.ExtrudeGeometry(shape, { depth: c.thickness - 2 * round, bevelEnabled: true, bevelThickness: round, bevelSize: round, bevelOffset: -round, bevelSegments: 2 });
    geo.translate(0, 0, round - c.thickness / 2);
    if (p.type === 'tube') geo = mergeGeometries([geo, fillet(R, c.thickness, part.x, c.rootChord, c.span)]) ?? geo;
    if (c.cant) { // twist about the middle of the root edge, along the fin's own span
      const mid = part.x + c.rootChord / 2;
      geo.translate(0, mid, 0); geo.rotateX(c.cant * DEG); geo.translate(0, -mid, 0);
    }
    if (cut) {
      const [[h1, y1], [h2, y2]] = cut.hinge, pivot: [number, number, number] = [R + y1, -(part.x + h1), 0], thin = c.thickness * 0.8, r = Math.min(round, thin * 0.35);
      const tab = new THREE.ExtrudeGeometry(shapeOf(cut.tab), { depth: thin - 2 * r, bevelEnabled: true, bevelThickness: r, bevelSize: r, bevelOffset: -r, bevelSegments: 2 });
      tab.translate(-pivot[0], -pivot[1], r - thin / 2);
      const color = `#${new THREE.Color(c.color ?? DEFAULT_FIN_COLOR).multiplyScalar(0.72).getHexString()}`;
      for (let k = 0; k < c.count; k++) tabs.push({ geo: tab, angle: (c.angle ?? 0) * DEG + (k * Math.PI * 2) / c.count, key: `${c.id}-tab-${k}`, color, pivot, axis: [y2 - y1, h1 - h2, 0] });
    }
    for (let k = 0; k < c.count; k++) fins.push({ geo, angle: (c.angle ?? 0) * DEG + (k * Math.PI * 2) / c.count, key: `${c.id}-${k}`, id: c.id, color: c.color ?? DEFAULT_FIN_COLOR });
  }

  const hardware: HardwarePiece[] = [];
  for (const p of parents) for (const c of p.children as Child[]) {
    const part = a.parts.find((q) => q.id === c.id);
    if (!part) continue;
    const x0 = a.layout[p.id]?.x ?? 0;
    const rAt = (x: number) => parentRadius(p, Math.min(Math.max(x - x0, 0), p.length));
    if (c.type === 'lug') {
      hardware.push({ key: c.id, id: c.id, kind: 'lug', angle: hardwareAngle(c.angle, p), y: -(part.x + c.length / 2), radius: rAt(part.x + c.length / 2) + c.outerDiameter / 2, length: c.length, outer: c.outerDiameter, inner: Math.max(c.outerDiameter - 2 * c.thickness, 0) });
    } else if (c.type === 'railbutton') {
      for (let k = 0; k < Math.max(1, Math.round(c.count)); k++) {
        const cx = part.x + c.outerDiameter / 2 + k * c.separation;
        hardware.push({ key: `${c.id}-${k}`, id: c.id, kind: 'rail', angle: hardwareAngle(c.angle, p), y: -cx, radius: 0, outer: c.outerDiameter, inner: c.innerDiameter, baseHeight: c.baseHeight, flangeHeight: c.flangeHeight, surface: rAt(cx) });
      }
    } else if (c.type === 'tubefins') {
      const R = rAt(part.x + c.length / 2);
      for (let k = 0; k < c.count; k++) {
        hardware.push({ key: `${c.id}-${k}`, id: c.id, kind: 'tube', angle: (c.angle ?? 0) * DEG + (k * Math.PI * 2) / c.count, y: -(part.x + c.length / 2), radius: R + c.outerDiameter / 2, length: c.length, outer: c.outerDiameter, inner: Math.max(c.outerDiameter - 2 * c.thickness, 0) });
      }
    }
  }
  return { bodies, fins, tabs, hardware };
}

const discard = (p: Pieces) => { for (const x of [...p.bodies, ...p.fins, ...p.tabs]) x.geo.dispose(); };

/** One copy of a strap-on set: where its axis is and how it is turned, round the body. */
export interface SetCopy { key: string; x: number; z: number; turn: number }

/**
 * Build the lathe body, the fin meshes and the small hardware (launch lug, rail buttons, tube fins) for a rocket. The rocket's axis is Y, nose up,
 * nose tip at y = 0 going down. Strap-on boosters and pods come back as `sets`: their own pieces, and where each copy stands.
 */
export function useRocketGeometry(rocket: Rocket) {
  const a = useMemo(() => analyze(rocket), [rocket]);
  const main = useMemo(() => { const f = steeredFins(rocket), b = bayOf(rocket)?.bay; return piecesFor(rocket.stages.flatMap((s) => s.components), a, f && b ? { id: f.id, share: bayParts(b).tab } : undefined); }, [rocket, a]);
  const sets = useMemo(() => {
    const out: Array<{ id: string; parents: Parent[]; pieces: Pieces; copies: SetCopy[] }> = [];
    for (const s of rocket.stages) for (const p of s.components) for (const c of p.children) {
      if (c.type !== 'strapon') continue;
      const n = Math.max(1, Math.round(c.count));
      const copies: SetCopy[] = Array.from({ length: n }, (_, k) => {
        const phi = (c.angle ?? 0) * DEG + (k * Math.PI * 2) / n;
        return { key: `${c.id}-${k}`, x: Math.cos(phi) * c.radialOffset, z: -Math.sin(phi) * c.radialOffset, turn: phi };
      });
      out.push({ id: c.id, parents: c.components, pieces: piecesFor(c.components, a), copies });
    }
    return out;
  }, [rocket, a]);
  // a drag makes new shapes many times a second: the old ones give their memory on the graphics card back
  useEffect(() => () => discard(main), [main]);
  useEffect(() => () => sets.forEach((s) => discard(s.pieces)), [sets]);
  return { a, bodies: main.bodies, fins: main.fins, tabs: main.tabs, hardware: main.hardware, sets };
}

/** A hollow tube along the rocket's axis direction (open at both ends, drawn from both sides). */
function Tube({ outer, inner, length }: { outer: number; inner: number; length: number }) {
  return (
    <group>
      <mesh castShadow><cylinderGeometry args={[outer / 2, outer / 2, length, 20, 1, true]} /><meshStandardMaterial color="#8b94a8" roughness={0.5} side={THREE.DoubleSide} /></mesh>
      {inner > 0 && <mesh><cylinderGeometry args={[inner / 2, inner / 2, length * 1.001, 20, 1, true]} /><meshStandardMaterial color="#2c3340" roughness={0.8} side={THREE.BackSide} /></mesh>}
    </group>
  );
}

export function Hardware({ h }: { h: HardwarePiece }) {
  // Place by angle round the Y axis: at angle 0 the part sits on +X, matching the fins.
  const pos: [number, number, number] = [Math.cos(h.angle) * h.radius, h.y, -Math.sin(h.angle) * h.radius];
  if (h.kind === 'lug' || h.kind === 'tube') return <group position={pos}><Tube outer={h.outer!} inner={h.inner!} length={h.length!} /></group>;
  // rail button: a stem (the base) and a wider flange, standing out from the surface along the radial direction
  const bh = h.baseHeight!, fh = h.flangeHeight!, s = h.surface!;
  return (
    <group position={[0, h.y, 0]} rotation={[0, h.angle, 0]}>
      <mesh position={[s + bh / 2, 0, 0]} rotation={[0, 0, Math.PI / 2]} castShadow><cylinderGeometry args={[h.inner! / 2, h.inner! / 2, bh, 16]} /><meshStandardMaterial color="#6b7385" roughness={0.45} /></mesh>
      <mesh position={[s + bh + fh / 2, 0, 0]} rotation={[0, 0, Math.PI / 2]} castShadow><cylinderGeometry args={[h.outer! / 2, h.outer! / 2, fh, 20]} /><meshStandardMaterial color="#8b94a8" roughness={0.4} /></mesh>
    </group>
  );
}

/** How far fins reach below the end of the body: a rocket that stands on legs has its feet level with the lowest of them. */
export function finsBelow(geo: { fins: Pieces['fins']; a: { length: number } }): number {
  let low = 0;
  for (const f of geo.fins) { f.geo.computeBoundingBox(); low = Math.max(low, -f.geo.boundingBox!.min.y - geo.a.length); }
  return low;
}

/** A straight round rod between two points. */
function Rod({ from, to, r, color }: { from: [number, number, number]; to: [number, number, number]; r: number; color: string }) {
  const a = new THREE.Vector3(...from), b = new THREE.Vector3(...to), d = b.clone().sub(a);
  const q = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), d.clone().normalize());
  return <mesh position={a.add(b).multiplyScalar(0.5)} quaternion={q}><cylinderGeometry args={[r, r, d.length(), 10]} /><meshStandardMaterial color={color} roughness={0.6} /></mesh>;
}

/** The propeller landing kit: a collar with arms, motors and propellers, and four legs. `spin` is the push now, 0 to 1. */
function LandingKit({ rocket, a, below, spin }: { rocket: Rocket; a: ReturnType<typeof analyze>; below: number; spin?: React.MutableRefObject<number> }) {
  const found = landerOf(rocket);
  const blades = useRef<Array<THREE.Group | null>>([]), discs = useRef<Array<THREE.Mesh | null>>([]);
  useFrame((_, dt) => {
    if (!spin) return;
    const on = spin.current > 0.01, rate = on ? 14 + 40 * Math.sqrt(spin.current) : 0; // slower than the real thing, which would only flicker
    blades.current.forEach((g, i) => { if (g) { g.rotation.y += (i % 2 ? -1 : 1) * rate * Math.min(dt, 0.05); } });
    discs.current.forEach((m) => { if (m) m.visible = on; });
  });
  if (!found) return null;
  const { kit, host } = found, x = (a.parts.find((p) => p.id === kit.id)?.x ?? 0) + kit.length / 2;
  const R = parentRadius(host, Math.min(Math.max(x - (a.layout[host.id]?.x ?? 0), 0), host.length));
  const n = kitProps(kit), D = kitProp(kit), arm = armRadius(kit, R), rod = Math.max(D * 0.028, 0.0018), y = -x, foot = Math.max(kitFeet(kit), R + 0.005);
  const fins = host.children.find((c): c is FinSet => c.type === 'fins'), start = (fins?.angle ?? 0) * DEG + Math.PI / Math.max(fins?.count ?? n, 1);
  const at = (phi: number, r: number, h: number): [number, number, number] => [Math.cos(phi) * r, h, -Math.sin(phi) * r];
  const dark = '#2b313c', metal = '#8b94a8';
  return (
    <group>
      <mesh position={[0, y, 0]}><cylinderGeometry args={[R * 1.05, R * 1.05, kit.length, 40]} /><meshStandardMaterial color={dark} roughness={0.7} /></mesh>
      {Array.from({ length: n }, (_, i) => {
        const phi = start + (i * Math.PI * 2) / n, hub = at(phi, arm, y);
        return (
          <group key={i}>
            <Rod from={at(phi, R, y)} to={hub} r={rod} color={dark} />
            <group position={hub}>
              <mesh><cylinderGeometry args={[D * 0.11, D * 0.11, D * 0.16, 18]} /><meshStandardMaterial color={metal} roughness={0.4} /></mesh>
              <group ref={(g) => { blades.current[i] = g; }} position={[0, D * 0.12, 0]} rotation={[0, i, 0]}>
                <mesh><boxGeometry args={[D, D * 0.016, D * 0.095]} /><meshStandardMaterial color="#11151c" roughness={0.6} /></mesh>
              </group>
              <mesh ref={(m) => { discs.current[i] = m; }} visible={false} position={[0, D * 0.12, 0]} rotation={[-Math.PI / 2, 0, 0]}>
                <circleGeometry args={[D / 2, 36]} /><meshBasicMaterial color="#11151c" transparent opacity={0.16} side={THREE.DoubleSide} depthWrite={false} />
              </mesh>
            </group>
          </group>
        );
      })}
      {Array.from({ length: 4 }, (_, i) => {
        const phi = start + Math.PI / 4 + (i * Math.PI) / 2, end = at(phi, foot, -a.length - below + rod * 1.6);
        return (
          <group key={i}>
            <Rod from={at(phi, R, y)} to={end} r={rod * 0.85} color={dark} />
            <mesh position={end}><sphereGeometry args={[rod * 1.6, 12, 12]} /><meshStandardMaterial color={metal} roughness={0.5} /></mesh>
          </group>
        );
      })}
    </group>
  );
}

interface Props {
  rocket: Rocket;
  /** Which point of the rocket sits at the group's origin. */
  anchor?: 'center' | 'cg' | 'tail';
  showMarkers?: boolean;
  /** A body part that is not drawn (a nose cone that has come off). */
  hideId?: string;
  /** Push of the landing propellers now, 0 to 1: they turn while it is above 0. */
  spin?: React.MutableRefObject<number>;
  /** What the electronics bay is doing now: its light, and the tabs on the fins. */
  bay?: React.MutableRefObject<BayLive>;
  /** Called with the part under the pointer: when it is clicked, and when it moves onto another one (null when it leaves the rocket). */
  onPick?: (id: string) => void;
  onHover?: (id: string | null) => void;
  /** Double-clicked: the part to look at from close by. */
  onFocus?: (id: string) => void;
  /** The body is glass, and the parts inside it are drawn and can be picked. */
  through?: boolean;
}

/** What a mesh belongs to, for picking: set as `userData` on it or on a group round it. */
interface Mark { part: string; /** a body part: what is inside it goes first when it can be seen through */ body?: boolean; inner?: boolean }
const markOf = (o: THREE.Object3D | null): Mark | null => { for (let q = o; q; q = q.parent) if (q.userData.part) return q.userData as Mark; return null; };
/** The part that a click means, from everything under the pointer, nearest first. Marker balls and the lines between parts are nobody's. */
export function pickedPart(hits: Array<{ object: THREE.Object3D }>, through: boolean): string | null {
  const marks = hits.map((h) => markOf(h.object)).filter((m): m is Mark => m !== null), first = marks[0];
  return (first?.body && through ? marks.find((m) => m.inner) : undefined)?.part ?? first?.part ?? null;
}

/** The parts inside the body, as plain shapes of the right size in the right place. The motors are drawn by `TailEnd`. */
function Insides({ parents, a, skip }: { parents: Parent[]; a: ReturnType<typeof analyze>; /** drawn in full elsewhere */ skip?: string }) {
  return (
    <>
      {parents.flatMap((p) => p.children.map((c) => {
        const x = a.parts.find((q) => q.id === c.id)?.x;
        if (x === undefined || c.id === skip) return null;
        const r0 = parentRadius(p, Math.min(Math.max(x - (a.layout[p.id]?.x ?? 0), 0), p.length));
        const at = (length: number): [number, number, number] => [0, -(x + length / 2), 0], mark: Mark = { part: c.id, inner: true };
        if (c.type === 'innertube' || c.type === 'ring') {
          const R = c.outerDiameter / 2, r = c.type === 'ring' ? c.innerDiameter / 2 : R - c.thickness, y = c.length / 2;
          return <mesh key={c.id} position={at(c.length)} userData={mark}><latheGeometry args={[[[Math.max(r, 1e-5), y], [R, y], [R, -y], [Math.max(r, 1e-5), -y], [Math.max(r, 1e-5), y]].map(([q, h]) => new THREE.Vector2(q, h)), 40]} /><meshStandardMaterial color={c.type === 'ring' ? '#c49a63' : '#b5966a'} roughness={0.85} side={THREE.DoubleSide} /></mesh>;
        }
        if (c.type === 'parachute') return <mesh key={c.id} position={at(c.packedLength)} userData={mark}><cylinderGeometry args={[r0 * 0.65, r0 * 0.65, c.packedLength, 32]} /><meshStandardMaterial color="#d9552b" roughness={0.95} /></mesh>;
        if (c.type === 'mass' && c.kind !== 'lander') return <mesh key={c.id} position={at(c.length)} userData={mark}><cylinderGeometry args={[c.diameter / 2, c.diameter / 2, c.length, 32]} /><meshStandardMaterial color={c.kind === 'cansat' ? '#aeb6c2' : c.kind === 'ebay' ? '#2f6b4f' : '#6b7385'} metalness={c.kind === 'cansat' ? 0.6 : 0} roughness={0.5} /></mesh>;
        return null;
      }))}
    </>
  );
}
/** Clear where it is looked straight through and darker toward its edges, like a glass tube, so its outline shows on any sky. */
const rim = (s: { fragmentShader: string }) => { s.fragmentShader = s.fragmentShader.replace('#include <opaque_fragment>', `#include <opaque_fragment>
  float rim = pow(1.0 - abs(dot(normalize(vNormal), normalize(vViewPosition))), 2.0); gl_FragColor = vec4(gl_FragColor.rgb * (1.0 - 0.6 * rim), mix(0.2, 0.8, rim));`); };
const Glass = ({ color }: { color: string }) => <meshPhysicalMaterial color={color} transparent opacity={0.26} roughness={0.25} depthWrite={false} side={THREE.DoubleSide} onBeforeCompile={rim} />;

/** A turned shape. Listed from the outside in, it is built the other way round, which is what makes its surface face outwards. */
const lathe = (pts: Array<[number, number]>) => new THREE.LatheGeometry(pts.map(([r, y]) => new THREE.Vector2(Math.max(r, 1e-6), y)).reverse(), 40);

/** One motor seen from outside: its casing, the nozzle, and what holds it in. Its back end is at y = 0 and it runs up from there. */
function MotorBody({ motorId, dia, length, R }: { motorId?: string; dia: number; length: number; /** inside radius there is room for */ R: number }) {
  const m = useMemo(() => getMotor(motorId), [motorId]);
  const kind = m ? caseKind(m) : 'plastic', r = dia / 2;
  const g = useMemo(() => {
    // a rounded rim, then a bell in to the throat and up to where it is dark
    const exit = r * (kind === 'paper' ? 0.34 : 0.4), throat = exit * (kind === 'paper' ? 0.6 : 0.45), deep = kind === 'paper' ? r * 0.35 : r * 0.9;
    const rim = kind === 'paper' ? r * 0.86 : r * 0.62, face = kind === 'paper' ? r * 0.22 : -r * 0.16; // paper motors have a clay plug set back inside; others a nozzle standing out
    const shell = lathe([[r, length], [r, r * 0.05], [r * 0.97, 0], [rim, 0], [rim, r * 0.24]]);
    const nozzle = lathe(kind === 'paper' ? [[rim, face], [exit * 1.1, face], [exit, face + r * 0.02], [throat, face + deep]] : [[rim, r * 0.1], [rim, face * 0.4], [rim * 0.93, face], [exit * 1.08, face], [exit, face + r * 0.03], [throat, face + deep]]);
    const dark = new THREE.CircleGeometry(throat * 1.02, 20); dark.rotateX(Math.PI / 2); dark.translate(0, face + deep * 0.98, 0);
    const room = Math.max(Math.min(R, r * 1.24), r * 1.05);
    const ring = lathe([[r * 1.005, r * 0.9], [room, r * 0.9], [room, r * 0.04], [room * 0.985, -r * 0.03], [r * 0.9, -r * 0.03], [r * 0.9, r * 0.04]]);
    return { shell, nozzle, dark, ring };
  }, [r, length, kind, R]);
  return (
    <group>
      <mesh geometry={g.shell} castShadow receiveShadow>{kind === 'metal' ? <meshStandardMaterial color="#b9bec8" metalness={0.9} roughness={0.32} side={THREE.DoubleSide} /> : <meshStandardMaterial color={kind === 'paper' ? '#c9ad84' : '#24272d'} roughness={kind === 'paper' ? 0.85 : 0.5} side={THREE.DoubleSide} />}</mesh>
      <mesh geometry={g.nozzle} receiveShadow><meshStandardMaterial color={kind === 'paper' ? '#8d8780' : '#3a3431'} roughness={0.9} side={THREE.DoubleSide} /></mesh>
      <mesh geometry={g.dark}><meshBasicMaterial color="#050506" side={THREE.DoubleSide} /></mesh>
      {kind === 'paper' ? (
        // the springy steel hook of small rockets: a strip along the motor with its end bent over the back of it
        <group position={[r * 1.04, 0, 0]}>
          <mesh position={[0, r * 1.4, 0]} castShadow><boxGeometry args={[r * 0.06, r * 3, r * 0.34]} /><meshStandardMaterial color="#c3c8d0" metalness={0.9} roughness={0.3} /></mesh>
          <mesh position={[-r * 0.13, -r * 0.09, 0]} castShadow><boxGeometry args={[r * 0.32, r * 0.06, r * 0.34]} /><meshStandardMaterial color="#c3c8d0" metalness={0.9} roughness={0.3} /></mesh>
          <mesh position={[r * 0.1, -r * 0.2, 0]} rotation={[0, 0, -0.5]} castShadow><boxGeometry args={[r * 0.06, r * 0.3, r * 0.34]} /><meshStandardMaterial color="#c3c8d0" metalness={0.9} roughness={0.3} /></mesh>
        </group>
      ) : <mesh geometry={g.ring} castShadow receiveShadow><meshStandardMaterial color="#8f97a5" metalness={0.92} roughness={0.28} side={THREE.DoubleSide} /></mesh>}
    </group>
  );
}

/** The back end of a stack of body parts: the thickness of its wall, the rings that centre the motor tube, the tube, and the motors in it. */
function TailEnd({ parents, a, rocket, through = false }: { parents: Parent[]; a: ReturnType<typeof analyze>; rocket: Rocket; /** only the motors: the body round them is glass */ through?: boolean }) {
  const last = parents[parents.length - 1];
  const own = useMemo(() => motorMounts(rocket).filter((q) => parents.some((p) => p.id === q.host.id)), [rocket, parents]);
  const end = last ? (a.layout[last.id]?.x ?? 0) + last.length : 0, R = last ? parentRadius(last, last.length) : 0;
  const solid = last?.type === 'nose' && last.filled;
  const wall = last ? Math.min(Math.max(last.thickness || 0, 0.0005), R * 0.3) : 0, inside = Math.max(R - wall, 0);
  const near = own.filter((q) => { const x = a.parts.find((p) => p.id === q.mount.id)?.x ?? 0; return x + q.mount.motorLength > end - R * 4; });
  const wide = Math.max(0, ...near.map((q) => { const s = clusterSpots(q.mount.cluster ?? 1, q.mount.motorDiameter); return Math.max(...s.map(([x, z]) => Math.hypot(x, z))) + q.mount.motorDiameter / 2; }));
  const tubeR = Math.min(wide + Math.max(wide * 0.07, 0.0006), inside), alone = near.length === 1 && (near[0]!.mount.cluster ?? 1) <= 1;
  const g = useMemo(() => {
    const deep = Math.max(R * 3, 0.02), set = Math.min(R * 0.22, 0.008);
    return {
      lip: lathe([[R * 0.999, -end], [inside, -end]]), lining: lathe([[inside, -end], [inside, -end + deep]]),
      ring: lathe([[inside, -end + set], [tubeR > 0 && tubeR < inside ? tubeR : 1e-6, -end + set]]),
      tube: lathe([[tubeR, -end + deep], [tubeR, -end + 0.0004], [Math.max(wide, tubeR * 0.95), -end + 0.0004], [Math.max(wide, tubeR * 0.95), -end + deep]]),
    };
  }, [R, inside, end, tubeR, wide]);
  useEffect(() => () => { for (const x of Object.values(g)) x.dispose(); }, [g]);
  if (!last || R <= 0) return null;
  const dark = near.length ? null : <meshStandardMaterial color="#6d5a42" roughness={0.95} side={THREE.DoubleSide} />;
  return (
    <group userData={{ part: last.id, body: true } satisfies Mark}>
      {!solid && <mesh geometry={g.lip}><meshStandardMaterial color="#c8b28f" roughness={0.9} side={THREE.DoubleSide} /></mesh>}
      {!solid && !through && <mesh geometry={g.lining} receiveShadow><meshStandardMaterial color="#a98f69" roughness={0.95} side={THREE.DoubleSide} /></mesh>}
      {!solid && !through && (tubeR < inside * 0.985 || dark) && <mesh geometry={g.ring} receiveShadow>{dark ?? <meshStandardMaterial color="#c49a63" roughness={0.85} side={THREE.DoubleSide} />}</mesh>}
      {alone && !through && tubeR < inside * 0.985 && <mesh geometry={g.tube} castShadow receiveShadow><meshStandardMaterial color="#b5966a" roughness={0.9} side={THREE.DoubleSide} /></mesh>}
      {own.flatMap((q) => {
        const x = a.parts.find((p) => p.id === q.mount.id)?.x ?? 0, d = q.mount.motorDiameter, back = motorEnd(x + q.mount.motorLength, end, d);
        return clusterSpots(q.mount.cluster ?? 1, d).map(([cx, cz], i) => (
          <group key={`${q.mount.id}-${i}`} position={[cx, -back, cz]} rotation={[0, 0.6, 0]} userData={{ part: q.mount.id, inner: true } satisfies Mark}><MotorBody motorId={q.mount.motorId} dia={d} length={q.mount.motorLength} R={(q.mount.cluster ?? 1) > 1 ? d * 0.53 : inside} /></group>
        ));
      })}
    </group>
  );
}

function PieceMeshes({ p, through = false }: { p: Pieces; through?: boolean }) {
  return (
    <>
      {p.bodies.map((b) => <mesh key={b.id} geometry={b.geo} castShadow={!through} receiveShadow={!through} renderOrder={through ? 1 : 0} userData={{ part: b.id, body: true } satisfies Mark}>{through ? <Glass color={b.color} /> : <Paint color={b.color} />}</mesh>)}
      {p.fins.map((f) => (
        <mesh key={f.key} geometry={f.geo} rotation={[0, f.angle, 0]} castShadow receiveShadow userData={{ part: f.id } satisfies Mark}><Paint color={f.color} /></mesh>
      ))}
      {p.hardware.map((h) => <group key={h.key} userData={{ part: h.id } satisfies Mark}><Hardware h={h} /></group>)}
    </>
  );
}

export function RocketModel({ rocket, anchor = 'center', showMarkers = false, hideId, spin, bay, onPick, onHover, onFocus, through = false }: Props) {
  const { a, bodies, fins, tabs, hardware, sets } = useRocketGeometry(rocket);
  const below = useMemo(() => finsBelow({ fins, a }), [fins, a]);
  // the fine dark line where one part meets the next
  const seams = useMemo(() => { const ps = rocket.stages.flatMap((s) => s.components); return ps.slice(1).map((p, i) => ({ x: a.layout[p.id]?.x ?? 0, r: Math.max(parentRadius(p, 0), parentRadius(ps[i]!, ps[i]!.length)) })).filter((q) => q.r > 0); }, [rocket, a]);
  const offset = anchor === 'cg' ? a.cg : anchor === 'tail' ? a.length : a.length / 2;
  const marker = (x: number, color: string) => (
    <mesh position={[0, -x, 0]}>
      <sphereGeometry args={[a.refDiameter * 0.35, 20, 20]} />
      <meshBasicMaterial color={color} transparent opacity={0.85} depthTest={false} />
    </mesh>
  );
  const ebay = useMemo(() => bayOf(rocket), [rocket]);
  const kit = useMemo(() => landerOf(rocket)?.kit.id, [rocket]), steered = useMemo(() => (tabs.length ? steeredFins(rocket)?.id : undefined), [rocket, tabs]);
  // nothing here costs anything for a rocket that is only looked at: without these the pointer is not followed at all
  const pointer = onPick ? {
    onClick: (e: ThreeEvent<MouseEvent>) => { e.stopPropagation(); const id = e.delta <= 5 ? pickedPart(e.intersections, through) : null; if (id) onPick(id); },
    ...(onFocus ? { onDoubleClick: (e: ThreeEvent<MouseEvent>) => { e.stopPropagation(); const id = pickedPart(e.intersections, through); if (id) onFocus(id); } } : {}),
    ...(onHover ? { onPointerMove: (e: ThreeEvent<PointerEvent>) => { e.stopPropagation(); if (!e.buttons) onHover(pickedPart(e.intersections, through)); }, onPointerLeave: () => onHover(null) } : {}),
  } : {};
  return (
    <group position={[0, offset, 0]} {...pointer}>
      <PieceMeshes through={through} p={{ bodies: hideId ? bodies.filter((b) => b.id !== hideId) : bodies, fins, tabs, hardware }} />
      {through && <Insides parents={rocket.stages.flatMap((s) => s.components)} a={a} skip={ebay?.host.type === 'tube' && clearPart(ebay.host) ? ebay.bay.id : undefined} />}
      <group userData={steered ? { part: steered } : {}}>{tabs.length > 0 && <FinTabs tabs={tabs} live={bay}>{(t) => <mesh geometry={t.geo} castShadow receiveShadow><Paint color={t.color} /></mesh>}</FinTabs>}</group>
      {ebay?.host.type === 'tube' && <group userData={{ part: ebay.bay.id, inner: true } satisfies Mark}><BayModel tube={ebay.host} at={a.layout[ebay.host.id]?.x ?? 0} live={bay} /></group>}
      {sets.map((set) => set.copies.map((cp) => (
        <group key={cp.key} position={[cp.x, 0, cp.z]} rotation={[0, cp.turn, 0]}><PieceMeshes p={set.pieces} through={through} />{through && <Insides parents={set.parents} a={a} />}<TailEnd parents={set.parents} a={a} rocket={rocket} through={through} /></group>
      )))}
      {rocket.stages.map((st) => <TailEnd key={st.id} parents={st.components} a={a} rocket={rocket} through={through} />)}
      {seams.map((q) => <mesh key={q.x} position={[0, -q.x, 0]}><cylinderGeometry args={[q.r * 1.0012, q.r * 1.0012, Math.max(q.r * 0.022, 0.0004), 48, 1, true]} /><meshStandardMaterial color="#15171c" transparent opacity={0.55} roughness={0.9} /></mesh>)}
      <group userData={kit ? { part: kit } : {}}><LandingKit rocket={rocket} a={a} below={below} spin={spin} /></group>
      {showMarkers && marker(a.cg, '#111111')}
      {showMarkers && marker(a.cp, '#e8590c')}
    </group>
  );
}
