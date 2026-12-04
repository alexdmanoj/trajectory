import { useSettings } from '../store/settings';

/**
 * Everyday words and the rocketry terms they stand for. With Settings, Workspace, "Rocketry terms" set to standard,
 * labels use the terms experienced flyers read fastest (altitude, apogee, CG, CP) instead of the plain words.
 */
export const STANDARD_TERMS: Record<string, string> = {
  'Height': 'Altitude',
  'Predicted height': 'Predicted altitude',
  'Balance point (CG)': 'CG',
  'Air pushes at (CP)': 'CP',
  'CG (balance point)': 'CG',
  'CP (where air pushes)': 'CP',
  'Balance point': 'CG',
  'Air pressure point': 'CP',
  'Speed off the rail': 'Rail exit velocity',
  'Lands': 'Descent rate',
  'Weight': 'Liftoff mass',
  'Top speed': 'Max velocity',
  'How high do you want to go?': 'Target apogee',
  'Best delay': 'Optimal delay',
  'Highest point': 'Apogee',
  'In the air': 'Flight time',
};

/** Returns a function that gives the label to show for a plain-language label, following the person's choice. */
export function useTerm(): (plain: string) => string {
  const standard = useSettings((s) => s.terms === 'standard');
  return (plain) => (standard ? STANDARD_TERMS[plain] ?? plain : plain);
}
