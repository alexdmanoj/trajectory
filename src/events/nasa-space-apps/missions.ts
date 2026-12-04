import type { Planet } from '../../engine/planet';

/** Planet constants from NASA's fact sheets. Earth is flown with the app's own standard atmosphere (the same sea-level numbers), so it has no entry to pass on. */
export const PLANETS: Record<'earth' | 'mars' | 'moon', Planet & { id: 'earth' | 'mars' | 'moon'; blurb: string }> = {
  earth: { id: 'earth', name: 'Earth', gravity: 9.80665, surfaceAirDensity: 1.225, scaleHeight: 8500, blurb: 'Standard air. A parachute works well.' },
  mars: { id: 'mars', name: 'Mars', gravity: 3.721, surfaceAirDensity: 0.020, scaleHeight: 11100, temperature: 210, soundSpeed: 240, blurb: 'Air 60 times thinner than Earth’s: little drag going up, and a parachute barely slows you.' },
  moon: { id: 'moon', name: 'Moon', gravity: 1.62, surfaceAirDensity: 0, scaleHeight: 0, temperature: 250, blurb: 'No air at all. No drag, no steering fins, no parachute: a purely ballistic flight. (The design checker’s parachute warning does not apply here.)' },
};
export type PlanetId = keyof typeof PLANETS;

export interface Mission {
  id: number;
  title: string;
  short: string;
  planet: PlanetId;
  /** Story line shown on the mission card. */
  brief: string;
  apogee: number;      // m, at least
  payloadG: number;    // g, at least
  budget: number;      // USD, at most
  stability: number;   // calibers, at least
  /** Fastest the rocket may be falling when it lands, m/s. null: a ballistic mission where the landing is not judged. */
  safeLanding: number | null;
}

export const MISSIONS: Mission[] = [
  { id: 1, title: 'Wallops Ionosphere Sounding Probe', short: 'Wallops probe', planet: 'earth', apogee: 1200, payloadG: 150, budget: 350, stability: 1.5, safeLanding: 8,
    brief: 'Carry a small instrument package above 1,200 m from the Wallops Island range and bring it home under a parachute.' },
  { id: 2, title: 'High-Altitude CubeSat Technology Demonstrator', short: 'CubeSat demo', planet: 'earth', apogee: 3000, payloadG: 500, budget: 800, stability: 1.5, safeLanding: 8,
    brief: 'Lift a CubeSat-class test article to 3,000 m. Heavier payload, bigger motor, same safe landing.' },
  { id: 3, title: 'Mars Sample Return Ascent Test', short: 'Mars ascent', planet: 'mars', apogee: 5000, payloadG: 1000, budget: 1500, stability: 1.2, safeLanding: 20,
    brief: 'Prove the ascent stage that would carry sample tubes off Mars. Low gravity helps; the thin air does not steer or brake you.' },
  { id: 4, title: 'Lunar Hopper Ballistic Transfer', short: 'Lunar hopper', planet: 'moon', apogee: 10000, payloadG: 2000, budget: 2500, stability: 1.0, safeLanding: null,
    brief: 'Hop a 2 kg payload 10 km across the Moon. In a vacuum the fins do nothing, so the flight is purely ballistic.' },
];
export const getMission = (id: number): Mission => MISSIONS.find((m) => m.id === id) ?? MISSIONS[0]!;
