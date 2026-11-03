/** Matching for the command palette: every word typed must appear in the command's label or keywords; earlier and label matches rank first. */
export interface Searchable { label: string; keywords?: string }

export function matchScore(c: Searchable, query: string): number | null {
  const words = query.toLowerCase().split(/\s+/).filter(Boolean);
  if (!words.length) return 0;
  const label = c.label.toLowerCase(), extra = (c.keywords ?? '').toLowerCase();
  let score = 0;
  for (const w of words) {
    const i = label.indexOf(w);
    if (i >= 0) score += i === 0 || label[i - 1] === ' ' ? 0 : 3 + i / 100; // start of a word beats the middle of one
    else if (extra.includes(w)) score += 10;
    else return null;
  }
  return score + label.length / 1000;
}

export function rank<T extends Searchable>(items: T[], query: string): T[] {
  if (!query.trim()) return items;
  return items
    .map((c, i) => ({ c, s: matchScore(c, query), i }))
    .filter((x): x is { c: T; s: number; i: number } => x.s !== null)
    .sort((a, b) => a.s - b.s || a.i - b.i)
    .map((x) => x.c);
}
