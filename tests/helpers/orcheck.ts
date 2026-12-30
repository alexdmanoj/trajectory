import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { analyze } from '../../src/engine/analysis';
import { DEFAULT_FLIGHT, simulateFlight, type FlightOptions } from '../../src/engine/flight';
import { exportOrk } from '../../src/engine/io/orkExport';
import { motorMounts, type Rocket } from '../../src/engine/model';
import { getMotor, type Motor } from '../../src/engine/motors';
import type { SimResult } from '../../src/engine/sim';
import type { WindLevel } from '../../src/engine/windprofile';
import orMotors from '../../src/data/orMotors.json';

/**
 * Round trip with OpenRocket itself: write a design as an .ork with Trajectory's exporter, let OpenRocket 24.12 load it and fly it, and
 * compare what OpenRocket reports with what Trajectory gets for the same design. Needs (all optional; tests skip without them):
 *   OPENROCKET_JAR      OpenRocket-24.12.jar
 *   OPENROCKET_JAVA     a Java 17+ executable
 *   OPENROCKET_MOTORDB  motordb.jsonl made by scripts/openrocket/MotorDb.java (to give Trajectory the thrust curve OpenRocket uses)
 */
export const JAR = process.env.OPENROCKET_JAR ?? '';
export const JAVA = process.env.OPENROCKET_JAVA ?? '';
export const MOTORDB = process.env.OPENROCKET_MOTORDB ?? '';
export const haveOpenRocket = !!JAR && !!JAVA && !!MOTORDB && existsSync(JAR) && existsSync(JAVA) && existsSync(MOTORDB);

export interface Conditions { railLength: number; windSpeed: number; launchAngle: number; launchDirection?: number }
export interface OrResult {
  file: string; error?: string; apogee: number; tApogee: number; vmax: number; rodVelocity: number; flight: number; ground: number;
  mass0: number; cg0: number; cp0: number; stability0: number; refLength: number; tBurnout: number;
  /** Distance downwind at the top of the flight and where it lands (m; negative is upwind). */
  xApogee: number; yApogee: number; xLanding: number; yLanding: number;
}

let curves: Map<string, { t: number[]; f: number[]; launchMass: number; burnoutMass: number }> | null = null;
/** OpenRocket's own thrust curve for a motor, by the digest the exporter wrote. */
export function orCurve(digest: string): { t: number[]; f: number[]; launchMass: number; burnoutMass: number } | undefined {
  if (!curves) {
    curves = new Map();
    for (const line of readFileSync(MOTORDB, 'utf8').split('\n')) {
      if (!line.trim()) continue;
      const m = JSON.parse(line) as { digest: string; t: number[]; f: number[]; launchMass: number; burnoutMass: number };
      curves.set(m.digest, { t: m.t, f: m.f, launchMass: m.launchMass, burnoutMass: m.burnoutMass });
    }
  }
  return curves.get(digest);
}

/** Write the designs as .ork files, run OpenRocket on all of them in one go, and return what it reports for each (by index). */
export function runOpenRocket(designs: Array<{ rocket: Rocket; cond: Conditions }>): OrResult[] { return runProgram<OrResult>('Harness.java', designs); }

/** How OpenRocket says a rocket spins on the way up, sampled about every 0.05 s. */
export interface RollResult { file: string; error?: string; apogee: number; xApogee: number; yApogee: number; t: number[]; v: number[]; mach: number[]; roll: number[]; axial: number[]; pitchInertia: number[] }
export const runOpenRocketRoll = (designs: Array<{ rocket: Rocket; cond: Conditions }>): RollResult[] => runProgram<RollResult>('RollRun.java', designs);

/** Where OpenRocket says a rocket goes in a wind that changes with height, m east and north of the pad. */
export interface LevelResult { file: string; error?: string; apogee: number; eastTop: number; northTop: number; eastLanding: number; northLanding: number }
export const runOpenRocketLevels = (designs: Array<{ rocket: Rocket; cond: Conditions; levels: WindLevel[] }>): LevelResult[] =>
  runProgram<LevelResult>('LevelRun.java', designs, (i) => [designs[i]!.levels.map((l) => `${l.z},${l.speed},${(l.toDeg + 180) % 360}`).join(';')]);

/** What OpenRocket makes of files in any format it reads. The files are given by name and content. */
export interface LoadResult { file: string; error?: string; length: number; /** without motors */ mass: number; cg: number; cp: number; stages: number; parts: Array<{ kind: string; name: string; mass: number; x: number }>; warnings: string }
export function loadInOpenRocket(files: Array<{ name: string; data: string | Uint8Array }>): LoadResult[] {
  const dir = mkdtempSync(join(tmpdir(), 'orload-')), paths = files.map((x) => { const q = join(dir, x.name); writeFileSync(q, x.data); return q; });
  const out = execFileSync(JAVA, ['-Djava.awt.headless=true', '-cp', JAR, resolve(__dirname, '..', '..', 'scripts', 'openrocket', 'LoadCheck.java'), ...paths], { encoding: 'utf8', maxBuffer: 1 << 28, timeout: 300000 });
  const got = out.split('\n').filter((l) => l.startsWith('{')).map((l) => JSON.parse(l.replace(/:(NaN|-?Infinity)/g, ':null')) as LoadResult);
  return files.map((x) => got.find((q) => q.file === x.name) ?? ({ file: x.name, error: 'no result' } as LoadResult));
}

