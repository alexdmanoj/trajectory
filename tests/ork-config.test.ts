import { describe, expect, it } from 'vitest';
import { analyze } from '../src/engine/analysis';
import { DEFAULT_FLIGHT, simulateFlight } from '../src/engine/flight';
import { applyConfig, parseOrk } from '../src/engine/io/ork';
import { exportOrk } from '../src/engine/io/orkExport';
import { validateRocket } from '../src/engine/designfile';
import { twoStageExample } from '../src/engine/examples';
import { motorMounts } from '../src/engine/model';
import { planStaging } from '../src/engine/staging';

/**
 * Hand-written two-stage .ork files (not OpenRocket examples) that exercise what changes from one flight configuration to the next:
 * motors, when they light, how parachutes open and when a stage lets go. Also clusters and tubes inside tubes.
 */
const material = '<material type="bulk" density="680.0">Cardboard</material>';
const nose = `<nosecone><name>Nose</name>${material}<length>0.1</length><thickness>0.0015</thickness><shape>ogive</shape><shapeparameter>1.0</shapeparameter><aftradius>0.0165</aftradius></nosecone>`;
const fins = (name: string) => `<trapezoidfinset><name>${name}</name><axialoffset method="bottom">0.0</axialoffset><fincount>3</fincount>${material}<thickness>0.003</thickness><rootchord>0.07</rootchord><tipchord>0.03</tipchord><sweeplength>0.04</sweeplength><height>0.05</height></trapezoidfinset>`;
const chute = (name: string, extra = '') => `<parachute><name>${name}</name><axialoffset method="top">0.02</axialoffset><packedlength>0.05</packedlength><cd>auto</cd><material type="surface" density="0.067">Nylon</material>${extra || '<deployevent>ejection</deployevent><deployaltitude>200.0</deployaltitude><deploydelay>0.0</deploydelay>'}<diameter>0.4</diameter><linecount>6</linecount><linelength>0.4</linelength></parachute>`;
const motor = (cfg: string, des: string, delay: number) => `<motor configid="${cfg}"><type>single</type><manufacturer>Estes</manufacturer><designation>${des}</designation><diameter>0.024</diameter><length>0.07</length><delay>${delay}</delay></motor>`;
const tube = (name: string, inner: string) => `<bodytube><name>${name}</name>${material}<length>0.3</length><thickness>0.0007</thickness><radius>0.0165</radius><subcomponents>${inner}</subcomponents></bodytube>`;
const mountTube = (mount: string, extra = '') => `<innertube><name>Mount</name><axialoffset method="bottom">0.0</axialoffset>${material}<length>0.1</length><outerradius>0.0125</outerradius><thickness>0.0005</thickness>${extra}<motormount><overhang>0.0</overhang>${mount}</motormount></innertube>`;
const doc = (stages: string, configs: string[], sims = '') =>
  `<?xml version="1.0" encoding="UTF-8"?><openrocket version="1.9" creator="test"><rocket><name>Test</name>`
  + configs.map((c, i) => `<motorconfiguration configid="${c}"${i === 0 ? ' default="true"' : ''}><stage number="0" active="true"/><stage number="1" active="true"/></motorconfiguration>`).join('')
  + `<subcomponents>${stages}</subcomponents></rocket><simulations>${sims}</simulations></openrocket>`;

