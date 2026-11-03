import { formatWithUnit, type UnitSystem } from './units';

/** Text for sizes, speeds, weights and distances in whichever unit system is chosen (and the speed unit from Settings). */
export interface Fmt {
  /** A part size: "24.8 mm" or "0.976 in". */
  small(m: number): string;
  /** A whole-number size for something big: "914 mm" or "36 in". */
  size(m: number): string;
  /** A distance on the ground or in the air: "150 m" or "492 ft". */
  dist(m: number): string;
  mass(kg: number): string;
  speed(ms: number): string;
  /** Wind speed: m/s, or miles per hour with imperial units. */
  wind(ms: number): string;
}

export function makeFmt(units: UnitSystem): Fmt {
  const imperial = units === 'imperial';
  return {
    small: (m) => formatWithUnit(m, 'length', units),
    size: (m) => (imperial ? `${(m * 39.3701).toFixed(0)} in` : `${(m * 1000).toFixed(0)} mm`),
    dist: (m) => (imperial ? `${(m * 3.28084).toFixed(0)} ft` : `${m.toFixed(0)} m`),
    mass: (kg) => (imperial ? `${(kg * 35.274).toFixed(1)} oz` : `${(kg * 1000).toFixed(0)} g`),
    wind: (ms) => formatWithUnit(ms, 'wind', units).replace(/(\.\d)0$/, '$1'),
    speed: (ms) => formatWithUnit(ms, 'velocity', units).replace(/(\.\d)0$/, '$1'),
  };
}
