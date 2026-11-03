/**
 * Hobby-rocketry parts catalog.
 * Tube sizes follow the long-standing Estes "BT" series (outer diameter in inches, converted to metres).
 * Shape/size presets are typical proportions, NOT exact manufacturer drawings: always check the part in your kit.
 */
const IN = 0.0254;
const MM = 0.001;

export interface TubePart { id: string; brand: string; name: string; od: number; wall: number; material: string; note: string; motor: string }
export const TUBES: TubePart[] = [
  { id: 'bt5', brand: 'Estes', name: 'BT-5', od: 0.544 * IN, wall: 0.38 * MM, material: 'cardboard', note: 'Micro rockets', motor: '13 mm' },
  { id: 'bt20', brand: 'Estes', name: 'BT-20', od: 0.736 * IN, wall: 0.33 * MM, material: 'cardboard', note: 'Mini rockets', motor: '13 or 18 mm' },
  { id: 'bt50', brand: 'Estes', name: 'BT-50', od: 0.976 * IN, wall: 0.34 * MM, material: 'cardboard', note: 'Most popular beginner size', motor: '18 mm (24 mm with adapter)' },
  { id: 'bt55', brand: 'Estes', name: 'BT-55', od: 1.325 * IN, wall: 0.5 * MM, material: 'cardboard', note: 'Mid-size sport rockets', motor: '24 mm' },
  { id: 'bt60', brand: 'Estes', name: 'BT-60', od: 1.637 * IN, wall: 0.5 * MM, material: 'cardboard', note: 'Larger sport rockets', motor: '24 or 29 mm' },
  { id: 'bt70', brand: 'Estes', name: 'BT-70', od: 2.215 * IN, wall: 0.6 * MM, material: 'cardboard', note: 'Big and slow, easy to see', motor: '24 or 29 mm' },
  { id: 'bt80', brand: 'Estes', name: 'BT-80', od: 2.6 * IN, wall: 0.7 * MM, material: 'cardboard', note: 'Large-diameter models', motor: '24 or 29 mm' },
  { id: 'fg38', brand: 'Common L1/L2 size', name: '38 mm fiberglass', od: 1.55 * IN, wall: 1.2 * MM, material: 'fiberglass', note: 'Mid-power, 29 or 38 mm motors', motor: '29 or 38 mm' },
  { id: 'fg54', brand: 'Common L1/L2 size', name: '54 mm fiberglass', od: 2.15 * IN, wall: 1.6 * MM, material: 'fiberglass', note: 'High-power certification flights', motor: '38 or 54 mm' },
  { id: 'fg75', brand: 'Common L1/L2 size', name: '75 mm fiberglass', od: 3.1 * IN, wall: 2 * MM, material: 'fiberglass', note: 'Large high-power', motor: '54 or 75 mm' },
  { id: 'fg98', brand: 'Common L2/L3 size', name: '4 in (98 mm) fiberglass', od: 4.0 * IN, wall: 2.4 * MM, material: 'fiberglass', note: 'Large high-power', motor: '75 or 98 mm' },
  { id: 'fg152', brand: 'Common L2/L3 size', name: '6 in (152 mm) fiberglass', od: 6.17 * IN, wall: 3 * MM, material: 'fiberglass', note: 'Very large high-power', motor: '98, 132 or 152 mm' },
  { id: 'fg190', brand: 'Common L3 size', name: '7.5 in (190 mm) fiberglass', od: 7.7 * IN, wall: 3.5 * MM, material: 'fiberglass', note: 'Very large high-power', motor: '152 or 161 mm' },
];

export interface NosePart { id: string; name: string; shape: 'ogive' | 'conical' | 'ellipsoid' | 'haack' | 'parabolic'; ratio: number; note: string }
/** Fineness ratio = length / diameter. */
export const NOSES: NosePart[] = [
  { id: 'ogive3', name: 'Ogive 3:1', shape: 'ogive', ratio: 3, note: 'The classic rocket look' },
  { id: 'ogive5', name: 'Ogive 5:1', shape: 'ogive', ratio: 5, note: 'Sleek, lower drag' },
  { id: 'cone4', name: 'Conical 4:1', shape: 'conical', ratio: 4, note: 'Simple straight cone' },
  { id: 'ellip2', name: 'Ellipsoid 2:1', shape: 'ellipsoid', ratio: 2, note: 'Blunt, good for slow flights' },
  { id: 'haack4', name: 'Haack 5:1', shape: 'haack', ratio: 5, note: 'Lowest drag for fast flights' },
  { id: 'para3', name: 'Parabolic 3:1', shape: 'parabolic', ratio: 3, note: 'Between ogive and conical' },
];

export interface FinPart { id: string; name: string; note: string; count: number; root: number; tip: number; span: number; sweep: number }
/** Sizes are multiples of the body diameter so they fit any tube. */
export const FINS: FinPart[] = [
  { id: 'trap', name: 'Standard trapezoid', note: 'Safe all-rounder. Three fins.', count: 3, root: 2.0, tip: 1.0, span: 1.5, sweep: 1.0 },
  { id: 'delta', name: 'Delta (pointed)', note: 'Strong and easy to build', count: 3, root: 2.5, tip: 0, span: 1.6, sweep: 2.0 },
  { id: 'swept', name: 'Swept', note: 'Looks fast, low drag', count: 3, root: 2.2, tip: 0.8, span: 1.4, sweep: 1.8 },
  { id: 'big', name: 'Large stability fins', note: 'Extra stability for heavy payloads', count: 4, root: 2.4, tip: 1.2, span: 2.0, sweep: 1.0 },
  { id: 'small', name: 'Small low-drag', note: 'For high-altitude builds (check stability)', count: 3, root: 1.6, tip: 0.8, span: 1.1, sweep: 0.8 },
];

export interface ChutePart { id: string; name: string; diameter: number; note: string }
export const CHUTES: ChutePart[] = [
  { id: 'c12', name: '12 in parachute', diameter: 12 * IN, note: 'Rockets up to about 60 g' },
  { id: 'c15', name: '15 in parachute', diameter: 15 * IN, note: 'Rockets up to about 100 g' },
  { id: 'c18', name: '18 in parachute', diameter: 18 * IN, note: 'Rockets up to about 150 g' },
  { id: 'c24', name: '24 in parachute', diameter: 24 * IN, note: 'Rockets up to about 300 g' },
  { id: 'c36', name: '36 in parachute', diameter: 36 * IN, note: 'Rockets up to about 700 g' },
  { id: 'c48', name: '48 in parachute', diameter: 48 * IN, note: 'Mid and high-power, about 1 to 2 kg' },
];

export interface LugPart { id: string; name: string; od: number; note: string }
export const LUGS: LugPart[] = [
  { id: 'l18', name: '1/8 in launch lug', od: 0.19 * IN, note: 'Fits a 1/8 in rod (small rockets)' },
  { id: 'l316', name: '3/16 in launch lug', od: 0.27 * IN, note: 'Fits a 3/16 in rod' },
  { id: 'l14', name: '1/4 in launch lug', od: 0.34 * IN, note: 'Fits a 1/4 in rod (mid-power)' },
];

export const CATALOG_NOTE = 'Sizes are typical values. Always measure the real part before building.';
