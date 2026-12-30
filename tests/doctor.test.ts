import { describe, expect, it } from 'vitest';
import { analyze } from '../src/engine/analysis';
import { diagnose } from '../src/engine/doctor';
import { DEFAULT_FLIGHT, simulateAscent, simulateFlight } from '../src/engine/flight';
import { blankRocket, buildStarter, STARTERS } from '../src/engine/starters';

const apply = (r: ReturnType<typeof blankRocket>, id: string, idx = 0) => {
  const issue = diagnose(r, simulateAscent(r)).find((i) => i.id === id)!;
  expect(issue).toBeTruthy();
  issue.fixes![idx]!.apply!(r);
};

describe('Design Doctor', () => {
  it('flags a blank rocket: no motor, no fins, no parachute', () => {
    const ids = diagnose(blankRocket(), simulateAscent(blankRocket())).map((i) => i.id);
    expect(ids).toContain('no-motor');
    expect(ids).toContain('no-fins');
    expect(ids).toContain('no-chute');
  });
  it('one-click fixes for fins and parachute work, and fins end up stable', () => {
    const r = blankRocket();
    apply(r, 'no-fins');
    apply(r, 'no-chute');
    const ids = diagnose(r, null).map((i) => i.id);
    expect(ids).not.toContain('no-fins');
    expect(ids).not.toContain('no-chute');
    expect(analyze(r).margin).toBeGreaterThan(1);
  });
  it('under-stable rocket: first offered fix reaches about 1.5 cal', () => {
    const r = buildStarter(STARTERS[1]!);
    const fin = r.stages[0]!.components[1]!.children.find((c) => c.type === 'fins')!;
    if (fin.type === 'fins') fin.span *= 0.45;
    expect(analyze(r).margin).toBeLessThan(1);
    apply(r, 'unstable', 0);
    expect(analyze(r).margin).toBeGreaterThan(1.4);
  });
  it('healthy starters have no errors', () => {
    for (const s of STARTERS) {
      const r = buildStarter(s);
      expect(diagnose(r, simulateAscent(r)).filter((i) => i.severity === 'error').map((i) => i.id), s.id).toEqual([]);
    }
  });
});

describe('doctor: fin flutter', () => {
  it('flags thin balsa fins on a fast rocket, offers a thickness fix, and stays quiet for sturdy fins', async () => {
    const { diagnose } = await import('../src/engine/doctor');
    const { simulateFlight, DEFAULT_FLIGHT } = await import('../src/engine/flight');
    const { buildStarter, STARTERS } = await import('../src/engine/starters');
    const { applyMotor, MOTORS } = await import('../src/engine/motors');
    const r = buildStarter(STARTERS[4]!);
    const mount = r.stages[0]!.components[1]!.children.find((c) => c.type === 'motor');
    applyMotor(mount as never, MOTORS.find((m) => m.maker === 'AeroTech' && m.name === 'H283')!);
    const fin = r.stages[0]!.components[1]!.children.find((c) => c.type === 'fins') as { thickness: number; material: string };
    fin.thickness = 0.0015; fin.material = 'balsa';
    const issues = diagnose(r, simulateFlight(r, { ...DEFAULT_FLIGHT }));
    const flutter = issues.find((i) => i.id === 'flutter');
    expect(flutter).toBeTruthy();
    expect(flutter!.fixes?.length).toBeGreaterThan(0);
    fin.thickness = 0.006; fin.material = 'fiberglass';
    expect(diagnose(r, simulateFlight(r, { ...DEFAULT_FLIGHT })).find((i) => i.id === 'flutter')).toBeUndefined();
  });
});

