import { describe, expect, it } from 'vitest';
import type { NoseCone } from '../src/engine/model';
import { STARTERS, buildStarter } from '../src/engine/starters';
import { buildPrintPlate, capShells, DEFAULT_ROD, helixRidge, lugDims, lugShell, mountFor, noseInsides, pinShell, printPieces, revolve, ringBlocks, textShells, twistFor, twistSlots, TEXT_RES, DEFAULT_PRINT, type Shell, type TextBitmap } from '../src/engine/stl';
import { analyze } from '../src/engine/analysis';
import { ALTIMETER_DEFAULT } from '../src/engine/altimeter';
import { crc32, makeZip } from '../src/engine/zip';
import { printCheck, printCheckNote, printWeight } from '../src/engine/printCheck';

/** A closed surface: every edge is used once in each direction. */
function closed(t: Shell) {
  const key = (i: number) => `${Math.round(t[i]! * 1e4)},${Math.round(t[i + 1]! * 1e4)},${Math.round(t[i + 2]! * 1e4)}`;
  const m = new Map<string, number>();
  for (let i = 0; i < t.length; i += 9) for (let k = 0; k < 3; k++) {
    const a = key(i + 3 * k), b = key(i + 3 * ((k + 1) % 3));
    if (a === b) continue;
    m.set(`${a}>${b}`, (m.get(`${a}>${b}`) ?? 0) + 1);
  }
  let bad = 0;
  for (const [e, n] of m) { const [a, b] = e.split('>'); if (n !== 1 || m.get(`${b}>${a}`) !== 1) bad++; }
  return bad;
}
function vol(t: Shell) {
  let v = 0;
  for (let i = 0; i < t.length; i += 9) v += t[i]! * (t[i + 4]! * t[i + 8]! - t[i + 5]! * t[i + 7]!) - t[i + 1]! * (t[i + 3]! * t[i + 8]! - t[i + 5]! * t[i + 6]!) + t[i + 2]! * (t[i + 3]! * t[i + 7]! - t[i + 4]! * t[i + 6]!);
  return v / 6;
}
const bounds = (t: Shell) => {
  const b = { r0: Infinity, r1: 0, z0: Infinity, z1: -Infinity };
  for (let i = 0; i < t.length; i += 3) { const r = Math.hypot(t[i]!, t[i + 1]!); b.r0 = Math.min(b.r0, r); b.r1 = Math.max(b.r1, r); b.z0 = Math.min(b.z0, t[i + 2]!); b.z1 = Math.max(b.z1, t[i + 2]!); }
  return b;
};

const BLOCK: TextBitmap = (() => { const w = 40, h = 20, data = new Uint8Array(w * h); for (let r = 0; r < h; r++) for (let c = 0; c < w; c++) data[r * w + c] = (c % 8 < 5 && r % 10 < 7) || (r === 3 && c < 30) ? 1 : 0; return { w, h, data }; })();

describe('print plate STL', () => {
  it('revolves a tube into a closed solid with the right volume', () => {
    const s = revolve([[10, 0], [10, 50], [8, 50], [8, 0]], 120);
    expect(closed(s)).toBe(0);
    expect(vol(s)).toBeGreaterThan(0);
    expect(vol(s)).toBeCloseTo(Math.PI * (100 - 64) * 50, -2);
  });
  for (const st of STARTERS) {
    it(`${st.id}: every printed solid is closed and points outward`, () => {
      const r = buildStarter(st);
      const { pieces } = printPieces(r, { ...DEFAULT_PRINT, label: { bitmap: BLOCK, raise: 0.6 } });
      expect(pieces.length).toBeGreaterThan(0);
      for (const p of pieces) for (const sh of p.shells) { expect(closed(sh), p.name).toBe(0); expect(vol(sh), p.name).toBeGreaterThan(0); }
      const plate = buildPrintPlate(r);
      expect(plate.stl.length).toBe(84 + 50 * (new DataView(plate.stl.buffer).getUint32(80, true)));
      for (const p of plate.pieces) expect(p.plate).toBeGreaterThan(0);
    });
  }
});

