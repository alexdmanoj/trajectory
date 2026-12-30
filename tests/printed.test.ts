import { describe, expect, it } from 'vitest';
import { analyze } from '../src/engine/analysis';
import { diagnose } from '../src/engine/doctor';
import { parseDesign, serializeDesign } from '../src/engine/designfile';
import { DEFAULT_FLIGHT, simulateFlight } from '../src/engine/flight';
import { healthChecks, readiness } from '../src/engine/health';
import { liftLimit, liftOf, strongerEstes } from '../src/engine/liftLimits';
import { motorMounts, type BodyTube, type Rocket } from '../src/engine/model';
import { applyMotor, findMotor } from '../src/engine/motors';
import { asPrinted, isPrinted, printable, printIssue, printVerdict, printWeight } from '../src/engine/printCheck';
import { STARTERS, buildStarter } from '../src/engine/starters';
import { buildPrintPlate } from '../src/engine/stl';
import { rocketFromTemplate, type Template } from '../src/engine/templates/optimizer';
import { DEFAULT_THRESHOLDS as TH } from '../src/engine/thresholds';
import library from '../src/data/templates.json';

const starter = (id: string) => buildStarter(STARTERS.find((s) => s.id === id)!);
const tubeOf = (r: Rocket) => r.stages[0]!.components.find((c): c is BodyTube => c.type === 'tube')!;
const weigh = (r: Rocket) => printWeight(r, buildPrintPlate(r));
const sim = (r: Rocket) => simulateFlight(r, DEFAULT_FLIGHT);
/** A starter with this motor and delay, loaded until it weighs `grams` ready to fly. */
const loaded = (motor: string, delay: number | undefined, grams: number) => {
  const r = starter('classic'), m = motorMounts(r)[0]!.mount;
  applyMotor(m, findMotor('Estes', motor)!); m.delay = delay;
  const t = tubeOf(r); t.massOverride = 0.001; t.massOverride += grams / 1000 - analyze(r).mass;
  return r;
};

describe('the maker’s weight limit', () => {
  it('uses the figure on the pack, by delay', () => {
    const b4 = findMotor('Estes', 'B4')!;
    expect(liftLimit(b4, 4)).toEqual({ limit: 0.099, name: 'B4-4' });
    expect(liftLimit(b4, 2)).toEqual({ limit: 0.113, name: 'B4-2' });
    expect(liftLimit(b4)).toEqual({ limit: 0.113, name: 'B4' }); // no delay chosen: the highest limit, so nothing is flagged by a guess
    expect(liftLimit(findMotor('AeroTech', 'F23'))).toBeNull();
  });
  it('knows every Estes black powder motor on sale', () => {
    for (const n of ['1/4A3', '1/2A3', '1/2A6', 'A3', 'A8', 'A10', 'B4', 'B6', 'C5', 'C6', 'C11', 'D12', 'E12', 'E16', 'F15']) expect(liftLimit(findMotor('Estes', n)), n).not.toBeNull();
  });
  it('stops a rocket well over the limit, warns a little over it, and is quiet under it', () => {
    const found = (g: number) => { const r = loaded('B4', 4, g); return diagnose(r, sim(r)).find((i) => i.id === 'too-heavy'); };
    expect(found(150)!.severity).toBe('error');
    expect(found(150)!.title).toContain('B4-4'); expect(found(150)!.title).toContain('99 g'); expect(found(150)!.detail).toContain('C5-3');
    expect(found(103)!.severity).toBe('warn');
    expect(found(95)).toBeUndefined();
  });
  it('adds up a cluster', () => {
    const r = loaded('B4', 4, 150); motorMounts(r)[0]!.mount.cluster = 2;
    expect(liftOf(r)).toMatchObject({ limit: 0.198, count: 2 });
  });
  it('suggests a motor only when one of that size can lift it', () => {
    const b4 = findMotor('Estes', 'B4')!;
    expect(strongerEstes(b4, 0.15)?.name).toBe('C5-3');
    expect(strongerEstes(b4, 0.12)?.name).toBe('C5-3'); // a B6-2 could just lift 120 g, with nothing left for nose weight
    expect(strongerEstes(b4, 0.4)).toBeNull();
    const r = loaded('B4', 4, 150), fix = diagnose(r, sim(r)).find((i) => i.id === 'too-heavy')!.fixes![0]!;
    fix.apply!(r);
    expect(motorMounts(r)[0]!.mount).toMatchObject({ designation: 'Estes C5', delay: 3 });
    expect(diagnose(r, sim(r)).some((i) => i.id === 'too-heavy')).toBe(false);
  });
  it('shows the weight against the limit in the report', () => {
    const r = loaded('B4', 4, 150), c = healthChecks(r, sim(r), TH, 'metric').find((x) => x.id === 'lift')!;
    expect(c.status).toBe('fail'); expect(c.value).toBe('150 g'); expect(c.target).toContain('99 g or less for the B4-4');
    expect(healthChecks(starter('mid'), sim(starter('mid')), TH, 'metric').some((x) => x.id === 'lift')).toBe(false);
  });
  it('flags no ready-made rocket', () => {
    for (const s of STARTERS) { const r = buildStarter(s), l = liftOf(r); if (l) expect(analyze(r).mass, s.id).toBeLessThan(l.limit); }
    let seen = 0;
    for (const t of (library as unknown as { templates: Template[] }).templates.filter((x) => x.name.startsWith('Estes'))) {
      const r = rocketFromTemplate(t), l = r && liftOf(r);
      if (r && l) { seen++; expect(analyze(r).mass, t.name).toBeLessThanOrEqual(l.limit); }
    }
    expect(seen).toBeGreaterThan(10);
  });
});

