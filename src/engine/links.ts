import type { Parent } from './model';

/** The width at the front end and at the back end of a body part (a nose cone has a point at the front, so only its base counts). */
const frontKey = (p: Parent): string | null => (p.type === 'tube' ? 'outerDiameter' : p.type === 'transition' ? 'foreDiameter' : null);
const backKey = (p: Parent): string => (p.type === 'tube' ? 'outerDiameter' : p.type === 'transition' ? 'aftDiameter' : 'baseDiameter');
const widthOf = (p: Parent, key: string): number => (p as unknown as Record<string, number>)[key]!;
const setWidth = (p: Parent, key: string, v: number): void => { (p as unknown as Record<string, number>)[key] = v; };
const SAME = 1e-9;

/**
 * When one body part is made wider or narrower, the parts it joins to (that were the same width) follow, all the way along: the nose
 * cone, the body tubes and any tube after them stay one smooth surface. A part that was a different width, or a transition's
 * other end, is left alone. `changed` is the width key that was edited, `oldWidth` what it was.
 */
export function followWidth(parents: Parent[], index: number, changed: string, oldWidth: number, newWidth: number): void {
  const here = parents[index]!;
  if (Math.abs(widthOf(here, changed) - newWidth) > SAME && Math.abs(widthOf(here, changed) - oldWidth) > SAME) return;
  const isBack = changed === backKey(here), isFront = changed === frontKey(here);
  if (isBack) {
    for (let i = index + 1; i < parents.length; i++) {
      const next = parents[i]!, fk = frontKey(next);
      if (!fk || Math.abs(widthOf(next, fk) - oldWidth) > SAME) break;
      setWidth(next, fk, newWidth);
      if (backKey(next) !== fk || Math.abs(widthOf(next, backKey(next)) - oldWidth) > SAME) break; // a transition's far end is its own width
      if (next.type !== 'tube') break;
    }
  }
  if (isFront) {
    for (let i = index - 1; i >= 0; i--) {
      const prev = parents[i]!, bk = backKey(prev);
      if (Math.abs(widthOf(prev, bk) - oldWidth) > SAME) break;
      setWidth(prev, bk, newWidth);
      if (prev.type !== 'tube') break;
    }
  }
}
