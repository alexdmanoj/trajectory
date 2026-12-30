import { analyze, type Analysis } from './analysis';
import { flutterCheck } from './checks';
import { simulateFlight, type FlightOptions } from './flight';
import { finSpan, setFinSpan } from './geometry';
import { motorMounts, type BodyTube, type FinSet, type Finish, type NoseCone, type NoseShape, type Parachute, type Rocket } from './model';
import { makeRng } from './montecarlo';
import { descentRate } from './recovery';
import { SWEEP_PARAMS } from './sweep';
import { DEFAULT_THRESHOLDS, type Thresholds } from './thresholds';
import type { Kind } from './units';

/**
 * Changes several things about the user's own design at once, to get the most out of one goal while the rocket stays stable, safe from fin
 * flutter and fast enough off the rail. Every try is a full simulated climb. It searches the whole range first (differential evolution),
 * so it does not get stuck on the first small hill, and then walks to the exact top.
 */

export interface OptVar {
  id: string; group: 'Fins' | 'Nose' | 'Body' | 'Recovery'; label: string; tip: string;
  /** What a number measures; missing for a choice. */
  kind?: Kind;
  /** Whether it is ticked to begin with. */
  usual: boolean;
  get: (r: Rocket) => number;
  set: (r: Rocket, v: number) => void;
  /** Where it may go. For a choice: 0 to the number of options, less one. */
  min: number; max: number;
  /** Rounded to this, so the result is a size a person can cut or buy. */
  step: number;
  options?: string[];
}

const kidsOf = (r: Rocket) => r.stages.flatMap((s) => s.components.flatMap((p) => p.children));
const NOSES: Array<[NoseShape, number, string]> = [['conical', 0, 'Cone'], ['ogive', 1, 'Ogive'], ['ellipsoid', 0, 'Ellipsoid'], ['parabolic', 1, 'Parabolic'], ['power', 0.5, 'Power series (½)'], ['haack', 0, 'Von Kármán'], ['haack', 1 / 3, 'LV-Haack']];
const EDGES = [['square', 'Square'], ['rounded', 'Rounded'], ['airfoil', 'Airfoil']] as const;
const FINISHES: Array<[Finish, string]> = [['unfinished', 'Unfinished'], ['normal', 'Ordinary paint'], ['smooth', 'Smooth paint'], ['polished', 'Polished']];
const MM = 0.001;

