import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { analyze } from '../src/engine/analysis';
import { DEFAULT_FLIGHT, simulateFlight } from '../src/engine/flight';
import { EARTH_PLANET } from '../src/engine/planet';
import { STARTERS, buildStarter } from '../src/engine/starters';
import { ENABLE_NASA_EVENT, EVENT_PREF_KEY, eventOverride, eventPref, nasaEventEnabled, setEventPref } from '../src/config/events';
import { costOf, impulseClass, isPayload } from '../src/events/nasa-space-apps/cost';
import { missionReadyDesign, setPayload } from '../src/events/nasa-space-apps/designs';
import { MISSIONS, PLANETS } from '../src/events/nasa-space-apps/missions';
import { evaluate, rankFor, SCORE_MAX } from '../src/events/nasa-space-apps/scoring';

const fly = (r: ReturnType<typeof buildStarter>, planet?: (typeof PLANETS)[keyof typeof PLANETS]) =>
  simulateFlight(r, { ...DEFAULT_FLIGHT, railLength: 1.5, windSpeed: 0, ...(planet ? { planet } : {}) });
const sport = () => buildStarter(STARTERS[3]!);

describe('NASA event: switching it on and off', () => {
  it('reads the flag and the address override', () => {
    expect(eventOverride('?event=off')).toBe('off');
    expect(eventOverride('?event=nasa')).toBe('nasa');
    expect(eventOverride('', '#/editor?event=off')).toBe('off');
    expect(eventOverride('?x=1')).toBeNull();
    expect(nasaEventEnabled('?event=off', '')).toBe(false);
    expect(nasaEventEnabled('?event=nasa', '')).toBe(true);
  });
  it('is off by default, and Settings can turn it on (the address still wins)', () => {
    const mem = new Map<string, string>();
    (globalThis as any).localStorage = { getItem: (k: string) => mem.get(k) ?? null, setItem: (k: string, v: string) => void mem.set(k, v), removeItem: (k: string) => void mem.delete(k) };
    try {
      expect(ENABLE_NASA_EVENT).toBe(false);
      expect(eventPref()).toBeNull();
      expect(nasaEventEnabled('', '')).toBe(false);
      setEventPref(true);
      expect(mem.has(EVENT_PREF_KEY)).toBe(true);
      expect(nasaEventEnabled('', '')).toBe(true);
      expect(nasaEventEnabled('?event=off', '')).toBe(false);
      setEventPref(false);
      expect(nasaEventEnabled('', '')).toBe(false);
      expect(nasaEventEnabled('?event=nasa', '')).toBe(true);
    } finally { delete (globalThis as any).localStorage; }
  });
  it('is not mentioned anywhere in the engine, the parts library or the stores', () => {
    for (const dir of ['src/engine', 'src/data', 'src/store']) {
      for (const f of readdirSync(dir, { recursive: true, withFileTypes: false }) as string[]) {
        if (!/\.(ts|tsx)$/.test(f)) continue;
        // (drag.ts cites NASA technical reports, which is not the event)
        const text = readFileSync(join(dir, f), 'utf-8').toLowerCase();
        for (const word of ['space apps', 'nasa-space-apps', 'config/events', 'enable_nasa', 'usenasa', 'mission mode']) expect(text, `${dir}/${f}: ${word}`).not.toContain(word);
      }
    }
  });
});

