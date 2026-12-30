/**
 * RASAero II (.CDX1) exporter. RASAero describes the outside of a rocket only: a nose, tubes, straight transitions, trapezoidal fins and up to
 * two boosters below, in inches and pounds. What it has no room for is said in the notes. OpenRocket 24.12 loads the result in tests/openrocket-exports.test.ts.
 */
import { isGlider } from '../glider';
import { analyze } from '../analysis';
import type { FlightOptions } from '../flight';
import { closestPower, finTrapezoid } from '../geometry';
import { recoveryCdA, type BodyTube, type Finish, type FinSet, type NoseCone, type Parachute, type Parent, type Rocket, type Transition } from '../model';
import { esc, type ExportFile } from './shared';

const IN = 39.3700787, LB = 2.20462262, FT = 3.2808399;
const f = (v: number) => (Number.isFinite(v) ? String(+v.toFixed(4)) : '0');
const tag = (name: string, v: string | number) => `<${name}>${typeof v === 'number' ? f(v) : esc(v)}</${name}>`;
const flag = (b: boolean) => (b ? 'True' : 'False');
const SURFACE: Record<Finish, string> = { polished: 'Polished', optimum: 'Smooth Paint', smooth: 'Camouflage Paint', normal: 'Rough Camouflage Paint', unfinished: 'Galvanized Metal', roughunfinished: 'Cast Iron (Very Rough)', rough: 'Cast Iron (Very Rough)' };

export type RasAeroOptions = Partial<Pick<FlightOptions, 'railLength' | 'launchAngle' | 'windSpeed' | 'siteAltitude'>>;

