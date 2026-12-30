import { canChute } from './cansat';
import { bayList, steeredFins } from './electronics';
import { kitBattery, kitProp, kitProps, kitPush } from './lander';
import { analyze } from './analysis';
import { finOutline, finSpan } from './geometry';
import { getMaterial, motorMounts, typeLabel, type FinSet, type LaunchLug, type Parent, type Rocket } from './model';
import type { UnitSystem } from './units';

/** Everything you need at the workbench: a parts list, full-size fin templates, a fin marking strip, and the supplies that are not parts. */

const MM = 1000;
const kids = (r: Rocket) => r.stages.flatMap((s) => s.components.flatMap((p) => p.children));

export interface PartRow { key: string; name: string; kind: string; qty: number; size: string; material: string; massG: number }

const len = (m: number, u: UnitSystem) => (u === 'metric' ? `${(m * MM).toFixed(m * MM < 10 ? 1 : 0)} mm` : `${(m * 39.3701).toFixed(2)} in`);

export function partsList(r: Rocket, units: UnitSystem): PartRow[] {
  const a = analyze(r);
  const mass = (id: string) => (a.parts.find((p) => p.id === id)?.mass ?? 0) * 1000;
  const rows: PartRow[] = [];
  const many = r.stages.length > 1;
  // `mult` is how many copies of this part there are (the strap-on boosters it is on); `label` says where it belongs, when that matters
  const addParent = (p: Parent, mult: number, label: string) => {
    const nm = (s: string) => (label ? `${label}: ${s}` : s);
    const m = (id: string, per = 1) => mass(id) / (mult * per);
    if (p.type === 'nose') rows.push({ key: p.id, name: nm(p.name), kind: 'Nose cone', qty: mult, size: `${p.shape}, ${len(p.length, units)} long, ${len(p.baseDiameter, units)} wide`, material: getMaterial(p.material).name, massG: m(p.id) });
    else if (p.type === 'tube') rows.push({ key: p.id, name: nm(p.name), kind: 'Body tube', qty: mult, size: `${len(p.length, units)} long, ${len(p.outerDiameter, units)} outside, ${len(p.thickness, units)} wall`, material: getMaterial(p.material).name, massG: m(p.id) });
    else rows.push({ key: p.id, name: nm(p.name), kind: 'Transition', qty: mult, size: `${len(p.length, units)} long, ${len(p.foreDiameter, units)} to ${len(p.aftDiameter, units)}`, material: getMaterial(p.material).name, massG: m(p.id) });
    for (const c of p.children) {
      if (c.type === 'fins') rows.push({ key: c.id, name: nm(c.name), kind: c.glide ? typeLabel(c) : 'Fins', qty: c.count * mult, size: !c.shape || c.shape === 'trapezoid' ? `root ${len(c.rootChord, units)}, tip ${len(c.tipChord, units)}, span ${len(c.span, units)}, ${len(c.thickness, units)} thick` : `${c.shape}, root ${len(c.rootChord, units)}, span ${len(finSpan(c), units)}, ${len(c.thickness, units)} thick`, material: getMaterial(c.material).name, massG: m(c.id, c.count) });
      else if (c.type === 'railbutton') rows.push({ key: c.id, name: nm(c.name), kind: 'Rail button', qty: c.count * mult, size: `${len(c.outerDiameter, units)} flange, ${len(c.baseHeight + c.flangeHeight, units)} tall`, material: getMaterial(c.material).name, massG: m(c.id, Math.max(c.count, 1)) });
      else if (c.type === 'tubefins') rows.push({ key: c.id, name: nm(c.name), kind: 'Tube fins', qty: c.count * mult, size: `${len(c.length, units)} long, ${len(c.outerDiameter, units)} outside`, material: getMaterial(c.material).name, massG: m(c.id, Math.max(c.count, 1)) });
      else if (c.type === 'ring') rows.push({ key: c.id, name: nm(c.name), kind: c.kind === 'bulkhead' ? 'Bulkhead' : c.kind === 'engineblock' ? 'Engine block' : 'Centering ring', qty: mult, size: `${len(c.outerDiameter, units)} outside, ${len(c.innerDiameter, units)} hole, ${len(c.length, units)} thick`, material: getMaterial(c.material).name, massG: m(c.id) });
      else if (c.type === 'innertube') rows.push({ key: c.id, name: nm(c.name), kind: 'Inner tube', qty: mult, size: `${len(c.length, units)} long, ${len(c.outerDiameter, units)} outside`, material: getMaterial(c.material).name, massG: m(c.id) });
      else if (c.type === 'lug') rows.push({ key: c.id, name: nm(c.name), kind: 'Launch lug', qty: mult, size: `${len(c.length, units)} long, ${len(c.outerDiameter - 2 * c.thickness, units)} inside`, material: getMaterial(c.material).name, massG: m(c.id) });
      else if (c.type === 'parachute') rows.push(c.shape === 'streamer'
        ? { key: c.id, name: nm(c.name), kind: 'Streamer', qty: mult, size: `${len(c.stripLength ?? 0.5, units)} × ${len(c.stripWidth ?? 0.05, units)}`, material: 'Mylar or crepe paper', massG: m(c.id) }
        : { key: c.id, name: nm(c.name), kind: 'Parachute', qty: mult, size: `${len(c.diameter, units)} across`, material: 'Nylon or ripstop', massG: m(c.id) });
      else if (c.type === 'motor') rows.push({ key: c.id, name: nm(c.designation || c.name), kind: 'Motor', qty: mult, size: `${len(c.motorDiameter, units)} × ${len(c.motorLength, units)}`, material: 'Solid propellant', massG: m(c.id) });
      else if (c.type === 'mass' && c.kind === 'cansat') rows.push({ key: c.id, name: nm(c.name), kind: 'CanSat', qty: mult, size: `${len(c.length, units)} × ${len(c.diameter, units)}, ${len(canChute(c), units)} parachute`, material: 'Your own build', massG: m(c.id) });
      else if (c.type === 'mass' && c.kind === 'lander') rows.push({ key: c.id, name: nm(c.name), kind: 'Propeller landing', qty: mult, size: `${kitProps(c)} propellers ${len(kitProp(c), units)} wide, ${kitPush(c)} N each, ${kitBattery(c)} Wh battery`, material: 'Your own build', massG: m(c.id) });
      else if (c.type === 'mass' && c.kind === 'ebay') rows.push({ key: c.id, name: nm(c.name), kind: 'Electronics bay', qty: mult, size: `${len(c.length, units)} long, with ${bayList(c, steeredFins(r)?.count).join(', ')}`, material: 'Your own build', massG: m(c.id) });
      else if (c.type === 'mass') rows.push({ key: c.id, name: nm(c.name), kind: 'Weight', qty: mult, size: `${len(c.length, units)} long`, material: 'Lead, steel or clay', massG: m(c.id) });
      else if (c.type === 'strapon') for (const sp of c.components) addParent(sp, mult * Math.max(1, Math.round(c.count)), `${c.name} (${Math.max(1, Math.round(c.count))} of them)`);
    }
  };
  for (const s of r.stages) for (const p of s.components) addParent(p, 1, many ? s.name : '');
  return rows;
}