describe('the rocket as a 3D print', () => {
  it('weighs what its print file weighs, and balances where the plastic is', () => {
    for (const s of STARTERS) {
      const r = buildStarter(s), w = weigh(r), p = asPrinted(r, w), t = tubeOf(p);
      const g = analyze(p).parts.filter((x) => ['nose', 'tube', 'fins', 'lug'].includes(x.type) || x.name === 'Printed extras').reduce((a, x) => a + x.mass * 1000, 0);
      expect(g, s.id).toBeCloseTo(w.solidG, 0);
      // the mount is round the motor and the thicker wall is above it: not all at the tail, and not up by the nose
      expect(w.fromTail, s.id).toBeGreaterThan(0.03); expect(w.fromTail, s.id).toBeLessThan(t.length * 0.6);
    }
  });
  it('says a good light design is not ready to launch as a print', () => {
    const r = starter('classic'), v = printVerdict(r, weigh(r));
    expect(readiness(diagnose(r, sim(r)), sim(r), null).level).toBe('go');
    expect(v.level).toBe('stop'); expect(v.differs).toBe(true);
    expect(v.printed.mass).toBeGreaterThan(v.drawn.mass * 1.5); expect(v.printed.margin).toBeLessThan(1);
    const note = printIssue(v)!;
    expect(note.severity).toBe('info'); // a note: the design as drawn is still fine to build in card
    expect(readiness([note], sim(r), null).level).toBe('go');
  });
  it('switches the design to its printed weights once, and then has nothing more to say', () => {
    const r = starter('classic');
    printIssue(printVerdict(r, weigh(r)))!.fixes![0]!.apply!(r);
    expect(isPrinted(r)).toBe(true);
    const once = analyze(r).mass, again = asPrinted(r, weigh(r)), v = printVerdict(r, weigh(r));
    expect(analyze(again).mass).toBeCloseTo(once, 3); // the extras are not added a second time
    expect(v.differs).toBe(false); expect(printIssue(v)).toBeNull();
    expect(readiness(diagnose(r, sim(r)), sim(r), null).level).toBe('stop'); // now the design itself says so
    const back = parseDesign(serializeDesign(r));
    expect(back.ok && isPrinted(back.rocket)).toBe(true); // and it stays that way in a saved file
  });
  it('leaves parts alone that the person has weighed', () => {
    const r = starter('classic'); for (const c of r.stages[0]!.components) { c.massOverride = 0.02; for (const k of c.children) if (k.type === 'fins' || k.type === 'lug') k.massOverride = 0.003; }
    const v = printVerdict(r, weigh(r));
    expect(v.printed.mass).toBeCloseTo(v.drawn.mass, 4); expect(isPrinted(asPrinted(r, weigh(r)))).toBe(false);
  });
  it('does not call a motor too wide when the kit makes a collar for it', () => {
    const r = starter('mini');
    expect(printVerdict(r, weigh(r)).problems.join()).not.toContain('wider than the body tube');
  });
  it('judges the print in the same wind and air as the design', () => {
    const r = starter('classic'), w = weigh(r), calm = printVerdict(r, w), high = printVerdict(r, w, { ...DEFAULT_FLIGHT, surface: { T0: 303, p0: 75000 } });
    expect(high.printed.landing!).toBeGreaterThan(calm.printed.landing!);
  });
  it('asks only about rockets a printer could make', () => {
    expect(printable(starter('classic'))).toBe(true); expect(printable(starter('l1'))).toBe(false);
  });
});
