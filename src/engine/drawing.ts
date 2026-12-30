/** Drawings of a design as SVG files: single outlines at their true size, for a laser cutter or a cutting machine, and a dimensioned side view on one sheet. */
import { isGlider } from './glider';
import { analyze } from './analysis';
import { finOutline, finSpan, parentRadius, profile } from './geometry';
import type { Parent, Rocket } from './model';

const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const mm = (m: number) => m * 1000, f = (v: number) => String(+v.toFixed(3)), d1 = (m: number) => String(+mm(m).toFixed(1));

/** Closed outlines at true size (mm), as cut lines and nothing else. Points have y going up, as on a drawing. */
export function outlineSvg(loops: Array<Array<[number, number]>>, title: string): string {
  const all = loops.flat(), x0 = Math.min(...all.map((p) => p[0])) - 2, x1 = Math.max(...all.map((p) => p[0])) + 2, y0 = Math.min(...all.map((p) => p[1])) - 2, y1 = Math.max(...all.map((p) => p[1])) + 2;
  return `<?xml version="1.0" encoding="UTF-8"?>\n<svg xmlns="http://www.w3.org/2000/svg" width="${f(x1 - x0)}mm" height="${f(y1 - y0)}mm" viewBox="0 0 ${f(x1 - x0)} ${f(y1 - y0)}"><title>${esc(title)}</title>\n`
    + loops.map((l) => `<path d="M${l.map(([x, y]) => `${f(x - x0)} ${f(y1 - y)}`).join('L')}Z" fill="none" stroke="#000000" stroke-width="0.1"/>`).join('\n') + '\n</svg>\n';
}

const SCALES = [5, 2, 1, 1 / 2, 1 / 3, 1 / 4, 1 / 5, 1 / 8, 1 / 10, 1 / 15, 1 / 20, 1 / 50, 1 / 100];
const scaleName = (s: number) => (s >= 1 ? `${s}:1` : `1:${Math.round(1 / s)}`);

