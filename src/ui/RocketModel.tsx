import { useMemo } from 'react';
import * as THREE from 'three';
import { analyze } from '../engine/analysis';
import { finOutline, parentRadius, profile, whistleFor } from '../engine/geometry';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import type { Child, FinSet, Parent, Rocket } from '../engine/model';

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
  fins: Array<{ geo: THREE.BufferGeometry; angle: number; key: string; color: string }>;
  hardware: HardwarePiece[];
}

/** The lathe bodies, fin meshes and small hardware for a list of body parts, using the positions worked out for the whole rocket. */
function piecesFor(parents: Parent[], a: ReturnType<typeof analyze>): Pieces {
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
        return Array.from({ length: n + 1 }, (_, i) => { const x = xa + ((xb - xa) * i) / n; return new THREE.Vector2(Math.max(rAt(x), 1e-5), -(x0 + x)); });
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
    const pts = profile(p, 40).map(([x, r]) => new THREE.Vector2(Math.max(r, 1e-5), -(x0 + x)));
    bodies.push({ id: p.id, geo: new THREE.LatheGeometry(pts, 48), color: p.color ?? DEFAULT_BODY_COLOR });
  }

  const fins: Pieces['fins'] = [];
  for (const p of parents) for (const c of p.children) {
    if (c.type !== 'fins') continue;
    const part = a.parts.find((q) => q.id === c.id);
    if (!part) continue;
    const R = parentRadius(p, Math.min(Math.max(part.x + c.rootChord / 2 - (a.layout[p.id]?.x ?? 0), 0), p.length));
    const shape = new THREE.Shape();
    finOutline(c).forEach(([px, py], i) => {
      const X = py === 0 ? R * 0.9 : R + py;
      const Y = -(part.x + px);
      if (i === 0) shape.moveTo(X, Y); else shape.lineTo(X, Y);
    });
    const geo = new THREE.ExtrudeGeometry(shape, { depth: c.thickness, bevelEnabled: false });
    geo.translate(0, 0, -c.thickness / 2);
    if (c.cant) { // twist about the middle of the root edge, along the fin's own span
      const mid = part.x + c.rootChord / 2;
      geo.translate(0, mid, 0); geo.rotateX(c.cant * DEG); geo.translate(0, -mid, 0);
    }
    for (let k = 0; k < c.count; k++) fins.push({ geo, angle: (c.angle ?? 0) * DEG + (k * Math.PI * 2) / c.count, key: `${c.id}-${k}`, color: c.color ?? DEFAULT_FIN_COLOR });
  }

  const hardware: HardwarePiece[] = [];
  for (const p of parents) for (const c of p.children as Child[]) {
    const part = a.parts.find((q) => q.id === c.id);
    if (!part) continue;
    const x0 = a.layout[p.id]?.x ?? 0;
    const rAt = (x: number) => parentRadius(p, Math.min(Math.max(x - x0, 0), p.length));
    if (c.type === 'lug') {
      hardware.push({ key: c.id, kind: 'lug', angle: hardwareAngle(c.angle, p), y: -(part.x + c.length / 2), radius: rAt(part.x + c.length / 2) + c.outerDiameter / 2, length: c.length, outer: c.outerDiameter, inner: Math.max(c.outerDiameter - 2 * c.thickness, 0) });
    } else if (c.type === 'railbutton') {
      for (let k = 0; k < Math.max(1, Math.round(c.count)); k++) {
        const cx = part.x + c.outerDiameter / 2 + k * c.separation;
        hardware.push({ key: `${c.id}-${k}`, kind: 'rail', angle: hardwareAngle(c.angle, p), y: -cx, radius: 0, outer: c.outerDiameter, inner: c.innerDiameter, baseHeight: c.baseHeight, flangeHeight: c.flangeHeight, surface: rAt(cx) });
      }
    } else if (c.type === 'tubefins') {
      const R = rAt(part.x + c.length / 2);
      for (let k = 0; k < c.count; k++) {
        hardware.push({ key: `${c.id}-${k}`, kind: 'tube', angle: (c.angle ?? 0) * DEG + (k * Math.PI * 2) / c.count, y: -(part.x + c.length / 2), radius: R + c.outerDiameter / 2, length: c.length, outer: c.outerDiameter, inner: Math.max(c.outerDiameter - 2 * c.thickness, 0) });
      }
    }
  }
  return { bodies, fins, hardware };
}

