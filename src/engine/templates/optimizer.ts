import { analyze } from '../analysis';
import { flutterCheck, thicknessForFlutter } from '../checks';
import type { SimResult } from '../sim';
import { DEFAULT_FLIGHT, simulateFlight } from '../flight';
import type { Rocket } from '../model';
import { makeRng } from '../montecarlo';
import { MOTORS, type Motor } from '../motors';
import { descentRate } from '../recovery';
import { BASELINE_GENOME, buildFromGenome, classIndex, difficultyLabel, estimateCost, GENOME_LENGTH, type BuildMeta, type Genome } from './genome';

export type Mode = 'altitude' | 'safety' | 'cost' | 'beginner' | 'lightest' | 'target';
export const MODES: Array<{ id: Mode; label: string; blurb: string }> = [
  { id: 'altitude', label: 'Max altitude', blurb: 'Flies as high as the safety rules allow.' },
  { id: 'safety', label: 'Max stability / safety', blurb: 'Stable, fast off the rail, strong thrust, gentle landing.' },
  { id: 'cost', label: 'Lowest cost', blurb: 'Cheapest materials that still pass every rule.' },
  { id: 'beginner', label: 'Best beginner build', blurb: 'Simple shapes and materials, easy to build.' },
  { id: 'lightest', label: 'Lightest', blurb: 'Least weight that still passes every rule.' },
  { id: 'target', label: 'Target altitude', blurb: 'Gets as close as possible to the height you enter.' },
];

export interface Constraints {
  minMargin: number; maxMargin: number; // calibers
  minRail: number; railLength: number; // m/s at the end of a rail of this length (m)
  maxRail: number; // the longest launch rail a template may call for (m): a longer one is allowed when the motor needs it to get up to speed
  minTWR: number; // average thrust ÷ weight
  descentMin: number; descentMax: number; // m/s under the parachute
  targetAltitude: number; // m, for the 'target' mode
}
export const DEFAULT_CONSTRAINTS: Constraints = { minMargin: 1.5, maxMargin: 2.5, minRail: 15, railLength: 1, maxRail: 3.5, minTWR: 5, descentMin: 4, descentMax: 6, targetAltitude: 300 };

export interface Evaluation {
  feasible: boolean; violations: string[];
  apogee: number; margin: number; rail: number; twr: number; mass: number; cost: number; difficulty: number; descent: number;
  delay: number; // ejection delay in seconds
  railLength?: number; // the launch rail this design needs to be at speed when it leaves it (m); missing in older saved templates means 1
  score: number; // lower is better
}

const G = 9.80665;
const parseDelays = (s: string): number[] => s.split(/[,\s]+/).map(Number).filter((n) => Number.isFinite(n) && n > 0);

/** Choose the shortest available ejection delay that fires just after apogee. */
export function chooseDelay(motor: Motor, apogeeTime: number): number {
  const need = Math.max(apogeeTime - motor.burn - 0.2, 0);
  const options = parseDelays(motor.delays).sort((a, b) => a - b);
  if (options.length === 0) return Math.ceil((need + 0.5) * 2) / 2; // adjustable-delay or reload: set it to fit
  return options.find((d) => d >= need) ?? options[options.length - 1]!;
}

/** Fins that flutter tear off, so a template's fins are thickened (and, if that is not enough, made of fiberglass or carbon) until they clear the flight with a margin. Returns false when no fin on the rocket can be made safe. */
export function fixFlutter(rocket: Rocket, res: SimResult, target = 1.6): boolean {
  if (!res.ok) return true;
  const fins = rocket.stages.flatMap((s) => s.components.flatMap((p) => p.children)).filter((k) => k.type === 'fins');
  let allOk = true;
  for (const fin of fins) {
    if (fin.type !== 'fins') continue;
    const safe = () => (flutterCheck(rocket, res).find(() => true)?.minMargin ?? Infinity) >= target;
    if (safe()) continue;
    let fixed = false;
    for (const material of [fin.material, 'fiberglass', 'carbon']) {
      if (fixed) break;
      fin.material = material;
      const t = thicknessForFlutter(rocket, fin.id, res, target);
      if (t !== null) { fin.thickness = t; fixed = true; }
    }
    if (!fixed) allOk = false;
  }
  return allOk;
}