/** The file, or the reason this design cannot be one. */
export function exportRasAero(r: Rocket, opt: RasAeroOptions = {}): ExportFile | { reason: string } {
  const a = analyze(r), notes = new Set<string>();
  if (isGlider(r)) return { reason: 'RASAero II is for rockets with fins spaced evenly round the body, so it has no way to describe a glider. Export it for OpenRocket or RockSim instead.' };
  const nose = r.stages[0]?.components[0];
  if (nose?.type !== 'nose') return { reason: 'RASAero II needs a rocket that starts with a nose cone.' };
  if (!r.stages[0]!.components.some((c) => c.type === 'tube')) return { reason: 'RASAero II needs a body tube behind the nose cone.' };
  if (r.stages.length > 3) return { reason: 'RASAero II has room for a rocket with two boosters below it. This design has more stages.' };

  const at = (id: string) => a.layout[id]?.x ?? a.parts.find((p) => p.id === id)!.x;
  const finXml = (s: FinSet, end: number): string => {
    const t = finTrapezoid(s);
    if (s.shape && s.shape !== 'trapezoid') notes.add('RASAero II only has straight-edged fins, so the curved or free-form ones are written as the trapezoid with the same area and span.');
    if (s.cant) notes.add('Fin cant has no place in the file.');
    return `<Fin>${tag('Count', s.count)}${tag('Chord', t.rootChord * IN)}${tag('Span', t.span * IN)}${tag('SweepDistance', t.sweep * IN)}${tag('TipChord', t.tipChord * IN)}${tag('Thickness', s.thickness * IN)}${tag('LERadius', 0)}${tag('Location', (end - at(s.id)) * IN)}${tag('AirfoilSection', s.crossSection === 'square' ? 'Square' : s.crossSection === 'airfoil' ? 'Subsonic NACA' : 'Rounded')}${tag('FX1', 0)}${tag('FX3', 0)}</Fin>`;
  };
  const guides = (parts: Parent[]): string => {
    const kids = parts.flatMap((p) => p.children), lug = kids.find((c) => c.type === 'lug'), button = kids.find((c) => c.type === 'railbutton');
    return tag('LaunchLugDiameter', lug?.type === 'lug' ? lug.outerDiameter * IN : 0) + tag('LaunchLugLength', lug?.type === 'lug' ? lug.length * IN : 0)
      + tag('RailGuideDiameter', !lug && button?.type === 'railbutton' ? button.outerDiameter * IN : 0) + tag('RailGuideHeight', !lug && button?.type === 'railbutton' ? Math.max(button.height ?? 0, button.baseHeight + button.flangeHeight) * IN : 0) + tag('LaunchShoeArea', 0);
  };
  const finsOf = (p: Parent) => p.children.filter((c): c is FinSet => c.type === 'fins').sort((x, y) => at(x.id) - at(y.id));
  const inside = (parts: Parent[]) => {
    for (const p of parts) for (const c of p.children) {
      if (c.type === 'strapon') notes.add(`RASAero II has no strap-on ${c.mode === 'pod' ? 'pods' : 'boosters'}, so they are left out.`);
      if (c.type === 'tubefins') notes.add('RASAero II has no tube fins, so they are left out.');
      if (c.type === 'fins' && p.type !== 'tube') notes.add(`RASAero II only has fins on body tubes, so ${c.name} on ${p.name} is left out.`);
    }
  };

  const noseXml = (p: NoseCone): string => {
    let shape = 'Tangent Ogive', power: number | null = null;
    if (p.shape === 'conical') shape = 'Conical';
    else if (p.shape === 'ellipsoid') shape = 'Elliptical';
    else if (p.shape === 'haack' && (p.param < 0.03 || Math.abs(p.param - 1 / 3) < 0.03)) shape = p.param < 0.03 ? 'Von Karman Ogive' : 'LV-Haack';
    else if (p.shape === 'power') power = p.param;
    else if (p.shape !== 'ogive' || Math.abs(p.param - 1) > 0.01) {
      power = closestPower(p).param;
      notes.add(`RASAero II does not have the exact shape of “${p.name}”, so the closest one it has is used.`);
    }
    if (power !== null) shape = 'Power Law';
    return `<NoseCone>${tag('PartType', 'NoseCone')}${tag('Length', p.length * IN)}${tag('Diameter', p.baseDiameter * IN)}${tag('Shape', shape)}${power === null ? '' : tag('PowerLaw', power)}${tag('BluntRadius', 0)}${tag('Location', 0)}${tag('Color', 'Black')}</NoseCone>`;
  };
  /** A body tube. RASAero gives each tube one set of fins, so a tube with more is cut between them. */
  const tubeXml = (p: BodyTube): string => {
    const x0 = at(p.id), x1 = x0 + p.length, sets = finsOf(p), cuts = [x0];
    const keep: FinSet[] = [];
    for (const s of sets) {
      const last = keep[keep.length - 1];
      if (last && at(last.id) + last.rootChord > at(s.id) + 1e-6) { notes.add(`RASAero II has one set of fins at each place along the body, so ${s.name} is left out.`); continue; }
      if (last) cuts.push((at(last.id) + last.rootChord + at(s.id)) / 2);
      keep.push(s);
    }
    cuts.push(x1);
    return cuts.slice(0, -1).map((from, i) => `<BodyTube>${tag('PartType', 'BodyTube')}${tag('Length', (cuts[i + 1]! - from) * IN)}${tag('Diameter', p.outerDiameter * IN)}${i === 0 ? guides([p]) : guides([])}${tag('Location', from * IN)}${tag('Color', 'Black')}${tag('BoattailLength', 0)}${tag('BoattailRearDiameter', 0)}${tag('BoattailOffset', 0)}${tag('Overhang', 0)}${keep[i] ? finXml(keep[i]!, cuts[i + 1]!) : ''}</BodyTube>`).join('');
  };
  const straight = (p: Transition) => { if (p.shape && p.shape !== 'conical') notes.add(`RASAero II only has straight transitions, so ${p.name} is written as a straight one.`); };
  const transitionXml = (p: Transition): string => { straight(p); return `<Transition>${tag('PartType', 'Transition')}${tag('Length', p.length * IN)}${tag('Diameter', p.foreDiameter * IN)}${tag('RearDiameter', p.aftDiameter * IN)}${tag('Location', at(p.id) * IN)}${tag('Color', 'Black')}</Transition>`; };

  const top = r.stages[0]!.components;
  inside(top);
  let body = noseXml(nose);
  for (const p of top.slice(1)) body += p.type === 'tube' ? tubeXml(p) : p.type === 'transition' ? transitionXml(p) : '';
  // a booster is one tube with one set of fins, with a step in front of it and a boattail behind it
  for (const st of r.stages.slice(1)) {
    const parts = st.components, tubes = parts.filter((p): p is BodyTube => p.type === 'tube');
    if (!tubes.length) return { reason: `RASAero II needs a body tube in every booster, and ${st.name} has none.` };
    inside(parts);
    const first = parts.indexOf(tubes[0]!), last = parts.indexOf(tubes[tubes.length - 1]!), fore = parts.slice(0, first), aft = parts.slice(last + 1), wide = Math.max(...tubes.map((t) => t.outerDiameter));
    if (tubes.some((t) => Math.abs(t.outerDiameter - wide) > 1e-4) || parts.slice(first, last).some((p) => p.type !== 'tube')) notes.add(`A booster in RASAero II is one straight tube, so ${st.name} is written as one, as wide as its widest part.`);
    const x0 = at(tubes[0]!.id), x1 = at(tubes[tubes.length - 1]!.id) + tubes[tubes.length - 1]!.length, sets = tubes.flatMap(finsOf), tail = aft.find((p): p is Transition => p.type === 'transition'), shoulder = fore.reduce((s, p) => s + p.length, 0);
    if (sets.length > 1) notes.add(`A booster in RASAero II has one set of fins, so only the last one on ${st.name} is kept.`);
    if (tail) straight(tail);
    body += `<Booster>${tag('PartType', 'Booster')}${tag('Length', (x1 - x0) * IN)}${tag('Diameter', wide * IN)}${guides(tubes)}${shoulder ? tag('ShoulderLength', shoulder * IN) : ''}${tag('Location', x0 * IN)}${tag('Color', 'Black')}${tag('NozzleExitDiameter', 0)}${tail ? tag('BoattailLength', tail.length * IN) + tag('BoattailRearDiameter', tail.aftDiameter * IN) : ''}${sets.length ? finXml(sets[sets.length - 1]!, x1) : ''}</Booster>`;
  }

  /** Loaded weight and balance of the rocket from the top stage down to this one, as RASAero wants them. */
  const loaded = (count: number) => { const q = analyze({ ...r, stages: r.stages.slice(0, count) }); return { m: q.mass * LB, cg: q.cg * IN }; };
  const s0 = loaded(1), b1 = r.stages.length > 1 ? loaded(2) : null, b2 = r.stages.length > 2 ? loaded(3) : null, gap = (k: number) => r.stages[k]?.separationDelay ?? 0;
  const chutes = top.flatMap((p) => p.children).filter((c): c is Parachute => c.type === 'parachute').sort((x, y) => (x.deploy.event === 'altitude' ? 1 : 0) - (y.deploy.event === 'altitude' ? 1 : 0)).slice(0, 2);
  if (chutes.some((c) => !['apogee', 'altitude'].includes(c.deploy.event))) notes.add('Parachutes that open on a delay or an ejection charge are written as opening at the top.');
  const dev = (i: number) => { const c = chutes[i], low = c?.deploy.event === 'altitude', cd = c && c.shape !== 'streamer' ? c.cd : 0.8; return c ? { alt: (low ? c.deploy.value : 200) * FT, size: Math.sqrt((4 * recoveryCdA(c)) / (Math.PI * cd)) * IN, ev: low ? 'Altitude' : 'Apogee', cd } : null; };
  const d1 = dev(0), d2 = dev(1), finish = (top.find((p) => p.finish) ?? top[0]!).finish ?? 'normal';
  notes.add('The motors are not in the file: pick them in RASAero II. The weight and balance written with it include the motors you have now.');

  const text = `<RASAeroDocument>\n<FileVersion>2</FileVersion>\n<RocketDesign>${body}${tag('Surface', SURFACE[finish])}${tag('CD', 0)}${tag('ModifiedBarrowman', 'False')}${tag('Turbulence', 'False')}${tag('SustainerNozzle', 0)}${tag('Booster1Nozzle', 0)}${tag('Booster2Nozzle', 0)}${tag('UseBooster1', flag(!!b1))}${tag('UseBooster2', flag(!!b2))}${tag('Comments', `${r.name}, exported from Trajectory`)}</RocketDesign>\n`
    + `<LaunchSite>${tag('Altitude', (opt.siteAltitude ?? 0) * FT)}${tag('Pressure', 29.92 * (1 - 2.25577e-5 * (opt.siteAltitude ?? 0)) ** 5.25588)}${tag('RodAngle', opt.launchAngle ?? 0)}${tag('RodLength', (opt.railLength ?? 1) * FT)}${tag('Temperature', 59 - 0.0117 * (opt.siteAltitude ?? 0))}${tag('WindSpeed', (opt.windSpeed ?? 0) * 2.23694)}</LaunchSite>\n`
    + `<Recovery>${tag('Altitude1', d1?.alt ?? 0)}${tag('Altitude2', d2?.alt ?? 0)}${tag('DeviceType1', d1 ? 'Parachute' : 'None')}${tag('DeviceType2', d2 ? 'Parachute' : 'None')}${tag('Event1', flag(!!d1))}${tag('Event2', flag(!!d2))}${tag('Size1', d1?.size ?? 0)}${tag('Size2', d2?.size ?? 0)}${tag('EventType1', d1?.ev ?? 'None')}${tag('EventType2', d2?.ev ?? 'None')}${tag('CD1', d1?.cd ?? 0)}${tag('CD2', d2?.cd ?? 0)}</Recovery>\n<MachAlt></MachAlt>\n`
    + `<SimulationList><Simulation>${tag('SustainerLaunchWt', s0.m)}${tag('SustainerNozzleDiameter', 0)}${tag('SustainerCG', s0.cg)}${tag('SustainerIgnitionDelay', 0)}${tag('Booster1LaunchWt', b1?.m ?? 0)}${tag('Booster1SeparationDelay', b1 ? gap(1) : 0)}${tag('Booster1IgnitionDelay', 0)}${tag('Booster1CG', b1?.cg ?? 0)}${tag('Booster1NozzleDiameter', 0)}${tag('IncludeBooster1', flag(!!b1))}${tag('Booster2LaunchWt', b2?.m ?? 0)}${tag('Booster2Delay', b2 ? gap(2) : 0)}${tag('Booster2CG', b2?.cg ?? 0)}${tag('Booster2NozzleDiameter', 0)}${tag('IncludeBooster2', flag(!!b2))}${tag('FlightTime', 0)}${tag('TimetoApogee', 0)}${tag('MaxAltitude', 0)}${tag('MaxVelocity', 0)}${tag('OptimumWt', 0)}${tag('OptimumMaxAlt', 0)}</Simulation></SimulationList>\n</RASAeroDocument>\n`;
  return { text, notes: [...notes] };
}
