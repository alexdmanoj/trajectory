import { describe, expect, it } from 'vitest';
import { STARTERS, buildStarter } from '../src/engine/starters';
import { arrange, printPieces, twistFor, DEFAULT_PRINT, type PrintOptions } from '../src/engine/stl';
import { boostersExample, twoStageExample } from '../src/engine/examples';
import { fitNewSet } from '../src/engine/strapon';
import { makeComponent, makeStrapOn, motorWith, type BodyTube, type FinSet, type MotorMount, type NoseCone, type Rocket, type Transition } from '../src/engine/model';
import { findMotor } from '../src/engine/motors';
import { closest, coverage, footprint, openEdges, overhangs, volumeOf, worstBridge } from './helpers/printaudit';

/**
 * A printability audit over many different rockets. Nothing here knows how the pieces were made: it only looks at the triangles, the way a
 * slicer does, and asks whether a printer could lay them down.
 *
 * What counts as printable:
 *  - every solid is closed and faces outward, or the slicer cannot tell inside from outside;
 *  - no sloping face steeper than 45 degrees hangs over air (those sag into strings);
 *  - a flat ceiling is allowed — a printer bridges one between two anchored sides — but not a wide one;
 *  - each piece has a real footprint on the plate, and the pieces do not overlap each other.
 */

const mm = (v: number) => v / 1000;
const tube = (r: Rocket) => r.stages[0]!.components.find((c): c is BodyTube => c.type === 'tube')!;
const nose = (r: Rocket) => r.stages[0]!.components[0] as NoseCone;

/** Rockets of every shape the editor can make, including the awkward ones. */
export function auditCases(): Array<{ name: string; rocket: Rocket; opt?: Partial<PrintOptions> }> {
  const out: Array<{ name: string; rocket: Rocket; opt?: Partial<PrintOptions> }> = [];
  for (const st of STARTERS) {
    out.push({ name: st.id, rocket: buildStarter(st) });
    const w = buildStarter(st); nose(w).whistle = true; out.push({ name: `${st.id} + whistle`, rocket: w });
    const f = buildStarter(st); nose(f).filled = true; out.push({ name: `${st.id} + solid nose`, rocket: f });
    const four = buildStarter(st);
    const fs = tube(four).children.find((c): c is FinSet => c.type === 'fins'); if (fs) { fs.count = 4; fs.shape = 'elliptical'; }
    out.push({ name: `${st.id} + 4 elliptical fins`, rocket: four });
    const two = buildStarter(st);               // a second tube ahead of the fins: the twist-lock joint
    const t0 = tube(two), extra = makeComponent('tube', t0.outerDiameter) as BodyTube;
    extra.outerDiameter = t0.outerDiameter; extra.thickness = t0.thickness; extra.length = mm(170);
    two.stages[0]!.components.splice(1, 0, extra);
    out.push({ name: `${st.id} + second tube`, rocket: two });
    const bt = buildStarter(st);                // a boat tail behind the fin can
    const tr = makeComponent('transition', tube(bt).outerDiameter) as Transition;
    tr.foreDiameter = tube(bt).outerDiameter; tr.aftDiameter = tube(bt).outerDiameter * 0.65; tr.length = mm(35);
    bt.stages[0]!.components.push(tr);
    out.push({ name: `${st.id} + boat tail`, rocket: bt });
    out.push({ name: `${st.id} on a small plate`, rocket: buildStarter(st), opt: { bedX: 180, bedY: 180, bedZ: 180 } });
  }
  for (const shape of ['conical', 'ogive', 'ellipsoid', 'parabolic', 'power', 'haack'] as const) {
    const r = buildStarter(STARTERS[1]!); nose(r).shape = shape; out.push({ name: `nose: ${shape}`, rocket: r });
  }
  const slim = buildStarter(STARTERS[0]!);      // a motor nearly as wide as the body: the collar at the back of the can
  for (const c of slim.stages[0]!.components) {
    if (c.type === 'nose') { c.baseDiameter = mm(18.7); c.thickness = mm(1.2); }
    if (c.type === 'tube') { c.outerDiameter = mm(18.7); c.thickness = mm(0.5); }
  }
  out.push({ name: 'slim body, 18 mm motor', rocket: slim });
  const wide = buildStarter(STARTERS[2]!); tube(wide).length = mm(120);
  out.push({ name: 'wide and short', rocket: wide });
  const long = buildStarter(STARTERS[3]!); tube(long).length = mm(900);
  out.push({ name: 'long body, several sections', rocket: long });
  const mid = buildStarter(STARTERS[1]!);
  const mt = tube(mid).children.find((c): c is MotorMount => c.type === 'motor');
  if (mt) Object.assign(mt, motorWith(findMotor('Estes', 'D12')!), { id: mt.id });
  out.push({ name: '24 mm motor in a 25 mm body', rocket: mid });
  const freeform = buildStarter(STARTERS[1]!);   // a hand-drawn fin
  const ff = tube(freeform).children.find((c): c is FinSet => c.type === 'fins');
  if (ff) { ff.shape = 'freeform'; ff.points = [[mm(44), mm(38)], [mm(18), mm(38)]]; }
  out.push({ name: 'freeform fins', rocket: freeform });
  const swept = buildStarter(STARTERS[3]!);      // a long swept fin on a bigger body
  const sf = tube(swept).children.find((c): c is FinSet => c.type === 'fins');
  if (sf) { sf.sweep = sf.rootChord * 0.9; sf.tipChord = sf.rootChord * 0.25; sf.span = sf.rootChord * 1.2; }
  out.push({ name: 'long swept fins', rocket: swept });
  const noMotor = buildStarter(STARTERS[1]!);    // no motor at all: a plain fin can
  tube(noMotor).children = tube(noMotor).children.filter((c) => c.type !== 'motor');
  out.push({ name: 'no motor', rocket: noMotor });
  const tiny = buildStarter(STARTERS[0]!);       // a very small rocket
  for (const c of tiny.stages[0]!.components) {
    if (c.type === 'nose') { c.baseDiameter = mm(13); c.length = mm(35); c.thickness = mm(1.2); }
    if (c.type === 'tube') { c.outerDiameter = mm(13); c.length = mm(90); c.thickness = mm(0.4); }
  }
  out.push({ name: 'tiny 13 mm rocket', rocket: tiny });
  out.push({ name: 'strap-on boosters', rocket: boostersExample() });
  out.push({ name: 'two stages', rocket: twoStageExample() });
  for (const [mode, count, st] of [['booster', 3, STARTERS[1]!], ['pod', 2, STARTERS[3]!], ['booster', 4, STARTERS[2]!]] as const) {
    const r = buildStarter(st), set = makeStrapOn(mode, tube(r).outerDiameter); // hung on the body the way the Add menu does it
    set.count = count; tube(r).children.push(set); fitNewSet(r, set);
    out.push({ name: `${st.id} + ${count} ${mode}s`, rocket: r });
  }
  const uneven = twoStageExample();             // a lower stage wider than the upper one
  for (const c of uneven.stages[1]!.components) if (c.type === 'tube') c.outerDiameter = mm(41);
  out.push({ name: 'two stages of different widths', rocket: uneven });
  return out;
}

