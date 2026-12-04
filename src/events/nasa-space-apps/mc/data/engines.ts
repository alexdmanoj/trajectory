/**
 * Real rocket engines and solid motors, with published thrust and specific impulse (rounded). Specific impulse (Isp) is how many seconds an engine can
 * hold up its own weight in fuel: higher is more efficient. Prices are game prices, loosely scaled from public estimates; they are not quotes.
 */
export type Propellant = 'kerolox' | 'hydrolox' | 'methalox' | 'hypergolic' | 'solid';

export interface Engine {
  id: string;
  name: string;
  maker: string;
  /** Thrust at sea level and in vacuum, newtons (per engine). */
  thrustSL: number; thrustVac: number;
  /** Specific impulse at sea level and in vacuum, seconds. */
  ispSL: number; ispVac: number;
  /** Engine mass, kg. */
  mass: number;
  propellant: Propellant;
  /** Lowest throttle, 0..1 (1 = cannot throttle). */
  minThrottle: number;
  /** Price of one engine, millions of US dollars (game). */
  cost: number;
  /** For solid motors only: the propellant in one motor, and its empty case, kg. */
  solid?: { prop: number; dry: number };
  /** Which mission must be completed first (0 = from the start). */
  unlock: number;
  flownOn: string;
  blurb: string;
}

