import { outlineSvg } from './drawing';
import { analyze } from './analysis';
import { finOutline, finSpan, parentRadius, profile } from './geometry';
import { isGlider } from './glider';
import { glideGuide } from './gliderguide';
import { getMaterial, type Child, type FinSet, type Parent, type Rocket } from './model';

/**
 * A written and drawn guide to making the rocket: first for real (cutting, turning, gluing), then in a 3D modelling program. Every size comes from
 * the design. Coordinates use one convention everywhere: the rocket's axis is the X axis, the nose tip is the origin and X grows toward the tail;
 * Y is the distance out from the axis. Sizes are in millimetres, with inches next to them.
 */

export type CadApp = 'fusion' | 'solidworks' | 'onshape' | 'freecad';
export const CAD_APPS: Array<{ id: CadApp; name: string }> = [
  { id: 'fusion', name: 'Fusion 360' }, { id: 'solidworks', name: 'SolidWorks' }, { id: 'onshape', name: 'Onshape' }, { id: 'freecad', name: 'FreeCAD' },
];

interface Words { name: string; profilePlane: string; endPlane: string; sketch: string; revolve: string; extrude: string; shell: string; pattern: string; offsetPlane: string; importDxf: string; spline: string; symmetric: string; join: string; axis: string }
const WORDS: Record<CadApp, Words> = {
  fusion: { name: 'Fusion 360', profilePlane: 'the XY plane', endPlane: 'the YZ plane', sketch: 'Create Sketch', revolve: 'Create → Revolve', extrude: 'Create → Extrude', shell: 'Modify → Shell', pattern: 'Create → Pattern → Circular Pattern', offsetPlane: 'Construct → Offset Plane', importDxf: 'Insert → Insert DXF', spline: 'Create → Spline → Fit Point Spline', symmetric: 'Direction: Symmetric, with “Whole length” ticked', join: 'Operation: Join', axis: 'the X axis (in the browser: Origin → X)' },
  solidworks: { name: 'SolidWorks', profilePlane: 'the Front Plane (it holds X and Y)', endPlane: 'the Right Plane (it holds Y and Z)', sketch: 'Sketch → Sketch', revolve: 'Features → Revolved Boss/Base', extrude: 'Features → Extruded Boss/Base', shell: 'Features → Shell', pattern: 'Features → Linear Pattern → Circular Pattern', offsetPlane: 'Features → Reference Geometry → Plane', importDxf: 'File → Open the DXF, then copy its sketch into your part', spline: 'Sketch → Spline', symmetric: 'Direction: Mid Plane', join: 'Merge result ticked', axis: 'the X axis (a centreline drawn along X, or the Origin axis)' },
  onshape: { name: 'Onshape', profilePlane: 'the Top plane (it holds X and Y)', endPlane: 'the Right plane (it holds Y and Z)', sketch: 'Sketch', revolve: 'Revolve', extrude: 'Extrude', shell: 'Shell', pattern: 'Circular pattern', offsetPlane: 'Plane (offset from a plane)', importDxf: 'Insert the DXF with the “Insert file” button (+) in a Part Studio, then use its sketch', spline: 'Spline', symmetric: 'Symmetric', join: 'New or Add', axis: 'the X axis (the line you drew along X)' },
  freecad: { name: 'FreeCAD', profilePlane: 'the XY_Plane', endPlane: 'the YZ_Plane', sketch: 'Part Design → Create sketch', revolve: 'Part Design → Revolution', extrude: 'Part Design → Pad', shell: 'Part Design → Thickness', pattern: 'Part Design → PolarPattern', offsetPlane: 'Part Design → Create a datum plane (attachment offset)', importDxf: 'File → Import the DXF, then use its lines in a sketch', spline: 'Sketcher → B-spline by knots (or short lines)', symmetric: '“Symmetric to plane” ticked', join: 'Pad onto the body', axis: 'the X axis of the sketch (H_Axis)' },
};

export interface Dim { label: string; value: string }
export interface GuideTable { title: string; head: string[]; rows: string[][]; csvName: string }
export interface GuidePart {
  id: string; group: string; title: string; kind: string; qty: number; summary: string;
  svg: string; dims: Dim[]; table?: GuideTable; dxf?: { name: string; text: string }; /** the same outline as an SVG at true size */ outline?: { name: string; text: string }; real: string[]; cad: string[];
}
export interface StationRow { name: string; kind: string; from: string; to: string; length: string }
export interface Guide {
  app: Words; overviewSvg: string; stations: StationRow[]; parts: GuidePart[];
  setup: { real: string[]; cad: string[] };
  total: { length: string; diameter: string; parts: number };
}

// ---------- number words ----------
const MM = 1000;
const mmOf = (m: number) => m * MM;
const fmt = (v: number) => String(+v.toFixed(2));
const D = (m: number) => `${fmt(mmOf(m))} mm (${(m * 39.3701).toFixed(3)} in)`;
const mmOnly = (m: number) => fmt(mmOf(m));
const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;');
const deg = (v: number) => `${fmt(v)}°`;
const kids = (p: Parent) => p.children;

// ---------- drawing helpers (all drawings use CSS classes from the stylesheet so they follow light and dark mode) ----------
const f = (n: number) => n.toFixed(1);
function dimH(x1: number, x2: number, y: number, text: string, up = false): string {
  const ty = up ? y - 4 : y + 12;
  return `<g class="gd-dim"><line x1="${f(x1)}" y1="${f(y)}" x2="${f(x2)}" y2="${f(y)}"/><line x1="${f(x1)}" y1="${f(y - 4)}" x2="${f(x1)}" y2="${f(y + 4)}"/><line x1="${f(x2)}" y1="${f(y - 4)}" x2="${f(x2)}" y2="${f(y + 4)}"/><text x="${f((x1 + x2) / 2)}" y="${f(ty)}" text-anchor="middle">${esc(text)}</text></g>`;
}
function dimV(x: number, y1: number, y2: number, text: string, left = false): string {
  const tx = left ? x - 6 : x + 6;
  return `<g class="gd-dim"><line x1="${f(x)}" y1="${f(y1)}" x2="${f(x)}" y2="${f(y2)}"/><line x1="${f(x - 4)}" y1="${f(y1)}" x2="${f(x + 4)}" y2="${f(y1)}"/><line x1="${f(x - 4)}" y1="${f(y2)}" x2="${f(x + 4)}" y2="${f(y2)}"/><text transform="translate(${f(tx)} ${f((y1 + y2) / 2)}) rotate(-90)" text-anchor="middle" dy="${left ? -1 : 9}">${esc(text)}</text></g>`;
}
const wrap = (w: number, h: number, body: string, label: string) =>
  `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${w} ${h}" class="gd-svg" role="img" aria-label="${esc(label)}">${body}</svg>`;

