import { describe, expect, it } from 'vitest';
import { getMotor, MOTORS } from '../src/engine/motors';
import { caseKind, clusterSpots, flameLength, motorEnd, plumeLook, smokeWidth } from '../src/engine/plume';

const pick = (maker: string, prop: RegExp) => MOTORS.find((m) => m.maker === maker && prop.test(m.prop))!;

describe('how a motor looks', () => {
  it('gives every motor in the library a flame with sensible numbers', () => {
    for (const m of MOTORS) {
      const l = plumeLook(m);
      for (const c of [l.core, l.mid, l.edge, l.smoke]) for (const v of c) expect(v >= 0 && v <= 1, m.name).toBe(true);
      expect(l.thick > 0 && l.thick <= 1 && l.stretch > 0.5 && l.stretch < 1.5, m.name).toBe(true);
      expect(Number.isFinite(flameLength(m.maxN, l)), m.name).toBe(true);
    }
  });
  it('makes a bigger push a longer flame and wider smoke, and no push no flame', () => {
    const l = plumeLook(pick('Estes', /black powder/)), at = [2, 10, 80, 1000, 5000].map((f) => flameLength(f, l));
    for (let i = 1; i < at.length; i++) expect(at[i]!).toBeGreaterThan(at[i - 1]!);
    expect(flameLength(0, l)).toBe(0);
    expect(smokeWidth(400)).toBeGreaterThan(smokeWidth(100));
  });
  it('follows the propellant: black smoke, sparks, green, blue and red', () => {
    expect(plumeLook(pick('AeroTech', /Blackjack/)).smoke[0]).toBeLessThan(0.3);
    expect(plumeLook(pick('Cesaroni', /Smoky Sam/)).smoke[0]).toBeLessThan(0.3);
    expect(plumeLook(pick('Cesaroni', /Skidmark/)).sparks).toBe(1);
    const green = plumeLook(pick('AeroTech', /Mojave Green/)).edge, blue = plumeLook(pick('AeroTech', /^Blue Thunder/)).edge, red = plumeLook(pick('AeroTech', /Redline/)).edge;
    expect(green[1]).toBeGreaterThan(Math.max(green[0], green[2]));
    expect(blue[2]).toBeGreaterThan(Math.max(blue[0], blue[1]));
    expect(red[0]).toBeGreaterThan(Math.max(red[1], red[2]) * 3);
    expect(plumeLook(pick('AeroTech', /^White Lightning$/)).thick).toBeGreaterThan(plumeLook(pick('AeroTech', /^Blue Thunder/)).thick * 3);
  });
  it('knows a paper motor from a metal case', () => {
    expect(caseKind(pick('Estes', /black powder/))).toBe('paper');
    expect(caseKind(MOTORS.find((m) => m.type === 'reload')!)).toBe('metal');
    expect(getMotor(undefined)).toBeUndefined();
  });
  it('sets the motors of a cluster side by side without overlapping', () => {
    for (let n = 1; n <= 9; n++) {
      const s = clusterSpots(n, 0.018);
      expect(s.length).toBe(n);
      for (let i = 0; i < n; i++) for (let j = 0; j < i; j++) expect(Math.hypot(s[i]![0] - s[j]![0], s[i]![1] - s[j]![1]), `${n}`).toBeGreaterThan(0.018);
    }
  });
  it('lets a motor stand out of the back a little, unless the design already says where it is', () => {
    expect(motorEnd(0.4, 0.4, 0.02)).toBeCloseTo(0.4048);
    expect(motorEnd(0.42, 0.4, 0.02)).toBe(0.42);
    expect(motorEnd(0.35, 0.4, 0.02)).toBe(0.35);
  });
});
