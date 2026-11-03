import { describe, expect, it } from 'vitest';
import { MOTORS, defaultMotorFor } from '../src/engine/motors';
import { STARTERS, buildStarter } from '../src/engine/starters';
import { walk, type BodyTube, type MotorMount } from '../src/engine/model';
import { useDesign } from '../src/store/design';

describe('a new stage starts with a motor that fits its tube', () => {
  it('for every starter rocket', () => {
    for (const s of STARTERS) {
      useDesign.getState().reset();
      useDesign.setState({ rocket: buildStarter(s) });
      useDesign.getState().addStage();
      const r = useDesign.getState().rocket;
      const stage = r.stages[r.stages.length - 1]!;
      const tube = stage.components.find((c): c is BodyTube => c.type === 'tube')!;
      const motor = tube.children.find((c): c is MotorMount => c.type === 'motor')!;
      expect(MOTORS.find((m) => m.id === motor.motorId)!.dia, s.id).toBeLessThanOrEqual((tube.outerDiameter - 2 * tube.thickness) * 1000 + 1e-6);
    }
  });
  it('picks the widest motor that fits, and the Estes D12 when 24 mm fits', () => {
    expect(defaultMotorFor(0.0238).dia).toBeLessThan(24);
    expect(defaultMotorFor(0.0245).name).toBe('D12');
    expect(defaultMotorFor(0.0132).dia).toBeLessThanOrEqual(13);
    void walk;
  });
});

describe('a motor wider than its tube is detected', () => {
  it('the starters are fine, and a 54 mm motor in a 24 mm tube is not', async () => {
    const { motorTooWide } = await import('../src/engine/doctor');
    const { motorMounts } = await import('../src/engine/model');
    const { MOTORS } = await import('../src/engine/motors');
    for (const s of STARTERS) expect(motorTooWide(buildStarter(s)), s.id).toBe(false);
    const r = buildStarter(STARTERS[0]!);
    const big = MOTORS.find((m) => m.dia >= 54)!;
    const mm = motorMounts(r)[0]!.mount; mm.motorId = big.id; mm.motorDiameter = big.dia / 1000;
    expect(motorTooWide(r)).toBe(true);
  });
});
