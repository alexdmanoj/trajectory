/**
 * CubeSat parts. A CubeSat is built from 10 cm cubes ("units", U): 1U, 2U, 3U, 6U or 12U. Every part takes some volume (in U), some mass and some power.
 * Numbers are rounded from published CubeSat products and from NASA CubeSat missions; they are game values, not a parts catalogue.
 */
export type Kind = 'power' | 'battery' | 'brain' | 'radio' | 'pointing' | 'payload' | 'propulsion' | 'extra';

export interface Module {
  id: string; name: string; kind: Kind;
  /** Stowed volume, in U. */
  vol: number;
  /** Mass, kg. */
  mass: number;
  /** Average electrical power drawn, W (negative for nothing). */
  draw: number;
  /** Price, thousands of US dollars. */
  cost: number;
  /** Mission number that must be completed first (0 = open from the start). */
  unlock: number;
  /** Power parts: peak watts made in full sun, and how well it works tumbling or pointed. */
  solar?: { peak: number; deployed: boolean };
  /** Batteries: watt-hours. */
  wh?: number;
  /** Radios: data rate in bits per second, and the reach. */
  radio?: { bps: number; deepSpace?: boolean; band: string };
  /** Pointing: how accurately the satellite can aim, degrees (smaller is better), and whether it can aim solar panels at the Sun. */
  pointing?: { deg: number; sun: boolean };
  /** Payloads: what it measures, data it makes per day (megabytes), pointing needed (degrees), and the Sun/Earth direction it looks. */
  payload?: { measures: string; mbPerDay: number; needDeg: number };
  /** Propulsion: speed change the satellite can make, m/s (used to move down out of orbit). */
  dv?: number;
  /** A drag sail or similar: cuts the time the satellite stays up. */
  dragFactor?: number;
  /** Which kind of mission this part needs to be useful (deep-space radio and the like). */
  deepSpace?: boolean;
  flown?: string;
  blurb: string;
}