export function evaluate(motor: Motor, g: Genome, mode: Mode, c: Constraints, accurate = false): { ev: Evaluation; rocket: Rocket; meta: BuildMeta } {
  const { rocket, meta } = buildFromGenome(motor, g, { minMargin: c.minMargin, maxMargin: c.maxMargin });
  let railLength = c.railLength;
  const flightOpts = () => ({ ...DEFAULT_FLIGHT, railLength, apogeeOnly: true, fast: !accurate });
  let res = simulateFlight(rocket, flightOpts());
  const flutterOk = fixFlutter(rocket, res);
  if (res.ok) res = simulateFlight(rocket, flightOpts()); // the thicker fins weigh and drag a little more
  // a heavy rocket on a gentle motor needs a longer rail to get up to speed: the speed at the end grows with the square root of the length
  for (let tries = 0; res.ok && res.railExitSpeed < c.minRail && railLength < c.maxRail && tries < 3; tries++) {
    railLength = Math.min(c.maxRail, Math.ceil(railLength * Math.pow(c.minRail / Math.max(res.railExitSpeed, 1), 2) * 1.04 * 2) / 2);
    res = simulateFlight(rocket, flightOpts());
  }
  const a = analyze(rocket);
  const mass = a.mass;
  const twr = motor.avgN / (mass * G);
  const chute = rocket.stages[0]!.components[1]!.children.find((k) => k.type === 'parachute');
  const landing = mass - motor.propG / 1000;
  const descent = chute && chute.type === 'parachute' ? descentRate(landing, chute.cd, chute.diameter) : 99;

  let apogee = res.ok ? res.apogee : 0;
  const rail = res.ok ? res.railExitSpeed : 0;
  const delay = res.ok ? chooseDelay(motor, res.apogeeTime) : 0;
  // fit the real ejection delay: if the longest available delay still fires early, the rocket does not reach the ideal apogee
  const mountC = rocket.stages[0]!.components[1]!.children.find((k) => k.type === 'motor');
  let ejectEarly = 0;
  if (res.ok && mountC && mountC.type === 'motor' && chute && chute.type === 'parachute') {
    mountC.delay = delay;
    chute.deploy = { event: 'ejection', value: 0 };
    ejectEarly = res.apogeeTime - (motor.burn + delay);
    if (ejectEarly > 0.05) {
      const again = simulateFlight(rocket, flightOpts());
      if (again.ok) apogee = again.apogee;
    }
  }

  const violations: string[] = [];
  let penalty = 0;
  if (!res.ok) { violations.push('The motor cannot lift this rocket.'); penalty += 1e6; }
  if (!flutterOk) { violations.push('The fins would flutter at this speed, even in fiberglass.'); penalty += 3e4; }
  if (a.margin < c.minMargin - 0.02) { violations.push(`Stability ${a.margin.toFixed(2)} cal is below ${c.minMargin}.`); penalty += (c.minMargin - a.margin) * 5e4; }
  if (a.margin > c.maxMargin + 0.02) { violations.push(`Stability ${a.margin.toFixed(2)} cal is above ${c.maxMargin}.`); penalty += (a.margin - c.maxMargin) * 5e4; }
  if (res.ok && rail < c.minRail) { violations.push(`Leaves a ${railLength} m rail at ${rail.toFixed(1)} m/s (needs ${c.minRail}).`); penalty += (c.minRail - rail) * 4e3; }
  if (twr < c.minTWR) { violations.push(`Thrust-to-weight ${twr.toFixed(1)}:1 is below ${c.minTWR}:1.`); penalty += (c.minTWR - twr) * 8e3; }
  if (ejectEarly > 0.7) { violations.push(`The longest delay this motor offers (${delay} s) fires ${ejectEarly.toFixed(1)} s before the highest point.`); penalty += ejectEarly * 500; }
  if (descent < c.descentMin - 0.2 || descent > c.descentMax + 0.2) { violations.push(`Descent ${descent.toFixed(1)} m/s is outside ${c.descentMin} to ${c.descentMax}.`); penalty += Math.abs(descent - 5) * 2e3; }

  let objective: number;
  switch (mode) {
    case 'altitude': objective = -apogee; break;
    case 'safety': objective = -(Math.min(rail, 40) / 40 * 30 + Math.min(twr, 20) / 20 * 30 + Math.max(0, 1 - Math.abs(a.margin - 2)) * 30 + Math.max(0, 1 - Math.abs(descent - 4.5) / 1.5) * 10); break;
    case 'cost': objective = meta.cost; break;
    case 'beginner': objective = meta.difficulty * 5 + meta.cost * 0.5 - apogee * 0.01; break;
    case 'lightest': objective = mass * 1000; break;
    case 'target': objective = Math.abs(apogee - c.targetAltitude); break;
  }
  const ev: Evaluation = { feasible: violations.length === 0, violations, apogee, margin: a.margin, rail, twr, mass, cost: meta.cost, difficulty: meta.difficulty, descent, delay, railLength, score: penalty + objective };
  return { ev, rocket, meta };
}