/** The whole rocket on an A3 sheet lying down: the side and back views at a round scale, every body part numbered and measured, the balance and pressure points, and a parts table. */
export function designDrawing(r: Rocket, date = ''): string {
  const W = 420, H = 297, M = 10, a = analyze(r), main = r.stages.flatMap((s) => s.components), end = Math.max(a.length, ...a.parts.map((p) => p.x + p.length));
  // a glider is drawn from above, and its engine pod can reach ahead of the nose
  const above = isGlider(r), front = Math.min(0, ...a.parts.map((p) => p.x)), long = end - front;
  let rBody = 0, reach = 0;
  const bounds = (p: Parent, off: number) => {
    const wide = Math.max(...profile(p, 24).map((q) => q[1]));
    rBody = off === 0 ? Math.max(rBody, wide) : rBody; reach = Math.max(reach, off + wide);
    for (const c of p.children) {
      if (c.type === 'fins') reach = Math.max(reach, off + parentRadius(p, Math.min(Math.max(a.parts.find((q) => q.id === c.id)!.x - a.layout[p.id]!.x + c.rootChord / 2, 0), p.length)) + finSpan(c));
      if (c.type === 'tubefins') reach = Math.max(reach, off + wide + c.outerDiameter);
      if (c.type === 'strapon') for (const q of c.components) bounds(q, c.radialOffset);
    }
  };
  for (const p of main) bounds(p, 0);
  // the side view and the back view stand next to each other, above the table
  const gap = 34, sheetW = W - 2 * M - 40 - gap, viewH = 116, s = SCALES.find((k) => (mm(long) + 2 * mm(reach)) * k <= sheetW && 2 * mm(reach) * k <= viewH) ?? 1 / 200;
  const X0 = M + 24, cy = 92, X = (x: number) => X0 + mm(x - front) * s, Y = (y: number) => cy - mm(y) * s, bx = X(end) + gap + mm(reach) * s;
  const line = (x1: number, y1: number, x2: number, y2: number, c = 'd') => `<line x1="${f(x1)}" y1="${f(y1)}" x2="${f(x2)}" y2="${f(y2)}" class="${c}"/>`;
  const text = (x: number, y: number, t: string, c = 't', anchor = 'middle') => `<text x="${f(x)}" y="${f(y)}" class="${c}" text-anchor="${anchor}">${esc(t)}</text>`;
  const dimH = (x1: number, x2: number, y: number, t: string) => line(x1, y, x2, y) + `<path class="a" d="M${f(x1)} ${f(y)}l2.4 -.7v1.4zM${f(x2)} ${f(y)}l-2.4 -.7v1.4z"/>` + (x2 - x1 > t.length * 1.75 + 2 ? text((x1 + x2) / 2, y - 1.2, t) : `<text transform="translate(${f((x1 + x2) / 2 + 1)} ${f(y + 2)}) rotate(90)" class="t">${esc(t)}</text>`);
  const dimV = (x: number, y1: number, y2: number, t: string) => line(x, y1, x, y2) + `<path class="a" d="M${f(x)} ${f(y1)}l-.7 2.4h1.4zM${f(x)} ${f(y2)}l-.7 -2.4h1.4z"/><text transform="translate(${f(x - 1.2)} ${f((y1 + y2) / 2)}) rotate(-90)" class="t" text-anchor="middle">${esc(t)}</text>`;

  let side = '', back = '';
  const draw = (p: Parent, off: number, sides: number[]) => {
    const x0 = a.layout[p.id]!.x, pts = profile(p, 48);
    const fins = p.children.filter((c) => c.type === 'fins');
    for (const k of sides) {
      const o = off * k;
      for (const c of fins) {
        if (c.type !== 'fins') continue;
        const x = a.parts.find((q) => q.id === c.id)!.x, R = parentRadius(p, Math.min(Math.max(x - x0 + c.rootChord / 2, 0), p.length)), out = finOutline(c);
        if (c.glide === 'fin' || (above && !c.glide && c.count === 1)) { const t = c.thickness / 2; side += `<path class="s" d="M${f(X(x))} ${f(Y(o + t))}H${f(X(x + c.rootChord))}V${f(Y(o - t))}H${f(X(x))}Z"/>`; continue; } // edge on, from above: the upright fin, and the pylon of an engine pod
        for (const u of [1, -1]) side += `<path class="s" d="M${out.map(([px, py]) => `${f(X(x + px))} ${f(Y(o + u * (R + py)))}`).join('L')}Z"/>`;
      }
      side += `<path class="s" d="M${[...pts.map(([x, q]) => [x, o + q] as const), ...[...pts].reverse().map(([x, q]) => [x, o - q] as const)].map(([x, y]) => `${f(X(x0 + x))} ${f(Y(y))}`).join('L')}Z"/>`;
    }
    for (const c of p.children) if (c.type === 'strapon') for (const q of c.components) draw(q, c.radialOffset, c.count >= 2 ? [1, -1] : [above ? Math.cos(((c.angle ?? 0) * Math.PI) / 180) : 1]);
  };
  for (const p of main) draw(p, 0, [1]);
  // from behind: every fin and strap-on round the body
  const rear = (p: Parent, cx: number, cz: number, turn: number) => {
    const R = Math.max(...profile(p, 12).map((q) => q[1]));
    for (const c of p.children) {
      if (c.type === 'fins') for (let k = 0; k < c.count; k++) { const w = (((c.angle ?? 0) + (360 * k) / c.count + (c.glide && c.glide !== 'fin' ? (k ? -1 : 1) * (c.dihedral ?? 0) : 0)) * Math.PI) / 180 + turn, L = finSpan(c), t = c.thickness / 2, q = (u: number, v: number) => `${f(bx - mm(cx + u * Math.cos(w) - v * Math.sin(w)) * s)} ${f(cy - mm(cz + u * Math.sin(w) + v * Math.cos(w)) * s)}`; back += `<path class="s" d="M${q(R * 0.9, t)}L${q(R + L, t)}L${q(R + L, -t)}L${q(R * 0.9, -t)}Z"/>`; }
      if (c.type === 'tubefins') for (let k = 0; k < c.count; k++) { const w = (((c.angle ?? 0) + (360 * k) / c.count) * Math.PI) / 180 + turn, l = R + c.outerDiameter / 2; back += `<circle class="s" cx="${f(bx - mm(cx + l * Math.cos(w)) * s)}" cy="${f(cy - mm(cz + l * Math.sin(w)) * s)}" r="${f((mm(c.outerDiameter) / 2) * s)}"/>`; }
      if (c.type === 'strapon') for (let k = 0; k < c.count; k++) { const w = (((c.angle ?? 0) + (360 * k) / c.count) * Math.PI) / 180 + turn; for (const q of c.components) rear(q, cx + c.radialOffset * Math.cos(w), cz + c.radialOffset * Math.sin(w), w); }
    }
    back += `<circle class="s" cx="${f(bx - mm(cx) * s)}" cy="${f(cy - mm(cz) * s)}" r="${f(mm(R) * s)}"/>`;
  };
  for (const p of main) rear(p, 0, 0, 0);

  const yB = cy + mm(reach) * s;
  let dims = '', rows = '';
  main.forEach((p, i) => {
    const x0 = a.layout[p.id]!.x, x1 = x0 + p.length, mid = X((x0 + x1) / 2), top = cy - mm(reach) * s - 9 - (i % 2) * 7;
    dims += line(X(x0), Y(0) + 1, X(x0), yB + 13, 'e') + dimH(X(x0), X(x1), yB + 11, d1(p.length));
    dims += line(mid, Y(parentRadius(p, p.length / 2)), mid, top + 2.6, 'e') + `<circle cx="${f(mid)}" cy="${f(top)}" r="2.6" class="b"/>` + text(mid, top + 1.05, String(i + 1));
  });
  dims += line(X(a.length), Y(0) + 1, X(a.length), yB + 27, 'e') + line(X(0), yB + 13, X(0), yB + 27, 'e') + dimH(X(0), X(a.length), yB + 25, `${d1(a.length)} overall`);
  dims += line(X(end) + 1, Y(reach), X(end) + 12, Y(reach), 'e') + line(X(end) + 1, Y(-reach), X(end) + 12, Y(-reach), 'e') + dimV(X(end) + 10, Y(reach), Y(-reach), above ? `${d1(2 * reach)} wide` : `⌀ ${d1(2 * reach)}`);
  const mark = (x: number, name: string, cls: string, up: number) => `<g class="${cls}"><circle cx="${f(X(x))}" cy="${cy}" r="2.2"/><path d="M${f(X(x) - 3.4)} ${cy}h6.8M${f(X(x))} ${cy - 3.4}v6.8"/></g>` + text(X(x), cy + up, name, 'n m');
  dims += mark(a.cg, 'CG', 'g', -4.6) + (Number.isFinite(a.cp) ? mark(a.cp, 'CP', 'p', 6.8) : '');

  const kinds: Record<string, string> = { nose: 'Nose cone', tube: 'Body tube', transition: 'Transition' }, ty = 196, cols = [M + 4, M + 14, M + 74, M + 104, M + 128, M + 156], shown = main.slice(0, 13);
  ['No.', 'Part', 'Kind', 'Starts', 'Length', 'Diameter'].forEach((h, i) => { rows += text(cols[i]!, ty, h, 'h', 'start'); });
  rows += line(M + 4, ty + 2, M + 190, ty + 2);
  shown.forEach((p, i) => { const y = ty + 7 + i * 5.6, w = p.type === 'transition' ? `${d1(p.foreDiameter)} to ${d1(p.aftDiameter)}` : d1(p.type === 'nose' ? p.baseDiameter : p.outerDiameter); [String(i + 1), p.name.slice(0, 34), kinds[p.type]!, d1(a.layout[p.id]!.x), d1(p.length), w].forEach((t, k) => { rows += text(cols[k]!, y, t, 't', 'start'); }); });
  const fins = main.flatMap((p) => p.children).filter((c) => c.type === 'fins'), fx = [M + 206, M + 250, M + 266, M + 282, M + 298, M + 316];
  if (fins.length) {
    ['Fins', 'Count', 'Root', 'Tip', 'Span', 'Thickness'].forEach((h, i) => { rows += text(fx[i]!, ty, h, 'h', 'start'); });
    rows += line(M + 206, ty + 2, W - M - 62, ty + 2);
    fins.slice(0, 6).forEach((c, i) => { if (c.type === 'fins') [c.name.slice(0, 24), String(c.count), d1(c.rootChord), c.shape === 'elliptical' || c.shape === 'freeform' ? 'curved' : d1(c.tipChord), d1(finSpan(c)), String(+mm(c.thickness).toFixed(2))].forEach((t, k) => { rows += text(fx[k]!, ty + 7 + i * 5.6, t, 't', 'start'); }); });
  }
  const facts: Array<[string, string]> = [['Weight with motor', `${(a.mass * 1000).toFixed(0)} g`], ['CG from the nose tip', d1(a.cg)], ['CP from the nose tip', d1(a.cp)], ['Stability', `${a.margin.toFixed(2)} calibers`]];
  facts.forEach(([k, v], i) => { rows += text(M + 206, 249 + i * 5.6, k, 't', 'start') + text(M + 282, 249 + i * 5.6, v, 'n', 'end'); });
  const tx = W - M - 92, tyy = H - M - 28;
  const block = `<rect x="${tx}" y="${tyy}" width="92" height="28" class="f"/>${line(tx, tyy + 14, tx + 92, tyy + 14, 'k')}${line(tx + 31, tyy + 14, tx + 31, tyy + 28, 'k')}${line(tx + 62, tyy + 14, tx + 62, tyy + 28, 'k')}` + text(tx + 4, tyy + 9, r.name.slice(0, 36), 'T', 'start')
    + text(tx + 3, tyy + 18.4, 'Scale (A3)', 'h', 'start') + text(tx + 3, tyy + 24.6, scaleName(s), 'n', 'start') + text(tx + 34, tyy + 18.4, 'Sizes in', 'h', 'start') + text(tx + 34, tyy + 24.6, 'mm', 'n', 'start') + text(tx + 65, tyy + 18.4, date ? 'Date' : 'Drawn with', 'h', 'start') + text(tx + 65, tyy + 24.6, date || 'Trajectory', 'n', 'start');
  return `<?xml version="1.0" encoding="UTF-8"?>\n<svg xmlns="http://www.w3.org/2000/svg" width="${W}mm" height="${H}mm" viewBox="0 0 ${W} ${H}"><title>${esc(r.name)}: design drawing</title>\n<style>text{font-family:"IBM Plex Sans",Arial,Helvetica,sans-serif;fill:#111}.t{font-size:3.1px}.n{font-size:3.4px;font-weight:600}.m{paint-order:stroke;stroke:#fff;stroke-width:1.2px}.h{font-size:2.7px;fill:#555}.T{font-size:5px;font-weight:600}.s{fill:#fff;stroke:#111;stroke-width:.35;stroke-linejoin:round}.d,.k{stroke:#111;stroke-width:.18}.e{stroke:#777;stroke-width:.13}.c{stroke:#555;stroke-width:.15;stroke-dasharray:6 1.2 1.2 1.2}.a{fill:#111}.b{fill:#fff;stroke:#111;stroke-width:.2}.f{fill:none;stroke:#111;stroke-width:.35}.g *{fill:none;stroke:#1f4fa3;stroke-width:.4}.p *{fill:none;stroke:#b3261e;stroke-width:.4}</style>\n`
    + `<rect width="${W}" height="${H}" fill="#fff"/><rect x="${M}" y="${M}" width="${W - 2 * M}" height="${H - 2 * M}" class="f"/>\n${side}\n${back}\n${line(X(0) - 6, cy, X(end) + 6, cy, 'c')}${line(bx - mm(reach) * s - 5, cy, bx + mm(reach) * s + 5, cy, 'c')}${line(bx, cy - mm(reach) * s - 5, bx, cy + mm(reach) * s + 5, 'c')}${text(bx, yB + 11, 'From behind', 'h')}\n${dims}\n${rows}\n${block}\n</svg>\n`;
}
