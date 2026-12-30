/** The whole rocket, put together, as a 3D model (Wavefront .obj): millimetres, nose up along Y, one named object for each part. */
import { analyze, type Analysis } from '../analysis';
import { finOutline, parentRadius, profile } from '../geometry';
import type { FinSet, Parent, Rocket, Shoulder } from '../model';
import { prism, revolve, type Shell } from '../stl';
import { glidePieces } from '../../ui/gliderShape';

type V = [number, number, number];
const mm = (m: number) => m * 1000, DEG = Math.PI / 180;
const map = (s: Shell, fn: (p: V) => V): Shell => { const out: Shell = []; for (let i = 0; i < s.length; i += 3) out.push(...fn([s[i]!, s[i + 1]!, s[i + 2]!])); return out; };

export interface ObjPart { name: string; shells: Shell[] }

/** Every solid part where it sits: x and y across the rocket and z up, in mm, with the back end of the rocket at z = 0. Parachutes, motors and loose weights are left out. */
export function modelParts(r: Rocket): ObjPart[] {
  const a = analyze(r), out: ObjPart[] = [], total = Math.max(a.length, ...a.parts.map((p) => p.x + p.length));
  const up = (x: number) => mm(total - x);
  const body = (p: Parent, x0: number): Shell[] => {
    const pts = profile(p, 64), rMax = Math.max(...pts.map((q) => q[1])), wall = p.filled || p.thickness >= rMax ? rMax : p.thickness, segs = Math.max(48, Math.min(120, Math.round(mm(rMax) * 4)));
    const loop: Array<[number, number]> = pts.map(([x, rr]) => [mm(rr), up(x0 + x)]);
    // the inside, from the back to the front, stopping where the wall closes up
    for (let i = pts.length - 1; i >= 0; i--) {
      const [x, rr] = pts[i]!, ri = rr - wall;
      if (ri > 1e-7) { loop.push([mm(ri), up(x0 + x)]); continue; }
      const prev = pts[i + 1];
      if (prev && prev[1] - wall > 1e-7) { const k = (wall - rr) / (prev[1] - rr); loop.push([0, up(x0 + x + (prev[0] - x) * k)]); } else if (!prev) loop.push([0, up(x0 + x)]);
      if (i === 0 && rr > 1e-7) loop.push([0, up(x0 + x)]);
      if (prev && prev[1] - wall > 1e-7 && rr <= 1e-7) break;
    }
    const shells = [revolve(loop, segs)];
    const neck = (s: Shoulder | undefined, from: number) => { if (s && s.length > 0 && s.diameter > 0) { const ro = mm(s.diameter) / 2, ri = Math.max(ro - mm(Math.max(s.thickness, 0.0005)), 0), z1 = up(from), z0 = up(from + s.length); shells.push(revolve([[ro, z1], [ro, z0], [ri, z0], [ri, z1]], segs)); } };
    neck(p.type === 'tube' ? undefined : p.aftShoulder, x0 + p.length);
    if (p.type === 'transition' && p.foreShoulder) neck(p.foreShoulder, x0 - p.foreShoulder.length);
    return shells;
  };
  const tube = (len: number, od: number, id: number, x: number, off = 0, phi = 0): Shell =>
    map(revolve([[mm(od) / 2, up(x)], [mm(od) / 2, up(x + len)], [mm(id) / 2, up(x + len)], [mm(id) / 2, up(x)]], 48), ([px, py, z]) => { const q = px + mm(off); return [q * Math.cos(phi) - py * Math.sin(phi), q * Math.sin(phi) + py * Math.cos(phi), z]; });

  const draw = (p: Parent, layout: Analysis['layout'], place: (s: Shell) => Shell, tail: string) => {
    const x0 = layout[p.id]!.x, put = (name: string, shells: Shell[]) => out.push({ name: name + tail, shells: shells.map(place) });
    put(p.name, body(p, x0));
    const rAt = (x: number) => parentRadius(p, Math.min(Math.max(x - x0, 0), p.length)), firstFins = p.children.find((c): c is FinSet => c.type === 'fins');
    const beside = (angle: number | undefined) => (angle !== undefined ? angle * DEG : firstFins ? (firstFins.angle ?? 0) * DEG + Math.PI / firstFins.count : 0);
    for (const c of p.children) {
      if (c.type === 'strapon') { for (let k = 0; k < Math.max(1, Math.round(c.count)); k++) { const phi = (c.angle ?? 0) * DEG + (k * 2 * Math.PI) / c.count, cs = Math.cos(phi), sn = Math.sin(phi), R = mm(c.radialOffset); for (const q of c.components) draw(q, a.layout, (s) => place(map(s, ([x, y, z]) => [(x + R) * cs - y * sn, (x + R) * sn + y * cs, z])), `${tail} (${c.name} ${k + 1})`); } continue; }
      const part = a.parts.find((q) => q.id === c.id);
      if (!part) continue;
      if (c.type === 'fins' && c.glide) {
        // the arched, tilted and raised shape the 3D view shows; there the nose is up along Y and the back faces -Z
        glidePieces(c, rAt(part.x + c.rootChord / 2), part.x).forEach(({ geo, angle }, k, all) => {
          const p = geo.getAttribute('position').array, cs = Math.cos(angle), sn = Math.sin(angle), shell: Shell = [];
          for (let i = 0; i < p.length; i += 3) shell.push(mm(p[i]! * cs + p[i + 2]! * sn), mm(p[i]! * sn - p[i + 2]! * cs), up(-p[i + 1]!));
          put(all.length > 1 ? `${c.name} ${k ? 'left' : 'right'}` : c.name, [shell]);
        });
      } else if (c.type === 'fins') {
        const R = Math.min(mm(rAt(part.x)), mm(rAt(part.x + c.rootChord))), t = mm(c.thickness), root = Math.sqrt(Math.max(R * R - (t * t) / 4, 0)); // the corners of a flat root edge touch the round body here
        const tab = (c.tabLength ?? 0) > 0 && (c.tabHeight ?? 0) > 0, um = mm(c.rootChord) / 2, th = (c.cant ?? 0) * DEG, ct = Math.cos(th), st = Math.sin(th);
        const outline = finOutline(c).map(([u, v]) => [mm(u), v < 1e-9 ? root : R + mm(v)] as [number, number]);
        const slab = (poly: Array<[number, number]>, phi: number) => prism(poly, t, (u, rr, w) => { const du = u - um, u2 = um + du * ct + w * st, w2 = w * ct - du * st; return [rr * Math.cos(phi) - w2 * Math.sin(phi), rr * Math.sin(phi) + w2 * Math.cos(phi), up(part.x) - u2]; });
        for (let k = 0; k < c.count; k++) {
          const phi = (c.angle ?? 0) * DEG + (k * 2 * Math.PI) / c.count, shells = [slab(outline, phi)];
          if (tab) { const s = mm(c.tabShift ?? 0), e = s + mm(c.tabLength!), low = Math.max(root - mm(c.tabHeight!), 0); shells.push(slab([[s, low], [e, low], [e, root], [s, root]], phi)); }
          put(`${c.name} ${k + 1}`, shells);
        }
      } else if (c.type === 'lug') put(c.name, [tube(c.length, c.outerDiameter, Math.max(c.outerDiameter - 2 * c.thickness, 0), part.x, rAt(part.x + c.length / 2) + c.outerDiameter / 2, beside(c.angle))]);
      else if (c.type === 'tubefins') for (let k = 0; k < c.count; k++) put(`${c.name} ${k + 1}`, [tube(c.length, c.outerDiameter, Math.max(c.outerDiameter - 2 * c.thickness, 0), part.x, rAt(part.x + c.length / 2) + c.outerDiameter / 2, (c.angle ?? 0) * DEG + (k * 2 * Math.PI) / c.count)]);
      else if (c.type === 'ring' || c.type === 'innertube') put(c.name, [tube(c.length, c.outerDiameter, c.type === 'ring' ? c.innerDiameter : Math.max(c.outerDiameter - 2 * c.thickness, 0), part.x)]);
      else if (c.type === 'railbutton') {
        const H = mm(Math.max(c.height ?? 0, c.baseHeight + c.flangeHeight)), b = mm(c.baseHeight), fl = mm(c.flangeHeight), ro = mm(c.outerDiameter) / 2, ri = mm(c.innerDiameter) / 2, phi = beside(c.angle);
        for (let k = 0; k < Math.max(1, Math.round(c.count)); k++) {
          const x = part.x + c.outerDiameter / 2 + k * c.separation, R = mm(rAt(x));
          const neck: Array<[number, number]> = H - fl > b + 1e-6 ? [[ri, H - fl], [ri, b]] : [];
          put(`${c.name}${c.count > 1 ? ` ${k + 1}` : ''}`, [map(revolve([[0, H], [ro, H], [ro, H - fl], ...neck, [ro, b], [ro, 0], [0, 0]], 32), ([px, py, h]) => { const q = R + h; return [q * Math.cos(phi) - py * Math.sin(phi), q * Math.sin(phi) + py * Math.cos(phi), up(x) - px]; })]);
        }
      }
    }
  };
  for (const st of r.stages) for (const p of st.components) draw(p, a.layout, (s) => s, '');
  return out;
}