export interface Supply { key: string; name: string; qty: string; note: string }
/** Things every build needs that are not parts of the design. Quantities are rules of thumb. */
export function suppliesFor(r: Rocket, units: UnitSystem): Supply[] {
  const a = analyze(r);
  const cord = Math.max(0.45, a.length * 3);
  const hasChute = kids(r).some((c) => c.type === 'parachute');
  const lug = kids(r).find((c): c is LaunchLug => c.type === 'lug');
  const list: Supply[] = [];
  if (hasChute) {
    list.push({ key: 'shock-cord', name: 'Shock cord (elastic or Kevlar)', qty: len(cord, units), note: 'About 3 times the rocket length, fixed to the body and the nose cone.' });
    list.push({ key: 'wadding', name: 'Recovery wadding or a fire-proof cloth', qty: '1 pack', note: 'Goes between the ejection charge and the parachute.' });
  }
  list.push({ key: 'glue', name: 'Wood glue or 5-minute epoxy', qty: '1', note: 'Epoxy for fiberglass and high-power builds; fillets along every fin root.' });
  list.push({ key: 'sandpaper', name: 'Sandpaper (220 and 400 grit), filler and primer', qty: '1 set', note: 'A smooth finish lowers drag.' });
  list.push({ key: 'paint', name: 'Paint or decals', qty: '1', note: 'A bright colour is easy to find after landing.' });
  if (lug) list.push({ key: 'rod', name: 'Launch rod or rail to fit the lug', qty: '1', note: `The lug is ${len(lug.outerDiameter - 2 * lug.thickness, units)} inside: use a rod a little thinner.` });
  const motors = motorMounts(r).reduce((acc, m) => acc + (m.strapOn ? Math.max(1, Math.round(m.strapOn.count)) : 1), 0);
  list.push({ key: 'igniter', name: motors > 1 ? `Igniters (one for each of the ${motors} motors) and a launch controller` : 'Igniters and a launch controller', qty: String(Math.max(motors, 1)), note: motors > 1 ? 'Boosters light together at launch; an upper stage lights itself from the one below (check how your motors are meant to be staged).' : 'Use the igniters that match the motor.' });
  list.push({ key: 'retainer', name: 'Motor retainer, or masking tape', qty: '1', note: 'Keeps the motor from slipping in the tube.' });
  list.push({ key: 'ruler', name: 'Ruler, pencil, craft knife, tape measure', qty: '', note: 'For marking and cutting.' });
  return list;
}