/** A body part drawn from the side (outer shape filled, axis dashed), with its length and widest width dimensioned. Returns the SVG plus how it maps. */
function sideProfile(p: Parent, label: string, wall?: number): string {
  const W = 600, H = 200, padL = 56, padR = 60, padT = 34, padB = 46;
  const L = p.length;
  const rMax = Math.max(...profile(p, 40).map((q) => q[1]), 1e-6);
  const s = Math.min((W - padL - padR) / L, (H - padT - padB) / (2 * rMax));
  const cy = padT + rMax * s;
  const X = (x: number) => padL + x * s, Y = (r: number) => cy - r * s;
  const pts = profile(p, 40);
  const top = pts.map(([x, r]) => `${f(X(x))},${f(Y(r))}`);
  const bot = [...pts].reverse().map(([x, r]) => `${f(X(x))},${f(Y(-r))}`);
  let ring = '';
  if (p.type === 'tube' && wall) {
    const r = p.outerDiameter / 2 - wall;
    ring = `<rect x="${f(X(0))}" y="${f(Y(r))}" width="${f(L * s)}" height="${f(2 * r * s)}" class="gd-hole"/>`;
  }
  return wrap(W, H,
    `<polygon points="${[...top, ...bot].join(' ')}" class="gd-shape"/>${ring}<line x1="${f(padL - 14)}" y1="${f(cy)}" x2="${f(W - padR + 14)}" y2="${f(cy)}" class="gd-axis"/>` +
    dimH(X(0), X(L), H - padB + 20, `length ${mmOnly(L)} mm`) +
    dimV(X(L) + 22, Y(rMax), Y(-rMax), `widest ⌀ ${mmOnly(2 * rMax)} mm`),
    label);
}

/** The fin outline with root, tip, span and sweep dimensioned. */
function finSvg(fin: FinSet): string {
  const pts = finOutline(fin).map(([x, y]) => [mmOf(x), mmOf(y)] as [number, number]);
  const xs = pts.map((p) => p[0]), ys = pts.map((p) => p[1]);
  const minX = Math.min(...xs), maxX = Math.max(...xs), spanMm = Math.max(...ys, 1);
  const W = 600, H = 230, padL = 70, padR = 30, padT = 30, padB = 54;
  const s = Math.min((W - padL - padR) / Math.max(maxX - minX, 1), (H - padT - padB) / spanMm);
  const X = (x: number) => padL + (x - minX) * s, Y = (y: number) => H - padB - y * s;
  const trap = !fin.shape || fin.shape === 'trapezoid';
  let body = `<polygon points="${pts.map(([x, y]) => `${f(X(x))},${f(Y(y))}`).join(' ')}" class="gd-shape"/>`;
  body += `<line x1="${f(X(0))}" y1="${f(Y(0))}" x2="${f(X(fin.rootChord * MM))}" y2="${f(Y(0))}" class="gd-root"/><text x="${f(X(fin.rootChord * MM / 2))}" y="${f(Y(0) - 6)}" text-anchor="middle" class="gd-note">glued to the body here</text>`;
  body += dimH(X(0), X(fin.rootChord * MM), Y(0) + 22, `root ${mmOnly(fin.rootChord)} mm`);
  body += dimV(X(minX) - 14, Y(0), Y(spanMm), `span ${fmt(spanMm)} mm`, true);
  if (trap) {
    body += dimH(X(fin.sweep * MM), X((fin.sweep + fin.tipChord) * MM), Y(spanMm) - 8, `tip ${mmOnly(fin.tipChord)} mm`, true);
    if (fin.sweep > 1e-6) body += `<g class="gd-dim"><line x1="${f(X(0))}" y1="${f(Y(spanMm))}" x2="${f(X(fin.sweep * MM))}" y2="${f(Y(spanMm))}" stroke-dasharray="3 3"/></g>` + dimH(X(0), X(fin.sweep * MM), Y(spanMm) + 14, `sweep ${mmOnly(fin.sweep)}`, false);
  }
  body += `<text x="${padL}" y="${H - 6}" class="gd-note">${esc(fin.name)}: ${fin.glide === 'fin' ? 'one' : fin.glide ? 'two halves' : `${fin.count} fins`}, ${mmOnly(fin.thickness)} mm thick. Front of the rocket is to the left.</text>`;
  return wrap(W, H, body, `Fin outline for ${fin.name}`);
}

/** A flat ring or tube seen end-on, with outside and inside widths. */
function endSvg(od: number, id: number, label: string): string {
  const W = 300, H = 190, r = 62, cx = 100, cy = 92;
  const k = od > 0 ? r / (od / 2) : 1;
  let body = `<circle cx="${cx}" cy="${cy}" r="${f(od / 2 * k)}" class="gd-shape"/>`;
  if (id > 0) body += `<circle cx="${cx}" cy="${cy}" r="${f(id / 2 * k)}" class="gd-hole"/>`;
  body += `<line x1="${cx - r - 6}" y1="${cy}" x2="${cx + r + 6}" y2="${cy}" class="gd-axis"/>`;
  body += dimH(cx - r, cx + r, cy + r + 16, `outside ⌀ ${mmOnly(od)} mm`);
  if (id > 0) body += `<text x="${cx + r + 22}" y="${cy - 6}" class="gd-note">inside ⌀ ${mmOnly(id)} mm</text><text x="${cx + r + 22}" y="${cy + 10}" class="gd-note">wall ${fmt(mmOf((od - id) / 2))} mm</text>`;
  return wrap(W, H, body, label);
}

/** Where a part sits: the whole body tube drawn from the side with the part's stretch highlighted. */
function placeSvg(host: Parent, hostX: number, from: number, to: number, label: string): string {
  const W = 600, H = 150, padL = 36, padR = 36, padT = 30, padB = 50;
  const L = host.length;
  const rMax = Math.max(...profile(host, 20).map((q) => q[1]), 1e-6);
  const s = Math.min((W - padL - padR) / L, (H - padT - padB) / (2 * rMax));
  const cy = padT + rMax * s;
  const X = (x: number) => padL + (x - hostX) * s, Y = (r: number) => cy - r * s;
  const pts = profile(host, 30);
  const poly = [...pts.map(([x, r]) => `${f(X(hostX + x))},${f(Y(r))}`), ...[...pts].reverse().map(([x, r]) => `${f(X(hostX + x))},${f(Y(-r))}`)].join(' ');
  const a = Math.max(from, hostX), b = Math.min(to, hostX + L);
  let body = `<polygon points="${poly}" class="gd-shape"/>`;
  body += `<rect x="${f(X(a))}" y="${f(cy - rMax * s * 0.8)}" width="${f(Math.max((b - a) * s, 2))}" height="${f(rMax * s * 1.6)}" class="gd-mark"/>`;
  body += `<line x1="${padL - 10}" y1="${f(cy)}" x2="${W - padR + 10}" y2="${f(cy)}" class="gd-axis"/>`;
  body += dimH(X(hostX), X(a), H - padB + 18, `${fmt(mmOf(a - hostX))} mm from the front of this body part`);
  if (b - a > 0.0005) body += dimH(X(a), X(b), H - padB + 36, `${fmt(mmOf(b - a))} mm long`);
  return wrap(W, H, body, label);
}

// ---------- the guide ----------
const csvOf = (t: GuideTable) => [t.head, ...t.rows].map((r) => r.map((c) => `"${c.replace(/"/g, '""')}"`).join(',')).join('\r\n');
export const tableCsv = csvOf;

/** A closed outline as a DXF of straight lines, in millimetres (Fusion 360, SolidWorks, Onshape and FreeCAD all read it). */
export function toDxf(loops: Array<Array<[number, number]>>): string {
  const out = ['0', 'SECTION', '2', 'HEADER', '9', '$INSUNITS', '70', '4', '0', 'ENDSEC', '0', 'SECTION', '2', 'ENTITIES'];
  for (const pts of loops) for (let i = 0; i < pts.length; i++) {
    const a = pts[i]!, b = pts[(i + 1) % pts.length]!;
    if (Math.hypot(a[0] - b[0], a[1] - b[1]) < 1e-9) continue;
    out.push('0', 'LINE', '8', '0', '10', a[0].toFixed(4), '20', a[1].toFixed(4), '30', '0', '11', b[0].toFixed(4), '21', b[1].toFixed(4), '31', '0');
  }
  out.push('0', 'ENDSEC', '0', 'EOF');
  return out.join('\r\n');
}