describe('tubes inside tubes and clusters', () => {
  const xml = doc(
    `<stage><name>Top</name><subcomponents>${nose}${tube('Upper', fins('F') + mountTube(motor('c1', 'C6', 5)))}</subcomponents></stage>`
    + `<stage><name>Lower</name><separationevent>burnout</separationevent><separationdelay>0.0</separationdelay><subcomponents>${tube('Booster',
      fins('F2') + `<innertube><name>Coupler</name><axialoffset method="bottom">0.0</axialoffset>${material}<length>0.12</length><outerradius>0.0150</outerradius><thickness>0.0005</thickness><subcomponents>${mountTube(motor('c1', 'D12', 5), '<clusterconfiguration>3-ring</clusterconfiguration>')}</subcomponents></innertube>`)}</subcomponents></stage>`,
    ['c1']);
  const imp = parseOrk(xml);
  it('finds a motor mount that sits inside another tube, and its cluster', () => {
    expect(imp.supported).toBe(true);
    const mounts = motorMounts(imp.rocket);
    expect(mounts.length).toBe(2);
    expect(mounts[1]!.mount.cluster).toBe(3);
    expect(mounts[1]!.mount.designation).toMatch(/D12/);
  });
  it('counts every motor of a cluster in the weight and the thrust', () => {
    const lower = imp.rocket.stages[1]!.components[0]!.children.find((c) => c.type === 'motor');
    const a = analyze(imp.rocket);
    const part = a.parts.find((p) => p.id === lower!.id)!;
    expect(part.mass).toBeCloseTo(3 * (lower as { loadedMass: number }).loadedMass, 9);
    const plan = planStaging(imp.rocket);
    expect(plan.slots.find((s) => s.stageIndex === 1)!.count).toBe(3);
    // three D12s push three times as hard against a rocket that is heavier only by the extra motors
    const single = structuredClone(imp.rocket);
    for (const m of motorMounts(single)) delete m.mount.cluster;
    const t3 = simulateFlight(imp.rocket, DEFAULT_FLIGHT).thrustToWeight, t1 = simulateFlight(single, DEFAULT_FLIGHT).thrustToWeight;
    expect(t3).toBeGreaterThan(1.5 * t1);
  });
});

describe('what differs between flight configurations', () => {
  const upper = tube('Upper',
    chute('Chute', '<deployevent>ejection</deployevent><deployaltitude>200.0</deployaltitude><deploydelay>0.0</deploydelay><deploymentconfiguration configid="c2"><deployevent>altitude</deployevent><deployaltitude>120.0</deployaltitude><deploydelay>0.0</deploydelay></deploymentconfiguration>')
    + fins('F') + mountTube(motor('c1', 'C6', 5) + '<ignitionconfiguration configid="c1"><ignitionevent>automatic</ignitionevent><ignitiondelay>0.4</ignitiondelay></ignitionconfiguration>'
      + motor('c2', 'C6', 5) + '<ignitionconfiguration configid="c2"><ignitionevent>never</ignitionevent><ignitiondelay>0.0</ignitiondelay></ignitionconfiguration>'));
  // the lower stage lets go on its ejection charge in c1 and never in c2; in c2 it has no motor at all
  const lower = tube('Booster', fins('F2') + mountTube(motor('c1', 'D12', 4)));
  const xml = doc(
    `<stage><name>Top</name><subcomponents>${nose}${upper}</subcomponents></stage>`
    + `<stage><name>Lower</name><separationevent>ejection</separationevent><separationdelay>0.5</separationdelay>`
    + `<separationconfiguration configid="c2"><separationevent>never</separationevent><separationdelay>0.0</separationdelay></separationconfiguration><subcomponents>${lower}</subcomponents></stage>`,
    ['c1', 'c2']);
  const imp = parseOrk(xml);

  it('applies the motors, ignition, parachute and separation of the chosen configuration', () => {
    const c1 = structuredClone(imp.rocket);
    expect(applyConfig(c1, imp, 'c1')).toBe(true);
    const m1 = motorMounts(c1);
    expect(m1[0]!.mount.ignition).toEqual({ after: 'separation', delay: 0.4 });
    expect(c1.stages[1]!.separationDelay).toBeCloseTo(4.5, 9); // ejection: the motor's delay, then the 0.5 s of the file
    expect(c1.stages[1]!.neverSeparates).toBeUndefined();
    const chute1 = c1.stages[0]!.components[1]!.children.find((c) => c.type === 'parachute');
    expect(chute1 && chute1.type === 'parachute' && chute1.deploy).toEqual({ event: 'ejection', value: 0 });

    const c2 = structuredClone(imp.rocket);
    expect(applyConfig(c2, imp, 'c2')).toBe(true);
    const m2 = motorMounts(c2);
    expect(m2[0]!.mount.ignition).toEqual({ after: 'never', delay: 0 });
    expect(m2[1]!.mount.motorId).toBeUndefined(); // c2 has no motor in the lower stage
    expect(c2.stages[1]!.neverSeparates).toBe(true);
    const chute2 = c2.stages[0]!.components[1]!.children.find((c) => c.type === 'parachute');
    expect(chute2 && chute2.type === 'parachute' && chute2.deploy).toEqual({ event: 'altitude', value: 120 });
  });

  it('a motor that never lights stays on board and a stage that never lets go stays on', () => {
    const r = structuredClone(imp.rocket);
    applyConfig(r, imp, 'c1');
    const base = simulateFlight(r, DEFAULT_FLIGHT);
    expect(base.ok).toBe(true);
    expect(base.events.some((e) => e.label === 'Top ignition')).toBe(true);
    const dead = structuredClone(r);
    motorMounts(dead)[0]!.mount.ignition = { after: 'never', delay: 0 };
    const f = simulateFlight(dead, DEFAULT_FLIGHT);
    expect(f.events.some((e) => e.label === 'Top ignition')).toBe(false);
    expect(f.apogee).toBeLessThan(base.apogee); // the second motor never adds its thrust
    // with no motor lit in the stage that holds the parachute there is no ejection charge, so it does not open at launch
    expect(f.deployed).toBe(false);
    expect(f.events.some((e) => /parachute opens/i.test(e.label))).toBe(false);
    const stuck = structuredClone(r);
    stuck.stages[1]!.neverSeparates = true;
    const g = simulateFlight(stuck, DEFAULT_FLIGHT);
    expect(g.staging!.configs.length).toBe(1); // nothing ever lets go
  });
});

