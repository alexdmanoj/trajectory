import { describe, expect, it } from 'vitest';
import { Bounce, hitRadius } from '../src/ui/particles/bounce';

const room = { left: 0, right: 800, floor: 300 }, dt = 1 / 60;
/** A block of particles, 2 px apart, in the middle of the room. */
const block = () => { const at: number[] = []; for (let x = 300; x < 400; x += 2) for (let y = 180; y < 220; y += 2) at.push(x, y); return new Float32Array(at); };

describe('Particles the cursor knocks about', () => {
  it('a still cursor touches nothing', () => {
    const home = block(), b = new Bounce(); b.fit(home.length / 2);
    for (let i = 0; i < 30; i++) b.step(dt, home, room, { fromX: 350, fromY: 200, x: 350, y: 200 });
    expect(b.busy).toBe(false);
    expect(hitRadius(0)).toBe(0);
  });

  it('a quick flick hits everything on its way, and they scatter', () => {
    const home = block(), b = new Bounce(); b.fit(home.length / 2);
    b.step(dt, home, room, { fromX: 250, fromY: 200, x: 450, y: 200 }); // right across in one frame
    const hit = new Set<string>(); let count = 0;
    for (let i = 0; i < b.off.length; i += 2) if (b.off[i]! || b.off[i + 1]!) { count++; hit.add(`${b.off[i]!.toFixed(1)},${b.off[i + 1]!.toFixed(1)}`); }
    expect(count).toBeGreaterThan(300);
    expect(hit.size).toBeGreaterThan(count * 0.5); // not all pushed the same way
  });

  it('they stay in the room, bounce back up off the floor, and all come home', () => {
    const home = block(), b = new Bounce(); b.fit(home.length / 2);
    b.step(dt, home, room, { fromX: 330, fromY: 170, x: 360, y: 190 });
    let up = 0, steps = 0; const before = new Float32Array(b.off);
    let touched = new Set<number>();
    while (b.busy && steps++ < 600) {
      before.set(b.off); b.step(dt, home, room);
      for (let i = 0; i < b.off.length; i += 2) {
        const x = home[i]! + b.off[i]!, y = home[i + 1]! + b.off[i + 1]!;
        expect(x >= room.left - 1e-3 && x <= room.right + 1e-3 && y <= room.floor + 1e-3).toBe(true);
        if (y > room.floor - 0.01) touched.add(i); else if (touched.has(i) && b.off[i + 1]! < before[i + 1]!) up++;
      }
    }
    expect(touched.size).toBeGreaterThan(20);
    expect(up).toBeGreaterThan(20);
    expect(steps).toBeLessThan(60 * 4); // back together within four seconds
    expect(b.off.every((v) => v === 0)).toBe(true);
  });

  it('what is in the air stays there when the number of particles changes', () => {
    const home = block(), b = new Bounce(), n = home.length / 2; b.fit(n);
    b.step(dt, home, room, { fromX: 250, fromY: 200, x: 450, y: 200 });
    const was = new Float32Array(b.off); b.fit(n * 2);
    for (let i = 0; i < n; i++) expect(b.off[i * 4]).toBe(was[i * 2]);
    expect(b.busy).toBe(true);
  });
});
