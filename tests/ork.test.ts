import { describe, expect, it } from 'vitest';
import { analyze } from '../src/engine/analysis';
import { configureMotor, parseOrk } from '../src/engine/io/ork';

/** A tiny hand-written .ork (not an OpenRocket example): nose, tube, 3 fins, parachute, motor mount with one C6. */
const ORK = `<?xml version="1.0" encoding="UTF-8"?>
<openrocket version="1.9" creator="test">
<rocket>
  <name>Test rocket</name>
  <motorconfiguration configid="cfg1" default="true"><stage number="0" active="true"/></motorconfiguration>
  <subcomponents>
    <stage>
      <name>Sustainer</name>
      <subcomponents>
        <nosecone>
          <name>Nose</name><finish>smooth</finish>
          <material type="bulk" density="1050.0">Polystyrene</material>
          <length>0.09</length><thickness>0.0015</thickness><shape>ogive</shape><shapeparameter>1.0</shapeparameter><aftradius>0.0124</aftradius>
        </nosecone>
        <bodytube>
          <name>Tube</name><finish>normal</finish>
          <material type="bulk" density="680.0">Cardboard</material>
          <length>0.2</length><thickness>0.0005</thickness><radius>auto 0.0124</radius>
          <subcomponents>
            <parachute>
              <name>Chute</name><axialoffset method="top">0.02</axialoffset><packedlength>0.05</packedlength>
              <cd>auto</cd><material type="surface" density="0.067">Ripstop nylon</material>
              <deployevent>ejection</deployevent><deployaltitude>200.0</deployaltitude><deploydelay>0.0</deploydelay>
              <diameter>0.3</diameter><linecount>6</linecount><linelength>0.3</linelength><linematerial type="line" density="0.0018">Cord</linematerial>
            </parachute>
            <trapezoidfinset>
              <name>Fins</name><axialoffset method="bottom">0.0</axialoffset><fincount>3</fincount>
              <material type="bulk" density="170.0">Balsa</material><thickness>0.002</thickness>
              <rootchord>0.05</rootchord><tipchord>0.025</tipchord><sweeplength>0.025</sweeplength><height>0.04</height>
            </trapezoidfinset>
            <innertube>
              <name>Mount</name><axialoffset method="bottom">0.0</axialoffset>
              <material type="bulk" density="680.0">Cardboard</material>
              <length>0.075</length><outerradius>0.0095</outerradius><thickness>0.0005</thickness>
              <motormount>
                <overhang>0.0</overhang>
                <motor configid="cfg1"><type>single</type><manufacturer>Estes</manufacturer><designation>C6</designation><diameter>0.018</diameter><length>0.07</length><delay>5.0</delay></motor>
              </motormount>
            </innertube>
          </subcomponents>
        </bodytube>
      </subcomponents>
    </stage>
  </subcomponents>
</rocket>
<simulations>
  <simulation><name>Sim 1</name><conditions><configid>cfg1</configid><launchrodlength>1.0</launchrodlength><launchrodangle>0.0</launchrodangle><windaverage>2.0</windaverage><launchaltitude>0.0</launchaltitude></conditions></simulation>
</simulations>
</openrocket>`;

