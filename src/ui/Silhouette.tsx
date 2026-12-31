import { useMemo } from 'react';
import { analyze } from '../engine/analysis';
import { finOutline, finSpan, parentRadius, profile } from '../engine/geometry';
import type { Parent, Rocket } from '../engine/model';

/** The outlines of a rocket seen from the side, in millimetres: x runs from the nose back, y is out from the middle. */
export interface SilhouetteShape { d: string; fill?: string; kind: 'nose' | 'body' | 'fins' }
export function silhouetteShapes(rocket: Rocket): { shapes: SilhouetteShape[]; vb: string; length: number } {
  const a = analyze(rocket);
  const K = 1000;
  const shapes: SilhouetteShape[] = [];
  let maxR = a.refDiameter / 2;
  /** One body part with its fins, drawn `dy` metres above or below the main axis (for strap-on sets). */
  const draw = (p: Parent, dy: number) => {
    const x0 = a.layout[p.id]!.x;
    const pts = profile(p, 32);
    const top = pts.map(([x, r]) => `${((x0 + x) * K).toFixed(1)},${((dy - r) * K).toFixed(1)}`);
    const bot = [...pts].reverse().map(([x, r]) => `${((x0 + x) * K).toFixed(1)},${((dy + r) * K).toFixed(1)}`);
    shapes.push({ d: `M${[...top, ...bot].join('L')}Z`, fill: p.color, kind: p.type === 'nose' ? 'nose' : 'body' });
    maxR = Math.max(maxR, Math.abs(dy) + parentRadius(p, p.length));
    for (const c of p.children) {
      if (c.type === 'strapon') {
        for (const sd of Math.round(c.count) >= 2 ? [-1, 1] : [-1]) for (const sp of c.components) draw(sp, c.atEjection ? 0 : sd * c.radialOffset); // the pod of a glider sits on its back: seen from above, on the middle line
        continue;
      }
      if (c.type !== 'fins' || c.glide === 'fin') continue;
      const part = a.parts.find((q) => q.id === c.id)!;
      const R = parentRadius(p, Math.min(Math.max(part.x + c.rootChord / 2 - x0, 0), p.length));
      const poly = finOutline(c).map(([px, py]) => [(part.x + px) * K, (R + py) * K] as const);
      shapes.push({ d: `M${poly.map(([x, y]) => `${x.toFixed(1)},${(dy * K - y).toFixed(1)}`).join('L')}Z`, fill: c.color, kind: 'fins' });
      shapes.push({ d: `M${poly.map(([x, y]) => `${x.toFixed(1)},${(dy * K + y).toFixed(1)}`).join('L')}Z`, fill: c.color, kind: 'fins' });
      maxR = Math.max(maxR, Math.abs(dy) + R + finSpan(c));
    }
  };
  for (const s of rocket.stages) for (const p of s.components) draw(p, 0);
  const L = Math.max(a.length, ...a.parts.map((q) => q.x + q.length)) * K, h = maxR * K, pad = h * 0.4;
  return { shapes, length: a.length * K, vb: `${-pad} ${-h - pad} ${L + pad * 2} ${h * 2 + pad * 2}` };
}

/** Small static side-view drawing (used on cards and the home page). */
export function RocketSilhouette({ rocket, vertical = true }: { rocket: Rocket; vertical?: boolean }) {
  const { shapes, vb } = useMemo(() => silhouetteShapes(rocket), [rocket]);
  // Rotate so the nose points up; swap the viewBox accordingly.
  const [x, y, w, h] = vb.split(' ').map(Number) as [number, number, number, number];
  return vertical ? (
    <svg viewBox={`${-(y + h)} ${x} ${h} ${w}`} className="silhouette" role="img" aria-label="Rocket drawing">
      <g transform="rotate(90)">{shapes.map((s, i) => <path key={i} d={s.d} pathLength={1} style={s.fill ? { fill: s.fill } : undefined} />)}</g>
    </svg>
  ) : (
    <svg viewBox={vb} className="silhouette">{shapes.map((s, i) => <path key={i} d={s.d} pathLength={1} style={s.fill ? { fill: s.fill } : undefined} />)}</svg>
  );
}
