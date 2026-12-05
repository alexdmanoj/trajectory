import { describe, expect, it } from 'vitest';
import { AVATAR_LIMIT, isAvatar, refuse, squareCrop } from '../src/auth/avatar';

describe('profile pictures', () => {
  it('takes the biggest square from the middle', () => {
    expect(squareCrop(400, 200)).toEqual({ x: 100, y: 0, side: 200 });
    expect(squareCrop(200, 500)).toEqual({ x: 0, y: 150, side: 200 });
    expect(squareCrop(64, 64)).toEqual({ x: 0, y: 0, side: 64 });
  });
  it('turns down files that are not pictures it can read, or are huge', () => {
    expect(refuse({ type: 'image/png', size: 1000 })).toBeNull();
    expect(refuse({ type: 'image/svg+xml', size: 1000 })).toMatch(/PNG, JPG/);
    expect(refuse({ type: 'application/pdf', size: 1000 })).toMatch(/PNG, JPG/);
    expect(refuse({ type: 'image/jpeg', size: 21 * 1024 * 1024 })).toMatch(/20 MB/);
  });
  it('only accepts a small picture of its own kind back from storage', () => {
    expect(isAvatar('data:image/webp;base64,UklGRg==')).toBe(true);
    expect(isAvatar('data:image/jpeg;base64,/9j/4AAQ')).toBe(true);
    for (const no of ['https://example.com/a.png', 'data:image/svg+xml;base64,PHN2Zz4=', 'data:image/png;base64,iVBOR', 'data:image/webp;base64,a"onerror=x', `data:image/webp;base64,${'A'.repeat(AVATAR_LIMIT)}`, '', null, 7]) expect(isAvatar(no)).toBe(false);
  });
});