/** Everything about this design that can be varied. */
export function optVars(r: Rocket): OptVar[] {
  const out: OptVar[] = [];
  const find = <T extends { id: string }>(q: Rocket, id: string): T => (q.stages.flatMap((s) => s.components.flatMap((p) => [p, ...p.children])).find((c) => c.id === id) as unknown as T);
  const sets = kidsOf(r).filter((c): c is FinSet => c.type === 'fins');
  sets.forEach((f0, k) => {
    const at = (q: Rocket) => find<FinSet>(q, f0.id), of = sets.length > 1 ? `${f0.name}: ` : '', name = (s: string) => (of ? of + s.toLowerCase() : s), id = (s: string) => `${s}-${f0.id}`, usual = k < 2;
    const span = finSpan(f0), root = f0.rootChord, trap = !f0.shape || f0.shape === 'trapezoid';
    if (!(span > 0) || !(root > 0)) return;
    const tube = r.stages.flatMap((s) => s.components).find((p) => p.children.some((c) => c.id === f0.id));
    out.push({ id: id('span'), group: 'Fins', label: name('Span'), tip: 'How far the fins stick out from the body.', kind: 'length', usual, get: (q) => finSpan(at(q)), set: (q, v) => setFinSpan(at(q), v), min: Math.max(span * 0.4, 4 * MM), max: span * 2, step: 0.5 * MM });
    out.push({ id: id('root'), group: 'Fins', label: name('Root chord'), tip: 'The length of the edge that is glued to the body.', kind: 'length', usual, get: (q) => at(q).rootChord, set: (q, v) => { const f = at(q), was = f.rootChord; if (f.shape === 'freeform' && f.points) f.points = f.points.map(([x, y]) => [(x * v) / was, y] as [number, number]); f.tipChord = Math.min(f.tipChord, v); f.rootChord = v; }, min: Math.max(root * 0.4, 6 * MM), max: Math.min(root * 2, (tube?.length ?? root * 2) - Math.max(f0.offset, 0)), step: 0.5 * MM });
    if (trap) {
      out.push({ id: id('tip'), group: 'Fins', label: name('Tip chord'), tip: 'The length of the outer edge.', kind: 'length', usual, get: (q) => at(q).tipChord, set: (q, v) => { const f = at(q); f.tipChord = Math.min(v, f.rootChord); }, min: 0, max: root * 1.5, step: 0.5 * MM });
      out.push({ id: id('sweep'), group: 'Fins', label: name('Sweep'), tip: 'How far back the outer front corner sits.', kind: 'length', usual, get: (q) => at(q).sweep, set: (q, v) => { at(q).sweep = v; }, min: 0, max: Math.max(root, span) * 1.5, step: 0.5 * MM });
    }
    out.push({ id: id('thick'), group: 'Fins', label: name('Thickness'), tip: 'Thin fins drag less but flutter sooner. It never goes below what the flutter check allows.', kind: 'length', usual, get: (q) => at(q).thickness, set: (q, v) => { at(q).thickness = v; }, min: Math.min(Math.max(f0.thickness * 0.4, 0.8 * MM), f0.thickness), max: f0.thickness * 2.5, step: 0.1 * MM });
    out.push({ id: id('count'), group: 'Fins', label: name('How many'), tip: 'Three or four fins.', usual: false, options: ['3', '4'], get: (q) => (at(q).count >= 4 ? 1 : 0), set: (q, v) => { at(q).count = v >= 0.5 ? 4 : 3; }, min: 0, max: 1, step: 1 });
    out.push({ id: id('edge'), group: 'Fins', label: name('Edge shape'), tip: 'How the fin edges are sanded. An airfoil always drags least, and is the most work.', usual: false, options: EDGES.map((e) => e[1]), get: (q) => Math.max(EDGES.findIndex((e) => e[0] === (at(q).crossSection ?? 'rounded')), 0), set: (q, v) => { at(q).crossSection = EDGES[Math.round(v)]![0]; }, min: 0, max: 2, step: 1 });
  });
  const nose = r.stages[0]?.components.find((c): c is NoseCone => c.type === 'nose');
  if (nose) {
    const at = (q: Rocket) => find<NoseCone>(q, nose.id), ballast = SWEEP_PARAMS.find((p) => p.id === 'ballast')!, now = ballast.get(r) ?? 0;
    out.push({ id: 'nose-length', group: 'Nose', label: 'Length', tip: 'A longer nose drags less at speed but weighs more.', kind: 'length', usual: true, get: (q) => at(q).length, set: (q, v) => { at(q).length = v; }, min: Math.min(nose.baseDiameter * 1.5, nose.length), max: Math.max(nose.baseDiameter * 6, nose.length * 1.2), step: MM });
    out.push({ id: 'nose-shape', group: 'Nose', label: 'Shape', tip: 'The profile of the nose cone.', usual: false, options: NOSES.map((n) => n[2]), get: (q) => { const n = at(q), i = NOSES.findIndex(([s, p]) => s === n.shape && (s === 'conical' || s === 'ellipsoid' || Math.abs(p - n.param) < 0.01)), any = NOSES.findIndex(([s]) => s === n.shape); return i >= 0 ? i : Math.max(any, 0); }, set: (q, v) => { const [shape, param] = NOSES[Math.round(v)]!; Object.assign(at(q), { shape, param }); }, min: 0, max: NOSES.length - 1, step: 1 });
    out.push({ id: 'ballast', group: 'Nose', label: 'Nose weight', tip: 'Weight in the nose, for balance.', kind: 'mass', usual: true, get: (q) => ballast.get(q) ?? 0, set: (q, v) => ballast.set(q, v), min: 0, max: Math.max(now * 2, (analyze(r).mass - now) * 0.25), step: 0.0005 });
  }
  const tube = r.stages.flatMap((s) => s.components).find((c): c is BodyTube => c.type === 'tube');
  if (tube) out.push({ id: 'tube-length', group: 'Body', label: 'Body length', tip: 'Never shorter than what is inside it.', kind: 'length', usual: false, get: (q) => find<BodyTube>(q, tube.id).length, set: (q, v) => { find<BodyTube>(q, tube.id).length = v; }, min: tube.length * 0.5, max: tube.length * 1.6, step: MM });
  out.push({ id: 'finish', group: 'Body', label: 'Finish', tip: 'How smooth the whole rocket is. Smoother always drags less, and is the most work.', usual: false, options: FINISHES.map((f) => f[1]), get: (q) => { const i = FINISHES.findIndex((f) => f[0] === (q.stages[0]?.components[0]?.finish ?? 'normal')); return i < 0 ? 1 : i; }, set: (q, v) => { const f = FINISHES[Math.round(v)]![0]; for (const s of q.stages) for (const p of s.components) { p.finish = f; for (const c of p.children) if (c.type === 'fins') c.finish = f; } }, min: 0, max: FINISHES.length - 1, step: 1 });
  const chute = kidsOf(r).find((c): c is Parachute => c.type === 'parachute' && c.shape !== 'streamer');
  if (chute) out.push({ id: 'chute', group: 'Recovery', label: 'Parachute diameter', tip: 'A smaller one drifts less and lands faster.', kind: 'length', usual: false, get: (q) => find<Parachute>(q, chute.id).diameter, set: (q, v) => { find<Parachute>(q, chute.id).diameter = v; }, min: chute.diameter * 0.4, max: chute.diameter * 2, step: 10 * MM });
  return out;
}

