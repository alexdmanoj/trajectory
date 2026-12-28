import { describe, expect, it } from 'vitest';
import { STARTERS, buildStarter } from '../src/engine/starters';
import { equationsFor, figures, maxQ, sumsFor, type Maths } from '../src/ui/home/equations';
import { moments, storyFlight } from '../src/ui/home/flightPlan';

const rocket = buildStarter(STARTERS[1]!), flight = storyFlight(rocket), v = figures(rocket, flight);

describe('the equations on the home page agree with the simulator', () => {
  it('fin lift is the engine’s own Barrowman figure', () => {
    expect(v.finLift).toBeCloseTo(v.a.parts.find((p) => p.type === 'fins')!.cnAlpha, 9);
  });
  it('the margin is the engine’s', () => {
    expect((v.a.cp - v.a.cg) / v.d).toBeCloseTo(v.a.margin, 9);
  });
  it('the descent rate is what the flight settles to', () => {
    expect(Math.abs(v.descent - flight.descentSpeed) / flight.descentSpeed).toBeLessThan(0.02);
  });
  it('the area under the drawn thrust curve is the impulse quoted', () => {
    const c = v.motor.curve;
    let area = 0;
    for (let i = 1; i < c.length; i++) area += ((c[i]![1] + c[i - 1]![1]) / 2) * (c[i]![0] - c[i - 1]![0]);
    expect(Math.abs(area - v.motor.impNs) / v.motor.impNs).toBeLessThan(0.05);
  });
  it('the ideal speed is above the flown one, and max q is while the motor burns or just after', () => {
    expect(v.ideal).toBeGreaterThan(flight.maxVelocity);
    const q = maxQ(flight);
    expect(q.t).toBeGreaterThan(0);
    expect(q.t).toBeLessThanOrEqual(flight.burnout + 0.1);
  });
  it('every equation has words, values and a result with real numbers', () => {
    const list = equationsFor(rocket, flight);
    expect(list).toHaveLength(6);
    for (const e of list) {
      expect(e.formula.length).toBeGreaterThan(2);
      expect(e.where.length).toBeGreaterThan(1);
      expect(e.result + e.where.map((w) => w[2]).join()).not.toMatch(/NaN|undefined|Infinity/);
    }
  });
  it('each small sum in the flight really works out to its answer', () => {
    const at = moments(flight)!, sums = sumsFor(rocket, flight, { rail: at[1]!.t, burnout: at[2]!.t });
    // works out the numbers exactly as they are printed
    const text = (m: Maths[]): string => m.map((x) => {
      if (typeof x === 'string') return x.replace(/−/g, '-').replace(/×/g, '*');
      if ('high' in x) return `**${x.high}`;
      if ('over' in x) return `((${text(x.over)})/(${text(x.under)}))`;
      if ('root' in x) return `Math.sqrt(${text(x.root)})`;
      throw new Error('unexpected part');
    }).join('');
    const worth = (m: Maths[]) => new Function(`return ${text(m)}`)() as number;
    const shown = (s: string) => parseFloat(s);
    expect(worth(sums.pad.filled)).toBeCloseTo(shown(sums.pad.answer), 1);
    expect(worth(sums.rail.filled) / 9.80665).toBeCloseTo(shown(sums.rail.answer), -0.2);
    expect(worth(sums.burnout.filled) / 1000).toBeCloseTo(shown(sums.burnout.answer), 1);
    expect(Math.abs(worth(sums.top.filled) - shown(sums.top.answer))).toBeLessThan(2);
    expect(worth(sums.chute.filled)).toBeCloseTo(shown(sums.chute.answer), 1);
    expect(worth(sums.landing.filled)).toBeCloseTo(shown(sums.landing.answer), 1);
    expect(shown(sums.top.answer)).toBeGreaterThan(flight.apogee); // no air, so higher than it really gets
  });
});
