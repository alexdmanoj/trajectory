import { describe, expect, it } from 'vitest';
import { DEFAULT_FLIGHT, simulateFlight } from '../src/engine/flight';
import { buildFlightLog, compareWithSim, detectColumns, downsampleLog, parseCsv } from '../src/engine/io/altimeter';
import { defaultRocket } from '../src/engine/model';

/**
 * These tests use synthetic logs built from a simulated flight (with pad time, an altitude offset and noise)
 * laid out in the column styles of common altimeters. They check the parsing logic, NOT any real device's
 * file: real exports should be tried and reported (see docs/VALIDATION.md).
 */
const sim = simulateFlight(defaultRocket(), DEFAULT_FLIGHT);
let seed = 7;
const noise = (amp: number) => { seed = (seed * 1664525 + 1013904223) % 4294967296; return ((seed / 4294967296) - 0.5) * 2 * amp; };

/** altitude (m AGL) at time t since liftoff, from the simulation (linear interpolation) */
function altAt(t: number): number {
  if (t <= 0) return 0;
  const i = sim.t.findIndex((x) => x >= t);
  if (i < 0) return 0;
  if (i === 0) return sim.alt[0]!;
  const f = (t - sim.t[i - 1]!) / (sim.t[i]! - sim.t[i - 1]!);
  return sim.alt[i - 1]! + f * (sim.alt[i]! - sim.alt[i - 1]!);
}
const FT = 0.3048;
const padSeconds = 3, rate = 20, tail = 4;
const times = Array.from({ length: Math.floor((padSeconds + sim.flightTime + tail) * rate) }, (_, i) => i / rate);