export interface OptOptions { mode: Mode; constraints?: Partial<Constraints>; population?: number; generations?: number; seed?: number; onProgress?: (gen: number, total: number, best: Evaluation) => void }
export interface OptResult { genome: Genome; evaluation: Evaluation; evaluations: number }

/** Differential evolution (rand/1/bin) with the stability repair inside the design builder. */
export function optimize(motor: Motor, o: OptOptions): OptResult {
  const c: Constraints = { ...DEFAULT_CONSTRAINTS, ...o.constraints };
  const NP = o.population ?? 18, GEN = o.generations ?? 16, F = 0.55, CR = 0.85;
  const rng = makeRng(o.seed ?? 1);
  const clamp = (x: number) => Math.min(Math.max(x, 0), 1);
  let evals = 0;
  const score = (g: Genome) => { evals++; return evaluate(motor, g, o.mode, c).ev; };

  const pop: Genome[] = [BASELINE_GENOME.slice()];
  while (pop.length < NP) pop.push(Array.from({ length: GENOME_LENGTH }, () => rng.next()));
  let fit = pop.map(score);
  let best = fit.reduce((bi, f, i) => (f.score < fit[bi]!.score ? i : bi), 0);

  for (let gen = 0; gen < GEN; gen++) {
    for (let i = 0; i < NP; i++) {
      let a = i, b = i, d = i;
      while (a === i) a = Math.floor(rng.next() * NP);
      while (b === i || b === a) b = Math.floor(rng.next() * NP);
      while (d === i || d === a || d === b) d = Math.floor(rng.next() * NP);
      const jr = Math.floor(rng.next() * GENOME_LENGTH);
      const trial = pop[i]!.map((x, j) => (rng.next() < CR || j === jr ? clamp(pop[a]![j]! + F * (pop[b]![j]! - pop[d]![j]!)) : x));
      const f = score(trial);
      if (f.score <= fit[i]!.score) { pop[i] = trial; fit[i] = f; if (f.score < fit[best]!.score) best = i; }
    }
    o.onProgress?.(gen + 1, GEN, fit[best]!);
  }
  return { genome: pop[best]!.map((x) => Math.round(x * 1e4) / 1e4), evaluation: fit[best]!, evaluations: evals };
}

// ---------- template records ----------
export interface Template {
  id: string; motorId: string; mode: Mode; name: string;
  genome: Genome; metrics: Omit<Evaluation, 'score'>;
  tags: string[];
  user?: boolean;
}

