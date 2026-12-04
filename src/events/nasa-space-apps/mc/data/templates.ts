import type { RocketSpec } from '../sim/rocket';

/** Rockets built from the same engines the real ones use, to learn from or start with. The numbers are approximations of the real vehicles' published masses. */
export interface Template { id: string; name: string; real: string; spec: RocketSpec }
const mk = (name: string, d: number, st: Array<[string, number, number]>, boosters: RocketSpec['boosters'] = null, grade: RocketSpec['grade'] = 'standard'): RocketSpec => ({ name, diameter: d, grade, boosters, stages: st.map(([engineId, count, propellantKg]) => ({ engineId, count, propellantKg })) });

export const TEMPLATES: Template[] = [
  { id: 'electron', name: 'Small launcher (Electron-style)', real: 'Rocket Lab Electron: 9 Rutherford engines, then one. 12.5 t, carries about 300 kg to low orbit.', spec: mk('Electron-style', 1.2, [['rutherford', 9, 9_500], ['rutherford', 1, 2_200]]) },
  { id: 'falcon9', name: 'Medium launcher (Falcon 9-style)', real: 'SpaceX Falcon 9: 9 Merlin 1D engines, then one Merlin Vacuum. About 550 t, carries 22.8 t to low orbit (expendable).', spec: mk('Falcon 9-style', 3.66, [['merlin1d', 9, 395_700], ['merlin-vac', 1, 92_670]]) },
  { id: 'atlas', name: 'Atlas V 401-style', real: 'ULA Atlas V: one RD-180 and a hydrogen Centaur upper stage. About 335 t; carries 9.8 t to low orbit, 4.7 t to geostationary transfer.', spec: mk('Atlas-style', 3.8, [['rd180', 1, 284_000], ['rl10', 1, 20_800]]) },
  { id: 'atlas-srb', name: 'Atlas V 521-style (with boosters)', real: 'Atlas V with solid boosters: two GEM 63 strapped to the side for extra liftoff thrust.', spec: mk('Atlas 521-style', 3.8, [['rd180', 1, 284_000], ['rl10', 1, 20_800]], { engineId: 'gem63', boosters: 2, enginesEach: 1, propellantKg: 0 }) },
  { id: 'fheavy', name: 'Heavy launcher (Falcon Heavy-style)', real: 'SpaceX Falcon Heavy: a Falcon 9 core with two more Falcon 9 first stages as side boosters. 1,400 t, 63.8 t to low orbit (expendable).', spec: mk('Falcon Heavy-style', 3.66, [['merlin1d', 9, 395_700], ['merlin-vac', 1, 92_670]], { engineId: 'merlin1d', boosters: 2, enginesEach: 9, propellantKg: 395_700 }) },
  { id: 'saturn', name: 'Moon rocket (Saturn V-style)', real: 'NASA Saturn V: five F-1 engines, five J-2 engines, then one J-2. 2,970 t, sent about 43 t to the Moon.', spec: mk('Saturn V-style', 10, [['f1', 5, 2_150_000], ['j2', 5, 440_000], ['j2', 1, 107_000]]) },
  { id: 'lm', name: 'Lunar ascent stage (Apollo LM-style)', real: 'Apollo lunar module ascent stage: one engine of 15.6 kN, about 2.4 t of propellant.', spec: mk('LM-style ascent', 2.5, [['lm-ascent', 1, 2_350]]) },
  { id: 'sounding', name: 'Sounding rocket', real: 'A single-stage rocket straight up to the edge of space, like NASA’s Black Brant family.', spec: mk('Sounding rocket', 0.5, [['rutherford', 1, 600]], null, 'heavy') },
  { id: 'mav', name: 'Mars ascent vehicle (concept)', real: 'A tiny two-stage rocket of small hypergolic thrusters, light enough to be landed on Mars. Concept sized for this game.', spec: mk('MAV concept', 0.5, [['r4d', 12, 400], ['r4d', 2, 120]]) },
];
