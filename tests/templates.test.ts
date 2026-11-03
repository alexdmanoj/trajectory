import { describe, expect, it } from 'vitest';
import { analyze } from '../src/engine/analysis';
import { DEFAULT_FLIGHT, simulateFlight } from '../src/engine/flight';
import { findMotor, MOTORS } from '../src/engine/motors';
import { makeRng } from '../src/engine/montecarlo';
import { BASELINE_GENOME, buildFromGenome, difficultyLabel, estimateCost, fitTube, GENOME_LENGTH } from '../src/engine/templates/genome';
import { DEFAULT_CONSTRAINTS, evaluate, makeTemplate, optimize, rocketFromTemplate, tagsFor, type Template } from '../src/engine/templates/optimizer';
import library from '../src/data/templates.json';

const c6 = findMotor('Estes', 'C6')!;
const small = { population: 12, generations: 6 };

describe('tube fitting', () => {
  it('chooses the smallest tube that holds the motor', () => {
    for (const m of [findMotor('Estes', 'A8')!, c6, findMotor('Estes', 'D12')!, findMotor('AeroTech', 'F23')!, findMotor('Cesaroni', 'H123')!]) {
      const t = fitTube(m.dia);
      expect(t.od - 2 * t.wall).toBeGreaterThanOrEqual(m.dia / 1000 - 1e-9);
    }
    expect(fitTube(18).name).toContain('BT-20');
    expect(fitTube(13).name).toContain('BT-5');
    expect(fitTube(29).name).toContain('BT-55');
  });
});

describe('design builder', () => {
  it('always produces a stable, matched, flyable rocket from any genome', () => {
    const rng = makeRng(5);
    const motors = [c6, findMotor('Estes', 'A8')!, findMotor('AeroTech', 'F23')!, findMotor('Cesaroni', 'H123')!];
    for (const m of motors) for (let i = 0; i < 8; i++) {
      const g = Array.from({ length: GENOME_LENGTH }, () => rng.next());
      const { rocket, meta } = buildFromGenome(m, g);
      const a = analyze(rocket);
      expect(a.margin).toBeGreaterThan(1.45);
      expect(a.margin).toBeLessThan(2.55);
      const body = rocket.stages[0]!.components[1]!;
      if (body.type === 'tube') expect(m.dia / 1000).toBeLessThanOrEqual(body.outerDiameter - 2 * body.thickness);
      expect(meta.cost).toBeGreaterThan(5);
      expect(meta.difficulty).toBeGreaterThan(0);
    }
  });
  it('difficulty rises with motor power and cost with size', () => {
    const easy = buildFromGenome(findMotor('Estes', 'A8')!, BASELINE_GENOME).meta.difficulty;
    const hard = buildFromGenome(findMotor('Cesaroni', 'H123')!, BASELINE_GENOME).meta.difficulty;
    expect(hard).toBeGreaterThan(easy + 20);
    expect(difficultyLabel(easy)).toBe('Beginner');
    expect(difficultyLabel(hard)).not.toBe('Beginner');
    expect(estimateCost(buildFromGenome(findMotor('Cesaroni', 'H123')!, BASELINE_GENOME).rocket)).toBeGreaterThan(estimateCost(buildFromGenome(findMotor('Estes', 'A8')!, BASELINE_GENOME).rocket));
  });
});

describe('optimizer', () => {
  it('is reproducible from a seed and never worse than its starting design', () => {
    const a = optimize(c6, { mode: 'altitude', seed: 3, ...small }), b = optimize(c6, { mode: 'altitude', seed: 3, ...small });
    expect(a.genome).toEqual(b.genome);
    const start = evaluate(c6, BASELINE_GENOME, 'altitude', DEFAULT_CONSTRAINTS).ev;
    expect(a.evaluation.score).toBeLessThanOrEqual(start.score + 1e-9);
  });
  it('meets the constraints for a normal motor', () => {
    const { template } = makeTemplate(c6, 'altitude', {}, { ...small, seed: 2 });
    const m = template.metrics;
    expect(m.feasible).toBe(true);
    expect(m.margin).toBeGreaterThan(1.45); expect(m.margin).toBeLessThan(2.55);
    expect(m.rail).toBeGreaterThanOrEqual(15);
    expect(m.twr).toBeGreaterThanOrEqual(5);
    expect(m.descent).toBeGreaterThan(3.8); expect(m.descent).toBeLessThan(6.2);
  });
  it('modes pull in different directions', () => {
    const alt = makeTemplate(c6, 'altitude', {}, { ...small, seed: 4 }).template.metrics;
    const light = makeTemplate(c6, 'lightest', {}, { ...small, seed: 4 }).template.metrics;
    const cheap = makeTemplate(c6, 'cost', {}, { ...small, seed: 4 }).template.metrics;
    const easy = makeTemplate(c6, 'beginner', {}, { ...small, seed: 4 }).template.metrics;
    expect(alt.apogee).toBeGreaterThan(easy.apogee * 0.95);
    expect(light.mass).toBeLessThanOrEqual(alt.mass + 1e-6);
    expect(cheap.cost).toBeLessThanOrEqual(alt.cost + 1e-6);
    expect(easy.difficulty).toBeLessThanOrEqual(alt.difficulty);
  });
  it('target mode gets close to the requested height', () => {
    const { template } = makeTemplate(c6, 'target', { targetAltitude: 450 }, { seed: 6 });
    expect(Math.abs(template.metrics.apogee - 450)).toBeLessThan(25); // a C6 rocket that is stable, fast off the rail and slow enough on the way down cannot fly much lower than about 390 m
  });
  it('flags a motor that cannot meet the rules, instead of hiding it', () => {
    const weak = MOTORS.find((m) => m.maker === 'AeroTech' && m.name === 'G8')!;
    const { template } = makeTemplate(weak, 'altitude', {}, small);
    expect(template.metrics.feasible).toBe(false);
    expect(template.metrics.violations.length).toBeGreaterThan(0);
    expect(template.tags).toContain('needs review');
  });
  it('tags by power class', () => {
    expect(tagsFor(findMotor('Estes', 'A8')!, 14, true)).toContain("kids' first rocket");
    expect(tagsFor(findMotor('Cesaroni', 'H123')!, 60, true)).toContain('L1 cert');
  });
});

describe('shipped template library', () => {
  const lib = library as unknown as { count: number; templates: Template[] };
  it('has one template for every motor in the database', () => {
    expect(lib.templates.length).toBe(MOTORS.length);
    expect(new Set(lib.templates.map((t) => t.motorId)).size).toBe(MOTORS.length);
    expect(lib.templates.filter((t) => t.metrics.feasible).length).toBeGreaterThan(MOTORS.length * 0.8);
  });
  it('rebuilds into rockets whose stored numbers can be reproduced', () => {
    for (const t of lib.templates.filter((_, i) => i % 60 === 0)) {
      const r = rocketFromTemplate(t)!;
      expect(r).toBeTruthy();
      const a = analyze(r);
      expect(Math.abs(a.margin - t.metrics.margin)).toBeLessThan(0.01);
      expect(Math.abs(a.mass - t.metrics.mass) / t.metrics.mass).toBeLessThan(0.001);
      const sim = simulateFlight(r, { ...DEFAULT_FLIGHT, apogeeOnly: true });
      expect(Math.abs(sim.apogee - t.metrics.apogee) / t.metrics.apogee).toBeLessThan(0.005);
    }
  });
});