/** A curved outline as a DXF: one smooth spline through the curve's points, then straight lines for the base and the axis. A spline revolves into one smooth surface, where a ladder of short lines would leave a ring at every joint. */
export function toDxfSmooth(curve: Array<[number, number]>, back: Array<[number, number]>): string {
  const out = ['0', 'SECTION', '2', 'HEADER', '9', '$INSUNITS', '70', '4', '0', 'ENDSEC', '0', 'SECTION', '2', 'ENTITIES'];
  out.push('0', 'SPLINE', '8', '0', '70', '8', '71', '3', '72', '0', '73', '0', '74', String(curve.length));
  for (const [x, y] of curve) out.push('11', x.toFixed(4), '21', y.toFixed(4), '31', '0');
  const ring = [curve[curve.length - 1]!, ...back, curve[0]!];
  for (let i = 0; i + 1 < ring.length; i++) {
    const a = ring[i]!, b = ring[i + 1]!;
    if (Math.hypot(a[0] - b[0], a[1] - b[1]) < 1e-9) continue;
    out.push('0', 'LINE', '8', '0', '10', a[0].toFixed(4), '20', a[1].toFixed(4), '30', '0', '11', b[0].toFixed(4), '21', b[1].toFixed(4), '31', '0');
  }
  out.push('0', 'ENDSEC', '0', 'EOF');
  return out.join('\r\n');
}

const SHAPE_NAME: Record<string, string> = { conical: 'conical (a straight cone)', ogive: 'ogive', ellipsoid: 'ellipsoid', parabolic: 'parabolic', power: 'power series', haack: 'Haack series' };
const shapeNote = (p: { shape?: string; param?: number }) => `${SHAPE_NAME[p.shape ?? 'conical'] ?? p.shape}${p.shape === 'ogive' || p.shape === 'parabolic' || p.shape === 'power' || p.shape === 'haack' ? `, shape value ${fmt(p.param ?? 0)}` : ''}`;