export type OptGoal = { kind: 'height' } | { kind: 'target'; metres: number } | { kind: 'speed' } | { kind: 'light' } | { kind: 'near' };
export interface OptLimits { minMargin: number; maxMargin: number; minFlutter: number; minRail: number; maxDescent: number }
/** The limits the Design Doctor uses, whatever the person set them to. */
export const limitsFrom = (t: Thresholds = DEFAULT_THRESHOLDS): OptLimits => ({ minMargin: t.minMargin, maxMargin: t.maxMargin, minFlutter: t.minFlutter, minRail: t.railMin, maxDescent: t.landingWarn });

export interface OptNumbers {
  ok: boolean; apogee: number; maxVelocity: number; mass: number; margin: number; flutter: number | null; rail: number; descent: number | null; drift: number | null;
  /** From burnout to the top: the ejection delay that suits it. */
  coast: number;
  /** What keeps it from being acceptable, in words. */
  breaks: string[];
}

/** How much of the parts inside the body do not fit: they stick out of the part that holds them, or run into each other. m */
function crowding(r: Rocket, a: Analysis): number {
  let over = 0;
  const INSIDE = new Set(['motor', 'parachute', 'mass']);
  for (const p of r.stages.flatMap((s) => s.components)) {
    const box = a.layout[p.id];
    if (!box) continue;
    const spans = p.children.filter((c) => c.type !== 'strapon').map((c) => a.parts.find((q) => q.id === c.id)).filter((q) => !!q);
    for (const s of spans) over += Math.max(box.x - s.x, 0) + (s.type === 'motor' ? 0 : Math.max(s.x + s.length - box.x - box.length, 0));
    const inside = spans.filter((s) => INSIDE.has(s.type)).sort((x, y) => x.x - y.x);
    for (let i = 1; i < inside.length; i++) over += Math.max(inside[i - 1]!.x + inside[i - 1]!.length - inside[i]!.x, 0);
  }
  return over;
}

/** How dense the air is at the pad, kg/m³: a parachute lands faster in the warm or thin air of a forecast or a high launch site. */
const groundAir = (opt: FlightOptions): number => (opt.surface ? opt.surface.p0 / (287.053 * opt.surface.T0) : 1.225);

