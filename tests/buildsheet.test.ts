import { describe, expect, it } from 'vitest';
import { analyze } from '../src/engine/analysis';
import { finTemplate, markingStrip, pagesNeeded, partsList, suppliesFor, toCsv, totalCost } from '../src/engine/buildsheet';
import type { FinSet } from '../src/engine/model';
import { buildStarter, STARTERS } from '../src/engine/starters';

const rocket = () => buildStarter(STARTERS[4]!);
const finOf = (r: ReturnType<typeof rocket>) => r.stages[0]!.components.flatMap((p) => p.children).find((c): c is FinSet => c.type === 'fins')!;

describe('build sheet', () => {
  it('lists every part, and the part masses add up to the rocket mass', () => {
    const r = rocket();
    const rows = partsList(r, 'metric');
    expect(rows.map((x) => x.kind)).toEqual(expect.arrayContaining(['Nose cone', 'Body tube', 'Fins', 'Parachute', 'Motor']));
    const total = rows.reduce((s, x) => s + x.massG * (x.kind === 'Fins' ? x.qty : 1), 0);
    expect(total / 1000).toBeCloseTo(analyze(r).mass, 3);
  });
  it('draws the fin at 1:1: the polygon is exactly the fin size in millimetres', () => {
    const f = finOf(rocket());
    const d = finTemplate(f);
    const pts = /points="([^"]+)"/.exec(d.svg)![1]!.split(' ').map((p) => p.split(',').map(Number) as [number, number]);
    const xs = pts.map((p) => p[0]), ys = pts.map((p) => p[1]);
    // width covers root and swept tip; height equals the span
    expect(Math.max(...ys) - Math.min(...ys)).toBeCloseTo(f.span * 1000, 1);
    const wide = Math.max(f.rootChord, f.sweep + f.tipChord) * 1000;
    expect(Math.max(...xs) - Math.min(...xs)).toBeCloseTo(wide, 1);
    expect(d.svg).toContain(`width="${d.widthMm.toFixed(2)}mm"`);
    expect(d.svg).toContain('this bar must measure 50 mm');
  });
  it('the marking strip is one circumference long with a mark per fin, and the lug halfway', () => {
    const d = markingStrip(0.0248, 3, true);
    const circ = Math.PI * 24.8;
    expect(d.widthMm).toBeCloseTo(circ + 12, 1);
    expect((d.svg.match(/>fin \d</g) ?? []).length).toBe(3);
    expect(d.svg).toContain('>lug<');
    expect(markingStrip(0.0248, 4, false).svg).not.toContain('>lug<');
  });
  it('knows when a drawing needs several pages', () => {
    expect(pagesNeeded({ svg: '', widthMm: 100, heightMm: 100 })).toBe(1);
    expect(pagesNeeded({ svg: '', widthMm: 400, heightMm: 100 })).toBe(3);
  });
  it('totals prices and exports a CSV with quoted fields', () => {
    const r = rocket(); const rows = partsList(r, 'imperial'); const sup = suppliesFor(r, 'imperial');
    const info = { [rows[0]!.key]: { price: 4.5, supplier: 'Shop, "Inc"' }, [sup[0]!.key]: { price: 2 } };
    expect(totalCost(rows, sup, info)).toBeCloseTo(6.5);
    const csv = toCsv(rows, sup, info);
    expect(csv.split('\r\n').length).toBe(1 + rows.length + sup.length);
    expect(csv).toContain('"Shop, ""Inc"""');
  });
  it('sizes the shock cord to the rocket', () => {
    const r = rocket();
    const cord = suppliesFor(r, 'metric').find((s) => s.key === 'shock-cord')!;
    expect(parseFloat(cord.qty)).toBeGreaterThanOrEqual(450);
  });
});