export function buildGuide(rocket: Rocket, app: CadApp = 'fusion'): Guide {
  const W = WORDS[app];
  const a = analyze(rocket);
  const parts: GuidePart[] = [];
  const stations: StationRow[] = [];
  const many = rocket.stages.length > 1;

  const addParent = (p: Parent, ctx: { group: string; label: string; ox: number; mult: number; setTop?: number; next?: Parent }) => {
    const lay = a.layout[p.id] ?? { x: 0, length: p.length };
    const x0 = lay.x;                        // from the nose tip of the whole rocket
    const lx = x0 - ctx.ox;                  // from the front of this set (0 for the main body)
    const here = (x: number) => x - ctx.ox;  // a position in this set's own coordinates
    const name = ctx.label ? `${ctx.label}: ${p.name}` : p.name;
    const mat = getMaterial(p.material).name;
    const base = { id: p.id, group: ctx.group };
    const next = ctx.next;
    stations.push({ name, kind: p.type === 'nose' ? 'Nose cone' : p.type === 'tube' ? 'Body tube' : 'Transition', from: `${fmt(mmOf(lx))}`, to: `${fmt(mmOf(lx + p.length))}`, length: `${fmt(mmOf(p.length))}` });

    if (p.type === 'tube') {
      const id = p.outerDiameter - 2 * p.thickness;
      parts.push({
        ...base, title: name, kind: 'Body tube', qty: ctx.mult,
        summary: `A straight tube ${D(p.length)} long. It starts ${D(lx)} behind the ${ctx.setTop === undefined ? 'nose tip' : 'front of its set'}.`,
        svg: sideProfile(p, `Side view of ${name}`, p.thickness) + endSvg(p.outerDiameter, id, `End view of ${name}`),
        dims: [
          { label: 'Length', value: D(p.length) }, { label: 'Outside diameter', value: D(p.outerDiameter) }, { label: 'Inside diameter', value: D(id) }, { label: 'Wall thickness', value: D(p.thickness) },
          { label: 'Starts (from nose tip' + (ctx.setTop === undefined ? '' : ' of its set') + ')', value: D(lx) }, { label: 'Ends', value: D(lx + p.length) }, { label: 'Material', value: mat },
        ],
        real: [
          `Get a ${mat.toLowerCase()} tube ${mmOnly(p.outerDiameter)} mm outside and ${mmOnly(id)} mm inside (${fmt(mmOf(p.thickness))} mm wall). Standard sizes are close to this: check the real tube you buy and use its measured sizes.`,
          `Mark ${mmOnly(p.length)} mm along the tube. Wrap a sheet of paper round it with one straight edge on the line, so the paper edge draws a line that is square to the tube.`,
          `Cut along the line with a tube cutter or a fine saw, turning the tube as you cut. Sand the end flat on sandpaper laid on a flat table, then check with a square.`,
          p.children.some((c) => c.type === 'fins') ? 'Mark the fin lines before anything goes inside: use the marking guide in the build sheet to put one line along the tube for each fin.' : 'Test-fit the parts that slide into it before gluing anything: the nose shoulder should go in by hand with no rattle.',
        ],
        cad: [
          `Put ${W.endPlane} at the nose-tip origin. Use ${W.offsetPlane} to make a plane ${mmOnly(lx)} mm along the X axis (toward the tail).`,
          `${W.sketch} on that plane. Draw two circles centred on the origin: ⌀ ${mmOnly(p.outerDiameter)} mm and ⌀ ${mmOnly(id)} mm.`,
          `${W.extrude}: pick the ring between the circles, distance ${mmOnly(p.length)} mm toward the tail (+X). ${p.filled ? 'This one is solid, so pick the whole circle.' : ''}`.trim(),
        ],
      });
    } else {
      // nose cone or transition: a curved outline you turn, print or buy
      const pts = profile(p, 24);
      const rows = pts.map(([x, r], i) => [String(i), fmt(mmOf(here(x0 + x))), fmt(mmOf(r))]);
      const closed: Array<[number, number]> = [...pts.map(([x, r]) => [mmOf(here(x0 + x)), mmOf(r)] as [number, number]), [mmOf(here(x0 + p.length)), 0], [mmOf(here(x0)), 0]];
      const isNose = p.type === 'nose';
      const sh = p.aftShoulder;
      const table: GuideTable = { title: `${name}: outline points`, head: ['#', 'X from ' + (ctx.setTop === undefined ? 'nose tip' : 'set front') + ' (mm)', 'Radius Y (mm)'], rows, csvName: `${name} profile.csv` };
      const baseD = isNose ? p.baseDiameter : p.aftDiameter;
      const dims: Dim[] = [
        { label: 'Length', value: D(p.length) },
        ...(isNose ? [{ label: 'Diameter at the base', value: D(p.baseDiameter) }] : [{ label: 'Diameter at the front', value: D(p.foreDiameter) }, { label: 'Diameter at the back', value: D(p.aftDiameter) }]),
        { label: 'Shape', value: isNose ? shapeNote(p) : shapeNote({ shape: p.shape ?? 'conical', param: p.param }) },
        { label: 'Wall thickness', value: p.filled ? 'solid (no hollow)' : D(p.thickness) },
        { label: 'Starts', value: D(lx) }, { label: 'Ends', value: D(lx + p.length) }, { label: 'Material', value: mat },
      ];
      if (sh) dims.push({ label: 'Shoulder (the part that slides into the next part)', value: `${D(sh.length)} long, ${D(sh.diameter)} across, ${D(sh.thickness)} wall` });
      const gap = sh && next && next.type === 'tube' ? next.outerDiameter - 2 * next.thickness - sh.diameter : null;
      parts.push({
        ...base, title: name, kind: isNose ? 'Nose cone' : 'Transition', qty: ctx.mult,
        summary: isNose ? `The front of the rocket: ${D(p.length)} long and ${D(p.baseDiameter)} wide at its base. Shape: ${shapeNote(p)}.` : `A step from ${D(p.foreDiameter)} to ${D(p.aftDiameter)} over ${D(p.length)}. Shape: ${shapeNote({ shape: p.shape ?? 'conical', param: p.param })}.`,
        svg: sideProfile(p, `Side view of ${name}`),
        dims, table, dxf: { name: `${name} profile.dxf`, text: toDxfSmooth(profile(p, 48).map(([x, r]) => [mmOf(here(x0 + x)), mmOf(r)] as [number, number]), closed.slice(pts.length)) },
        outline: { name: `${name} profile.svg`, text: outlineSvg([[...profile(p, 96).map(([x, r]) => [mmOf(x), mmOf(r)] as [number, number]), ...profile(p, 96).reverse().map(([x, r]) => [mmOf(x), -mmOf(r)] as [number, number])]], `${name} from the side at true size`) },
        real: [
          `Easiest: buy a ready-made ${isNose ? 'nose cone' : 'transition'} with these measurements (${mmOnly(p.length)} mm long, ${mmOnly(baseD)} mm base) in the shape “${isNose ? shapeNote(p) : shapeNote({ shape: p.shape ?? 'conical', param: p.param })}”. Check the real part against the table before you buy.`,
          `To 3D print it: download the outline (DXF) and revolve it in a 3D program (see the 3D steps), or use the nose-cone shape in your slicer's model library. Print with the tip pointing up, or the base on the bed with supports if your printer needs them. A wall of ${p.filled ? 'solid fill' : `${fmt(mmOf(p.thickness))} mm`} is used in this design.`,
          'To turn it by hand (wood or foam): cut a blank a little longer than the part. Mark a station every few millimetres along it, as in the table, and turn or sand each station down to the diameter (twice the radius) shown. Check the shape often against a printed outline.',
          sh ? `The shoulder is ${D(sh.diameter)} across. ${gap !== null ? (gap >= 0.0002 && gap <= 0.0012 ? `That leaves a gap of about ${fmt(mmOf(gap))} mm to the inside of the tube: a good slip fit.` : gap < 0 ? `That is ${fmt(-mmOf(gap))} mm too wide to fit inside the tube (${D(next!.type === 'tube' ? next!.outerDiameter - 2 * next!.thickness : 0)} inside). Make the shoulder smaller.` : `The tube is ${fmt(mmOf(gap))} mm wider inside than the shoulder: wrap tape round the shoulder to build it up for a snug but sliding fit.`) : 'Check that it slides into the tube with a little play.'}` : 'Sand the base flat and square so it sits level on the tube.',
          isNose ? 'Fill and sand the seam, prime and paint. A smooth nose lowers drag.' : 'Sand the joints smooth where it meets the tubes so the air flows over it.',
        ],
        cad: [
          `Download the DXF below (or type the table's points yourself). In a ${W.sketch.toLowerCase()} on ${W.profilePlane}, bring it in: ${W.importDxf}. The outline lies along the X axis with the front of the part at X = ${mmOnly(lx)} mm and the straight edge on the axis (Y = 0).`,
          `Typing it yourself instead: draw a line along the axis from X = ${mmOnly(lx)} to X = ${mmOnly(lx + p.length)}, a short line up to the base radius ${fmt(mmOf(baseD / 2))} mm at the back, then ${W.spline} through the points in the table back to the front. Close the shape.`,
          `${W.revolve}: pick the closed outline, axis = ${W.axis}, 360°. You now have a solid ${isNose ? 'nose cone' : 'transition'}.`,
          p.filled ? 'This one is solid: leave it as it is.' : `${W.shell}: choose the flat face at the back, wall thickness ${fmt(mmOf(p.thickness))} mm, direction inside. It becomes a hollow cone.`,
          ...(sh ? [`Shoulder: ${W.sketch.toLowerCase()} on the back face, one circle ⌀ ${mmOnly(sh.diameter)} mm. ${W.extrude} ${mmOnly(sh.length)} mm toward the tail, ${W.join}. ${sh.thickness > 0 && !sh.capped ? `Then ${W.shell.toLowerCase()} the shoulder: wall ${fmt(mmOf(sh.thickness))} mm, removing its far end face.` : ''}`.trim()] : []),
        ],
      });
    }

    for (const c of kids(p)) addChild(p, c, ctx, lx, x0);
  };

  const addChild = (p: Parent, c: Child, ctx: { group: string; label: string; ox: number; mult: number; setTop?: number }, lx: number, x0: number) => {
    const part = a.parts.find((q) => q.id === c.id);
    const label = ctx.label ? `${ctx.label}: ${c.name}` : c.name;
    const base = { id: c.id, group: ctx.group };
    const start = part ? part.x : x0;
    const lenAlong = part ? part.length : 0;
    const sx = start - ctx.ox; // start in this set's own coordinates
    const hostEnd = x0 + p.length;
    const fromAft = hostEnd - (start + lenAlong);
    const rAtMid = parentRadius(p, Math.min(Math.max(start + lenAlong / 2 - x0, 0), p.length));
    const placeSvgHere = (len: number) => placeSvg(p, x0, start, start + len, `Where ${label} goes`);

    if (c.type === 'fins') {
      const outline = finOutline(c);
      const R = rAtMid;
      const overlap = 0.0005;
      const dxfPts = outline.map(([px, py]) => [mmOf(sx + px), mmOf(py === 0 ? R - overlap : R + py)] as [number, number]);
      const rows = outline.map(([px, py], i) => [String(i + 1), fmt(mmOf(sx + px)), fmt(mmOf(R + py)), fmt(mmOf(px)), fmt(mmOf(py))]);
      const span = finSpan(c);
      const tab = (c.tabLength ?? 0) > 0 && (c.tabHeight ?? 0) > 0;
      parts.push({
        ...base, title: label, kind: 'Fins', qty: c.count * ctx.mult,
        summary: `${c.count} fins${ctx.mult > 1 ? ` on each of ${ctx.mult} copies` : ''}, each ${D(c.rootChord)} along the body and sticking out ${D(span)}.`,
        svg: finSvg(c),
        dims: [
          { label: 'How many', value: String(c.count) }, { label: 'Root chord (along the body)', value: D(c.rootChord) },
          ...(!c.shape || c.shape === 'trapezoid' ? [{ label: 'Tip chord (outer edge)', value: D(c.tipChord) }, { label: 'Sweep (how far the tip edge is set back)', value: D(c.sweep) }] : [{ label: 'Shape', value: c.shape === 'elliptical' ? 'half an ellipse' : 'free-form outline (points in the table)' }]),
          { label: 'Span (how far it sticks out)', value: D(span) }, { label: 'Thickness', value: D(c.thickness) }, { label: 'Material', value: getMaterial(c.material).name },
          { label: 'Root front edge starts (from nose tip' + (ctx.setTop === undefined ? '' : ' of the set') + ')', value: D(sx) }, { label: 'Root back edge ends', value: D(sx + c.rootChord) },
          { label: 'Gap from the back end of the tube', value: D(Math.max(fromAft, 0)) }, { label: 'Body radius where they sit', value: D(R) },
          { label: 'Angle between fins', value: deg(360 / c.count) }, { label: 'First fin turned by', value: deg(c.angle ?? 0) },
          ...(tab ? [{ label: 'Tab that goes through the tube wall', value: `${D(c.tabLength!)} long, ${D(c.tabHeight!)} deep` }] : []),
          ...(c.cant ? [{ label: 'Twist (cant)', value: deg(c.cant) }] : []),
        ],
        table: { title: `${label}: outline points (one fin)`, head: ['#', 'X from nose tip (mm)', 'Y from the axis (mm)', 'Along the root (mm)', 'Out from the body (mm)'], rows, csvName: `${label} outline.csv` },
        dxf: { name: `${label} outline.dxf`, text: toDxf([dxfPts]) }, outline: { name: `${label} outline.svg`, text: outlineSvg([outline.map(([px, py]) => [mmOf(px), mmOf(py)] as [number, number])], `${label}, one fin at true size`) },
        real: [
          `Cut ${c.count * ctx.mult} identical fins from ${mmOnly(c.thickness)} mm ${getMaterial(c.material).name.toLowerCase()}. Print the fin template at full size from the build sheet, or draw it from the sizes above, trace it on the sheet and cut it out. Make one, then use it to trace the rest so they match.`,
          c.material === 'balsa' ? 'With balsa, keep the grain along the root edge (parallel to the body) for strength, or run it at a slant between the root and the tip for a stronger fin.' : 'Sand the faces flat and the edges clean.',
          `Round the front (leading) edge and taper the back (trailing) edge: ${c.crossSection === 'airfoil' ? 'a full airfoil section is used here (rounded at the front, tapering to a thin back)' : c.crossSection === 'square' ? 'a flat plate with square edges is used here, so sanding is optional' : 'a rounded front edge is used here'}. Leave the root edge square so it sits flat on the tube.`,
          `Mark ${c.count} lines along the tube ${deg(360 / c.count)} apart (the marking strip in the build sheet does this). The front of each root edge goes at ${D(sx)} from the ${ctx.setTop === undefined ? 'nose tip' : 'front of the set'}, which is ${D(Math.max(fromAft, 0))} from the back end of the tube.`,
          tab ? `These fins go through the wall: cut a slot in the tube for each ${D(c.tabLength!)}-long tab, glue each fin into its slot with the tab reaching the inner tube or motor tube, and glue the fillets after.` : 'Glue each fin on its line with epoxy or wood glue. Hold it square with a block or a printed jig until it sets.',
          c.filletRadius ? `Run a glue fillet along both sides of every fin root (about ${fmt(mmOf(c.filletRadius))} mm radius).` : 'Run a small fillet of glue along both sides of each root for strength.',
          'Check the alignment by looking down the tube from the back: the fins should be evenly spaced and in line with the body.',
        ],
        cad: [
          `Use ${W.sketch.toLowerCase()} on ${W.profilePlane}. Bring in the outline: ${W.importDxf}, or draw lines between the points in the table (use the columns “X from nose tip” and “Y from the axis”).`,
          `The DXF has the two root corners ${fmt(mmOf(overlap))} mm inside the tube wall. That small overlap lets the 3D program fuse the fin to the tube; with the root exactly on the tube the two only touch along a line and will not join.`,
          `${W.extrude}: pick the fin shape, ${W.symmetric}, distance ${mmOnly(c.thickness)} mm. ${W.join}, so the fin merges with the body tube.`,
          c.count > 1 ? `${W.pattern}: pick the fin, axis = ${W.axis}, quantity ${c.count}, full 360° (that is ${deg(360 / c.count)} between fins).` : 'There is one fin, so no pattern is needed.',
          c.angle ? `Turn the whole fin set by ${deg(c.angle)} about the X axis if you want the first fin where this design has it.` : 'The first fin lies in the sketch plane, on the +Y side of the body.',
          ...(c.cant ? [`The fins are twisted ${deg(c.cant)} about their own root: rotate each fin by that angle about its root line.`] : []),
        ],
      });
      if (c.glide) Object.assign(parts[parts.length - 1]!, glideGuide(c, sx, D));
    } else if (c.type === 'ring') {
      parts.push({
        ...base, title: label, kind: c.kind === 'bulkhead' ? 'Bulkhead' : c.kind === 'engineblock' ? 'Engine block' : 'Centering ring', qty: ctx.mult,
        summary: `A flat ring, ${D(c.length)} thick, ${D(c.outerDiameter)} outside, ${D(c.innerDiameter)} hole.`,
        svg: endSvg(c.outerDiameter, c.innerDiameter, `End view of ${label}`) + placeSvgHere(c.length),
        dims: [{ label: 'Outside diameter', value: D(c.outerDiameter) }, { label: 'Hole diameter', value: D(c.innerDiameter) }, { label: 'Thickness', value: D(c.length) }, { label: 'Starts', value: D(sx) }, { label: 'Ends', value: D(sx + c.length) }, { label: 'Material', value: getMaterial(c.material).name }],
        real: [`Cut it from ${getMaterial(c.material).name.toLowerCase()} ${fmt(mmOf(c.length))} mm thick: a ${mmOnly(c.outerDiameter)} mm circle with a ${mmOnly(c.innerDiameter)} mm hole in the middle. A compass cutter, a hole saw or a laser cutter all work.`, `It sits ${D(Math.max(fromAft, 0))} from the back end of the tube. Slide it in on a stick and glue it with epoxy all round.`, c.kind === 'engineblock' ? 'The engine block stops the motor from sliding forward: it must be glued firmly.' : 'Test the fit dry first: it should slide in without force.'],
        cad: [`Make a plane at X = ${mmOnly(sx)} mm (${W.offsetPlane}) from ${W.endPlane}. ${W.sketch} on it, two circles on the axis: ⌀ ${mmOnly(c.outerDiameter)} mm and ⌀ ${mmOnly(c.innerDiameter)} mm.`, `${W.extrude}: the ring between them, ${mmOnly(c.length)} mm toward the tail, new body (do not join, or it merges into the tube).`],
      });
    } else if (c.type === 'innertube') {
      parts.push({
        ...base, title: label, kind: 'Inner tube', qty: ctx.mult,
        summary: `A tube inside the body, ${D(c.length)} long, ${D(c.outerDiameter)} outside.`,
        svg: endSvg(c.outerDiameter, c.outerDiameter - 2 * c.thickness, `End view of ${label}`) + placeSvgHere(c.length),
        dims: [{ label: 'Length', value: D(c.length) }, { label: 'Outside diameter', value: D(c.outerDiameter) }, { label: 'Inside diameter', value: D(c.outerDiameter - 2 * c.thickness) }, { label: 'Wall', value: D(c.thickness) }, { label: 'Starts', value: D(sx) }, { label: 'Ends', value: D(sx + c.length) }, { label: 'Material', value: getMaterial(c.material).name }],
        real: [`Cut a ${mmOnly(c.length)} mm length of ${mmOnly(c.outerDiameter)} mm tube and sand it square.`, 'Glue a centering ring at each end so the inner tube is held in the middle of the body.'],
        cad: [`Same as a body tube: plane at X = ${mmOnly(sx)} mm, two circles ⌀ ${mmOnly(c.outerDiameter)} and ⌀ ${mmOnly(c.outerDiameter - 2 * c.thickness)} mm, ${W.extrude.toLowerCase()} ${mmOnly(c.length)} mm toward the tail as a new body.`],
      });
    } else if (c.type === 'motor') {
      parts.push({
        ...base, title: label, kind: 'Motor mount', qty: ctx.mult,
        summary: `Holds a ${c.designation || 'motor'}: ${D(c.motorDiameter)} wide and ${D(c.motorLength)} long.`,
        svg: endSvg(c.motorDiameter + 0.001, c.motorDiameter, `The motor tube for ${label}`) + placeSvgHere(c.motorLength),
        dims: [{ label: 'Motor', value: c.designation || c.name }, { label: 'Motor diameter', value: D(c.motorDiameter) }, { label: 'Motor length', value: D(c.motorLength) }, { label: 'Tube it needs (inside)', value: `${D(c.motorDiameter + 0.0005)} or a little more` }, { label: 'Starts', value: D(sx) }, { label: 'Ends', value: D(sx + c.motorLength) }],
        real: [`Use a motor mount tube whose inside is about ${fmt(mmOf(c.motorDiameter) + 0.5)} mm: the motor must slide in and out by hand with no rattle.`, `The motor is ${mmOnly(c.motorLength)} mm long. Build the mount so the back of the motor ends ${D(Math.max(fromAft, 0))} from the back end of the body tube.`, 'Glue an engine block at the front of the mount so the motor cannot push forward, and fit a retainer or tape at the back.'],
        cad: [`For the 3D model, the motor is a cylinder: ⌀ ${mmOnly(c.motorDiameter)} mm, ${mmOnly(c.motorLength)} mm long, front at X = ${mmOnly(sx)} mm. Make a circle on a plane at that X and ${W.extrude.toLowerCase()} it ${mmOnly(c.motorLength)} mm toward the tail, new body.`, 'The mount tube around it is modelled like a body tube with inside ⌀ equal to the motor plus 0.5 mm.'],
      });
    } else if (c.type === 'lug') {
      const fins = p.children.find((q): q is FinSet => q.type === 'fins');
      const ang = c.angle ?? (fins ? (fins.angle ?? 0) + 180 / fins.count : 0);
      const dist = rAtMid + c.outerDiameter / 2;
      parts.push({
        ...base, title: label, kind: 'Launch lug', qty: ctx.mult,
        summary: `A short tube on the side that guides the rocket up the launch rod: ${D(c.length)} long, ${D(c.outerDiameter - 2 * c.thickness)} inside.`,
        svg: endSvg(c.outerDiameter, c.outerDiameter - 2 * c.thickness, `End view of ${label}`) + placeSvgHere(c.length),
        dims: [{ label: 'Length', value: D(c.length) }, { label: 'Outside diameter', value: D(c.outerDiameter) }, { label: 'Inside diameter', value: D(c.outerDiameter - 2 * c.thickness) }, { label: 'Starts', value: D(sx) }, { label: 'Ends', value: D(sx + c.length) }, { label: 'Position round the body', value: `${deg(ang)} from the first fin` }, { label: 'Axis distance from the middle of the body', value: D(dist) }],
        real: [`Cut a ${mmOnly(c.length)} mm piece of tube (${mmOnly(c.outerDiameter)} mm outside). The rod must pass through freely: the inside is ${mmOnly(c.outerDiameter - 2 * c.thickness)} mm.`, `Glue it along the body ${deg(ang)} from fin 1${fins ? ' (halfway between two fins)' : ''}, with its front end ${D(sx)} from the ${ctx.setTop === undefined ? 'nose tip' : 'front of the set'}. Keep it parallel to the tube: tape a launch rod through it while the glue sets.`],
        cad: [`${W.sketch} on a plane at X = ${mmOnly(sx)} mm (${W.endPlane}). Draw a circle ⌀ ${mmOnly(c.outerDiameter)} mm centred at Y = ${fmt(mmOf(dist) * Math.cos((ang * Math.PI) / 180))} mm, Z = ${fmt(mmOf(dist) * Math.sin((ang * Math.PI) / 180))} mm, and a concentric one ⌀ ${mmOnly(c.outerDiameter - 2 * c.thickness)} mm.`, `${W.extrude}: the ring, ${mmOnly(c.length)} mm toward the tail, ${W.join}.`],
      });
    } else if (c.type === 'railbutton') {
      const fins = p.children.find((q): q is FinSet => q.type === 'fins');
      const ang = c.angle ?? (fins ? (fins.angle ?? 0) + 180 / fins.count : 0);
      parts.push({
        ...base, title: label, kind: 'Rail button', qty: c.count * ctx.mult,
        summary: `${c.count} button${c.count > 1 ? 's' : ''} that slide in the launch rail, ${D(c.outerDiameter)} across.`,
        svg: placeSvgHere(Math.max(c.separation * (c.count - 1) + c.outerDiameter, c.outerDiameter)),
        dims: [{ label: 'How many', value: String(c.count) }, { label: 'Flange diameter', value: D(c.outerDiameter) }, { label: 'Stem diameter', value: D(c.innerDiameter) }, { label: 'Stem height', value: D(c.baseHeight) }, { label: 'Flange height', value: D(c.flangeHeight) }, { label: 'Distance between buttons', value: D(c.separation) }, { label: 'First button starts', value: D(sx) }, { label: 'Position round the body', value: `${deg(ang)} from the first fin` }],
        real: ['Buy rail buttons for the rail you will use (1010 or 1515 rail buttons are the usual sizes) and check the real sizes against the table.', `Mark the line ${deg(ang)} from fin 1. Drill a small pilot hole at each button position, ${D(sx + c.outerDiameter / 2)} from the front for the first one and ${D(c.separation)} apart, and screw each button in with a little glue.`],
        cad: [`For each button, make a plane touching the tube surface at ${deg(ang)} round from the +Y side, at X = ${mmOnly(sx + c.outerDiameter / 2)} mm.`, `${W.sketch} a circle ⌀ ${mmOnly(c.innerDiameter)} mm and ${W.extrude.toLowerCase()} it ${mmOnly(c.baseHeight)} mm outward from the body (stem). Then a circle ⌀ ${mmOnly(c.outerDiameter)} mm on the top of the stem, ${W.extrude.toLowerCase()} ${mmOnly(c.flangeHeight)} mm further out (flange).`, ...(c.count > 1 ? [`Copy it ${c.count - 1} more time${c.count > 2 ? 's' : ''}, each ${mmOnly(c.separation)} mm along X.`] : [])],
      });
    } else if (c.type === 'tubefins') {
      parts.push({
        ...base, title: label, kind: 'Tube fins', qty: c.count * ctx.mult,
        summary: `${c.count} small tubes along the outside of the body that work as fins.`,
        svg: endSvg(c.outerDiameter, c.outerDiameter - 2 * c.thickness, `End view of ${label}`) + placeSvgHere(c.length),
        dims: [{ label: 'How many', value: String(c.count) }, { label: 'Length', value: D(c.length) }, { label: 'Outside diameter', value: D(c.outerDiameter) }, { label: 'Wall', value: D(c.thickness) }, { label: 'Starts', value: D(sx) }, { label: 'Distance from the middle to their axis', value: D(rAtMid + c.outerDiameter / 2) }, { label: 'Spacing round the body', value: deg(360 / c.count) }],
        real: [`Cut ${c.count} pieces of ${mmOnly(c.outerDiameter)} mm tube, ${mmOnly(c.length)} mm long. Glue each along the body at ${deg(360 / c.count)} spacing, front end at ${D(sx)}.`],
        cad: [`One tube: ${W.sketch.toLowerCase()} on a plane at X = ${mmOnly(sx)} mm with two circles ⌀ ${mmOnly(c.outerDiameter)} and ⌀ ${mmOnly(c.outerDiameter - 2 * c.thickness)} mm centred ${mmOnly(rAtMid + c.outerDiameter / 2)} mm from the axis; ${W.extrude.toLowerCase()} ${mmOnly(c.length)} mm toward the tail.`, `${W.pattern}: quantity ${c.count} about ${W.axis}.`],
      });
    } else if (c.type === 'mass') {
      parts.push({
        ...base, title: label, kind: c.kind === 'cansat' ? 'CanSat' : c.kind === 'lander' ? 'Propeller landing' : c.kind === 'ebay' ? 'Electronics bay' : c.kind ?? 'Weight', qty: ctx.mult,
        summary: `${fmt(c.mass * 1000)} g of ${c.kind === 'lander' ? 'landing kit' : c.kind === 'ebay' ? 'electronics' : c.kind ?? 'weight'}, ${D(c.length)} long.`,
        svg: placeSvgHere(c.length),
        dims: [{ label: 'Weight', value: `${fmt(c.mass * 1000)} g` }, { label: 'Length', value: D(c.length) }, { label: 'Diameter', value: D(c.diameter) }, { label: 'Starts', value: D(sx) }, { label: 'Ends', value: D(sx + c.length) }],
        real: [`Fit ${fmt(c.mass * 1000)} g of ${c.kind === 'lander' ? 'landing kit' : c.kind === 'ebay' ? 'electronics' : c.kind ?? 'weight'} in a space ${mmOnly(c.length)} mm long and ${mmOnly(c.diameter)} mm across, starting ${D(sx)} from the ${ctx.setTop === undefined ? 'nose tip' : 'front of the set'}. Weigh the real part on a kitchen scale: its position changes the balance point.`],
        cad: [`Optional: a cylinder ⌀ ${mmOnly(c.diameter)} mm, ${mmOnly(c.length)} mm long, front at X = ${mmOnly(sx)} mm, as a separate body so you can see the space it takes.`],
      });
    } else if (c.type === 'parachute') {
      parts.push({
        ...base, title: label, kind: 'Parachute', qty: ctx.mult,
        summary: `A ${D(c.diameter)} parachute that packs into ${D(c.packedLength)}.`,
        svg: placeSvgHere(c.packedLength),
        dims: [{ label: 'Open width', value: D(c.diameter) }, { label: 'Packed length', value: D(c.packedLength) }, { label: 'Starts', value: D(sx) }, { label: 'Shroud lines', value: `${c.lineCount ?? 6}, each ${D(c.lineLength ?? c.diameter)}` }],
        real: [`Cut a canopy ${mmOnly(c.diameter)} mm across (a circle, or a polygon of ${c.lineCount ?? 6} sides). Attach ${c.lineCount ?? 6} lines of about ${mmOnly(c.lineLength ?? c.diameter)} mm each to the edge, then to the shock cord. Packed, it needs about ${mmOnly(c.packedLength)} mm of tube length behind the nose.`],
        cad: ['Not normally modelled. If you want to check it fits, add a cylinder with the packed length and the tube’s inside diameter at the position above.'],
      });
    } else if (c.type === 'strapon') {
      const n = Math.max(1, Math.round(c.count));
      const top = (a.layout[c.id]?.x ?? 0);
      const group = `${c.name} (${n})`;
      parts.push({
        ...base, title: c.name, kind: c.mode === 'pod' ? 'Pods' : 'Boosters', qty: n * ctx.mult,
        summary: `${n} identical ${c.mode === 'pod' ? 'pods' : 'boosters'} fixed to the side of the body. Each is made as its own small rocket; the parts follow below.`,
        svg: placeSvg(p, x0, top, top + (a.layout[c.id]?.length ?? 0), `Where ${c.name} sit`),
        dims: [{ label: 'How many', value: String(n) }, { label: 'Distance from the middle of the body to the middle of each', value: D(c.radialOffset) }, { label: 'Front of each starts', value: D(top) }, { label: 'Length of each', value: D(a.layout[c.id]?.length ?? 0) }, { label: 'Spacing round the body', value: deg(360 / n) }, { label: 'First one turned by', value: deg(c.angle ?? 0) }],
        real: [`Build one ${c.mode === 'pod' ? 'pod' : 'booster'} completely first, then copy it ${n - 1} more time${n > 2 ? 's' : ''}: all must be the same length and weight.`, `Fix them to the body ${D(top)} from the nose tip, with the axis of each ${D(c.radialOffset)} from the axis of the body, spaced ${deg(360 / n)} apart${n > 1 ? '' : ' (one on its own pushes the rocket off to one side)'}.`, c.mode === 'pod' ? 'Pods stay on for the whole flight: join them firmly with epoxy or a bracket.' : 'Boosters let go after they burn: use a joint that holds in thrust but breaks free, such as a nose cone that bears on the core and a light friction or rubber-band hold.'],
        cad: [`Model one ${c.mode === 'pod' ? 'pod' : 'booster'} using the parts listed after this one, measured in its own coordinates (its own nose tip at X = 0).`, `Move it so its nose tip is at X = ${mmOnly(top)} mm and its axis is ${mmOnly(c.radialOffset)} mm out along +Y.`, n > 1 ? `${W.pattern}: pattern the whole set about the main rocket's X axis, quantity ${n}${c.angle ? `, then rotate it by ${deg(c.angle)}` : ''}.` : 'There is only one.'],
      });
      c.components.forEach((sp, k) => addParent(sp, { group, label: c.name, ox: top, mult: n * ctx.mult, setTop: top, next: c.components[k + 1] }));
    }
  };

  for (const s of rocket.stages) s.components.forEach((p, k) => addParent(p, { group: many ? s.name : 'Rocket', label: many ? s.name : '', ox: 0, mult: 1, next: s.components[k + 1] }));

  // overview: the whole rocket from the side with every station marked
  const main = rocket.stages.flatMap((s) => s.components);
  const L = a.length || 1;
  const rMax = Math.max(...main.map((p) => (p.type === 'tube' ? p.outerDiameter : p.type === 'nose' ? p.baseDiameter : Math.max(p.foreDiameter, p.aftDiameter)) / 2), 1e-6);
  const finReach = Math.max(0, ...main.flatMap((p) => p.children.map((c) => (c.type === 'fins' ? finSpan(c) : 0))));
  const reach = rMax + finReach;
  const setReach = Math.max(0, ...main.flatMap((p) => p.children.map((c) => (c.type === 'strapon' ? c.radialOffset + Math.max(...c.components.map((q) => (q.type === 'tube' ? q.outerDiameter : q.type === 'nose' ? q.baseDiameter : Math.max(q.foreDiameter, q.aftDiameter)) / 2), 0) : 0))));
  // a glider is drawn from above, with more room for its wing and for a pod that reaches ahead of the nose
  const wide = isGlider(rocket), half = wide ? reach : Math.max(reach, setReach), ahead = Math.max(0, ...(wide ? main.flatMap((p) => p.children.map((c) => (c.type === 'strapon' ? -(a.layout[c.components[0]?.id ?? '']?.x ?? 0) : 0))) : []));
  const OW = 760, OH = wide ? 470 : 300, oPadR = 40, tallest = wide ? 160 : 120;
  const sc = Math.min((OW - 40 - oPadR) / (L + ahead), tallest / half), oPadL = 40 + ahead * sc;
  const cy = wide ? 205 : 120, OX = (x: number) => oPadL + x * sc, OY = (r: number) => cy - r * sc;
  let ob = '';
  for (const p of main) {
    const x0 = a.layout[p.id]?.x ?? 0;
    const pts = profile(p, 24);
    ob += `<polygon points="${[...pts.map(([x, r]) => `${f(OX(x0 + x))},${f(OY(r))}`), ...[...pts].reverse().map(([x, r]) => `${f(OX(x0 + x))},${f(OY(-r))}`)].join(' ')}" class="gd-shape"/>`;
    for (const c of p.children) {
      if (c.type === 'fins') {
        const pt = a.parts.find((q) => q.id === c.id);
        if (!pt) continue;
        const R = parentRadius(p, Math.min(Math.max(pt.x + c.rootChord / 2 - x0, 0), p.length));
        if (c.glide === 'fin') { ob += `<polygon points="${[[pt.x, 1], [pt.x + c.rootChord, 1], [pt.x + c.rootChord, -1], [pt.x, -1]].map(([x, s]) => `${f(OX(x!))},${f(OY((s! * c.thickness) / 2))}`).join(' ')}" class="gd-fin"/>`; continue; } // edge on
        for (const sg of [1, -1]) ob += `<polygon points="${finOutline(c).map(([px, py]) => `${f(OX(pt.x + px))},${f(OY(sg * (py === 0 ? R : R + py)))}`).join(' ')}" class="gd-fin"/>`;
      } else if (c.type === 'strapon') {
        const top = a.layout[c.id]?.x ?? 0;
        for (const sg of wide && Math.round(c.count) === 1 ? [Math.cos(((c.angle ?? 0) * Math.PI) / 180)] : Math.round(c.count) >= 2 ? [1, -1] : [1]) for (const sp of c.components) {
          const sx = a.layout[sp.id]?.x ?? top;
          const q = profile(sp, 16);
          ob += `<polygon points="${[...q.map(([x, r]) => `${f(OX(sx + x))},${f(OY(sg * c.radialOffset + r))}`), ...[...q].reverse().map(([x, r]) => `${f(OX(sx + x))},${f(OY(sg * c.radialOffset - r))}`)].join(' ')}" class="gd-set"/>`;
          for (const sc2 of sp.children) if (sc2.type === 'fins' && !wide) {
            const pt = a.parts.find((z) => z.id === sc2.id);
            if (!pt) continue;
            const R = parentRadius(sp, Math.min(Math.max(pt.x + sc2.rootChord / 2 - sx, 0), sp.length));
            for (const s2 of [1, -1]) ob += `<polygon points="${finOutline(sc2).map(([px, py]) => `${f(OX(pt.x + px))},${f(OY(sg * c.radialOffset + s2 * (py === 0 ? R : R + py)))}`).join(' ')}" class="gd-fin"/>`;
          }
        }
      }
    }
  }
  ob += `<line x1="${oPadL - 14}" y1="${cy}" x2="${OW - oPadR + 14}" y2="${cy}" class="gd-axis"/>`;
  // station ticks for each main body part
  main.forEach((p, i) => {
    const x0 = a.layout[p.id]?.x ?? 0;
    const y = cy + half * sc + 18 + (i % 2) * 16;
    ob += `<line x1="${f(OX(x0))}" y1="${cy - half * sc - 6}" x2="${f(OX(x0))}" y2="${f(y - 6)}" class="gd-tick"/><text x="${f(OX(x0) + 3)}" y="${f(y + 4)}" class="gd-note">${fmt(mmOf(x0))}</text>`;
  });
  ob += `<line x1="${f(OX(L))}" y1="${cy - half * sc - 6}" x2="${f(OX(L))}" y2="${cy + half * sc + 22}" class="gd-tick"/><text x="${f(OX(L) - 3)}" y="${cy + half * sc + 40}" text-anchor="end" class="gd-note">${fmt(mmOf(L))} mm</text>`;
  ob += dimH(OX(0), OX(L), OH - 28, `overall length ${fmt(mmOf(L))} mm (${(L * 39.3701).toFixed(2)} in)`);
  ob += `<text x="40" y="22" class="gd-note">Numbers under the rocket: distance in mm from the nose tip to the front of each body part.</text>`;
  const overviewSvg = wrap(OW, OH, ob, `The whole ${wide ? 'glider from above' : 'rocket from the side'} with the start of each part marked`);

  const dMax = Math.max(...main.map((p) => (p.type === 'tube' ? p.outerDiameter : p.type === 'nose' ? p.baseDiameter : Math.max(p.foreDiameter, p.aftDiameter))));

  return {
    app: W, overviewSvg, stations, parts,
    total: { length: D(L), diameter: D(dMax), parts: parts.length },
    setup: {
      real: [
        'Read the whole guide once before you cut anything, and decide the order you will build in. A good order is: tubes, then the motor mount and rings, then the nose cone, then the fins, then the lug or rail buttons, then finishing.',
        'Measure twice, cut once. Every size here comes from the design, in millimetres with inches beside it; real tubes, wood and plastic are rarely the exact size, so measure what you actually have and adjust the neighbouring part to fit.',
        'Tools: a steel ruler or calipers, a square, a pencil, a craft knife or fine saw, a tube cutter if you have one, sandpaper (220 and 400 grit), and glue (epoxy for strong joints, wood glue for balsa).',
        'Test every sliding fit dry before gluing. A nose that is too tight can jam on ejection; too loose can fall off or rattle.',
        'Weigh the finished rocket and compare it with the weight in the design. If it is heavier, the balance point and the flight height change: put the real numbers back into the design.',
        'Do not fly a rocket you have not checked: look at the safety checks in Tools and follow your club’s or country’s model rocketry safety code.',
      ],
      cad: [
        `Set the document units to millimetres before drawing anything. Name the file after the rocket.`,
        'One convention for everything below: the rocket’s axis is the X axis, the nose tip is the origin (0, 0, 0), X grows toward the tail, and Y is the distance out from the axis. The tables use these numbers directly.',
        `Part sketches sit on ${W.profilePlane}; circles for tubes, rings and the ends of parts sit on planes parallel to ${W.endPlane}, moved along X.`,
        `Make each part as its own body so you can hide, colour and export each one: use New Body, not Join, except where the guide says Join (fins onto tubes, lugs onto tubes).`,
        'Revolved parts (nose, transitions) are easiest from the DXF: one file per part is on its card. The curve comes in as one smooth spline, so it revolves into a single smooth surface. Fins and other flat parts are straight lines.',
        `To check your model: the overall length should be ${D(L)} and the widest body ${D(dMax)}. Measure both with the program’s Measure tool.`,
        `To 3D print: ${W.name === 'Fusion 360' ? 'right-click the body → Save as Mesh, choose STL, millimetres' : 'export each body as an STL in millimetres'}. Print tubes lying flat or standing up, nose cones tip up, and fins flat on the bed. Remember the real printer’s tolerance: add 0.2 to 0.4 mm of clearance to anything that must slide.`,
      ],
    },
  };
}
