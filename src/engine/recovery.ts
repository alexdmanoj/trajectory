const G = 9.80665;

/** Parachute diameter (m) that gives a steady descent speed `v` (m/s) for a given landing mass (kg) at sea level. */
export const chuteForDescent = (mass: number, cd: number, v = 5): number => 2 * Math.sqrt((2 * mass * G) / (1.225 * cd * v * v * Math.PI));

/** Steady descent speed (m/s) at sea level for a given drag area (drag coefficient × area, m²). */
export const descentRateCdA = (mass: number, cda: number): number => Math.sqrt((2 * mass * G) / (1.225 * Math.max(cda, 1e-9)));

/** Steady descent speed (m/s) under a parachute at sea level. */
export const descentRate = (mass: number, cd: number, diameter: number): number => Math.sqrt((2 * mass * G) / (1.225 * cd * Math.PI * (diameter / 2) ** 2));
