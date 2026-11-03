import { describe, expect, it } from 'vitest';
import { matchScore, rank } from '../src/engine/commands';

const items = [
  { label: 'Safety checks', keywords: 'flutter certification' },
  { label: 'Switch to imperial units', keywords: 'feet inches' },
  { label: 'Build sheet', keywords: 'fin templates parts list print' },
  { label: 'Landing zone', keywords: 'monte carlo drift' },
  { label: 'Toggle dark mode', keywords: 'theme light' },
];

describe('command search', () => {
  it('returns everything in order for an empty search', () => { expect(rank(items, '  ')).toEqual(items); });
  it('needs every word to match the label or the keywords', () => {
    expect(rank(items, 'fin').map((x) => x.label)).toEqual(['Build sheet']);
    expect(rank(items, 'monte drift').map((x) => x.label)).toEqual(['Landing zone']);
    expect(rank(items, 'zzz')).toEqual([]);
    expect(matchScore(items[0]!, 'safety nothing')).toBeNull();
  });
  it('puts label matches ahead of keyword matches, and word starts ahead of the middle of a word', () => {
    const r = rank([{ label: 'Alpha', keywords: 'dark' }, { label: 'Toggle dark mode' }, { label: 'Hard disk' }], 'dark').map((x) => x.label);
    expect(r[0]).toBe('Toggle dark mode'); expect(r[r.length - 1]).toBe('Alpha');
    expect(matchScore({ label: 'Dark' }, 'ark')!).toBeGreaterThan(matchScore({ label: 'Dark' }, 'dar')!);
  });
  it('is not case sensitive', () => { expect(rank(items, 'SAFETY').length).toBe(1); });
});
