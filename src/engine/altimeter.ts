import type { NoseCone } from './model';

/**
 * The optional altimeter holder in a nose cone (the Estes altimeter, or any small flight computer of about that size).
 *
 * The size below is a STARTING GUESS, not a measurement: Estes does not publish the altimeter's dimensions anywhere this app could read them.
 * Measure yours with a ruler and type the real numbers in; the holder is cut to them. The weight is the figure retailers list for the unit
 * (about 9 g) plus its small battery (about 4 g).
 */
export const ALTIMETER_DEFAULT = { length: 0.045, width: 0.018, thickness: 0.012, mass: 0.013 } as const;

export interface AltimeterSize { length: number; width: number; thickness: number; mass: number }

/** The altimeter in a nose cone, in metres and kilograms, or null when the nose has none (or is a solid cone, which has no room). */
export function altimeterOf(n: Partial<Pick<NoseCone, 'type' | 'altimeter' | 'filled' | 'altLength' | 'altWidth' | 'altThickness' | 'altMass'>>): AltimeterSize | null {
  if (!n.altimeter || n.filled) return null;
  const pos = (v: number | undefined, d: number) => (v !== undefined && Number.isFinite(v) && v > 0 ? v : d);
  return {
    length: pos(n.altLength, ALTIMETER_DEFAULT.length), width: pos(n.altWidth, ALTIMETER_DEFAULT.width),
    thickness: pos(n.altThickness, ALTIMETER_DEFAULT.thickness), mass: pos(n.altMass, ALTIMETER_DEFAULT.mass),
  };
}

/** Length of the shoulder a nose cone gets when its design gives none (mm); the holder stands in it, so the weight analysis needs it too. */
export const autoShoulderMm = (baseDiameterMm: number) => Math.max(Math.min(Math.max(baseDiameterMm / 2 * 1.2, 18), 30), 12);