/** Fly one design and see how it does. `full` flies it to the ground, for the drift and the landing. */
export function measureDesign(r: Rocket, opt: FlightOptions, limits: OptLimits, full: boolean, fast = true, crowded = Infinity): { n: OptNumbers; penalty: number } {
  const a = analyze(r), f = simulateFlight(r, { ...opt, fast, apogeeOnly: !full, track: false });
  const fl = f.ok ? flutterCheck(r, f) : [], flutter = fl.length ? Math.min(...fl.map((x) => x.minMargin)) : null;
  const chute = kidsOf(r).find((c): c is Parachute => c.type === 'parachute' && c.shape !== 'streamer'), simple = r.stages.length === 1 && !kidsOf(r).some((c) => c.type === 'strapon');
  const burnt = motorMounts(r).reduce((s, m) => s + m.mount.propellantMass * Math.max(1, Math.round(m.mount.cluster ?? 1)), 0);
  const descent = full && f.ok ? f.descentSpeed : chute && simple ? descentRate(a.mass - burnt, chute.cd, chute.diameter) * Math.sqrt(1.225 / groundAir(opt)) : null;
  const breaks: string[] = [];
  let penalty = 0;
  const wants = (short: number, scale: number, words: string) => { if (short > 1e-6) { breaks.push(words); penalty += 1 + short / scale; } };
  if (!f.ok) { breaks.push(f.reason ?? 'It cannot fly.'); penalty += 20; }
  wants(limits.minMargin - a.margin, 1, `Stability is ${a.margin.toFixed(2)} calibers, under the ${limits.minMargin} you allow.`);
  wants(a.margin - limits.maxMargin, 1, `Stability is ${a.margin.toFixed(2)} calibers, over the ${limits.maxMargin} you allow.`);
  if (flutter !== null) wants(limits.minFlutter - flutter, 1, `The fins come within ${flutter.toFixed(1)}× of fluttering; you ask for ${limits.minFlutter}×.`);
  if (f.ok) wants(limits.minRail - f.railExitSpeed, 10, `It leaves the rail at ${f.railExitSpeed.toFixed(1)} m/s, under the ${limits.minRail} you allow.`);
  if (descent !== null && chute) wants(descent - limits.maxDescent, 5, `It comes down at ${descent.toFixed(1)} m/s, over the ${limits.maxDescent} you allow.`);
  if (Number.isFinite(crowded)) wants(crowding(r, a) - crowded, 0.02, 'The parts inside no longer fit.');
  return { n: { ok: f.ok, apogee: f.apogee, maxVelocity: f.maxVelocity, mass: a.mass, margin: a.margin, flutter, rail: f.railExitSpeed, descent, drift: full && f.ok ? f.drift : null, coast: f.ok ? Math.max(f.apogeeTime - f.burnout, 0) : 0, breaks }, penalty };
}

/** What the goal measures, smaller is better, as a share of where the design started. */
const costOf = (n: OptNumbers, goal: OptGoal, from: OptNumbers): number => {
  switch (goal.kind) {
    case 'height': return -n.apogee / Math.max(from.apogee, 1);
    case 'target': return Math.abs(n.apogee - goal.metres) / Math.max(goal.metres, 1);
    case 'speed': return -n.maxVelocity / Math.max(from.maxVelocity, 1);
    case 'light': return n.mass / Math.max(from.mass, 1e-6);
    case 'near': return (n.drift ?? 1e6) / Math.max(from.drift ?? 1, 1);
  }
};
/** The number the goal is about, for the chart. */
export const goalValue = (n: OptNumbers, goal: OptGoal): number => (goal.kind === 'speed' ? n.maxVelocity : goal.kind === 'light' ? n.mass : goal.kind === 'near' ? n.drift ?? 0 : n.apogee);

export interface DesignOptions {
  rocket: Rocket; vars: string[]; goal: OptGoal; limits: OptLimits; flight: FlightOptions;
  seed?: number; /** about how many flights to spend */ budget?: number;
  onProgress?: (p: { flights: number; budget: number; best: number; ok: boolean }) => void;
}
export interface DesignResult {
  rocket: Rocket; before: OptNumbers; after: OptNumbers;
  /** Every setting that was free, and where it went. */
  changes: Array<{ id: string; from: number; to: number }>;
  flights: number;
  /** The result is acceptable and does the goal better than the design did. */
  better: boolean;
}