describe('a parachute that opens when the stage below lets go', () => {
  const payload = tube('Payload', chute('Payload chute', '<deployevent>lowerstageseparation</deployevent><deployaltitude>200.0</deployaltitude><deploydelay>0.0</deploydelay>'));
  const xml = doc(
    `<stage><name>Payload</name><subcomponents>${nose}${payload}</subcomponents></stage>`
    + `<stage><name>Booster</name><separationevent>ejection</separationevent><separationdelay>0.0</separationdelay><subcomponents>${tube('Booster', chute('Booster chute') + fins('F') + mountTube(motor('c1', 'C6', 3)))}</subcomponents></stage>`,
    ['c1']);
  it('opens at the let-go, not at apogee', () => {
    const imp = parseOrk(xml);
    const chuteP = imp.rocket.stages[0]!.components[1]!.children.find((c) => c.type === 'parachute');
    expect(chuteP && chuteP.type === 'parachute' && chuteP.deploy.event).toBe('separation');
    const f = simulateFlight(imp.rocket, { ...DEFAULT_FLIGHT, track: true });
    expect(f.ok).toBe(true);
    const sep = f.events.find((e) => e.label === 'Booster separates')!;
    const open = f.events.find((e) => e.label === 'Stage lets go: parachute opens')!;
    expect(open.t).toBeCloseTo(sep.t, 6);
  });
});

describe('saving and reopening keeps the new settings', () => {
  const r = twoStageExample();
  const mounts = motorMounts(r);
  mounts[1]!.mount.cluster = 2;
  mounts[0]!.mount.ignition = { after: 'never', delay: 0 };
  r.stages[1]!.neverSeparates = true;

  it('survives the .ork round trip', () => {
    const back = parseOrk(exportOrk(r));
    const m = motorMounts(back.rocket);
    expect(m[1]!.mount.cluster).toBe(2);
    expect(m[0]!.mount.ignition?.after).toBe('never');
    expect(back.rocket.stages[1]!.neverSeparates).toBe(true);
  });
  it('survives a saved design file', () => {
    const v = validateRocket(JSON.parse(JSON.stringify(r)));
    expect(v.ok).toBe(true);
    if (!v.ok) return;
    const m = motorMounts(v.rocket);
    expect(m[1]!.mount.cluster).toBe(2);
    expect(m[0]!.mount.ignition?.after).toBe('never');
    expect(v.rocket.stages[1]!.neverSeparates).toBe(true);
  });
});