describe('.ork importer', () => {
  const imp = parseOrk(ORK);
  it('reads the structure', () => {
    expect(imp.supported).toBe(true);
    const [nose, tube] = imp.rocket.stages[0]!.components;
    expect(nose!.type).toBe('nose');
    expect(tube!.type).toBe('tube');
    if (nose?.type === 'nose') { expect(nose.shape).toBe('ogive'); expect(nose.baseDiameter).toBeCloseTo(0.0248, 5); expect(nose.finish).toBe('smooth'); expect(nose.density).toBe(1050); }
    expect(tube!.children.map((c) => c.type).sort()).toEqual(['fins', 'mass', 'motor', 'parachute']);
  });
  it('maps the motor and delay from the file', () => {
    expect(imp.defaultConfig).toBe('cfg1');
    const mount = imp.rocket.stages[0]!.components[1]!.children.find((c) => c.type === 'motor');
    expect(mount && mount.type === 'motor' && mount.motorId).toBeTruthy();
    expect(mount && mount.type === 'motor' && mount.delay).toBe(5);
    expect(configureMotor(structuredClone(imp.rocket), imp.configs.cfg1!)).toBe(true);
  });
  it('reads the simulation settings', () => {
    expect(imp.sims[0]).toMatchObject({ name: 'Sim 1', configId: 'cfg1', railLength: 1, windSpeed: 2 });
  });
  it('produces a stable, plausible rocket', () => {
    const a = analyze(imp.rocket);
    expect(a.mass).toBeGreaterThan(0.04);
    expect(a.mass).toBeLessThan(0.12);
    expect(a.margin).toBeGreaterThan(0.5);
  });
  it('rejects non-OpenRocket files and flags unsupported parts', () => {
    expect(() => parseOrk('<html></html>')).toThrow();
    const multi = parseOrk(ORK.replace('</stage>', '</stage><stage><name>Booster</name><subcomponents><bodytube><name>Booster tube</name><length>0.2</length><radius>0.0125</radius><thickness>0.0005</thickness></bodytube></subcomponents></stage>'));
    expect(multi.supported).toBe(true); // stages are real now
    expect(multi.rocket.stages.map((s) => s.name)).toEqual(['Sustainer', 'Booster']);
    const freeform = parseOrk(ORK.replace('<trapezoidfinset>', '<freeformfinset><name>Odd fins</name></freeformfinset><trapezoidfinset>'));
    expect(freeform.supported).toBe(false);
    expect(freeform.problems[0]).toMatch(/freeform fin with too few corners/i);
    expect(imp.problems).toEqual([]);
  });
  it('imports freeform, elliptical and tube fins and rail buttons as real parts', () => {
    const finKid = (xml: string) => parseOrk(ORK.replace(/<trapezoidfinset>[\s\S]*?<\/trapezoidfinset>/, xml));
    const pts = ['0,0', '0,0.01', '0.004,0.03', '0.02,0.04', '0.05,0.015', '0.05,0'].map((q) => { const [x, y] = q.split(','); return `<point x="${x}" y="${y}"/>`; }).join('');
    const ff = finKid(`<freeformfinset><name>Wing</name><fincount>4</fincount><thickness>0.002</thickness><crosssection>airfoil</crosssection><rotation>45.0</rotation><axialoffset method="bottom">0.0</axialoffset><finpoints>${pts}</finpoints></freeformfinset>`);
    const fin = ff.rocket.stages[0]!.components.flatMap((c) => c.children).find((c) => c.type === 'fins');
    expect(fin && fin.type === 'fins' && fin.shape).toBe('freeform');
    if (fin && fin.type === 'fins') {
      expect(fin.count).toBe(4); expect(fin.crossSection).toBe('airfoil'); expect(fin.angle).toBe(45);
      expect(fin.rootChord).toBeCloseTo(0.05, 6);
      expect(fin.points!.length).toBe(4);
      expect(fin.points![0]).toEqual([0.05, 0.015]);   // the corner next to the back of the root comes first, as in the app
      expect(fin.points![3]).toEqual([0, 0.01]);       // the front corner comes last
      expect(fin.span).toBeCloseTo(0.04, 6);
    }
    const el = finKid('<ellipticalfinset><name>E</name><fincount>3</fincount><thickness>0.003</thickness><rootchord>0.06</rootchord><height>0.05</height></ellipticalfinset>');
    const ef = el.rocket.stages[0]!.components.flatMap((c) => c.children).find((c) => c.type === 'fins');
    expect(ef && ef.type === 'fins' && ef.shape).toBe('elliptical');
    const tube = finKid('<tubefinset><name>T</name><fincount>6</fincount><radius>auto</radius><length>0.07</length><thickness>0.0003</thickness></tubefinset>');
    const tf = tube.rocket.stages[0]!.components.flatMap((c) => c.children).find((c) => c.type === 'tubefins');
    expect(tf && tf.type === 'tubefins' && tf.count).toBe(6);
    expect(tube.warnings.join(' ')).not.toMatch(/Tube fins/);
    const rb = finKid('<railbutton><name>RB</name><instancecount>2</instancecount><instanceseparation>0.1</instanceseparation><outerdiameter>0.01</outerdiameter><innerdiameter>0.006</innerdiameter><baseheight>0.002</baseheight><flangeheight>0.002</flangeheight><axialoffset method="top">0.05</axialoffset></railbutton>');
    const r1 = rb.rocket.stages[0]!.components.flatMap((c) => c.children).find((c) => c.type === 'railbutton');
    expect(r1 && r1.type === 'railbutton' && r1.count).toBe(2);
  });
});
