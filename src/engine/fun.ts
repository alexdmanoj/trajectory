/** Everyday things to compare a height with, so a number like "363 m" means something. Heights are typical values, in metres. */
const LANDMARKS: Array<[number, string, string]> = [
  [1.8, 'a tall person', 'tall persons'],
  [4.5, 'a double-decker bus stood on end', 'double-decker buses'],
  [9, 'a house', 'houses'],
  [30, 'a 10-storey building', '10-storey buildings'],
  [93, 'the Statue of Liberty (with its base)', 'Statues of Liberty'],
  [139, 'the Great Pyramid of Giza', 'Great Pyramids'],
  [330, 'the Eiffel Tower', 'Eiffel Towers'],
  [443, 'the Empire State Building', 'Empire State Buildings'],
  [828, 'the Burj Khalifa', 'Burj Khalifas'],
  [3000, 'the highest road pass in the Alps', 'Alpine passes'],
  [8849, 'Mount Everest', 'Mount Everests'],
  [12000, 'an airliner at cruising height', 'airliner cruising heights'],
  [100000, 'the edge of space', 'edges of space'],
];

export function heightComparison(metres: number): string {
  if (!(metres > 0)) return '';
  let best = LANDMARKS[0]!;
  for (const l of LANDMARKS) if (l[0] <= metres * 1.15) best = l;
  const k = metres / best[0];
  if (k < 0.85) return `a bit under ${best[1]}`;
  if (k < 1.15) return `about as high as ${best[1]}`;
  if (k < 1.5) return `about ${k.toFixed(1)} times as high as ${best[1]}`;
  return `about ${k.toFixed(k < 10 ? 1 : 0)} ${best[2]} stacked up`;
}

/** Plain words for how hard a landing is, from the landing speed in m/s. */
export function landingWords(v: number): { text: string; tone: 'good' | 'ok' | 'bad' } {
  if (v < 3) return { text: 'a very soft landing', tone: 'good' };
  if (v <= 6) return { text: 'a gentle landing', tone: 'good' };
  if (v <= 8) return { text: 'a firm landing: check the rocket for damage', tone: 'ok' };
  return { text: 'a hard landing: the rocket would likely be damaged and could hurt someone', tone: 'bad' };
}