// ---------- full-size drawings ----------
export interface Drawing { svg: string; widthMm: number; heightMm: number }
const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;');
const f1 = (n: number) => n.toFixed(2);

/** One fin at 1:1 in millimetres, with the root edge along the bottom, dimension labels and a 50 mm scale bar so you can check the print. */
export function finTemplate(fin: FinSet, units: UnitSystem = 'metric'): Drawing {
  const both = (m: number) => (units === 'imperial' ? `${f1(m * 39.3701)} in (${f1(m * MM)} mm)` : `${f1(m * MM)} mm`);
  const pad = 14, label = 30;
  const poly = finOutline(fin).map(([x, y]) => [x * MM, y * MM] as [number, number]);
  const xs = poly.map((p) => p[0]), ys = poly.map((p) => p[1]);
  const minX = Math.min(...xs), maxX = Math.max(...xs), spanMm = Math.max(...ys);
  const w = Math.max(maxX - minX, 70) + pad * 2, h = spanMm + pad * 2 + label;
  const tx = (x: number) => pad + (x - minX), ty = (y: number) => pad + (spanMm - y);
  const pts = poly.map(([x, y]) => `${f1(tx(x))},${f1(ty(y))}`).join(' ');
  const base = ty(0);
  const trap = !fin.shape || fin.shape === 'trapezoid';
  const dim = (x1: number, y1: number, x2: number, y2: number, text: string, dy = 0) =>
    `<line x1="${f1(x1)}" y1="${f1(y1)}" x2="${f1(x2)}" y2="${f1(y2)}" class="dim"/><text x="${f1((x1 + x2) / 2)}" y="${f1((y1 + y2) / 2 + dy)}" text-anchor="middle" class="t">${esc(text)}</text>`;
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${f1(w)}mm" height="${f1(h)}mm" viewBox="0 0 ${f1(w)} ${f1(h)}" role="img" aria-label="Full-size template for ${esc(fin.name)}" class="finsvg">
<style>.o{fill:none;stroke:#000;stroke-width:.5}.dim{stroke:#555;stroke-width:.25;stroke-dasharray:2 1.5}.t{font:3.2px sans-serif;fill:#222}.b{font:4px sans-serif;font-weight:700;fill:#000}.g{stroke:#000;stroke-width:.35}</style>
<polygon points="${pts}" class="o"/>
${dim(tx(0), base + 5, tx(fin.rootChord * MM), base + 5, `root ${both(fin.rootChord)}`, 4)}
${trap ? dim(tx(fin.sweep * MM), ty(spanMm) - 3, tx((fin.sweep + fin.tipChord) * MM), ty(spanMm) - 3, `tip ${both(fin.tipChord)}`, -1.5) : ''}
<line x1="${f1(pad - 6)}" y1="${f1(base)}" x2="${f1(pad - 6)}" y2="${f1(ty(spanMm))}" class="dim"/><text transform="translate(${f1(pad - 8)} ${f1((base + ty(spanMm)) / 2)}) rotate(-90)" text-anchor="middle" class="t">span ${both(spanMm / MM)}</text>
<text x="${f1(pad)}" y="${f1(base + 15)}" class="b">${esc(fin.name)}: cut ${fin.count}, ${both(fin.thickness)} ${esc(getMaterial(fin.material).name)}</text>
<g transform="translate(${f1(pad)} ${f1(base + 27)})"><line x1="0" y1="0" x2="50" y2="0" class="g"/><line x1="0" y1="-1.5" x2="0" y2="1.5" class="g"/><line x1="50" y1="-1.5" x2="50" y2="1.5" class="g"/><text x="25" y="-2.2" text-anchor="middle" class="t">this bar must measure 50 mm</text></g>
</svg>`;
  return { svg, widthMm: w, heightMm: h };
}

/** A paper strip as long as the tube's circumference, with a mark for every fin and a dashed mark for the launch lug halfway between two fins. */
export function markingStrip(outerDiameter: number, finCount: number, lug = true): Drawing {
  const c = Math.PI * outerDiameter * MM, h = 36, pad = 6;
  const w = c + pad * 2;
  const step = c / finCount;
  let marks = '';
  for (let i = 0; i < finCount; i++) marks += `<line x1="${f1(pad + step * i)}" y1="4" x2="${f1(pad + step * i)}" y2="${h - 12}" class="m"/><text x="${f1(pad + step * i + 1.5)}" y="${h - 14}" class="t">fin ${i + 1}</text>`;
  if (lug) marks += `<line x1="${f1(pad + step / 2)}" y1="4" x2="${f1(pad + step / 2)}" y2="${h - 12}" class="m l"/><text x="${f1(pad + step / 2 + 1.5)}" y="${h - 14}" class="t">lug</text>`;
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${f1(w)}mm" height="${h}mm" viewBox="0 0 ${f1(w)} ${h}" role="img" aria-label="Fin marking strip" class="stripsvg">
<style>.m{stroke:#000;stroke-width:.5}.l{stroke-dasharray:2 1.5}.t{font:3px sans-serif;fill:#222}.e{fill:none;stroke:#000;stroke-width:.3}</style>
<rect x="${pad}" y="2" width="${f1(c)}" height="${h - 14}" class="e"/>${marks}
<text x="${f1(pad)}" y="${h - 4}" class="t">Wrap around the tube so the left and right edges meet. Mark the tube at every line. Length ${f1(c)} mm = π × ${f1(outerDiameter * MM)} mm.</text>
</svg>`;
  return { svg, widthMm: w, heightMm: h };
}

/** Pages needed at 1:1 on a sheet with the given printable size. */
export function pagesNeeded(d: Drawing, pageWidthMm = 190, pageHeightMm = 250): number {
  return Math.ceil(d.widthMm / pageWidthMm) * Math.ceil(d.heightMm / pageHeightMm);
}

// ---------- export ----------
const q = (v: string | number) => `"${String(v).replace(/"/g, '""')}"`;
export interface Priced { price?: number; supplier?: string }
export function toCsv(rows: PartRow[], supplies: Supply[], info: Record<string, Priced>): string {
  const out = [['Item', 'Type', 'Qty', 'Size', 'Material', 'Mass each (g)', 'Price (row total)', 'Supplier / link'].map(q).join(',')];
  for (const r of rows) out.push([r.name, r.kind, r.qty, r.size, r.material, r.massG.toFixed(1), info[r.key]?.price ?? '', info[r.key]?.supplier ?? ''].map(q).join(','));
  for (const s of supplies) out.push([s.name, 'Supply', s.qty, s.note, '', '', info[s.key]?.price ?? '', info[s.key]?.supplier ?? ''].map(q).join(','));
  return out.join('\r\n');
}

export function totalCost(rows: PartRow[], supplies: Supply[], info: Record<string, Priced>): number {
  let t = 0;
  for (const r of rows) t += info[r.key]?.price ?? 0; // each price is what that whole row costs
  for (const s of supplies) t += info[s.key]?.price ?? 0;
  return t;
}
