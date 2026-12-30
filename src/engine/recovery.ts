const G = 9.80665;

/** Parachute diameter (m) that gives a steady descent speed `v` (m/s) for a given landing mass (kg), in air of density `rho` (kg/m³; sea level when left out). */
export const chuteForDescent = (mass: number, cd: number, v = 5, rho = 1.225): number => 2 * Math.sqrt((2 * mass * G) / (rho * cd * v * v * Math.PI));

/** Steady descent speed (m/s) for a given drag area (drag coefficient × area, m²), in air of density `rho` (sea level when left out). */
export const descentRateCdA = (mass: number, cda: number, rho = 1.225): number => Math.sqrt((2 * mass * G) / (rho * Math.max(cda, 1e-9)));

/** Steady descent speed (m/s) under a parachute at sea level. */
export const descentRate = (mass: number, cd: number, diameter: number): number => Math.sqrt((2 * mass * G) / (1.225 * cd * Math.PI * (diameter / 2) ** 2));
