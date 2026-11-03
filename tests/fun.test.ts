import { describe, expect, it } from 'vitest';
import { heightComparison, landingWords } from '../src/engine/fun';

describe('plain-words helpers', () => {
  it('compares heights with something familiar', () => {
    expect(heightComparison(363)).toMatch(/Eiffel/);
    expect(heightComparison(335)).toMatch(/as high as the Eiffel/);
    expect(heightComparison(1000)).toMatch(/Burj Khalifa/);
    expect(heightComparison(9)).toMatch(/house/);
    expect(heightComparison(2)).toMatch(/person/);
    expect(heightComparison(0)).toBe('');
    expect(heightComparison(-5)).toBe('');
    for (const h of [1, 5, 40, 120, 700, 2500, 9000, 40000, 250000]) expect(heightComparison(h).length).toBeGreaterThan(3);
  });
  it('describes landings', () => {
    expect(landingWords(2).tone).toBe('good'); expect(landingWords(5).text).toMatch(/gentle/); expect(landingWords(7).tone).toBe('ok'); expect(landingWords(12).tone).toBe('bad');
  });
});