describe('ready-to-print parts', () => {
  it('a thread ridge is a closed solid, and the cap thread clears the boss thread', () => {
    const m = mountFor(0.018, 0.07, 1, 15, 14.5, DEFAULT_PRINT, () => {}, 'x')!;
    expect(m).toBeTruthy();
    const male = helixRidge(m.rBr, m.rBc, 0.6, m.tl - 0.2), female = helixRidge(m.rFr, m.rFc, m.fl + 0.2, m.fl + m.tl - 1.3);
    expect(closed(male)).toBe(0); expect(closed(female)).toBe(0);
    expect(vol(male)).toBeGreaterThan(0); expect(vol(female)).toBeGreaterThan(0);
    // the boss's crest stays inside the cap's wall, and the cap's crest stays outside the boss's root
    expect(bounds(male).r1).toBeLessThan(m.rFr - 0.1);
    expect(bounds(female).r0).toBeGreaterThan(m.rBr + 0.1);
  });
  it('the motor fits the bore, rests on the lip, and is held in by the cap floor', () => {
    const m = mountFor(0.018, 0.07, 1, 15, 14.5, DEFAULT_PRINT, () => {}, 'x')!;
    expect(m.rb).toBeGreaterThan(m.rm + 0.3);         // the motor slides in
    expect(m.rb).toBeLessThan(m.rm + 0.8);            // without rattling sideways
    expect(m.rm - m.rh).toBeGreaterThan(2);           // the floor of the cap covers at least 2 mm of the motor's back rim
    expect(m.rh).toBeGreaterThan(5);                  // the hole is wider than the nozzle of a 18 mm motor
    expect(m.Lm - 1.6 - 0.6).toBeGreaterThan(70 + 0.3); // the motor's whole length fits between the cap and the lip
    expect(m.Lm - 1.6 - 0.6).toBeLessThan(70 + 1);      // and it cannot slide far
  });
  it('the cap is a cup with a thread inside and a floor with a hole', () => {
    const m = mountFor(0.018, 0.07, 1, 15, 14.5, DEFAULT_PRINT, () => {}, 'x')!;
    const parts = capShells(m);
    const body = parts[0]!, thread = parts[1]!;
    expect(closed(body)).toBe(0); expect(closed(thread)).toBe(0);
    expect(vol(body)).toBeGreaterThan(0); expect(vol(thread)).toBeGreaterThan(0);
    expect(bounds(body).r1).toBeCloseTo(m.rcap, 3);
    expect(bounds(body).r0).toBeCloseTo(m.rh, 3);
    expect(bounds(body).z0).toBeCloseTo(0, 6);
    expect(bounds(thread).r0).toBeGreaterThan(m.rBr + 0.1);
    expect(bounds(thread).z0).toBeGreaterThan(m.fl);   // the thread starts above the floor
  });
  it('refuses a mount that cannot fit and says why', () => {
    const warns: string[] = [];
    expect(mountFor(0.029, 0.1, 1, 9, 8.5, DEFAULT_PRINT, (s: string) => warns.push(s), 'Body')).toBeNull();
    expect(mountFor(0.018, 0.07, 3, 20, 19.5, DEFAULT_PRINT, (s: string) => warns.push(s), 'Body')).toBeNull();
    expect(warns.length).toBe(2);
  });
  it('the can has a threaded boss behind the wall, and the fins keep clear of the cap and still reach the plate', () => {
    const r = buildStarter(STARTERS.find((s) => s.id === 'classic')!);
    const { pieces } = printPieces(r);
    const can = pieces.find((p) => p.name.includes('fin can'))!, cap = pieces.find((p) => p.name.includes('motor cap'))!;
    const rcap = bounds(cap.shells[0]!).r1;
    // the boss (and its thread) is the lowest solid at the middle; the fins stand outside the cap
    const low = can.shells.map((s) => ({ s, b: bounds(s) })).filter((x) => x.b.z0 < 1e-6);
    const blades = low.filter((x) => x.b.r0 > 12.5);
    expect(blades.length).toBeGreaterThanOrEqual(3);
    for (const x of blades) expect(x.b.r0).toBeGreaterThanOrEqual(rcap + 0.39);
    const boss = low.find((x) => x.b.r0 < 10)!;
    expect(boss).toBeTruthy();
    expect(boss.b.r0).toBeCloseTo(9 + 0.35 - 1.6, 1);   // the narrowest point is the stop lip at the front of the bore: motor radius + 0.35 - 1.6
    // the wall starts above the boss: no wall-sized ring touches the plate
    for (const x of can.shells.map((s) => ({ b: bounds(s) }))) if (x.b.r1 > 12.3 && x.b.r1 < 12.5 && x.b.r0 > 11) expect(x.b.z0).toBeGreaterThan(10);
  });
  it('a lug is a closed solid beside the body with its rod hole open', () => {
    const s = lugShell(20, 6, 1.2, 40, 30, 0.7);
    expect(closed(s)).toBe(0); expect(vol(s)).toBeGreaterThan(0);
    const b = bounds(s);
    expect(b.z1).toBeCloseTo(70, 6);
    expect(b.r1).toBeGreaterThan(20 + 5); // stands out of the body
    expect(b.z0).toBeGreaterThanOrEqual(0);
  });
  it('the lug hole fits the launch rod even when the lug is drawn thin', () => {
    // a 4.5 mm lug with a 0.4 mm wall (an Estes-style lug) has a 3.7 mm hole drawn; the 1/8 inch rod is 3.18 mm and needs play
    const d = lugDims(4.5, 0.4);
    expect(2 * d.li).toBeGreaterThanOrEqual(DEFAULT_ROD + 0.5 - 1e-9);
    expect(d.lo - d.li).toBeGreaterThanOrEqual(0.9 - 1e-9);          // a wall that prints
    expect(2 * d.li).toBeGreaterThanOrEqual(3.18 + 0.4);
    // a lug drawn big keeps its drawn hole
    const big = lugDims(10, 1);
    expect(2 * big.li).toBeCloseTo(8, 6);
    // a bigger rod opens the hole up
    expect(2 * lugDims(4.5, 0.4, 6.4).li).toBeGreaterThanOrEqual(6.9 - 1e-9);
    const thin = lugShell(20, 4.5, 0.4, 40, 30, 0.7), wide = lugShell(20, 4.5, 0.4, 40, 30, 0.7, 6.4);
    expect(closed(thin)).toBe(0); expect(closed(wide)).toBe(0);
    expect(bounds(wide).r1).toBeGreaterThan(bounds(thin).r1);
  });
  it('raised text is closed blocks standing out of the body and shrinks to fit', () => {
    const { shells, px } = textShells(BLOCK, 20, 50, Math.PI, 100, 0.6);
    expect(shells.length).toBeGreaterThan(3);
    for (const s of shells) { expect(closed(s)).toBe(0); expect(vol(s)).toBeGreaterThan(0); }
    expect(px).toBeCloseTo(TEXT_RES, 9);
    const all = shells.flat();
    expect(bounds(all).r1).toBeCloseTo(20.6, 2);
    const tight = textShells(BLOCK, 20, 50, 0, 8, 0.6);
    expect(tight.px).toBeLessThan(TEXT_RES);
    expect(bounds(tight.shells.flat()).z1 - bounds(tight.shells.flat()).z0).toBeLessThanOrEqual(8.001);
  });
  it('the lug sits where the design puts it, measured from the front of the tube', () => {
    const r = buildStarter(STARTERS.find((s) => s.id === 'classic')!);
    const { pieces } = printPieces(r);
    const upper = pieces.find((p) => p.name.includes('upper'))!;
    const lug = upper.shells[upper.shells.length - 1]!;
    // the classic design has the lug 62 mm from the front of the tube, so its top is 62 mm below the front of the upper part, and it is 25 mm long
    const front = bounds(upper.shells[0]!).z1, b = bounds(lug);
    expect(front - b.z1).toBeGreaterThan(60); expect(front - b.z1).toBeLessThan(64);
    expect(b.z1 - b.z0).toBeGreaterThan(24); expect(b.z1 - b.z0).toBeLessThan(40);
  });
  it('the twist-lock: pins go through their slots, and only when lined up', () => {
    const ro = 12.4, ri = 11.2, tw = twistFor(ro, ri, 0.2), phiL = 0.9;
    const gaps = twistSlots(ro, ri, phiL, tw);
    const norm = (a: number) => ((a % (2 * Math.PI)) + 2 * Math.PI) % (2 * Math.PI);
    const solid = (a: number, z: number) => z > 0 && z < tw.zone && !gaps.some((g) => norm(a - g.a0) < g.a1 - g.a0 && z > g.z0 && z < g.z1);
    const rm = (ri + ro) / 2, run = tw.run / rm;
    // a pin is a diamond: sample its outline at the inner face of the wall
    const pinFree = (a: number, z: number) => [[-1, 0], [1, 0], [0, -1], [0, 1], [0, 0]].every(([du, dv]) => !solid(a + (dv! * tw.pin) / ri, z + du! * tw.pin));
    for (const q of tw.pins) {
      const entry = phiL + q - run;
      for (let z = -3; z <= tw.at; z += 0.25) expect(pinFree(entry, z), `in at z=${z}`).toBe(true);      // straight in
      for (let s = 0; s <= 1.0001; s += 0.05) expect(pinFree(entry + s * run, tw.at), 'twist').toBe(true); // then round
      expect(pinFree(entry + run, tw.at - 0.1)).toBe(true);
      // locked: it cannot come straight back out, and the end of the slot stops it twisting on
      expect(pinFree(entry + run, tw.at + tw.slot)).toBe(false);
      expect(pinFree(entry + run + 0.4, tw.at)).toBe(false);
    }
    // only one way in: turn the can by anything else and a pin meets the end of the tube
    let ways = 0;
    for (let k = 0; k < 360; k++) {
      const turn = (k * Math.PI) / 180;
      if (tw.pins.every((q) => pinFree(phiL + q - run + turn, 3))) ways++;
    }
    expect(ways).toBeGreaterThan(0); expect(ways).toBeLessThan(25);
    // the slotted end is the right amount of tube
    const blocks = ringBlocks(ri, ro, 0, tw.zone, gaps);
    for (const s of blocks) { expect(closed(s)).toBe(0); expect(vol(s)).toBeGreaterThan(0); }
    const total = blocks.reduce((v, s) => v + vol(s), 0), full = Math.PI * (ro * ro - ri * ri) * tw.zone;
    const cut = tw.pins.length * ((2 * (tw.slot / 2 / rm) * (tw.at + tw.slot / 2) + (run + 2 * (tw.slot / 2 / rm)) * tw.slot - 2 * (tw.slot / 2 / rm) * tw.slot)) * (ro * ro - ri * ri) / 2;
    expect(total).toBeGreaterThan(full - cut * 1.04); expect(total).toBeLessThan(full - cut * 0.96);
  });
  it('the nose cone has its own shoulder and the tube meets it', () => {
    const r = buildStarter(STARTERS.find((s) => s.id === 'classic')!);
    const { pieces, warnings } = printPieces(r);
    const nose = pieces.find((p) => p.name === 'Nose cone')!, upper = pieces.find((p) => p.name.includes('upper'))!;
    expect(pieces.some((p) => p.name.includes('shoulder'))).toBe(false); // no loose part to glue
    expect(warnings).toEqual([]);
    for (const s of nose.shells) { expect(closed(s)).toBe(0); expect(vol(s)).toBeGreaterThan(0); }
    // the lowest shell is the shoulder + collar: narrower than the bore of the tube, widening to the base of the cone
    const collar = nose.shells.find((s) => bounds(s).z0 < 0.01 && bounds(s).r1 > 10)!;
    const tube = upper.shells[0]!;
    expect(bounds(collar).r1).toBeGreaterThan(bounds(tube).r0 - 0.01);            // reaches out to the wall at the base of the cone
    const shoulder = nose.shells.filter((s) => bounds(s).z0 < 0.01);
    expect(shoulder.length).toBe(2); // the shoulder, and the cord bar lying across its open end
    expect(nose.note).toContain('shoulder');
    expect(upper.note).toContain('front end is cut');
    // the nose is the cone length plus the shoulder and its collar
    expect(bounds(nose.shells[0]!).z1).toBeGreaterThan(87 + 12);
  });
  it('the text keeps clear of the slotted end of the tube', () => {
    const r = buildStarter(STARTERS.find((s) => s.id === 'classic')!);
    const { pieces } = printPieces(r, { ...DEFAULT_PRINT, label: { bitmap: BLOCK, raise: 1 } });
    const upper = pieces.find((p) => p.name.includes('upper'))!;
    const ro = 12.4, zone = twistFor(ro, 11.2, 0.2).zone;
    const letters = upper.shells.filter((s) => { const b = bounds(s); return Math.abs(b.r1 - (ro + 1)) < 0.05 && b.r0 > ro - 0.5; });
    expect(letters.length).toBeGreaterThan(3);
    for (const s of letters) expect(bounds(s).z0).toBeGreaterThanOrEqual(zone + 2.9);
  });
  it('text can be turned to read the other way', () => {
    const r = buildStarter(STARTERS.find((s) => s.id === 'classic')!);
    const asym: TextBitmap = { w: 30, h: 12, data: new Uint8Array(30 * 12).map((_, i) => ((i % 30) < 6 && Math.floor(i / 30) < 4 ? 1 : 0)) };
    const up = printPieces(r, { ...DEFAULT_PRINT, label: { bitmap: asym, raise: 1 } }).pieces.find((p) => p.name.includes('upper'))!;
    const down = printPieces(r, { ...DEFAULT_PRINT, label: { bitmap: asym, raise: 1, down: true } }).pieces.find((p) => p.name.includes('upper'))!;
    const block = (p: typeof up) => p.shells.filter((s) => Math.abs(bounds(s).r1 - 13.4) < 0.05)[0]!;
    const zUp = (bounds(block(up)).z0 + bounds(block(up)).z1) / 2, zDown = (bounds(block(down)).z0 + bounds(block(down)).z1) / 2;
    expect(zUp).toBeLessThan(zDown); // the mark that is at the start of the line sits low when it reads upward and high when it reads downward
  });
  it('a pin is a closed diamond standing out of the wall', () => {
    const s = pinShell(10, 12, 20, 1.2, 1.9);
    expect(closed(s)).toBe(0); expect(vol(s)).toBeGreaterThan(0);
    const b = bounds(s);
    expect(b.z0).toBeCloseTo(18.1, 3); expect(b.z1).toBeCloseTo(21.9, 3);
  });
  it('a thread starts with a low ridge so it can start without jamming', () => {
    const plain = helixRidge(9, 10, 0, 12), eased = helixRidge(9, 10, 0, 12, 48, { start: true, end: true });
    expect(closed(eased)).toBe(0); expect(vol(eased)).toBeGreaterThan(0);
    expect(vol(eased)).toBeLessThan(vol(plain));
    expect(bounds(eased).r1).toBeCloseTo(10, 3);
  });
  it('the nose cone has a weight pocket with a hole in a sloped floor and a bar that leaves the hole clear', () => {
    const inner = (z: number) => Math.max(14 - 0.12 * z, 0);
    const parts = noseInsides(inner, 120, 14, 48);
    expect(parts.length).toBe(2);
    for (const s of parts) { expect(closed(s)).toBe(0); expect(vol(s)).toBeGreaterThan(0); }
    const floor = parts[0]!, bar = parts[1]!;
    expect(bounds(floor).r0).toBeGreaterThan(2.9);     // a hole in the middle
    expect(bounds(floor).r0).toBeLessThan(7.1);
    expect(bounds(floor).z1).toBeLessThan(120 * 0.6 + 0.01);
    // the bar is a chord that stays off the middle: its nearest edge is further out than the hole
    let ymin = Infinity; for (let i = 1; i < bar.length; i += 3) ymin = Math.min(ymin, bar[i]!);
    expect(ymin).toBeGreaterThan(bounds(floor).r0);
  });
  it('writes a zip that other tools can read', () => {
    const z = makeZip([{ name: 'a.stl', data: new Uint8Array([1, 2, 3, 4]) }, { name: 'b.stl', data: new Uint8Array(1000).fill(7) }]);
    const dv = new DataView(z.buffer);
    expect(dv.getUint32(0, true)).toBe(0x04034b50);
    expect(dv.getUint32(z.length - 22, true)).toBe(0x06054b50);
    expect(dv.getUint16(z.length - 22 + 10, true)).toBe(2);
    expect(crc32(new TextEncoder().encode('123456789'))).toBe(0xcbf43926);
  });
  it('gives one STL per part as well as the plate', () => {
    const r = buildStarter(STARTERS.find((s) => s.id === 'classic')!);
    const plate = buildPrintPlate(r);
    expect(plate.parts.length).toBe(plate.pieces.length);
    for (const p of plate.parts) expect(p.stl.length).toBeGreaterThan(84);
  });
  it('says what printing in PLA does to the flight: heavier, lower, less stable', () => {
    const r = buildStarter(STARTERS.find((s) => s.id === 'classic')!);
    const plate = buildPrintPlate(r);
    expect(plate.solidMassG).toBeGreaterThan(30); expect(plate.solidMassG).toBeLessThan(200);
    const c = printCheck(r, printWeight(r, plate));
    expect(c.printedG).toBeGreaterThan(c.designG * 1.5);
    expect(c.apogee0).toBeGreaterThan(100); expect(c.apogee1!).toBeLessThan(c.apogee0!);
    expect(c.landing1!).toBeGreaterThan(c.landing0!);
    expect(c.margin1).toBeLessThan(c.margin0);
    const note = printCheckNote(c);
    expect(note).toContain('Printed in PLA'); expect(note).toContain('instead of');
  });
  for (const st of STARTERS) {
    it(`${st.id}: the lug is on the tube, and a body with a motor gets a mount and a cap`, () => {
      const r = buildStarter(st);
      const { pieces, warnings } = printPieces(r, { ...DEFAULT_PRINT, label: { bitmap: BLOCK, raise: 0.6 } });
      const names = pieces.map((p) => p.name.toLowerCase());
      expect(names.some((n) => n === 'launch lug' || n.startsWith('launch lug'))).toBe(false);
      const hasMotorTube = r.stages.some((s) => s.components.some((c) => c.type === 'tube' && c.children.some((k) => k.type === 'motor')));
      const noMount = warnings.some((w) => /screw-(in|on)|cluster|motor mount/i.test(w));
      if (hasMotorTube && !noMount) {
        expect(names.some((n) => n.includes('motor cap'))).toBe(true);
        expect(pieces.some((p) => p.note.includes('motor mount is built in'))).toBe(true);
      }
      if (pieces.some((p) => p.note.includes('raised text'))) expect(pieces.filter((p) => p.note.includes('raised text')).length).toBe(1);
    });
  }
});

