import { describe, expect, it } from 'vitest';
import { FLIGHT_VARS, flightCsv, tabulate } from '../src/engine/flightData';
import { DEFAULT_FLIGHT, simulateFlight } from '../src/engine/flight';
import { buildStarter, STARTERS } from '../src/engine/starters';

describe('flight data', () => {
  const result = () => simulateFlight(buildStarter(STARTERS[1]!), { ...DEFAULT_FLIGHT, windSpeed: 3, track: true });
  it('samples every variable at even times, ending at the landing', () => {
    const res = result(); const rows = tabulate(res, 0.25);
    expect(rows.length).toBeGreaterThan(50);
    expect(rows[0]!.t).toBe(0);
    for (let i = 1; i < rows.length; i++) expect(rows[i]!.t).toBeGreaterThan(rows[i - 1]!.t);
    for (const r of rows) { expect(r.values.length).toBe(FLIGHT_VARS.length); expect(r.values.every(Number.isFinite)).toBe(true); }
    const altIdx = FLIGHT_VARS.findIndex((v) => v.id === 'alt');
    expect(Math.max(...rows.map((r) => r.values[altIdx]!))).toBeCloseTo(res.apogee, -1);
    expect(rows[rows.length - 1]!.values[altIdx]).toBeLessThan(1);
  });
  it('writes a spreadsheet with units in the headings and one line per sample', () => {
    const rows = tabulate(result(), 0.5); const csv = flightCsv(rows);
    const lines = csv.split('\r\n');
    expect(lines.length).toBe(rows.length + 1);
    expect(lines[0]).toContain('"Height (m)"'); expect(lines[0]).toContain('"Acceleration (g)"'); expect(lines[0]!.startsWith('"Time (s)"')).toBe(true);
    expect(lines[1]!.split(',').length).toBe(FLIGHT_VARS.length + 1);
    const subset = flightCsv(rows, [FLIGHT_VARS[0]!, FLIGHT_VARS[1]!]).split('\r\n')[0]!;
    expect(subset.split(',').length).toBe(3);
  });
  it('gives nothing when the flight has no track', () => {
    expect(tabulate({ ...simulateFlight(buildStarter(STARTERS[1]!), DEFAULT_FLIGHT), track: undefined })).toEqual([]);
  });
});