describe('printability', () => {
  const cases = auditCases();

  it(`every piece of ${cases.length} different rockets prints without supports`, () => {
    const issues: string[] = [];
    for (const v of cases) {
      const opt = { ...DEFAULT_PRINT, ...v.opt };
      const { pieces } = printPieces(v.rocket, opt);
      expect(pieces.length, `${v.name} makes no pieces`).toBeGreaterThan(0);
      for (const p of pieces) {
        const add = (what: string) => issues.push(`${v.name} — ${p.name}: ${what}`);
        for (const s of p.shells) {
          const open = openEdges(s);
          if (open !== 0) { add(`a solid is not closed (${open} open edges)`); break; }
          if (volumeOf(s) <= 0) { add('a solid is inside-out or empty'); break; }
        }
        const oh = overhangs(p.shells);
        const sloped = oh.filter((o) => !o.flat);
        const area = sloped.reduce((t, o) => t + o.area, 0);
        if (area > 2) add(`${area.toFixed(1)} mm² of sloping face hangs over air (worst at z = ${sloped[0]!.z.toFixed(1)} mm)`);
        const bridge = worstBridge(oh);
        if (bridge > 15) add(`a flat ceiling bridges ${bridge.toFixed(0)} mm of air`);
        const foot = footprint(p.shells);
        if (foot < 8) add(`it barely touches the plate (${foot.toFixed(1)} mm²)`);
      }
      const { pieces: laid, warnings: layWarn } = arrange(pieces, opt);
      // pieces may sit in the gaps between each other's fins, but never touch: they stay at least 3 mm apart, and inside the plate
      const cover = laid.map((q) => coverage(q.shells));
      for (let i = 0; i < laid.length; i++) {
        const a = laid[i]!;
        for (const k of cover[i]!) {
          const [gx, gy] = k.split(',').map(Number) as [number, number], x = gx - a.plate * 0 - (a.plate - 1) * (opt.bedX + 40);
          if ((x < 0 || x > opt.bedX || gy < 0 || gy > opt.bedY) && !layWarn.some((w) => w.startsWith(a.name) && /wider than the plate/.test(w))) { issues.push(`${v.name} — ${a.name} hangs off the plate`); break; }
        }
        for (let j = i + 1; j < laid.length; j++) {
          if (laid[j]!.plate !== a.plate) continue;
          const d = closest(cover[i]!, cover[j]!, 5);
          if (d < 3) issues.push(`${v.name} — ${a.name} and ${laid[j]!.name} are only ${d.toFixed(1)} mm apart on the plate`);
        }
      }
    }
    expect(issues).toEqual([]);
  }, 900_000);

  it('a tube too tall for the plate comes out as sections that twist and lock, with no couplers to glue', () => {
    const r = buildStarter(STARTERS[3]!);
    tube(r).length = mm(900);
    const { pieces } = printPieces(r, DEFAULT_PRINT);
    const names = pieces.map((p) => p.name);
    expect(names.some((n) => /coupler/i.test(n))).toBe(false);
    const sections = pieces.filter((p) => /section/i.test(p.name));
    expect(sections.length).toBeGreaterThan(2);
    // every section but the last takes the pins of the one behind it, and every one but the first carries pins
    for (let i = 0; i < sections.length; i++) {
      if (i < sections.length - 1) expect(sections[i]!.note, sections[i]!.name).toMatch(/L-shaped slots/);
      if (i > 0) expect(sections[i]!.note, sections[i]!.name).toMatch(/twist to lock/);
    }
    expect(pieces.find((p) => /fin can/i.test(p.name))!.note).toMatch(/twist to lock/);
  }, 120_000);

  it('a long motor that leaves only a short stub of tube makes one locking can, not a stub and a coupler', () => {
    const r = buildStarter(STARTERS[1]!);
    const comps = r.stages[0]!.components;
    const t0 = tube(r);
    const extra = makeComponent('tube', t0.outerDiameter) as BodyTube;
    extra.outerDiameter = t0.outerDiameter; extra.thickness = t0.thickness; extra.length = mm(100);
    t0.length = mm(100);
    comps.splice(1, 0, extra);
    const { pieces } = printPieces(r, DEFAULT_PRINT);
    expect(pieces.some((p) => /coupler/i.test(p.name))).toBe(false);
    expect(pieces.some((p) => p.note.includes('twist to lock'))).toBe(true);
    // nothing shorter than a twist-lock shoulder is printed as its own stub of plain tube
    expect(pieces.some((p) => /upper/i.test(p.name) && !p.note.includes('twist to lock'))).toBe(false);
  }, 120_000);
});