/** One copy of a strap-on set: where its axis is and how it is turned, round the body. */
export interface SetCopy { key: string; x: number; z: number; turn: number }

/**
 * Build the lathe body, the fin meshes and the small hardware (launch lug, rail buttons, tube fins) for a rocket. The rocket's axis is Y, nose up,
 * nose tip at y = 0 going down. Strap-on boosters and pods come back as `sets`: their own pieces, and where each copy stands.
 */
export function useRocketGeometry(rocket: Rocket) {
  const a = useMemo(() => analyze(rocket), [rocket]);
  const main = useMemo(() => piecesFor(rocket.stages.flatMap((s) => s.components), a), [rocket, a]);
  const sets = useMemo(() => {
    const out: Array<{ id: string; pieces: Pieces; copies: SetCopy[] }> = [];
    for (const s of rocket.stages) for (const p of s.components) for (const c of p.children) {
      if (c.type !== 'strapon') continue;
      const n = Math.max(1, Math.round(c.count));
      const copies: SetCopy[] = Array.from({ length: n }, (_, k) => {
        const phi = (c.angle ?? 0) * DEG + (k * Math.PI * 2) / n;
        return { key: `${c.id}-${k}`, x: Math.cos(phi) * c.radialOffset, z: -Math.sin(phi) * c.radialOffset, turn: phi };
      });
      out.push({ id: c.id, pieces: piecesFor(c.components, a), copies });
    }
    return out;
  }, [rocket, a]);
  return { a, bodies: main.bodies, fins: main.fins, hardware: main.hardware, sets };
}

/** A hollow tube along the rocket's axis direction (open at both ends, drawn from both sides). */
function Tube({ outer, inner, length }: { outer: number; inner: number; length: number }) {
  return (
    <group>
      <mesh><cylinderGeometry args={[outer / 2, outer / 2, length, 20, 1, true]} /><meshStandardMaterial color="#8b94a8" roughness={0.5} side={THREE.DoubleSide} /></mesh>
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
      <mesh position={[s + bh / 2, 0, 0]} rotation={[0, 0, Math.PI / 2]}><cylinderGeometry args={[h.inner! / 2, h.inner! / 2, bh, 16]} /><meshStandardMaterial color="#6b7385" roughness={0.45} /></mesh>
      <mesh position={[s + bh + fh / 2, 0, 0]} rotation={[0, 0, Math.PI / 2]}><cylinderGeometry args={[h.outer! / 2, h.outer! / 2, fh, 20]} /><meshStandardMaterial color="#8b94a8" roughness={0.4} /></mesh>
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
}

function PieceMeshes({ p }: { p: Pieces }) {
  return (
    <>
      {p.bodies.map((b) => <mesh key={b.id} geometry={b.geo}><meshStandardMaterial color={b.color} roughness={0.45} side={THREE.DoubleSide} /></mesh>)}
      {p.fins.map((f) => (
        <mesh key={f.key} geometry={f.geo} rotation={[0, f.angle, 0]}><meshStandardMaterial color={f.color} roughness={0.55} side={THREE.DoubleSide} /></mesh>
      ))}
      {p.hardware.map((h) => <Hardware key={h.key} h={h} />)}
    </>
  );
}

export function RocketModel({ rocket, anchor = 'center', showMarkers = false, hideId }: Props) {
  const { a, bodies, fins, hardware, sets } = useRocketGeometry(rocket);
  const offset = anchor === 'cg' ? a.cg : anchor === 'tail' ? a.length : a.length / 2;
  const marker = (x: number, color: string) => (
    <mesh position={[0, -x, 0]}>
      <sphereGeometry args={[a.refDiameter * 0.35, 20, 20]} />
      <meshBasicMaterial color={color} transparent opacity={0.85} depthTest={false} />
    </mesh>
  );
  return (
    <group position={[0, offset, 0]}>
      <PieceMeshes p={{ bodies: hideId ? bodies.filter((b) => b.id !== hideId) : bodies, fins, hardware }} />
      {sets.map((set) => set.copies.map((cp) => (
        <group key={cp.key} position={[cp.x, 0, cp.z]} rotation={[0, cp.turn, 0]}><PieceMeshes p={set.pieces} /></group>
      )))}
      {showMarkers && marker(a.cg, '#111111')}
      {showMarkers && marker(a.cp, '#e8590c')}
    </group>
  );
}