describe('whistling nose cone', () => {
  const build = (whistle: boolean) => {
    const r = buildStarter(STARTERS.find((s) => s.id === 'classic')!);
    const nose = r.stages[0]!.components[0]!;
    if (nose.type !== 'nose') throw new Error('no nose');
    nose.whistle = whistle;
    return { r, out: printPieces(r) };
  };
  it('is made of closed shells with a hole in the tip and a window in the side', () => {
    const plain = build(false).out.pieces.find((p) => /nose/i.test(p.name))!;
    const { out } = build(true);
    const piece = out.pieces.find((p) => /nose/i.test(p.name))!;
    expect(out.warnings.filter((w) => /whistle/i.test(w))).toEqual([]);
    for (const sh of piece.shells) { expect(closed(sh)).toBe(0); expect(vol(sh)).toBeGreaterThan(0); }
    expect(piece.note).toMatch(/whistle/i);
    // the tip is open: nothing on the axis at the very top
    const top = Math.max(...piece.shells.map((sh) => bounds(sh).z1));
    const topPlain = Math.max(...plain.shells.map((sh) => bounds(sh).z1));
    expect(top).toBeLessThan(topPlain - 0.5);
    const near = piece.shells.flatMap((sh) => { const o: number[] = []; for (let i = 0; i < sh.length; i += 3) if (sh[i + 2]! > top - 0.01 && Math.hypot(sh[i]!, sh[i + 1]!) < 1.5) o.push(i); return o; });
    expect(near.length).toBe(0);
    // the window faces +X: one band of wall, a few mm tall, has nothing at all on that side
    const band = piece.shells.find((sh) => { const b = bounds(sh); return b.z1 - b.z0 > 3 && b.z1 - b.z0 < 7 && b.r1 > 4; });
    expect(band).toBeDefined();
    let onSide = 0, other = 0;
    for (let i = 0; i < band!.length; i += 3) { const a = Math.atan2(band![i + 1]!, band![i]!); if (Math.abs(a) < 0.25) onSide++; if (Math.abs(Math.abs(a) - Math.PI) < 0.25) other++; }
    expect(onSide).toBe(0);
    expect(other).toBeGreaterThan(0);
    // less plastic than the plain cone, but not much
    const v = (pc: typeof piece) => pc.shells.reduce((a, sh) => a + vol(sh), 0);
    expect(v(piece)).toBeLessThan(v(plain) * 1.05);
  });
  it('is refused with a warning when the cone is too slim', () => {
    const r = buildStarter(STARTERS.find((s) => s.id === 'classic')!);
    const nose = r.stages[0]!.components[0]!;
    if (nose.type !== 'nose') throw new Error('no nose');
    nose.whistle = true; nose.baseDiameter = 0.008; nose.length = 0.03;
    const { warnings } = printPieces(r);
    expect(warnings.some((w) => /whistle/i.test(w))).toBe(true);
  });
});