describe('the twist-lock is loose enough to turn by hand', () => {
  it('has generous play in the slot, a long shoulder, and grip ribs that do not press on the inside of the tube', () => {
    for (const ro of [8, 10.3, 12.4, 15, 27]) {
      const ri = ro - 1.2, tw = twistFor(ro, ri, 0.2);
      expect(tw.slot - 2 * tw.pin, `play in the slot at ro ${ro}`).toBeGreaterThan(1.0);  // the pin has over 1 mm to spare in all (a tight slot snapped a pin)
      expect(tw.slot - 2 * tw.pin).toBeLessThan(1.6);                                    // but not so much that it wobbles
      expect(tw.shoulder).toBeGreaterThanOrEqual(30);                                    // the tube sits on at least 30 mm of shoulder
    }
    const r = buildStarter(STARTERS[1]!);
    const two = makeComponent('tube', tube(r).outerDiameter) as BodyTube;
    two.outerDiameter = tube(r).outerDiameter; two.thickness = tube(r).thickness; two.length = mm(150);
    r.stages[0]!.components.splice(1, 0, two);
    const { pieces } = printPieces(r, DEFAULT_PRINT);
    const can = pieces.find((p) => /fin can/.test(p.name))!;
    const ro = tube(r).outerDiameter * 500, ri = ro - Math.max(tube(r).thickness * 1000, 1.2); // metres to millimetres
    // the shoulder's ribs: three small solids that stop just short of the inside of the tube
    const ribs = can.shells.filter((s) => { let r1 = 0, z1 = 0, z0 = 1e9, w = 0; for (let i = 0; i < s.length; i += 3) { const rr = Math.hypot(s[i]!, s[i + 1]!); r1 = Math.max(r1, rr); z0 = Math.min(z0, s[i + 2]!); z1 = Math.max(z1, s[i + 2]!); w = Math.max(w, rr); } return r1 > ri - 0.15 && r1 < ri - 0.05 && z1 - z0 > 15; });
    expect(ribs.length).toBe(3);
    for (const s of ribs) expect(Math.max(...Array.from({ length: s.length / 3 }, (_, k) => Math.hypot(s[3 * k]!, s[3 * k + 1]!)))).toBeLessThan(ri); // they do not press on the tube: no forcing, no snapped pins
  }, 120_000);
});

