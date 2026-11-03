import { describe, expect, it } from 'vitest';
import { analyze } from '../src/engine/analysis';
import { suppliesFor, partsList } from '../src/engine/buildsheet';
import { certificationFor, finStrengthCheck, flutterCheck, shockLoad } from '../src/engine/checks';
import { componentAnalysis, dragCurve } from '../src/engine/componentAnalysis';
import { encodeShare, decodeShare, parseDesign, serializeDesign, validateRocket } from '../src/engine/designfile';
import { diagnose } from '../src/engine/doctor';
import { boostersExample, twoStageExample } from '../src/engine/examples';
import { DEFAULT_FLIGHT, simulateFlight } from '../src/engine/flight';
import { parseOrk } from '../src/engine/io/ork';
import { exportOrk } from '../src/engine/io/orkExport';
import { rangeFor } from '../src/engine/limits';
import { DEFAULT_MC, makeRng, oneRun } from '../src/engine/montecarlo';
import { walk, type Rocket } from '../src/engine/model';
import { scaleRocket } from '../src/engine/scale';
import { DEFAULT_THRESHOLDS } from '../src/engine/thresholds';
import { buildStarter, STARTERS } from '../src/engine/starters';
import { randomDesign, rng } from './helpers/designs';

/**
 * Robustness: many designs, some pushed to the edges of what the editor allows, run through every part of the engine that a screen
 * can call. Nothing may throw, and nothing that is reported as a number may be NaN or infinite.
 */
const finiteAll = (o: unknown, path = ''): string[] => {
  const bad: string[] = [];
  if (typeof o === 'number') { if (!Number.isFinite(o)) bad.push(path); }
  else if (Array.isArray(o)) o.forEach((v, i) => { if (typeof v === 'number' ? !Number.isFinite(v) : v && typeof v === 'object') bad.push(...finiteAll(v, `${path}[${i}]`)); });
  else if (o && typeof o === 'object') for (const [k, v] of Object.entries(o)) if (typeof v !== 'function') bad.push(...finiteAll(v, `${path}.${k}`));
  return bad;
};

/** Move random number fields of random parts to the smallest or largest value the editor accepts. */
function abuse(r: Rocket, seed: number): void {
  const g = rng(seed);
  for (const e of walk(r)) {
    const c = e.c as unknown as Record<string, unknown>;
    for (const [k, v] of Object.entries(c)) {
      if (typeof v !== 'number' || g() > Number(process.env.FUZZ_P ?? 0.25)) continue;
      const rg = rangeFor((e.c as { type: string }).type as never, k);
      if (!rg) continue;
      c[k] = g() < 0.5 ? rg.min : rg.max;
    }
  }
}

function pipeline(r: Rocket, label: string): void {
  const a = analyze(r);
  expect(finiteAll({ m: a.mass, cg: a.cg, cp: a.cp, margin: a.margin }), `${label} analysis`).toEqual([]);
  const f = simulateFlight(r, { ...DEFAULT_FLIGHT, windSpeed: 3, track: true });
  if (f.ok) expect(finiteAll({ a: f.apogee, v: f.maxVelocity, t: f.flightTime, l: f.landingSpeed, d: f.drift, r: f.railExitSpeed }), `${label} flight`).toEqual([]);
  simulateFlight(r, { ...DEFAULT_FLIGHT, fast: true, apogeeOnly: true });
  const issues = diagnose(r, f, DEFAULT_THRESHOLDS, 'metric');
  expect(Array.isArray(issues)).toBe(true);
  flutterCheck(r, f); finStrengthCheck(r, f); shockLoad(r, f); certificationFor(r);
  partsList(r, 'metric'); suppliesFor(r, 'imperial');
  componentAnalysis(r); dragCurve(r);
  oneRun(r, DEFAULT_FLIGHT, DEFAULT_MC, makeRng(3));
  // saving, sharing, exporting and opening again
  const saved = parseDesign(serializeDesign(r)); expect(saved.ok, `${label} save`).toBe(true);
  expect(decodeShare(encodeShare(r)).ok, `${label} share`).toBe(true);
  expect(validateRocket(JSON.parse(JSON.stringify(r))).ok, `${label} validate`).toBe(true);
  const back = parseOrk(exportOrk(r));
  expect(back.rocket.stages.length, `${label} export`).toBe(r.stages.length);
  const b = scaleRocket; const copy = structuredClone(r); b(copy, 1.5); analyze(copy); simulateFlight(copy, { ...DEFAULT_FLIGHT, apogeeOnly: true });
}

describe('robustness', () => {
  it('starters, examples and 60 random designs go through every part of the engine', () => {
    for (const s of STARTERS) pipeline(buildStarter(s), s.id);
    pipeline(twoStageExample(), 'two-stage');
    pipeline(boostersExample(), 'boosters');
    for (let i = 0; i < 60; i++) pipeline(randomDesign(5000 + i, { extras: i % 2 === 0, advanced: i % 3 !== 0, windy: i % 4 === 0 }).rocket, `random ${i}`);
  }, 300000);

  it('designs pushed to the edges of the allowed ranges do not break anything', () => {
    for (let i = 0; i < Number(process.env.FUZZ_N ?? 80); i++) {
      const base = i % 5 === 0 ? twoStageExample() : i % 5 === 1 ? boostersExample() : randomDesign(8000 + i, { extras: true, advanced: true }).rocket;
      abuse(base, 100 + i);
      pipeline(base, `abused ${i}`);
    }
  }, 600000);
});