describe('twist-lock between two body tubes', () => {
  /** A rocket with a plain body tube added ahead of the tube that carries the fins, the same size as it. */
  const twoTubes = (id: string) => {
    const r = buildStarter(STARTERS.find((s) => s.id === id)!);
    const comps = r.stages[0]!.components;
    const i = comps.findIndex((c) => c.type === 'tube' && c.children.some((k) => k.type === 'fins'));
    if (i < 0) return null;
    const fin = comps[i]!;
    if (fin.type !== 'tube') return null;
    if (comps[i - 1]?.type === 'tube') return null;
    const up = JSON.parse(JSON.stringify(fin)) as typeof fin;
    up.id = 'extra-tube'; up.name = 'Upper tube'; up.length = 0.2; up.children = [];
    comps.splice(i, 0, up);
    return r;
  };
  it('the plain tube gets slots, the fin can gets a shoulder with pins, and everything is closed', () => {
    const r = twoTubes('classic');
    expect(r).not.toBeNull();
    const { pieces, warnings } = printPieces(r!);
    expect(warnings.filter((w) => /twist|slot|pin/i.test(w))).toEqual([]);
    const upper = pieces.find((p) => p.name === 'Upper tube')!;
    expect(upper.note).toMatch(/L-shaped slots/);
    const can = pieces.find((p) => /fin can/.test(p.name))!;
    expect(can.note).toMatch(/pins/);
    for (const pc of [upper, can]) for (const sh of pc.shells) { expect(closed(sh)).toBe(0); expect(vol(sh)).toBeGreaterThan(0); }
    // the can is taller than the tube it would be without a shoulder, by the shoulder
    const ro = 12.4, tw = twistFor(ro, 11.2, 0.2);
    const top = Math.max(...can.shells.map((sh) => bounds(sh).z1));
    expect(top).toBeGreaterThan(tw.shoulder);
    expect(Math.max(...pieces.flatMap((p) => p.shells.map((sh) => bounds(sh).z1)))).toBeLessThanOrEqual(DEFAULT_PRINT.bedZ);
  });
  it('works on every starter that can have a tube added ahead of its fins, and the pieces still fit the plate', () => {
    let tried = 0;
    for (const st of STARTERS) {
      const r = twoTubes(st.id);
      if (!r) continue;
      tried++;
      const { pieces } = printPieces(r);
      for (const pc of pieces) {
        for (const sh of pc.shells) { expect(closed(sh), `${st.id} ${pc.name}`).toBe(0); expect(vol(sh)).toBeGreaterThan(0); }
        for (const sh of pc.shells) expect(bounds(sh).z1 - bounds(sh).z0, `${st.id} ${pc.name} height`).toBeLessThanOrEqual(DEFAULT_PRINT.bedZ + 0.01);
      }
    }
    expect(tried).toBeGreaterThan(0);
  });
  it('two plain tubes lock together too', () => {
    const r = twoTubes('classic')!;
    const comps = r.stages[0]!.components;
    const can = comps.find((c) => c.type === 'tube' && c.children.some((k) => k.type === 'fins'))!;
    const second = JSON.parse(JSON.stringify(comps.find((c) => c.id === 'extra-tube')!)) as typeof can;
    second.id = 'extra-tube-2'; second.name = 'Middle tube';
    comps.splice(comps.indexOf(can), 0, second);
    const { pieces } = printPieces(r);
    const up = pieces.find((p) => p.name === 'Upper tube')!, mid = pieces.find((p) => p.name === 'Middle tube')!;
    expect(up.note).toMatch(/L-shaped slots/);
    expect(mid.note).toMatch(/L-shaped slots/);
    expect(mid.note).toMatch(/pins/);
    expect(pieces.find((p) => /fin can/.test(p.name))!.note).toMatch(/pins/);
    for (const sh of mid.shells) { expect(closed(sh)).toBe(0); expect(vol(sh)).toBeGreaterThan(0); }
  });
  it('a tube of a different size is not locked on (and nothing breaks)', () => {
    const r = twoTubes('classic')!;
    const up = r.stages[0]!.components.find((c) => c.id === 'extra-tube');
    if (up?.type !== 'tube') throw new Error('no tube');
    up.outerDiameter *= 1.3;
    const { pieces } = printPieces(r);
    expect(pieces.find((p) => p.name === 'Upper tube')!.note).not.toMatch(/L-shaped slots/);
  });
});

