import { beforeEach, describe, expect, it, vi } from 'vitest';

// just enough of a page for the module to load: these tests are about the decisions, not the drawing
const classes = new Set<string>(), root = { dataset: { motion: 'full' }, classList: { contains: (c: string) => classes.has(c) } };
vi.stubGlobal('window', { addEventListener() {}, matchMedia: () => ({ matches: false }) });
vi.stubGlobal('document', { documentElement: root, hidden: false });
vi.stubGlobal('location', { hash: '#/home', search: '', pathname: '/' });
vi.stubGlobal('localStorage', { getItem: () => null, setItem() {} });

describe('the lift-off between pages', () => {
  beforeEach(() => { root.dataset.motion = 'full'; classes.clear(); });
  it('is left out for reduced motion, the OpenRocket layout, the introduction and the same page', async () => {
    const { wanted } = await import('../src/ui/liftoff/pageChange');
    expect(wanted('home', 'about')).toBe(true);
    expect(wanted('home', 'home')).toBe(false);
    expect(wanted('intro', 'home')).toBe(false);
    classes.add('or-on');
    expect(wanted('home', 'about')).toBe(false);
    classes.clear();
    root.dataset.motion = 'reduce';
    expect(wanted('home', 'about')).toBe(false);
  });
  it('starts out of sight, is off the top once all is smoke, and ends clear', async () => {
    const { stageAt, COVER, CLEAR } = await import('../src/ui/liftoff/pageChange');
    expect(stageAt(0, null)).toMatchObject({ rise: 0, clear: 0 });
    expect(stageAt(0, null).tail).toBeLessThan(-0.26); // the rocket is 27% of the screen tall
    expect(stageAt(COVER, null).rise).toBe(1);
    expect(stageAt(COVER, null).tail).toBeGreaterThan(1);
    expect(stageAt(COVER + CLEAR, COVER)).toMatchObject({ clear: 1, heat: 0 });
  });
});
