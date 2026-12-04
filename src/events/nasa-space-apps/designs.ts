import { analyze } from '../../engine/analysis';
import { makeComponent, motorWith, uid, type BodyTube, type FinSet, type LaunchLug, type MassObject, type NoseCone, type Parachute, type Rocket } from '../../engine/model';
import { MOTORS, type Motor } from '../../engine/motors';
import { tuneStability } from '../../engine/starters';
import { PAYLOAD_KIND } from './cost';
import { PLANETS, type Mission } from './missions';

/** Make a design carry this much payload: set the existing payload, or put a new one in the nose cone. Returns false when there is no nose cone to hold it. */
export function setPayload(r: Rocket, grams: number): boolean {
  const nose = r.stages[0]?.components.find((p): p is NoseCone => p.type === 'nose');
  const holder = nose ?? r.stages[0]?.components[0];
  if (!holder) return false;
  const have = [...r.stages.flatMap((s) => s.components.flatMap((p) => p.children))].find((c): c is MassObject => c.type === 'mass' && /payload/i.test(`${c.kind ?? ''} ${c.name}`));
  if (have) { have.mass = Math.max(grams, 0) / 1000; return true; }
  const w = makeComponent('mass') as MassObject;
  const d = nose ? nose.baseDiameter : 0.05;
  Object.assign(w, { name: 'Scientific payload', kind: PAYLOAD_KIND, mass: Math.max(grams, 0) / 1000, length: Math.min(Math.max(d * 1.2, 0.03), nose ? nose.length * 0.6 : 0.1), diameter: d * 0.7, anchor: 'bottom', offset: 0 });
  holder.children.push(w);
  return true;
}

/** Parachute diameter that brings this mass down at `v` m/s on this world, m. */
export function chuteFor(mass: number, cd: number, v: number, gravity: number, rho: number): number {
  return Math.sqrt((8 * mass * gravity) / (Math.PI * rho * cd * v * v));
}

export interface DesignChoice { motor: Motor; od: number; wall: number; material: string; finMaterial: string; fins: number }

/**
 * A complete design for a mission built round a chosen motor: nose cone with the payload in it, one body tube with fins, a launch lug, a motor and a
 * parachute sized for the mission's landing speed. Used for the "start from a mission-ready design" button, and by the tests to show each mission can be won.
 */
export function buildMissionDesign(m: Mission, c: DesignChoice): Rocket {
  const d = c.od;
  const nose = makeComponent('nose', d) as NoseCone;
  nose.length = d * 3.5; nose.thickness = Math.max(0.0012, d * 0.05); nose.material = c.material;
  const body = makeComponent('tube', d) as BodyTube;
  body.length = Math.max(d * 8, c.motor.len / 1000 + 0.32); body.thickness = c.wall; body.material = c.material;
  const fin = makeComponent('fins') as FinSet;
  Object.assign(fin, { count: c.fins, rootChord: d * 2.2, tipChord: d * 1.0, span: d * 1.6, sweep: d * 1.1, thickness: Math.max(0.002, d * 0.08), material: c.finMaterial });
  const lug = makeComponent('lug') as LaunchLug;
  lug.offset = d * 2.5; lug.length = Math.max(0.02, d * 0.5); lug.outerDiameter = d < 0.03 ? 0.0048 : 0.0085;
  const chute = makeComponent('parachute') as Parachute;
  chute.packedLength = Math.min(body.length * 0.4, d * 3); chute.diameter = 0.3;
  body.children.push(chute, fin, lug, motorWith(c.motor));
  const r: Rocket = { id: uid(), name: `${m.short} rocket`, stages: [{ id: uid(), name: 'Sustainer', components: [nose, body] }] };
  setPayload(r, m.payloadG);
  tuneStability(r, m.stability + 0.4);
  if (m.safeLanding !== null) {
    // sized for the mission's landing speed on its own world
    const planet = PLANETS[m.planet];
    const dry = analyze(r).mass - c.motor.propG / 1000;
    chute.diameter = Math.min(Math.max(Math.round(chuteFor(dry, chute.cd, m.safeLanding * 0.8, planet.gravity, planet.surfaceAirDensity || 1.225) * 20) / 20, 0.2), 6);
    tuneStability(r, m.stability + 0.4);
  } else {
    body.children = body.children.filter((x) => x.type !== 'parachute'); // a ballistic mission in a vacuum: there is no air to catch, so a parachute would only add weight
  }
  return r;
}

/** Every motor of a given diameter, smallest impulse first, for choosing one. */
export const motorsOfDiameter = (dia: number): Motor[] => MOTORS.filter((x) => x.dia === dia && !x.oop && x.curve.length > 1).sort((a, b) => a.impNs - b.impNs);

/** The motor each mission's ready-made design flies on (by name, with the nearest of the same class as a fallback if the catalog changes). */
const READY: Record<number, { name: string; cls: string; dia: number }> = {
  1: { name: 'H165', cls: 'H', dia: 29 },
  2: { name: 'J435', cls: 'J', dia: 38 },
  3: { name: 'I205', cls: 'I', dia: 29 },
  4: { name: 'I327', cls: 'I', dia: 38 },
};

/** A design that meets the mission as it stands: a starting point to learn from and then change. */
export function missionReadyDesign(m: Mission): Rocket | null {
  const w = READY[m.id];
  if (!w) return null;
  const motor = MOTORS.find((x) => x.name === w.name && x.dia === w.dia && x.curve.length > 1) ?? motorsOfDiameter(w.dia).find((x) => x.cls === w.cls);
  if (!motor) return null;
  const r = buildMissionDesign(m, { motor, od: w.dia / 1000 + 0.007, wall: 0.0016, material: 'fiberglass', finMaterial: 'fiberglass', fins: 4 });
  r.name = `${m.short} (ready-made)`;
  return r;
}