describe('the cord bar in the nose cone shoulder', () => {
  it('is a closed diamond bar across the shoulder, off centre, that leaves a clear opening', () => {
    const r = buildStarter(STARTERS.find((s) => s.id === 'classic')!);
    const nose = printPieces(r).pieces.find((p) => p.name === 'Nose cone')!;
    expect(nose.note).toMatch(/bar across the shoulder/);
    const bar = nose.shells.find((sh) => { const b = bounds(sh); return b.z0 < 1e-6 && b.z1 > 2.5 && b.z1 < 4; }); // lies on the plate, at the open end of the shoulder
    expect(bar).toBeDefined();
    expect(closed(bar!)).toBe(0);
    expect(vol(bar!)).toBeGreaterThan(0);
    let yMin = Infinity, yMax = -Infinity, xMax = 0;
    for (let i = 0; i < bar!.length; i += 3) { yMin = Math.min(yMin, bar![i + 1]!); yMax = Math.max(yMax, bar![i + 1]!); xMax = Math.max(xMax, Math.abs(bar![i]!)); }
    expect(yMin).toBeGreaterThan(0); // off centre: all on one side of the middle, so the middle stays open
    expect(xMax).toBeGreaterThan(5);
  });
});


describe('a slim rocket: 18 mm motor in an 18.7 mm body', () => {
  const slim = () => {
    const r = buildStarter(STARTERS.find((s) => s.id === 'classic')!);
    for (const c of r.stages[0]!.components) {
      if (c.type === 'nose') { c.baseDiameter = 0.0187; c.thickness = 0.0012; }
      if (c.type === 'tube') { c.outerDiameter = 0.0187; c.thickness = 0.0005; for (const k of c.children) if (k.type === 'motor') { k.motorDiameter = 0.018; k.motorLength = 0.07; } }
    }
    return r;
  };
  it('the mount is a collar wider than the body that carries the thread', () => {
    const m = mountFor(0.018, 0.07, 1, 9.35, 9.15, DEFAULT_PRINT, () => {}, 'x', 30)!;
    expect(m).toBeTruthy();
    expect(m.wide).toBe(true);
    expect(m.rBr).toBeGreaterThan(9.35);
    expect(m.zS).toBeGreaterThanOrEqual(m.Lm);
    expect(m.zT).toBeCloseTo(m.zS + (m.rBr - 9.35), 6);
    expect(mountFor(0.018, 0.07, 1, 9.35, 9.15, DEFAULT_PRINT, () => {}, 'x', 90)!.zS).toBeCloseTo(92, 6); // reaches the fins' roots
  });
  it('has its fin can, with the thread, and the cap that screws on', () => {
    const { pieces, warnings } = printPieces(slim());
    expect(warnings.some((w) => /does not fit a screw-on/.test(w))).toBe(false);
    const can = pieces.find((p) => p.name.includes('fin can'))!, cap = pieces.find((p) => p.name.includes('motor cap'))!;
    expect(cap).toBeDefined();
    expect(can.note).toMatch(/collar/);
    const m = mountFor(0.018, 0.07, 1, 9.35, 9.15, DEFAULT_PRINT, () => {}, 'x')!;
    for (const s of [...can.shells, ...cap.shells]) { expect(closed(s)).toBe(0); expect(vol(s)).toBeGreaterThan(0); }
    // the cap goes over the collar's thread, and the fins stand outside the cap
    const capR = bounds(cap.shells[0]!).r1;
    expect(capR).toBeGreaterThan(m.rBc);
    const low = can.shells.map((s) => bounds(s)).filter((b) => b.z0 < 1e-6);
    expect(low.filter((b) => b.r0 >= capR + 0.39).length).toBeGreaterThanOrEqual(3);
    // nothing but the lip blocks the motor's bore (radius 9.35) between the plate and the lip
    const bore = can.shells.map((s) => bounds(s)).filter((b) => b.r0 < 9.2 && b.z0 < 40);
    for (const b of bore) expect(b.r0).toBeGreaterThan(9.35 - 1.6 - 0.1);
  });
  it('the nose cone still has its bar across the shoulder', () => {
    const nose = printPieces(slim()).pieces.find((p) => p.name === 'Nose cone')!;
    expect(nose.note).toMatch(/bar across the shoulder/);
    const bar = nose.shells.find((sh) => { const b = bounds(sh); return b.z0 < 1e-6 && b.z1 > 2.5 && b.z1 < 4; }); // lies on the plate, at the open end of the shoulder
    expect(bar).toBeDefined();
    expect(closed(bar!)).toBe(0); expect(vol(bar!)).toBeGreaterThan(0);
  });
});