function runProgram<T extends { file: string; error?: string }>(program: string, designs: Array<{ rocket: Rocket; cond: Conditions }>, extra: (i: number) => string[] = () => []): T[] {
  const dir = mkdtempSync(join(tmpdir(), 'orcheck-'));
  const files = designs.map((d, i) => {
    const f = join(dir, `design-${String(i).padStart(4, '0')}.ork`);
    writeFileSync(f, exportOrk(d.rocket, { railLength: d.cond.railLength, windSpeed: d.cond.windSpeed, launchAngle: d.cond.launchAngle, launchDirection: d.cond.launchDirection }));
    return f;
  });
  const harness = resolve(__dirname, '..', '..', 'scripts', 'openrocket', program);
  const out = execFileSync(JAVA, ['-Djava.awt.headless=true', '-cp', JAR, harness, ...files.flatMap((f, i) => [f, ...extra(i)])], { encoding: 'utf8', maxBuffer: 1 << 28, timeout: 900000 });
  const byFile = new Map<string, T>();
  for (const line of out.split('\n')) {
    if (!line.startsWith('{')) continue;
    const r = JSON.parse(line.replace(/:(NaN|-?Infinity)/g, ':null')) as T; // OpenRocket prints NaN for a flight it aborted
    if (!byFile.has(r.file) || r.error === undefined) byFile.set(r.file, r);
  }
  return files.map((f) => byFile.get(f.split(/[\\/]/).pop()!) ?? ({ file: f, error: 'no result' } as T));
}

const toMotor = (m: Motor, digest: string): Motor | undefined => {
  const c = orCurve(digest);
  return c ? { ...m, curve: c.t.map((t, i) => [t, c.f[i]!] as [number, number]), totG: c.launchMass * 1000, propG: (c.launchMass - c.burnoutMass) * 1000 } : undefined;
};

/** Run Trajectory on the design with the same conditions, and with the thrust curve OpenRocket uses for each motor. */
export function runTrajectory(rocket: Rocket, cond: Conditions, extra: Partial<FlightOptions> = {}): { flight: SimResult; mass: number; cg: number; cp: number; margin: number; refDiameter: number } {
  // give each motor the thrust curve and masses OpenRocket has for it, so any difference left comes from the rocket and not the motor data
  const saved: Array<{ m: Motor; curve: Array<[number, number]>; totG: number; propG: number; mount: ReturnType<typeof motorMounts>[number]['mount']; loaded: number; prop: number }> = [];
  for (const { mount } of motorMounts(rocket)) {
    const m = mount.motorId ? getMotor(mount.motorId) : undefined;
    const known = m ? (orMotors as unknown as Record<string, [string, string, number]>)[m.id] : undefined;
    if (!m || !known || saved.some((q) => q.m === m)) continue;
    const c = toMotor(m, known[1]);
    if (!c) continue;
    saved.push({ m, curve: m.curve, totG: m.totG, propG: m.propG, mount, loaded: mount.loadedMass, prop: mount.propellantMass });
    m.curve = c.curve; m.totG = c.totG; m.propG = c.propG;
  }
  // the mounts that use those motors
  const swapped = motorMounts(rocket).filter((x) => x.mount.motorId && saved.some((q) => q.m.id === x.mount.motorId)).map((x) => ({ mount: x.mount, loaded: x.mount.loadedMass, prop: x.mount.propellantMass }));
  for (const w of swapped) { const q = saved.find((z) => z.m.id === w.mount.motorId)!; w.mount.loadedMass = q.m.totG / 1000; w.mount.propellantMass = q.m.propG / 1000; }
  const a = analyze(rocket);
  try {
    const flight = simulateFlight(rocket, { ...DEFAULT_FLIGHT, railLength: cond.railLength, windSpeed: cond.windSpeed, windExponent: 0, launchAngle: cond.launchAngle, launchDirection: cond.launchDirection, idealStability: true, ...(process.env.OPENROCKET_DAMPING ? { dampingFactor: Number(process.env.OPENROCKET_DAMPING) } : {}), ...extra });
    return { flight, mass: a.mass, cg: a.cg, cp: a.cp, margin: a.margin, refDiameter: a.refDiameter };
  } finally {
    for (const q of saved) { q.m.curve = q.curve; q.m.totG = q.totG; q.m.propG = q.propG; }
    for (const w of swapped) { w.mount.loadedMass = w.loaded; w.mount.propellantMass = w.prop; }
  }
}

export const pct = (got: number, want: number): number => ((got - want) / want) * 100;
export const scratchDir = (name: string): string => { const d = join(tmpdir(), name); mkdirSync(d, { recursive: true }); return d; };