describe('doctor: motors and delays', () => {
  it('flags a huge motor in a tiny rocket as far too strong, and leaves ordinary motors alone', async () => {
    const { simulateFlight, DEFAULT_FLIGHT } = await import('../src/engine/flight');
    const { applyMotor, MOTORS } = await import('../src/engine/motors');
    const r = buildStarter(STARTERS[0]!);
    const mount = r.stages[0]!.components.flatMap((c) => c.children).find((c) => c.type === 'motor') as never;
    applyMotor(mount, MOTORS.find((m) => m.name === 'M1350')!);
    const issues = diagnose(r, simulateFlight(r, DEFAULT_FLIGHT));
    expect(issues.find((i) => i.id === 'overpowered')?.severity).toBe('error');
    expect(diagnose(buildStarter(STARTERS[0]!), simulateFlight(buildStarter(STARTERS[0]!), DEFAULT_FLIGHT)).some((i) => i.id === 'overpowered')).toBe(false);
  });
  it('warns when the ejection delay is far from the coast time and offers the closest delay the motor comes with', async () => {
    const { simulateFlight, DEFAULT_FLIGHT } = await import('../src/engine/flight');
    const r = buildStarter(STARTERS[1]!);
    const kids = r.stages[0]!.components.flatMap((c) => c.children);
    const chute = kids.find((c) => c.type === 'parachute') as { deploy: { event: string; value: number } };
    chute.deploy = { event: 'ejection', value: 0 };
    const mount = kids.find((c) => c.type === 'motor') as { delay?: number };
    mount.delay = 1;
    const issue = diagnose(r, simulateFlight(r, DEFAULT_FLIGHT)).find((i) => i.id === 'delay');
    expect(issue?.severity).toBe('error');
    issue!.fixes![0]!.apply!(r);
    expect(mount.delay).toBeGreaterThan(2);
    const after = diagnose(r, simulateFlight(r, DEFAULT_FLIGHT)).find((i) => i.id === 'delay');
    expect(after === undefined || after.severity === 'warn' || after.fixes![0]!.ui === 'motors').toBe(true); // better, and never an endless loop of the same fix
  });
  it('says so when the nose cone is not first', () => {
    const r = buildStarter(STARTERS[1]!);
    r.stages[0]!.components.reverse();
    expect(diagnose(r, null).some((i) => i.id === 'order')).toBe(true);
  });
});

describe('landing speed in wind', () => {
  it('judges the fall rate, not the sideways drift, so a good parachute in a gale is not flagged and the fix clears the warning', async () => {
    const { DEFAULT_FLIGHT, simulateFlight } = await import('../src/engine/flight');
    const { DEFAULT_THRESHOLDS } = await import('../src/engine/thresholds');
    for (const st of STARTERS) {
      const r = buildStarter(st);
      const windy = simulateFlight(r, { ...DEFAULT_FLIGHT, windSpeed: 15 });
      expect(windy.landingSpeed, st.id).toBeGreaterThan(windy.descentSpeed + 2); // the total includes the drift
      const calm = simulateFlight(r, DEFAULT_FLIGHT);
      expect(Math.abs(windy.descentSpeed - calm.descentSpeed), st.id).toBeLessThan(1);
      const ids = diagnose(r, windy, DEFAULT_THRESHOLDS, 'metric').map((i) => i.id);
      expect(ids, st.id).not.toContain('chute-small');
    }
    // a parachute that really is too small is flagged, and one click puts it right even in wind
    const r = buildStarter(STARTERS[0]!);
    const chute = r.stages.flatMap((s) => s.components.flatMap((p) => p.children)).find((c) => c.type === 'parachute') as { diameter: number };
    chute.diameter = 0.08;
    const f = simulateFlight(r, { ...DEFAULT_FLIGHT, windSpeed: 10 });
    const issue = diagnose(r, f, DEFAULT_THRESHOLDS, 'metric').find((i) => i.id === 'chute-small')!;
    expect(issue).toBeTruthy();
    issue.fixes![0]!.apply!(r);
    const after = simulateFlight(r, { ...DEFAULT_FLIGHT, windSpeed: 10 });
    expect(diagnose(r, after, DEFAULT_THRESHOLDS, 'metric').map((i) => i.id)).not.toContain('chute-small');
    expect(after.descentSpeed).toBeLessThan(7);
  });
});

describe('parachute advice in the air of the launch', () => {
  it('its own fix ends the warning in the warm, thin air of a forecast at a high site', () => {
    for (const surface of [undefined, { T0: 308, p0: 100500 }, { T0: 303, p0: 84000 }, { T0: 313, p0: 75000 }, { T0: 258, p0: 103000 }]) for (const s of STARTERS.slice(0, 4)) {
      const r = buildStarter(s), opt = { ...DEFAULT_FLIGHT, ...(surface ? { surface } : {}) }, chute = r.stages.flatMap((x) => x.components.flatMap((c) => c.children)).find((c) => c.type === 'parachute')!;
      if (chute.type === 'parachute') chute.diameter *= 0.55;
      const fix = diagnose(r, simulateFlight(r, opt)).find((i) => i.id === 'chute-small' || i.id === 'chute-ok')?.fixes?.[0]; expect(fix, s.title).toBeDefined();
      fix!.apply!(r); const after = simulateFlight(r, opt);
      expect(after.descentSpeed, s.title).toBeGreaterThan(4.5); expect(after.descentSpeed, s.title).toBeLessThan(5.5);
      expect(diagnose(r, after).map((i) => i.id).filter((id) => id.startsWith('chute'))).toEqual([]);
    }
  });
});