export const MODULES: Module[] = [
  // --- must have: brain and power system
  { id: 'obc', name: 'Flight computer', kind: 'brain', vol: 0.1, mass: 0.09, draw: 0.5, cost: 20, unlock: 0, flown: 'Used on nearly every CubeSat', blurb: 'A small processor that runs the satellite. Without one, nothing works.' },
  { id: 'eps', name: 'Power board (EPS)', kind: 'brain', vol: 0.12, mass: 0.2, draw: 0.3, cost: 25, unlock: 0, blurb: 'Shares out the electricity and charges the battery. Needed.' },
  // --- power
  { id: 'solar-body', name: 'Body-mounted solar panels (all faces)', kind: 'power', vol: 0, mass: 0.15, draw: 0, cost: 30, unlock: 0, solar: { peak: 8, deployed: false }, blurb: 'Solar cells glued on the sides: free in volume, but only some face the Sun at any time.' },
  { id: 'solar-wings', name: 'Deployable solar wings (2 panels)', kind: 'power', vol: 0.25, mass: 0.35, draw: 0, cost: 110, unlock: 2, solar: { peak: 22, deployed: true }, flown: 'MarCO', blurb: 'Fold out like wings. About three times the power of body panels, and they can face the Sun.' },
  { id: 'solar-wings-big', name: 'Large deployable solar array', kind: 'power', vol: 0.5, mass: 0.8, draw: 0, cost: 220, unlock: 5, solar: { peak: 45, deployed: true }, blurb: 'A big array for power-hungry imagers and radios.' },
  { id: 'batt-20', name: 'Battery, 20 Wh', kind: 'battery', vol: 0.2, mass: 0.28, draw: 0, cost: 15, unlock: 0, wh: 20, blurb: 'Keeps the satellite alive in the Earth’s shadow, about 35 of every 95 minutes in low orbit.' },
  { id: 'batt-40', name: 'Battery, 40 Wh', kind: 'battery', vol: 0.4, mass: 0.55, draw: 0, cost: 28, unlock: 0, wh: 40, blurb: 'Twice the stored energy.' },
  { id: 'batt-80', name: 'Battery, 80 Wh', kind: 'battery', vol: 0.8, mass: 1.05, draw: 0, cost: 50, unlock: 3, wh: 80, blurb: 'For power-hungry payloads that must run in the dark.' },
  // --- radios
  { id: 'uhf', name: 'UHF radio (9.6 kbit/s)', kind: 'radio', vol: 0.12, mass: 0.1, draw: 0.9, cost: 15, unlock: 0, radio: { bps: 9_600, band: 'UHF' }, blurb: 'The amateur-radio workhorse. Slow: a picture can take a day to send.' },
  { id: 'sband', name: 'S-band radio (2 Mbit/s)', kind: 'radio', vol: 0.35, mass: 0.35, draw: 4, cost: 60, unlock: 2, radio: { bps: 2_000_000, band: 'S-band' }, blurb: '200 times faster than UHF. Needs more power and a better ground station.' },
  { id: 'xband', name: 'X-band radio (50 Mbit/s)', kind: 'radio', vol: 0.65, mass: 0.85, draw: 11, cost: 160, unlock: 4, radio: { bps: 50_000_000, band: 'X-band' }, blurb: 'Fast enough for imaging satellites. Very power-hungry.' },
  { id: 'deep-radio', name: 'Deep-space radio + reflectarray antenna', kind: 'radio', vol: 1.8, mass: 1.7, draw: 14, cost: 400, unlock: 10, radio: { bps: 8_000, deepSpace: true, band: 'X-band, high gain' }, deepSpace: true, flown: 'MarCO (the first interplanetary CubeSats, 2018)', blurb: 'A flat dish folds up and unfolds to talk to the Deep Space Network from Mars distance: 8 kbit/s. It also relays a lander’s signal.' },
  // --- pointing
  { id: 'adcs-mag', name: 'Magnetorquers only', kind: 'pointing', vol: 0.1, mass: 0.1, draw: 0.5, cost: 12, unlock: 0, pointing: { deg: 10, sun: false }, blurb: 'Coils that push against Earth’s magnetic field. It stops a tumble but cannot aim a camera.' },
  { id: 'adcs-sun', name: 'Sun sensors + magnetorquers', kind: 'pointing', vol: 0.2, mass: 0.2, draw: 1, cost: 40, unlock: 1, pointing: { deg: 3, sun: true }, blurb: 'Knows where the Sun is, so solar panels and Sun instruments can aim within a few degrees.' },
  { id: 'adcs-wheels', name: 'Reaction wheels + star tracker', kind: 'pointing', vol: 0.8, mass: 0.9, draw: 3, cost: 180, unlock: 3, pointing: { deg: 0.1, sun: true }, flown: 'MinXSS, HARP, MarCO', blurb: 'Spinning wheels turn the satellite; a star camera knows where it points. Precise enough for imaging.' },
  { id: 'adcs-fine', name: 'Fine pointing (wheels + star trackers + gyros)', kind: 'pointing', vol: 1.4, mass: 1.6, draw: 6, cost: 420, unlock: 7, pointing: { deg: 0.01, sun: true }, flown: 'ASTERIA', blurb: 'Pointing to a few arcseconds, like a small space telescope.' },
  // --- payloads
  { id: 'p-radiation', name: 'Radiation dosimeter', kind: 'payload', vol: 0.1, mass: 0.09, draw: 0.6, cost: 20, unlock: 0, payload: { measures: 'radiation', mbPerDay: 1, needDeg: 90 }, flown: 'Explorer 1 (Van Allen’s Geiger counter, 1958)', blurb: 'Counts charged particles. It is how Explorer 1 found the Van Allen radiation belts.' },
  { id: 'p-magnetometer', name: 'Magnetometer on a boom', kind: 'payload', vol: 0.2, mass: 0.2, draw: 0.8, cost: 50, unlock: 0, payload: { measures: 'magnetic', mbPerDay: 4, needDeg: 20 }, flown: 'Many NASA CubeSats', blurb: 'Maps the magnetic field. It needs an ADCS that does not tumble.' },
  { id: 'p-gps', name: 'GPS radio-occultation receiver', kind: 'payload', vol: 0.15, mass: 0.2, draw: 1.2, cost: 80, unlock: 2, payload: { measures: 'weather', mbPerDay: 20, needDeg: 20 }, flown: 'Weather CubeSats', blurb: 'Watches GPS signals bend through the air to measure temperature and humidity.' },
  { id: 'p-xray', name: 'Solar X-ray spectrometer', kind: 'payload', vol: 0.5, mass: 0.5, draw: 1.5, cost: 150, unlock: 3, payload: { measures: 'sun', mbPerDay: 15, needDeg: 3 }, flown: 'MinXSS (NASA, 2016)', blurb: 'Measures the Sun’s soft X-rays to watch solar flares. It must point at the Sun.' },
  { id: 'p-camera', name: 'Earth-imaging camera (30 m)', kind: 'payload', vol: 1.0, mass: 0.8, draw: 3, cost: 220, unlock: 2, payload: { measures: 'imaging', mbPerDay: 3_000, needDeg: 0.5 }, blurb: 'Takes pictures of the ground at about 30 m a pixel. Makes a lot of data: you need a fast radio.' },
  { id: 'p-radiometer', name: 'Microwave radiometer', kind: 'payload', vol: 1.5, mass: 1.8, draw: 7, cost: 320, unlock: 4, payload: { measures: 'storms', mbPerDay: 80, needDeg: 0.5 }, flown: 'TEMPEST-D (NASA, 2018): storm clouds', blurb: 'Sees through clouds to measure rain and ice in storms.' },
  { id: 'p-polarimeter', name: 'Aerosol polarimeter', kind: 'payload', vol: 1.8, mass: 2.0, draw: 8, cost: 380, unlock: 4, payload: { measures: 'aerosols', mbPerDay: 250, needDeg: 0.3 }, flown: 'HARP (NASA, 2017)', blurb: 'Measures how particles in the air polarise light, to see how clouds and haze form.' },
  { id: 'p-spectro', name: 'Methane / greenhouse-gas spectrometer', kind: 'payload', vol: 3.0, mass: 3.4, draw: 12, cost: 650, unlock: 6, payload: { measures: 'gases', mbPerDay: 400, needDeg: 0.1 }, blurb: 'A small infrared spectrometer that finds methane plumes from space.' },
  { id: 'p-neutron', name: 'Neutron spectrometer', kind: 'payload', vol: 1.4, mass: 1.6, draw: 5, cost: 420, unlock: 8, payload: { measures: 'ice', mbPerDay: 30, needDeg: 5 }, flown: 'LunaH-Map (NASA, to map lunar water ice)', blurb: 'Finds hydrogen under the surface of a world, which usually means water ice.' },
  { id: 'p-bio', name: 'Biology experiment (yeast in a lab-on-chip)', kind: 'payload', vol: 1.8, mass: 2.2, draw: 4, cost: 500, unlock: 9, payload: { measures: 'biology', mbPerDay: 5, needDeg: 30 }, flown: 'BioSentinel (NASA Artemis I, 2022)', blurb: 'Grows living yeast outside Earth’s protective magnetic field to see what deep-space radiation does to cells.' },
  { id: 'p-optical', name: 'Optical (laser) communication terminal', kind: 'payload', vol: 1.5, mass: 1.6, draw: 18, cost: 700, unlock: 7, payload: { measures: 'laser', mbPerDay: 60_000, needDeg: 0.05 }, flown: 'TBIRD (NASA, 2022): 200 gigabit/s from a CubeSat', blurb: 'A laser downlink, thousands of times faster than a radio. The Moon is next.' },
  // --- propulsion & extras
  { id: 'drag-sail', name: 'Drag sail', kind: 'propulsion', vol: 0.3, mass: 0.35, draw: 0.1, cost: 45, unlock: 2, dragFactor: 8, flown: 'NanoSail-D2 (NASA, 2010)', blurb: 'Opens a big thin sail at the end of the mission so air drag brings the satellite down in a few years instead of decades.' },
  { id: 'cold-gas', name: 'Cold-gas thruster', kind: 'propulsion', vol: 0.8, mass: 1.1, draw: 1, cost: 120, unlock: 3, dv: 30, blurb: 'A tank of gas and a valve. Enough speed change to drop to a lower, decaying orbit at the end.' },
  { id: 'ion', name: 'Electric (ion) thruster', kind: 'propulsion', vol: 1.5, mass: 2.0, draw: 25, cost: 600, unlock: 9, dv: 250, blurb: 'Gently pushes for months with very little propellant. Hungry for power.' },
  { id: 'rad-hard', name: 'Radiation-hardened parts', kind: 'extra', vol: 0.3, mass: 0.4, draw: 0, cost: 150, unlock: 5, deepSpace: true, blurb: 'Chips and a shield that survive the harsh radiation of deep space and the belts.' },
  { id: 'thermal', name: 'Heaters and thermal blankets', kind: 'extra', vol: 0.1, mass: 0.15, draw: 0.8, cost: 15, unlock: 0, blurb: 'Keeps batteries and electronics in range through hot sun and cold shadow.' },
];
export const getModule = (id: string): Module => MODULES.find((m) => m.id === id) ?? MODULES[0]!;

export interface CubeSize { id: string; label: string; units: number; massMax: number; structure: number; deployer: number; shape: [number, number, number] }
/** Sizes and mass limits from the CubeSat Design Specification (Cal Poly) and NASA's CubeSat Launch Initiative; the structure and dispenser masses are typical values. */
export const SIZES: CubeSize[] = [
  { id: '1U', label: '1U', units: 1, massMax: 2.0, structure: 0.15, deployer: 1.0, shape: [1, 1, 1] },
  { id: '2U', label: '2U', units: 2, massMax: 2.66, structure: 0.25, deployer: 1.4, shape: [1, 1, 2] },
  { id: '3U', label: '3U', units: 3, massMax: 4.0, structure: 0.35, deployer: 1.8, shape: [1, 1, 3] },
  { id: '6U', label: '6U', units: 6, massMax: 12.0, structure: 0.9, deployer: 3.2, shape: [1, 2, 3] },
  { id: '12U', label: '12U', units: 12, massMax: 24.0, structure: 1.7, deployer: 5.5, shape: [2, 2, 3] },
];
export const getSize = (id: string): CubeSize => SIZES.find((s) => s.id === id) ?? SIZES[2]!;