describe('NASA event: planets in the flight simulator', () => {
  it('flies exactly as before when no planet is given', () => {
    const r = sport();
    expect(fly(r).apogee).toBe(simulateFlight(r, { ...DEFAULT_FLIGHT, railLength: 1.5, windSpeed: 0 }).apogee);
  });
  it('Earth constants land close to the standard atmosphere', () => {
    const r = sport();
    const a = fly(r).apogee, b = fly(r, { ...EARTH_PLANET, id: 'earth', blurb: '' }).apogee;
    expect(Math.abs(a - b) / a).toBeLessThan(0.04);
  });
  it('goes higher on Mars than on Earth, and higher on the Moon than on Mars', () => {
    const r = sport();
    const earth = fly(r).apogee, mars = fly(r, PLANETS.mars).apogee, moon = fly(r, PLANETS.moon).apogee;
    expect(mars).toBeGreaterThan(earth * 1.5);
    expect(moon).toBeGreaterThan(mars);
  });
  it('the Moon is a vacuum: the parachute does nothing and the rocket arrives fast', () => {
    const r = sport();
    const moon = fly(r, PLANETS.moon), earth = fly(r);
    expect(moon.ok).toBe(true);
    expect(moon.landingSpeed).toBeGreaterThan(earth.landingSpeed * 5);
    // with no air, the climb after burnout is simple ballistics: v^2 / 2g above the burnout point
    expect(moon.apogee).toBeGreaterThan(moon.maxVelocity ** 2 / (2 * 1.62) * 0.9);
  });
  it('a parachute barely slows a rocket in the thin air of Mars', () => {
    const r = sport();
    const mars = fly(r, PLANETS.mars), earth = fly(r);
    expect(mars.landingSpeed).toBeGreaterThan(earth.landingSpeed * 2);
    expect(Number.isFinite(mars.landingSpeed)).toBe(true);
  });
});

describe('NASA event: cost and payload', () => {
  it('prices motors by impulse class', () => {
    expect(impulseClass(150).cls).toBe('G');
    expect(impulseClass(300).cls).toBe('H');
    expect(impulseClass(700).cls).toBe('J');
  });
  it('counts only labelled payload as payload, and prices it per gram', () => {
    const r = sport();
    const before = costOf(r);
    expect(before.payloadG).toBe(0);
    expect(setPayload(r, 200)).toBe(true);
    const after = costOf(r);
    expect(after.payloadG).toBeCloseTo(200, 6);
    expect(after.total - before.total).toBeGreaterThan(95); // 200 g at 50 cents a gram, plus a little for the nose weight that moved
    setPayload(r, 350); // setting it again changes the same object
    expect(costOf(r).payloadG).toBeCloseTo(350, 6);
    expect(isPayload({ name: 'Nose weight' })).toBe(false);
    expect(isPayload({ name: 'Camera', kind: 'Scientific payload' })).toBe(true);
  });
});

describe('NASA event: scoring', () => {
  const m1 = MISSIONS[0]!;
  const good = { margin: 2, costUsd: 200, payloadG: 150, flight: { ok: true, apogee: 1500, landingSpeed: 6, descentSpeed: 6, deployed: true } };
  it('passes every requirement and stays within 1000 points', () => {
    const ev = evaluate(m1, good);
    expect(ev.success).toBe(true);
    expect(ev.score).toBeLessThanOrEqual(1000);
    expect(ev.score).toBeGreaterThan(900 - 1);
    expect(ev.checks.map((c) => c.id)).toEqual(['apogee', 'payload', 'budget', 'stability', 'landing']);
    expect(SCORE_MAX.apogee + SCORE_MAX.payload + SCORE_MAX.budget + SCORE_MAX.stability + SCORE_MAX.landing + SCORE_MAX.bonus).toBe(1000);
  });
  it('fails each requirement on its own', () => {
    expect(evaluate(m1, { ...good, flight: { ...good.flight, apogee: 900 } }).checks[0]!.pass).toBe(false);
    expect(evaluate(m1, { ...good, payloadG: 100 }).checks[1]!.pass).toBe(false);
    expect(evaluate(m1, { ...good, costUsd: 400 }).checks[2]!.pass).toBe(false);
    expect(evaluate(m1, { ...good, margin: 1.2 }).checks[3]!.pass).toBe(false);
    expect(evaluate(m1, { ...good, flight: { ...good.flight, landingSpeed: 25 } }).checks[4]!.pass).toBe(false);
    const bad = evaluate(m1, { ...good, costUsd: 400 });
    expect(bad.success).toBe(false);
    expect(bad.score).toBeLessThan(evaluate(m1, good).score);
  });
  it('does not judge the landing of the ballistic Moon mission, and knows nothing before a flight', () => {
    const moon = MISSIONS[3]!;
    const ev = evaluate(moon, { margin: 1.4, costUsd: 1200, payloadG: 2000, flight: { ok: true, apogee: 11000, landingSpeed: 190, descentSpeed: 190, deployed: false } });
    expect(ev.checks[4]!.pass).toBe(true);
    const none = evaluate(m1, { ...good, flight: null });
    expect(none.known).toBe(false);
    expect(none.score).toBe(0);
    expect(none.checks[0]!.pass).toBeNull();
  });
  it('ranks by score', () => {
    expect(rankFor(950, true)).toBe('Flight Director');
    expect(rankFor(820, true)).toBe('Senior Flight Engineer');
    expect(rankFor(700, false)).toBe('Flight Engineer');
    expect(rankFor(100, false)).toBe('Launch Pad Trainee');
  });
});