describe('nose cone shoulder', () => {
  it('the ribs stay inside the tube wall, so the ejection charge can push the nose off', () => {
    for (const st of STARTERS) {
      const r = buildStarter(st);
      const comps = r.stages.flatMap((x) => x.components);
      const ni = comps.findIndex((c) => c.type === 'nose'); const tube = comps[ni + 1] as { type: string; outerDiameter: number; thickness: number } | undefined;
      if (ni < 0 || tube?.type !== 'tube') continue;
      const riT = (tube.outerDiameter / 2 - tube.thickness) * 1000;
      const nose = printPieces(r).pieces.find((p) => /nose/i.test(p.name));
      if (!nose) continue;
      let ribR = 0;
      for (const sh of nose.shells) for (let i = 0; i < sh.length; i += 3) if (sh[i + 2]! < 10) ribR = Math.max(ribR, Math.hypot(sh[i]!, sh[i + 1]!));
      expect(ribR, st.id).toBeLessThanOrEqual(riT - 0.05);
      expect(nose.note).toContain('gentle tug');
    }
  });
});

describe('altimeter holder in the nose cone', () => {
  const withAlt = (i: number, on = true) => {
    const r = buildStarter(STARTERS[i]!);
    const nose = r.stages[0]!.components.find((c) => c.type === 'nose') as NoseCone;
    nose.altimeter = on;
    return r;
  };
  it('is off unless asked for, and the cone prints exactly as before', () => {
    const a = printPieces(withAlt(4, false)), b = printPieces(buildStarter(STARTERS[4]!));
    expect(a.pieces.find((p) => /nose/i.test(p.name))!.shells.length).toBe(b.pieces.find((p) => /nose/i.test(p.name))!.shells.length);
  });
  it('adds a closed holder to a cone and tube wide enough, with a note that says how to use it', () => {
    let found = false;
    for (let i = 0; i < STARTERS.length; i++) {
      const base = printPieces(withAlt(i, false)), alt = printPieces(withAlt(i));
      const n0 = base.pieces.find((p) => /nose/i.test(p.name))!, n1 = alt.pieces.find((p) => /nose/i.test(p.name))!;
      if (!/holder for the altimeter/.test(n1.note)) { expect(alt.warnings.join(' '), `starter ${i}`).toMatch(/no altimeter holder/); continue; }
      found = true;
      expect(n1.shells.length).toBeGreaterThan(n0.shells.length - 2); // (the cord bar is swapped for the strap arches)
      for (const sh of n1.shells) expect(closed(sh), `starter ${i}`).toBe(0);
      expect(n1.note).toMatch(/cable tie/);
      expect(n1.note).toMatch(/test-fit/);
    }
    expect(found).toBe(true);
  });
  it('says so, and keeps the cord bar, when the cone is too slim for it', () => {
    const r = withAlt(0);
    const { pieces, warnings } = printPieces(r);
    expect(warnings.join(' ')).toMatch(/no altimeter holder/);
    expect(pieces.find((p) => /nose/i.test(p.name))!.note).not.toMatch(/holder for the altimeter/);
    expect(pieces.find((p) => /nose/i.test(p.name))!.note).toMatch(/bar across the shoulder/);
  });
  it('adds the altimeter’s weight to the rocket', () => {
    const a = analyze(withAlt(4, false)), b = analyze(withAlt(4));
    expect(b.mass - a.mass).toBeCloseTo(ALTIMETER_DEFAULT.mass, 6);
  });
});

describe('fin cant in the print', () => {
  const finned = (cant: number) => {
    const r = buildStarter(STARTERS[1]!);
    for (const st of r.stages) for (const p of st.components) for (const c of p.children) if (c.type === 'fins') c.cant = cant;
    return printPieces(r).pieces.flatMap((p) => p.shells);
  };
  const box = (shells: Shell[]) => { let x0 = Infinity, x1 = -Infinity, z0 = Infinity, z1 = -Infinity; for (const t of shells) for (let i = 0; i < t.length; i += 3) { x0 = Math.min(x0, t[i]!); x1 = Math.max(x1, t[i]!); z0 = Math.min(z0, t[i + 2]!); z1 = Math.max(z1, t[i + 2]!); } return { x0, x1, z0, z1 }; };
  it('twists the printed fins, and a straight fin is unchanged', () => {
    const flat = finned(0), canted = finned(10), again = finned(0);
    const total = (sh: Shell[]) => sh.reduce((n, t) => n + vol(t), 0);
    expect(total(flat)).toBeCloseTo(total(again), 3);
    const a = box(flat), b = box(canted);
    expect(JSON.stringify(a)).not.toEqual(JSON.stringify(b));
    expect(b.z0).toBeGreaterThanOrEqual(0);
  });
});
