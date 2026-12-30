import type { analyze } from '../engine/analysis';
import { glideOf, glideParts, podOf } from '../engine/glider';
import { finOutline, finSpan, parentRadius, profile } from '../engine/geometry';
import type { FinSet, Parent, Rocket } from '../engine/model';

/**
 * A glider seen from the side, drawn under the usual picture, which shows it from above. The raised wing tips, the tilt of the tailplane, the upright
 * fin and the pod on its pylon only show from here. Everything is in millimetres; `y` is where the middle of the body goes.
 */
const K = 1000, DEG = Math.PI / 180;
type A = ReturnType<typeof analyze>;
const widest = (p: Parent) => (p.type === 'tube' ? p.outerDiameter : p.type === 'nose' ? p.baseDiameter : Math.max(p.foreDiameter, p.aftDiameter)) / 2;
const rAt = (p: Parent, a: A, x: number) => parentRadius(p, Math.min(Math.max(x - (a.layout[p.id]?.x ?? 0), 0), p.length));

/** How far the side view reaches above and below the middle of the body, in millimetres. */
export function sideReach(rocket: Rocket): { up: number; down: number } {
  let up = Math.max(...rocket.stages[0]!.components.map(widest)), down = up;
  for (const { f } of glideParts(rocket)) {
    const rise = f.glide === 'fin' ? Math.sin((f.angle ?? 0) * DEG) * (finSpan(f) + 0.004) : Math.sin((f.dihedral ?? 0) * DEG) * f.span + 0.01;
    up = Math.max(up, rise); down = Math.max(down, -rise);
  }
  const pod = podOf(rocket);
  if (pod) { const s = Math.sin((pod.angle ?? 0) * DEG), r = pod.radialOffset + Math.max(...pod.components.map(widest)); if (s >= 0) up = Math.max(up, r); else down = Math.max(down, r); }
  return { up: up * K, down: down * K };
}

/** A wing or tailplane from its side: the root's section, with the tip standing higher or lower behind it. */
function edgeOn(c: FinSet, x: number, y: number): { root: string; tip: string } {
  const tilt = c.glide === 'tail' ? (c.popUp ? c.tiltUp ?? 0 : c.tilt ?? 0) * DEG : 0, pivot = x + c.rootChord / 4;
  const at = (px: number, up: number): string => { const dx = px - pivot; return `${((pivot + dx * Math.cos(tilt) + up * Math.sin(tilt)) * K).toFixed(2)},${(y - (up * Math.cos(tilt) - dx * Math.sin(tilt) * -1) * K).toFixed(2)}`; };
  const sec = (front: number, chord: number, lift: number, thick: number) => {
    const n = 14, top: string[] = [], low: string[] = [];
    for (let i = 0; i <= n; i++) {
      const u = i / n, mid = ((c.camber ?? 0) / 100) * 4 * u * (1 - u) * chord, h = c.crossSection === 'airfoil' ? (thick / 2) * Math.min(Math.sqrt(u / 0.3), 1) * (u > 0.3 ? 1 - ((u - 0.3) / 0.7) ** 1.6 : 1) : i === 0 || i === n ? thick * 0.25 : thick / 2;
      top.push(at(front + u * chord, lift + mid + h)); low.push(at(front + u * chord, lift + mid - h));
    }
    return [...top, ...low.reverse()].join(' ');
  };
  const rise = Math.sin((c.dihedral ?? 0) * DEG) * c.span;
  return {
    root: sec(x, c.rootChord, 0, c.thickness),
    tip: [at(x, 0), at(x + c.sweep, rise), at(x + c.sweep + c.tipChord, rise), at(x + c.rootChord, 0)].join(' '),
  };
}

export function GliderSide({ rocket, a, y, fs, select, selectedId }: { rocket: Rocket; a: A; y: number; fs: number; select: (id: string) => void; selectedId: string | null }) {
  const cls = (id: string, base: string) => `${base}${selectedId === id ? ' sel' : ''}`;
  const pick = (id: string) => (e: React.MouseEvent) => { e.stopPropagation(); select(id); };
  const body = (p: Parent, dy: number, id = p.id) => {
    const x0 = a.layout[p.id]?.x ?? 0, pts = profile(p);
    return <polygon key={p.id} className={cls(id, 'body')} style={p.color ? { fill: p.color } : undefined} onClick={pick(id)} points={[...pts.map(([x, r]) => `${(x0 + x) * K},${dy - r * K}`), ...[...pts].reverse().map(([x, r]) => `${(x0 + x) * K},${dy + r * K}`)].join(' ')} />;
  };
  /** A fin that stands straight up (`s` 1) or hangs down (-1) from a body whose middle is at `dy`. */
  const upright = (c: FinSet, p: Parent, dy: number, s: number) => {
    const x = a.parts.find((q) => q.id === c.id)?.x ?? 0, R = rAt(p, a, x + c.rootChord / 2);
    return <polygon key={c.id} className={cls(c.id, 'fin')} style={c.color ? { fill: c.color } : undefined} onClick={pick(c.id)} points={finOutline(c).map(([px, py]) => `${(x + px) * K},${dy - s * (R + py) * K}`).join(' ')} />;
  };
  const parts = glideParts(rocket), pod = podOf(rocket), glide = glideOf(rocket), main = rocket.stages[0]!.components;
  const podY = pod ? y - Math.sin((pod.angle ?? 0) * DEG) * pod.radialOffset * K : y;
  const reach = sideReach(rocket);
  return (
    <g className="glider-side">
      {pod?.components.flatMap((p) => p.children.filter((c): c is FinSet => c.type === 'fins').map((c) => upright(c, p, podY, Math.sin(((pod.angle ?? 0) + (c.angle ?? 0)) * DEG))))}
      {pod?.components.map((p) => body(p, podY))}
      {main.map((p) => body(p, y))}
      {parts.map(({ f, host }) => {
        if (f.glide === 'fin') return upright(f, host, y, Math.sign(Math.sin((f.angle ?? 0) * DEG)) || 1);
        const e = edgeOn(f, a.parts.find((q) => q.id === f.id)?.x ?? 0, y);
        return (
          <g key={f.id} onClick={pick(f.id)}>
            <polygon className={cls(f.id, 'fin')} style={{ fill: f.color, opacity: 0.55 }} points={e.tip} />
            <polygon className={cls(f.id, 'fin')} style={f.color ? { fill: f.color } : undefined} points={e.root} />
          </g>
        );
      })}
      {glide && (() => {
        const x = glide.cg * K, top = y + Math.max(rAt(main[1] ?? main[0]!, a, glide.cg) * K, fs * 0.2) + fs * 0.35;
        return (
          <g className="glider-balance">
            <title>Where it balances once the pod is gone. Rest it on two fingertips here to check a real one.</title>
            <path d={`M${x} ${top} l${fs * 0.65} ${fs * 1.1} h${-fs * 1.3} z`} />
            <text x={x} y={top + fs * 2.15} fontSize={fs * 0.9} textAnchor="middle">Balances here in the glide</text>
          </g>
        );
      })()}
      <text className="glider-caption" x={a.length * K} y={y - reach.up - fs * 0.6} fontSize={fs * 0.9} textAnchor="end">From the side</text>
    </g>
  );
}
