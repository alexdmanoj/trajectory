/**
 * A world other than the default Earth, for the flight simulator. The simulator uses the International Standard Atmosphere and 9.80665 m/s²
 * unless it is given one of these, so a design flown without a planet gives exactly the numbers it always did.
 *
 * The air is the simple exponential one used for planets: density falls by a factor of e for every `scaleHeight` metres you climb.
 */
export interface Planet {
  name: string;
  /** Pull of the ground, m/s². */
  gravity: number;
  /** Air density at the ground, kg/m³. Zero means no air at all (a vacuum). */
  surfaceAirDensity: number;
  /** Height over which the air thins by a factor of e, m. */
  scaleHeight: number;
  /** Air temperature, K (sets the speed of sound and the air's stickiness). Default 288.15. */
  temperature?: number;
  /** Speed of sound, m/s. Default worked out from the temperature for air. */
  soundSpeed?: number;
}

/** Standard Earth values (what the ISA gives at sea level). */
export const EARTH_PLANET: Planet = { name: 'Earth', gravity: 9.80665, surfaceAirDensity: 1.225, scaleHeight: 8500 };

/** The smallest air density the solver is given: "no air" is a vacuum to nine decimal places, which keeps every drag formula finite. */
export const VACUUM_RHO = 1e-9;

/** Air at a height above the ground of a planet: density, temperature and speed of sound. */
export function planetAtmosphere(p: Planet, z: number): { rho: number; T: number; a: number } {
  const T = p.temperature ?? 288.15;
  const a = p.soundSpeed ?? Math.sqrt(1.4 * 287.053 * T);
  if (!(p.surfaceAirDensity > 0) || !(p.scaleHeight > 0)) return { rho: VACUUM_RHO, T, a };
  return { rho: Math.max(p.surfaceAirDensity * Math.exp(-Math.max(z, 0) / p.scaleHeight), VACUUM_RHO), T, a };
}