describe('altimeter CSV import', () => {
  it('Featherweight-style: feet AGL, flight time column, extra channels', () => {
    seed = 1;
    const csv = ['Flight_Time_(s),Baro_Altitude_AGL_(feet),Accel_Z_(g)', ...times.map((t) => `${t.toFixed(3)},${((altAt(t - padSeconds) + noise(0.4)) / FT).toFixed(1)},${(1 + noise(0.05)).toFixed(2)}`)].join('\n');
    const p = parseCsv(csv);
    const d = detectColumns(p);
    expect(d.format).toBe('Featherweight-style');
    expect(d.mapping).toMatchObject({ timeCol: 0, altCol: 1, altUnit: 'ft', timeUnit: 's' });
    expect(d.unitsGuessed).toBe(false);
    const log = buildFlightLog(p, d.mapping);
    expect(Math.abs(log.apogee - sim.apogee) / sim.apogee).toBeLessThan(0.015);
    expect(Math.abs(log.apogeeTime - sim.apogeeTime)).toBeLessThan(0.3);
    expect(Math.abs(log.flightTime - sim.flightTime)).toBeLessThan(1.5);
    expect(log.t[0]).toBeCloseTo(0, 0);
    expect(log.descentRate).not.toBeNull();
    expect(Math.abs(log.descentRate! - sim.landingSpeed)).toBeLessThan(1);
  });

  it('Altus Metrum-style: metres, ASL-looking offset, state column, header with no units', () => {
    seed = 2;
    const rows = times.map((t) => `${t.toFixed(3)},${(altAt(t - padSeconds) + noise(0.3)).toFixed(2)},${(noise(0.2)).toFixed(2)},${noise(0.5).toFixed(2)},${t < padSeconds ? 3 : 5}`);
    const p = parseCsv(['time,height,speed,accel,state', ...rows].join('\n'));
    const d = detectColumns(p);
    expect(d.format).toBe('Altus Metrum-style');
    expect(d.mapping.altCol).toBe(1);
    expect(d.unitsGuessed).toBe(true); // units are not in the header: the user is asked
    const log = buildFlightLog(p, d.mapping);
    expect(Math.abs(log.apogee - sim.apogee) / sim.apogee).toBeLessThan(0.015);
  });

  it('semicolons, millisecond time and a 1500 m launch-site altitude', () => {
    seed = 3;
    const rows = times.map((t) => `${Math.round(t * 1000)};${(1500 + altAt(t - padSeconds) + noise(0.3)).toFixed(1)}`);
    const p = parseCsv(['Time (ms);Altitude (m)', ...rows].join('\n'));
    expect(p.delimiter).toBe(';');
    const d = detectColumns(p);
    expect(d.mapping).toMatchObject({ timeUnit: 'ms', altUnit: 'm' });
    const log = buildFlightLog(p, d.mapping);
    expect(log.baseline).toBeGreaterThan(1495);
    expect(Math.abs(log.apogee - sim.apogee) / sim.apogee).toBeLessThan(0.015);
  });

  it('a single altitude column (feet, no time) uses the sample rate', () => {
    seed = 4;
    const p = parseCsv(times.map((t) => ((altAt(t - padSeconds) + noise(0.4)) / FT).toFixed(1)).join('\n'));
    expect(p.hasHeader).toBe(false);
    const d = detectColumns(p);
    expect(d.mapping.timeCol).toBe(-1);
    const log = buildFlightLog(p, { ...d.mapping, altUnit: 'ft', sampleRate: rate });
    expect(Math.abs(log.apogee - sim.apogee) / sim.apogee).toBeLessThan(0.015);
    expect(Math.abs(log.apogeeTime - sim.apogeeTime)).toBeLessThan(0.3);
  });

  it('skips preamble lines before the data', () => {
    seed = 5;
    const text = ['StratoLogger CF dump', 'Serial 1234', '', 'Time (s),Altitude (ft)', ...times.map((t) => `${t.toFixed(2)},${(altAt(t - padSeconds) / FT).toFixed(1)}`)].join('\n');
    const p = parseCsv(text);
    expect(p.hasHeader).toBe(true);
    expect(p.skipped).toBeGreaterThanOrEqual(2);
    expect(buildFlightLog(p, detectColumns(p).mapping).apogee).toBeGreaterThan(sim.apogee * 0.98);
  });

  it('gives clear errors for files that are not flights', () => {
    expect(() => parseCsv('')).toThrow(/empty/);
    expect(() => parseCsv('a,b\nx,y\nz,w')).toThrow(/numbers/);
    const flat = parseCsv(['t,alt', ...Array.from({ length: 100 }, (_, i) => `${i / 10},${(noise(0.2)).toFixed(2)}`)].join('\n'));
    expect(() => buildFlightLog(flat, detectColumns(flat).mapping)).toThrow(/never rises/);
    const backwards = parseCsv(['t,alt', ...Array.from({ length: 100 }, () => `1,${(10 + noise(8)).toFixed(1)}`)].join('\n'));
    expect(() => buildFlightLog(backwards, detectColumns(backwards).mapping)).toThrow();
  });

  it('compares a log with the simulation and gives a correction factor', () => {
    seed = 6;
    const p = parseCsv(['Time (s),Altitude (m)', ...times.map((t) => `${t.toFixed(3)},${(0.9 * altAt(t - padSeconds)).toFixed(2)}`)].join('\n'));
    const log = buildFlightLog(p, detectColumns(p).mapping);
    const c = compareWithSim(log, sim)!;
    expect(c.apogee.pct).toBeGreaterThan(9); // simulation is about 11% above a flight that reached 90%
    expect(c.apogee.pct).toBeLessThan(13);
    expect(c.correction).toBeCloseTo(0.9, 1);
    expect(compareWithSim(log, { ...sim, ok: false })).toBeNull();
  });

  it('downsamples long logs for storage', () => {
    const p = parseCsv(['t,alt', ...times.map((t) => `${t.toFixed(3)},${altAt(t - padSeconds).toFixed(2)}`)].join('\n'));
    const log = buildFlightLog(p, detectColumns(p).mapping);
    const small = downsampleLog(log, 100);
    expect(small.t.length).toBe(100);
    expect(small.apogee).toBe(log.apogee);
  });
});
