import { describe, expect, it } from 'vitest';
import { followWidth } from '../src/engine/links';
import { makeComponent, type BodyTube, type NoseCone, type Transition } from '../src/engine/model';

const nose = (d: number) => Object.assign(makeComponent('nose') as NoseCone, { baseDiameter: d });
const tube = (d: number) => Object.assign(makeComponent('tube') as BodyTube, { outerDiameter: d });
const trans = (a: number, b: number) => Object.assign(makeComponent('transition') as Transition, { foreDiameter: a, aftDiameter: b });

describe('widths that follow each other', () => {
  it('a wider tube widens the nose cone in front of it and the tube behind it', () => {
    const parts = [nose(0.025), tube(0.025), tube(0.025)];
    followWidth(parts, 1, 'outerDiameter', 0.025, 0.054);
    // the edit itself is applied by the caller; the helper moves the neighbours
    expect((parts[0] as NoseCone).baseDiameter).toBe(0.054);
    expect((parts[2] as BodyTube).outerDiameter).toBe(0.054);
  });
  it('stops at a part of a different width and at the far end of a transition', () => {
    const parts = [nose(0.025), tube(0.025), trans(0.025, 0.05), tube(0.05)];
    followWidth(parts, 1, 'outerDiameter', 0.025, 0.04);
    expect((parts[0] as NoseCone).baseDiameter).toBe(0.04);
    expect((parts[2] as Transition).foreDiameter).toBe(0.04);
    expect((parts[2] as Transition).aftDiameter).toBe(0.05);
    expect((parts[3] as BodyTube).outerDiameter).toBe(0.05);
  });
  it('leaves a part alone when it was not the same width', () => {
    const parts = [nose(0.03), tube(0.025)];
    followWidth(parts, 1, 'outerDiameter', 0.025, 0.04);
    expect((parts[0] as NoseCone).baseDiameter).toBe(0.03);
  });
});