export function tagsFor(motor: Motor, difficulty: number, feasible: boolean): string[] {
  const ci = classIndex(motor.cls);
  const tags: string[] = [];
  if (ci <= 5) tags.push('low-power');
  else if (ci <= 8) tags.push('mid-power');
  else tags.push('high-power');
  if (ci >= 9 && ci <= 10) tags.push('L1 cert');
  if (ci >= 10 && ci <= 13) tags.push('L2 cert');
  if (ci >= 14) tags.push('L3 cert');
  if (ci <= 3 && motor.dia <= 18 && difficulty < 32) tags.push("kids' first rocket");
  if (difficulty < 32) tags.push('beginner');
  if (!feasible) tags.push('needs review');
  if (motor.oop) tags.push('discontinued motor');
  return tags;
}

export function makeTemplate(motor: Motor, mode: Mode, constraints: Partial<Constraints> = {}, opts: Partial<OptOptions> = {}): { template: Template; rocket: Rocket } {
  const res = optimize(motor, { mode, constraints, ...opts });
  const { ev, rocket, meta } = evaluate(motor, res.genome, mode, { ...DEFAULT_CONSTRAINTS, ...constraints }, true); // final numbers with the accurate solver
  const { score: _s, ...metrics } = ev; void _s;
  return {
    rocket,
    template: { id: `${motor.id}:${mode}`, motorId: motor.id, mode, name: `${motor.maker} ${motor.name} · ${meta.tube.name}`, genome: res.genome, metrics, tags: tagsFor(motor, ev.difficulty, ev.feasible) },
  };
}

/** Rebuild a template's rocket (with its ejection delay set). */
export function rocketFromTemplate(t: Template, constraints: Partial<Constraints> = {}): Rocket | null {
  const motor = MOTORS.find((m) => m.id === t.motorId);
  if (!motor) return null;
  const { rocket } = buildFromGenome(motor, t.genome, { minMargin: constraints.minMargin ?? DEFAULT_CONSTRAINTS.minMargin, maxMargin: constraints.maxMargin ?? DEFAULT_CONSTRAINTS.maxMargin });
  fixFlutter(rocket, simulateFlight(rocket, { ...DEFAULT_FLIGHT, railLength: t.metrics.railLength ?? constraints.railLength ?? DEFAULT_CONSTRAINTS.railLength, apogeeOnly: true, fast: false }));
  const mount = rocket.stages[0]!.components[1]!.children.find((k) => k.type === 'motor');
  if (mount && mount.type === 'motor') mount.delay = t.metrics.delay;
  const chute = rocket.stages[0]!.components[1]!.children.find((k) => k.type === 'parachute');
  if (chute && chute.type === 'parachute') chute.deploy = { event: 'ejection', value: 0 };
  rocket.name = t.name;
  return rocket;
}

export { difficultyLabel };

/** Numbers for any design (not just templates), in calm air on a rail of the given length. Used by "Compare to template". */
export interface Measured { apogee: number; margin: number; rail: number; twr: number; mass: number; cost: number; descent: number }
export function measure(rocket: Rocket, railLength = 1): Measured | null {
  const a = analyze(rocket);
  const kids = rocket.stages.flatMap((s) => s.components.flatMap((p) => p.children));
  const mount = kids.find((c) => c.type === 'motor');
  const motor = mount && mount.type === 'motor' ? MOTORS.find((m) => m.id === mount.motorId) : undefined;
  if (!motor) return null;
  const res = simulateFlight(rocket, { ...DEFAULT_FLIGHT, railLength, apogeeOnly: true });
  const chute = kids.find((c) => c.type === 'parachute');
  const landing = a.mass - motor.propG / 1000;
  return {
    apogee: res.ok ? res.apogee : 0, margin: a.margin, rail: res.ok ? res.railExitSpeed : 0, twr: motor.avgN / (a.mass * G), mass: a.mass,
    cost: estimateCost(rocket), descent: chute && chute.type === 'parachute' ? descentRate(landing, chute.cd, chute.diameter) : NaN,
  };
}
