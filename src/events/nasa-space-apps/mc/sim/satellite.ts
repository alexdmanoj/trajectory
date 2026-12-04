import { getModule, getSize, type Module } from '../data/modules';
import type { McMission, Objective } from '../data/missions';

/** A CubeSat design: its size and how many of each part it carries. */
export interface SatDesign { size: string; parts: Record<string, number> }
export const emptySat = (size = '3U'): SatDesign => ({ size, parts: { obc: 1, eps: 1, uhf: 1, 'adcs-mag': 1, 'solar-body': 1, 'batt-20': 1 } });

export interface ObjectiveResult { objective: Objective; met: boolean; fraction: number; blockers: string[] }
export interface SatEval {
  size: string;
  vol: { used: number; cap: number };
  mass: { sat: number; max: number; launch: number };
  power: { gen: number; draw: number; battWh: number; battNeedWh: number };
  data: { capacityMb: number; producedMb: number; bps: number };
  pointing: number;
  lifetimeYears: number | null; compliant: boolean | null;
  cost: number;
  objectives: ObjectiveResult[];
  science: number;
  problems: string[];
  /** Cannot fly at all: too big, too heavy or missing something that makes it work. */
  invalid: boolean;
  partsList: Array<{ m: Module; n: number }>;
}

/** Time in contact with a ground station each day, seconds, by radio band (NASA's Near Space Network for the faster ones, a university station for UHF). */
const CONTACT: Record<string, number> = { UHF: 1_500, 'S-band': 2_700, 'X-band': 2_700, 'X-band, high gain': 14_400 };
/** Rule-of-thumb orbit lifetime (years) of a satellite with a ballistic coefficient near 52 kg/m², by height in km. */
const LIFE: Array<[number, number]> = [[250, 0.02], [300, 0.12], [350, 0.4], [400, 1.2], [450, 3], [500, 7], [550, 15], [600, 30], [700, 150], [800, 600], [1000, 5000]];
export function lifetimeYears(heightKm: number, ballistic: number): number {
  const h = Math.min(Math.max(heightKm, 250), 1000);
  let i = 0; while (i < LIFE.length - 2 && h > LIFE[i + 1]![0]) i++;
  const [h0, l0] = LIFE[i]!, [h1, l1] = LIFE[i + 1]!;
  const f = (h - h0) / (h1 - h0);
  return Math.exp(Math.log(l0) + (Math.log(l1) - Math.log(l0)) * f) * (ballistic / 52);
}

const shapeArea = (shape: [number, number, number]) => { const [a, b, c] = shape.map((x) => x * 0.1) as [number, number, number]; return (2 * (a * b + a * c + b * c)) / 4; };