export function exportObj(r: Rocket): string {
  const lines = [`# ${r.name.replace(/\s+/g, ' ')}, made with Trajectory`, '# Units: millimetres. The nose points up along Y.'], used = new Map<string, number>();
  let base = 1;
  for (const part of modelParts(r)) {
    const clean = part.name.trim().replace(/\s+/g, '_') || 'part', nth = (used.get(clean) ?? 0) + 1; used.set(clean, nth);
    const at = new Map<string, number>(), verts: string[] = [], faces: string[] = [];
    for (const s of part.shells) {
      at.clear(); // a solid shares its corners with itself only, so touching solids stay separate
      for (let i = 0; i < s.length; i += 9) {
        const idx: number[] = [];
        for (let k = 0; k < 9; k += 3) {
          const v = `v ${(+s[i + k]!.toFixed(4)) + 0} ${(+s[i + k + 2]!.toFixed(4)) + 0} ${(+(-s[i + k + 1]!).toFixed(4)) + 0}`; // z up becomes y up, which keeps the corners in the same order seen from outside
          let q = at.get(v);
          if (q === undefined) { q = base + verts.length; at.set(v, q); verts.push(v); }
          idx.push(q);
        }
        if (idx[0] !== idx[1] && idx[1] !== idx[2] && idx[0] !== idx[2]) faces.push(`f ${idx.join(' ')}`);
      }
    }
    lines.push(`o ${nth > 1 ? `${clean}_${nth}` : clean}`, ...verts, ...faces); base += verts.length;
  }
  return lines.join('\n') + '\n';
}