export function optimizeDesign(o: DesignOptions): DesignResult {
  const all = optVars(o.rocket), vars = all.filter((v) => o.vars.includes(v.id)), n = vars.length, rng = makeRng(o.seed ?? 1), budget = o.budget ?? 900;
  // it searches a little inside the limits, so that rounding the sizes and flying with finer steps cannot push the result over one
  const L = o.limits, inner: OptLimits = { minMargin: L.minMargin + Math.min(0.03, Math.max(L.maxMargin - L.minMargin, 0) / 4), maxMargin: L.maxMargin - Math.min(0.03, Math.max(L.maxMargin - L.minMargin, 0) / 4), minFlutter: L.minFlutter + 0.03, minRail: L.minRail + 0.15, maxDescent: L.maxDescent - 0.1 };
  const full = o.goal.kind === 'near', crowded = crowding(o.rocket, analyze(o.rocket)) + 1e-6;
  const at = (v: OptVar, g: number) => { const x = v.min + (v.max - v.min) * Math.min(Math.max(g, 0), 1); return Math.min(Math.max(Math.round(x / v.step) * v.step, v.min), v.max); };
  const build = (g: number[]): Rocket => { const r = structuredClone(o.rocket); vars.forEach((v, i) => v.set(r, at(v, g[i]!))); return r; };
  const before = measureDesign(o.rocket, o.flight, o.limits, true, false, crowded);
  const from = measureDesign(o.rocket, o.flight, o.limits, full, true, crowded).n;
  let flights = 0;
  type Try = { g: number[]; cost: number; n: OptNumbers };
  const score = (g: number[]): Try => { flights++; const m = measureDesign(build(g), o.flight, inner, full, true, crowded); return { g, cost: m.penalty > 0 ? 100 + m.penalty : costOf(m.n, o.goal, from), n: m.n }; };
  const tell = (b: Try) => o.onProgress?.({ flights, budget, best: goalValue(b.n, o.goal), ok: b.cost < 100 });
  const start = vars.map((v) => (v.max > v.min ? Math.min(Math.max((v.get(o.rocket) - v.min) / (v.max - v.min), 0), 1) : 0));

  let best = score(start);
  tell(best);
  if (n > 0) {
    // the whole range: a crowd of designs that learn from each other
    const NP = Math.min(Math.max(5 * n, 16), 36), pop: Try[] = [best];
    while (pop.length < NP) { // half of them near the design, half anywhere
      const near = pop.length % 2 === 0;
      pop.push(score(start.map((g) => (near ? Math.min(Math.max(g + (rng.next() - 0.5) * 0.3, 0), 1) : rng.next()))));
      if (pop[pop.length - 1]!.cost < best.cost) best = pop[pop.length - 1]!;
    }
    tell(best);
    while (flights + NP < budget * 0.8) {
      for (let i = 0; i < NP; i++) {
        const other = () => pop[Math.floor(rng.next() * NP)]!.g, a = other(), b = other(), me = pop[i]!, keep = Math.floor(rng.next() * n), F = 0.45 + rng.next() * 0.35;
        const g = me.g.map((x, j) => {
          if (j !== keep && rng.next() > 0.85) return x;
          const t = x + F * (best.g[j]! - x) + F * (a[j]! - b[j]!);
          return t < 0 ? x * rng.next() : t > 1 ? x + (1 - x) * rng.next() : t;
        });
        const t = score(g);
        if (t.cost <= me.cost) { pop[i] = t; if (t.cost < best.cost) best = t; }
      }
      tell(best);
      const worst = Math.max(...pop.map((p) => p.cost));
      if (worst < 100 && worst - best.cost < 2e-4) break; // they all agree
    }
    // the exact top: one setting at a time, in ever smaller steps
    let reach = 0.06;
    while (reach > 0.002 && flights < budget) {
      let moved = false;
      for (let i = 0; i < n && flights < budget; i++) for (const s of [1, -1]) {
        const v = vars[i]!, g = [...best.g], jump = v.options ? 1 / Math.max(v.max, 1) : Math.max(reach, v.step / Math.max(v.max - v.min, 1e-9));
        g[i] = Math.min(Math.max(g[i]! + s * jump, 0), 1);
        if (at(v, g[i]!) === at(v, best.g[i]!)) continue;
        const t = score(g);
        if (t.cost < best.cost - 1e-7) { best = t; moved = true; break; }
      }
      tell(best);
      if (!moved) reach /= 2.5;
    }
  }
  // the final figures come from the accurate simulation, flown to the ground, of the rounded sizes a person would make
  const rocket = build(best.g), end = measureDesign(rocket, o.flight, o.limits, true, false, crowded);
  const gain = costOf(before.n, o.goal, before.n) - costOf(end.n, o.goal, before.n);
  return {
    rocket, before: before.n, after: end.n, flights,
    changes: vars.map((v, i) => ({ id: v.id, from: v.get(o.rocket), to: v.get(rocket), i })).filter((c) => Math.abs(c.from - c.to) > vars[c.i]!.step * 0.4).map(({ i: _i, ...c }) => c),
    better: end.penalty === 0 && (before.penalty > 0 || gain > 5e-4),
  };
}