export const ENGINES: Engine[] = [
  { id: 'rutherford', name: 'Rutherford', maker: 'Rocket Lab', thrustSL: 24_000, thrustVac: 25_800, ispSL: 311, ispVac: 343, mass: 35, propellant: 'kerolox', minThrottle: 0.6, cost: 0.025, unlock: 0,
    flownOn: 'Electron', blurb: 'Small, cheap and 3D-printed, with electric pumps. Nine of them lift an Electron.' },
  { id: 'kestrel', name: 'Kestrel', maker: 'SpaceX', thrustSL: 0, thrustVac: 31_000, ispSL: 0, ispVac: 317, mass: 52, propellant: 'kerolox', minThrottle: 1, cost: 0.3, unlock: 0,
    flownOn: 'Falcon 1 upper stage', blurb: 'The vacuum engine that put the first privately built rocket into orbit in 2008. Upper-stage only.' },
  { id: 'aj10', name: 'AJ10-190 (shuttle OMS)', maker: 'Aerojet', thrustSL: 0, thrustVac: 26_700, ispSL: 0, ispVac: 316, mass: 118, propellant: 'hypergolic', minThrottle: 1, cost: 0.9, unlock: 0,
    flownOn: 'Space Shuttle orbital manoeuvring system', blurb: 'Lights on contact with no igniter, so it restarts again and again. Vacuum only.' },
  { id: 'lm-ascent', name: 'LM ascent engine', maker: 'Bell Aerosystems', thrustSL: 0, thrustVac: 15_600, ispSL: 0, ispVac: 311, mass: 82, propellant: 'hypergolic', minThrottle: 1, cost: 0.6, unlock: 0,
    flownOn: 'Apollo lunar module', blurb: 'The engine that lifted Apollo astronauts off the Moon. It had no backup, and it never failed.' },
  { id: 'r4d', name: 'R-4D-11 thruster', maker: 'Marquardt', thrustSL: 0, thrustVac: 445, ispSL: 0, ispVac: 312, mass: 3.7, propellant: 'hypergolic', minThrottle: 1, cost: 0.08, unlock: 0,
    flownOn: 'Apollo service module, Mars Viking and many satellites', blurb: 'A small hypergolic thruster, the size of a coffee can. Cluster several for a tiny, gentle ascent vehicle.' },
  { id: 'star48', name: 'Star 48B solid motor', maker: 'Northrop Grumman', thrustSL: 0, thrustVac: 68_000, ispSL: 0, ispVac: 292, mass: 0, propellant: 'solid', minThrottle: 1, cost: 1.2, unlock: 0,
    solid: { prop: 2_010, dry: 130 }, flownOn: 'Delta II upper stage; kick stage for New Horizons', blurb: 'A solid-fuel kick motor: simple and light, but it cannot be shut down.' },
  { id: 'castor30', name: 'Castor 30XL solid motor', maker: 'Northrop Grumman', thrustSL: 380_000, thrustVac: 395_000, ispSL: 260, ispVac: 290, mass: 0, propellant: 'solid', minThrottle: 1, cost: 4, unlock: 1,
    solid: { prop: 12_700, dry: 1_100 }, flownOn: 'Antares second stage, Minotaur', blurb: 'A mid-size solid stage, good for launchers on a budget.' },
  { id: 'merlin1d', name: 'Merlin 1D', maker: 'SpaceX', thrustSL: 845_000, thrustVac: 914_000, ispSL: 282, ispVac: 311, mass: 470, propellant: 'kerolox', minThrottle: 0.4, cost: 1.0, unlock: 2,
    flownOn: 'Falcon 9 and Falcon Heavy', blurb: 'The workhorse behind reusable rockets: throttles deep and restarts for the landing burn.' },
  { id: 'merlin-vac', name: 'Merlin Vacuum', maker: 'SpaceX', thrustSL: 0, thrustVac: 981_000, ispSL: 0, ispVac: 348, mass: 550, propellant: 'kerolox', minThrottle: 0.39, cost: 1.8, unlock: 2,
    flownOn: 'Falcon 9 second stage', blurb: 'A Merlin with a huge bell for thin air. Better Isp, but it cannot fire at sea level.' },
  { id: 'rl10', name: 'RL10C-1', maker: 'Aerojet Rocketdyne', thrustSL: 0, thrustVac: 106_000, ispSL: 0, ispVac: 450, mass: 190, propellant: 'hydrolox', minThrottle: 1, cost: 12, unlock: 2,
    flownOn: 'Centaur upper stage (Atlas V, Vulcan)', blurb: 'The first hydrogen engine, flown since 1963. The most efficient chemical engine in service.' },
  { id: 'gem63', name: 'GEM 63 solid booster', maker: 'Northrop Grumman', thrustSL: 1_500_000, thrustVac: 1_650_000, ispSL: 245, ispVac: 274, mass: 0, propellant: 'solid', minThrottle: 1, cost: 5, unlock: 2,
    solid: { prop: 44_200, dry: 4_800 }, flownOn: 'Atlas V and Vulcan strap-on boosters', blurb: 'Bolt as many as you like to the side of a rocket for a lot of cheap thrust at liftoff.' },
  { id: 'rd180', name: 'RD-180', maker: 'NPO Energomash', thrustSL: 3_830_000, thrustVac: 4_152_000, ispSL: 311, ispVac: 338, mass: 5_393, propellant: 'kerolox', minThrottle: 0.47, cost: 25, unlock: 4,
    flownOn: 'Atlas V first stage', blurb: 'Two combustion chambers on one pump. Burns its fuel richer in oxygen than any other engine here.' },
  { id: 'vulcain2', name: 'Vulcain 2', maker: 'ArianeGroup', thrustSL: 960_000, thrustVac: 1_390_000, ispSL: 310, ispVac: 432, mass: 2_040, propellant: 'hydrolox', minThrottle: 1, cost: 12, unlock: 4,
    flownOn: 'Ariane 5 core stage', blurb: 'Europe’s big hydrogen engine. It burns from the pad all the way to orbit.' },
  { id: 'j2', name: 'J-2', maker: 'Rocketdyne', thrustSL: 0, thrustVac: 1_033_000, ispSL: 0, ispVac: 421, mass: 1_788, propellant: 'hydrolox', minThrottle: 0.8, cost: 10, unlock: 5,
    flownOn: 'Saturn V second and third stages', blurb: 'Five powered the Saturn V’s second stage, one the third. It restarted in orbit to send Apollo to the Moon.' },
  { id: 'f1', name: 'F-1', maker: 'Rocketdyne', thrustSL: 6_770_000, thrustVac: 7_770_000, ispSL: 263, ispVac: 304, mass: 8_400, propellant: 'kerolox', minThrottle: 1, cost: 22, unlock: 5,
    flownOn: 'Saturn V first stage', blurb: 'The most powerful single-chamber liquid engine ever flown. Five of them gave Saturn V 34.5 MN.' },
  { id: 'raptor2', name: 'Raptor 2', maker: 'SpaceX', thrustSL: 2_300_000, thrustVac: 2_500_000, ispSL: 327, ispVac: 350, mass: 1_600, propellant: 'methalox', minThrottle: 0.4, cost: 2.5, unlock: 6,
    flownOn: 'Starship Super Heavy and Starship', blurb: 'Full-flow staged combustion on methane: high pressure, high Isp, and designed to be reused.' },
  { id: 'raptor-vac', name: 'Raptor Vacuum', maker: 'SpaceX', thrustSL: 0, thrustVac: 2_530_000, ispSL: 0, ispVac: 380, mass: 1_720, propellant: 'methalox', minThrottle: 0.4, cost: 3, unlock: 6,
    flownOn: 'Starship upper stage', blurb: 'The vacuum version with a wide bell. Methane could be made on Mars, which is why NASA is interested.' },
  { id: 'rs25', name: 'RS-25', maker: 'Aerojet Rocketdyne', thrustSL: 1_860_000, thrustVac: 2_279_000, ispSL: 366, ispVac: 452, mass: 3_527, propellant: 'hydrolox', minThrottle: 0.67, cost: 60, unlock: 6,
    flownOn: 'Space Shuttle main engine; SLS core stage', blurb: 'The shuttle’s main engine, now powering SLS. Hydrogen and oxygen at 18 MPa, with the highest efficiency of any engine that burns from the pad.' },
  { id: 'sls-srb', name: 'SLS 5-segment booster', maker: 'Northrop Grumman', thrustSL: 14_600_000, thrustVac: 16_000_000, ispSL: 242, ispVac: 267, mass: 0, propellant: 'solid', minThrottle: 1, cost: 60, unlock: 7,
    solid: { prop: 626_000, dry: 100_000 }, flownOn: 'Space Launch System', blurb: 'The largest solid rocket motor ever flown: two of them give SLS most of its liftoff thrust.' },
];
export const getEngine = (id: string): Engine => ENGINES.find((e) => e.id === id) ?? ENGINES[0]!;

/** Structure mass as a fraction of propellant, by propellant type (tank walls, plumbing, interstage), from published stage mass ratios. */
export const STRUCTURE_FRACTION: Record<Propellant, number> = { kerolox: 0.042, hydrolox: 0.08, methalox: 0.05, hypergolic: 0.065, solid: 0 };
/** Average density of the propellant pair in the tanks, kg/m³. */
export const PROP_DENSITY: Record<Propellant, number> = { kerolox: 1020, hydrolox: 360, methalox: 830, hypergolic: 1170, solid: 1800 };
export const PROP_NAME: Record<Propellant, string> = { kerolox: 'kerosene + oxygen', hydrolox: 'hydrogen + oxygen', methalox: 'methane + oxygen', hypergolic: 'hypergolic storable', solid: 'solid fuel' };
/** Propellant price, $M per tonne. */
export const PROP_PRICE: Record<Propellant, number> = { kerolox: 0.0004, hydrolox: 0.004, methalox: 0.0006, hypergolic: 0.02, solid: 0.01 };