describe('NASA event: every mission can be won', () => {
  for (const m of MISSIONS) {
    it(`Mission ${m.id}: ${m.short}`, () => {
      const r = missionReadyDesign(m)!;
      expect(r).toBeTruthy();
      const planet = m.planet === 'earth' ? undefined : PLANETS[m.planet];
      const f = fly(r, planet);
      const cost = costOf(r);
      const ev = evaluate(m, { margin: analyze(r).margin, costUsd: cost.total, payloadG: cost.payloadG, flight: f });
      expect(f.ok).toBe(true);
      expect(ev.checks.filter((c) => c.pass !== true).map((c) => `${c.label}: ${c.have}`)).toEqual([]);
      expect(ev.success).toBe(true);
    });
  }
});

describe('NASA event: tutorial and hints', () => {
  it('every tutorial step that points at something points at something the screens actually have', () => {
    // read from the source: the tutorial pulls in browser-only stores, which do not load under the test runner
    const src = readFileSync('src/events/nasa-space-apps/tutorial.ts', 'utf-8');
    const screens = ['Panel.tsx', 'EventBadge.tsx'].map((f) => readFileSync(join('src/events/nasa-space-apps', f), 'utf-8')).join('\n')
      + readFileSync('src/App.tsx', 'utf-8') + readFileSync('src/ui/ComponentTree.tsx', 'utf-8');
    expect((src.match(/^\s+id: '/gm) ?? []).length).toBeGreaterThanOrEqual(8);
    const targets = [...src.matchAll(/target: '([^']+)'/g)].map((m) => m[1]!);
    expect(targets.length).toBeGreaterThanOrEqual(6);
    for (const t of targets) {
      const m = t.match(/^\[data-(nasa|tour)="([^"]+)"\]$/) ?? t.match(/^\.(nasa-[a-z]+)$/);
      expect(m, t).toBeTruthy();
      const needle = m!.length === 3 ? `data-${m![1]}="${m![2]}"` : m![1]!;
      expect(screens, t).toContain(needle);
    }
  });
  it('a failing requirement says how to fix it, and a passing one says nothing', () => {
    const m1 = MISSIONS[0]!;
    const ev = evaluate(m1, { margin: 1.0, costUsd: 900, payloadG: 20, flight: { ok: true, apogee: 500, landingSpeed: 30, descentSpeed: 30, deployed: true } });
    for (const c of ev.checks) { expect(c.pass).toBe(false); expect(c.fix!.length).toBeGreaterThan(20); }
    const good = evaluate(m1, { margin: 2, costUsd: 200, payloadG: 150, flight: { ok: true, apogee: 1500, landingSpeed: 6, descentSpeed: 6, deployed: true } });
    for (const c of good.checks) expect(c.fix).toBeUndefined();
  });
});