export function evaluateSat(d: SatDesign, mission: McMission): SatEval {
  const size = getSize(d.size);
  const list = Object.entries(d.parts).filter(([, n]) => n > 0).map(([id, n]) => ({ m: getModule(id), n }));
  const sum = (f: (m: Module) => number) => list.reduce((t, { m, n }) => t + f(m) * n, 0);
  const problems: string[] = [];
  const deep = mission.payload.kind === 'cubesat' && !!mission.payload.deep;
  const hasKind = (k: string) => list.some(({ m }) => m.kind === k);
  const vol = size.units, used = sum((m) => m.vol);
  const massSat = size.structure + sum((m) => m.mass);
  const launch = massSat + size.deployer;
  let invalid = false;
  if (used > vol + 1e-9) { problems.push(`The parts take ${used.toFixed(2)} U of room, but a ${size.label} has ${vol} U. Remove something or pick a bigger size.`); invalid = true; }
  if (massSat > size.massMax + 1e-9) { problems.push(`It weighs ${massSat.toFixed(2)} kg; a ${size.label} may weigh at most ${size.massMax} kg (CubeSat rules).`); invalid = true; }
  if (!list.some(({ m }) => m.id === 'obc')) { problems.push('No flight computer: nothing would run.'); invalid = true; }
  if (!list.some(({ m }) => m.id === 'eps')) { problems.push('No power board: the batteries and panels cannot be connected.'); invalid = true; }
  if (!hasKind('radio')) { problems.push('No radio: you could never talk to it.'); invalid = true; }
  if (!hasKind('power')) { problems.push('No solar panels: it would die when the battery runs flat.'); }

  // --- power
  const sun = list.some(({ m }) => m.pointing?.sun);
  const sunFrac = deep ? 1 : 0.64; // in low orbit the Earth’s shadow covers about 36% of each orbit
  const flux = deep ? 0.5 : 1; // Mars is 1.5 times farther from the Sun: light is 43% as strong there
  const gen = list.reduce((t, { m, n }) => {
    if (!m.solar) return t;
    const eff = m.solar.deployed ? (sun ? 0.9 : 0.55) : (sun ? 0.45 : 0.35);
    return t + m.solar.peak * n * eff;
  }, 0) * sunFrac * flux;
  const draw = list.reduce((t, { m, n }) => t + m.draw * n * (m.kind === 'radio' ? 0.25 : m.kind === 'payload' ? 0.6 : 1), 0);
  const battWh = sum((m) => m.wh ?? 0);
  const battNeed = draw * 0.62 / 0.7;
  let fPower = draw > 0 ? Math.min(1, gen / draw) : 1;
  if (gen > 0 && draw > gen) problems.push(`The satellite uses ${draw.toFixed(1)} W on average but its panels make only ${gen.toFixed(1)} W. It runs ${(fPower * 100).toFixed(0)}% of the time. Add solar power or remove something.`);
  if (gen === 0) fPower = 0;
  let fBatt = 1;
  if (!deep && battNeed > 0 && battWh < battNeed) { fBatt = Math.max(battWh / battNeed, 0.15); problems.push(`The battery (${battWh} Wh) is too small to run through the shadow of the Earth (needs ${battNeed.toFixed(0)} Wh). It shuts off in each eclipse.`); }

  // --- data
  const radios = list.filter(({ m }) => m.radio);
  const usable = radios.filter(({ m }) => (deep ? m.radio!.deepSpace : true));
  let capacity = 0, bps = 0;
  for (const { m } of usable) { const c = (m.radio!.bps * (CONTACT[m.radio!.band] ?? 1500)) / 8 / 1e6; if (c > capacity) { capacity = c; bps = m.radio!.bps; } }
  if (deep && !usable.length && hasKind('radio')) problems.push('Mars is too far for this radio. The satellite needs a deep-space radio and antenna to be heard from Earth.');
  const payloads = list.filter(({ m }) => m.payload);
  const produced = payloads.reduce((t, { m, n }) => t + m.payload!.mbPerDay * n * (deep ? 0.2 : 1), 0);
  const fData = produced > 0 ? Math.min(1, capacity / produced) : 1;
  if (produced > 0 && fData < 0.999 && capacity > 0) problems.push(`The instruments make ${produced.toFixed(0)} MB a day but the radio can send only ${capacity.toFixed(1)} MB a day: ${(100 - fData * 100).toFixed(0)}% of the data stays on board. Use a faster radio.`);

  // --- pointing
  const best = list.filter(({ m }) => m.pointing).reduce((b, { m }) => Math.min(b, m.pointing!.deg), 45);

  // --- orbit lifetime
  let lifeYears: number | null = null, compliant: boolean | null = null;
  const pl = mission.payload;
  if (pl.kind === 'cubesat' && pl.altitude > 0) {
    const area = shapeArea(size.shape) + (list.some(({ m }) => m.solar?.deployed) ? 0.06 : 0);
    const drag = list.reduce((t, { m }) => Math.max(t, m.dragFactor ?? 1), 1);
    const dv = sum((m) => m.dv ?? 0);
    const h = pl.altitude / 1000 - 0.8325 * Math.min(dv, 200);
    lifeYears = lifetimeYears(h, launch / (2.2 * area) * 0.9) / drag;
    compliant = lifeYears <= 5 || dv >= 100;
  }

  // --- science
  const objectives: ObjectiveResult[] = [];
  const objs = pl.kind === 'cubesat' ? pl.objectives : [];
  let scienceNum = 0, scienceDen = 0;
  for (const o of objs) {
    const providers = list.filter(({ m }) => m.payload?.measures === o.measures || (o.measures === 'relay' && m.id === 'deep-radio'));
    const blockers: string[] = [];
    scienceDen += o.weight;
    if (!providers.length) { objectives.push({ objective: o, met: false, fraction: 0, blockers: ['No instrument for this yet.'] }); continue; }
    let f = 1;
    const m = providers[0]!.m;
    const need = m.payload?.needDeg ?? 5;
    if (m.payload) {
      if (best > need) { f *= Math.max(0.15, Math.pow(need / best, 0.5)); blockers.push(`Needs pointing within ${need}°; this satellite manages ${best}°.`); }
      if (m.payload.measures === 'sun' && !sun) { f = 0; blockers.push('It must point at the Sun: add a sun sensor or reaction wheels.'); }
    }
    if (m.id === 'deep-radio' && gen < draw * 0.6) { f *= 0.6; blockers.push('Not enough power to transmit often.'); }
    if (fPower < 1) { f *= fPower; blockers.push('Short of power.'); }
    if (fBatt < 1) { f *= fBatt; blockers.push('The battery is too small for the dark.'); }
    if (fData < 1 && o.measures !== 'relay') { f *= fData; blockers.push('The radio cannot send all the data.'); }
    if (deep && !list.some(({ m: q }) => q.deepSpace && q.id === 'rad-hard') && o.measures !== 'relay') { f *= 0.75; blockers.push('Radiation in deep space will damage parts that are not hardened.'); }
    if (deep && !list.some(({ m: q }) => q.id === 'rad-hard')) { f *= 0.85; }
    if (lifeYears !== null && pl.kind === 'cubesat') { const need = pl.months / 12; if (lifeYears < need) { f *= Math.max(lifeYears / need, 0.1); blockers.push(`It will come down after ${(lifeYears * 12).toFixed(0)} months; the mission needs ${pl.months}.`); } }
    if (compliant === false) f *= 0.85;
    f = Math.max(Math.min(f, 1), 0);
    scienceNum += o.weight * f;
    objectives.push({ objective: o, met: true, fraction: f, blockers });
  }
  if (compliant === false && lifeYears !== null) problems.push(`It will stay in orbit about ${lifeYears < 100 ? lifeYears.toFixed(0) : '100+'} years. The NASA guideline is 25 years and the FCC now asks for 5. Add a drag sail or a thruster.`);
  const science = invalid ? 0 : scienceDen > 0 ? scienceNum / scienceDen : 0;
  const cost = (size.units === 1 ? 60 : size.units === 2 ? 90 : size.units === 3 ? 120 : size.units === 6 ? 250 : 450) + 80 + sum((m) => m.cost);
  return { size: d.size, vol: { used, cap: vol }, mass: { sat: massSat, max: size.massMax, launch }, power: { gen, draw, battWh, battNeedWh: battNeed }, data: { capacityMb: capacity, producedMb: produced, bps }, pointing: best, lifetimeYears: lifeYears, compliant, cost: cost / 1000, objectives, science, problems, invalid, partsList: list };
}

/** The mass the rocket must carry for a mission, kg. */
export function payloadMass(m: McMission, sat: SatEval | null): number {
  if (m.payload.kind === 'fixed') return m.payload.kg;
  return m.payload.carrier + (sat ? sat.mass.launch : 0);
}
