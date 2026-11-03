/**
 * Altimeter CSV import: read a flight log, find the right columns and units, align it to liftoff and
 * extract the numbers that can be compared with a prediction.
 *
 * Column and unit detection is heuristic (headers vary between Featherweight, Altus Metrum, PerfectFlite,
 * Eggtimer and others). Everything it guesses can be overridden with `LogMapping`.
 */

export type AltUnit = 'm' | 'ft';
export type TimeUnit = 's' | 'ms';

export interface ParsedCsv {
  headers: string[]; // generated ("Column 1") when the file has none
  hasHeader: boolean;
  rows: number[][]; // numeric rows only (NaN for non-numeric cells)
  delimiter: string;
  skipped: number; // preamble / non-data lines
}

export interface LogMapping {
  timeCol: number; // -1 = no time column: use sampleRate
  altCol: number;
  timeUnit: TimeUnit;
  altUnit: AltUnit;
  sampleRate: number; // Hz, used only when timeCol = -1
}

export interface FlightLog {
  t: number[]; // seconds from liftoff
  alt: number[]; // metres above the launch altitude
  apogee: number;
  apogeeTime: number;
  flightTime: number;
  maxAscentSpeed: number; // m/s, smoothed
  descentRate: number | null; // m/s under the parachute (median), null if it cannot be measured
  sampleRate: number; // Hz
  baseline: number; // metres, the pre-launch reading that was subtracted
}

export interface Detection { mapping: LogMapping; format: string; unitsGuessed: boolean; notes: string[] }

const FT = 0.3048;

/** Split one CSV line, honouring double quotes. */
function splitLine(line: string, delim: string): string[] {
  const out: string[] = [];
  let cur = '', q = false;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i]!;
    if (ch === '"') { if (q && line[i + 1] === '"') { cur += '"'; i++; } else q = !q; }
    else if (ch === delim && !q) { out.push(cur); cur = ''; }
    else cur += ch;
  }
  out.push(cur);
  return out.map((c) => c.trim());
}

const numeric = (s: string): number => {
  if (s === '') return NaN;
  const v = Number(s.replace(/^\+/, ''));
  return Number.isFinite(v) ? v : NaN;
};

export function parseCsv(text: string): ParsedCsv {
  const lines = text.replace(/^﻿/, '').split(/\r?\n/).filter((l) => l.trim() !== '');
  if (lines.length === 0) throw new Error('The file is empty.');
  // delimiter: the one that splits the most lines into the same number of fields
  let delim = ',', best = -1;
  for (const d of [',', ';', '\t']) {
    const counts = lines.slice(0, 40).map((l) => splitLine(l, d).length);
    const mode = counts.sort((a, b) => a - b)[Math.floor(counts.length / 2)]!;
    const score = mode > 1 ? mode * counts.filter((c) => c === mode).length : 0;
    if (score > best) { best = score; delim = d; }
  }
  if (best <= 0 && lines[0] && !/[,;\t]/.test(lines[0])) delim = ','; // single column
  const cells = lines.map((l) => splitLine(l, delim));
  const width = (() => { const c = cells.slice(0, 60).map((r) => r.length).sort((a, b) => a - b); return c[Math.floor(c.length / 2)]!; })();
  const isData = (r: string[]) => r.length === width && r.filter((c) => !Number.isNaN(numeric(c))).length >= Math.max(1, Math.ceil(width * 0.6));
  const first = cells.findIndex((r, i) => isData(r) && (i + 1 >= cells.length || isData(cells[i + 1]!)));
  if (first < 0) throw new Error('No rows of numbers were found. Is this an altimeter data file?');
  const headerRow = first > 0 && cells[first - 1]!.length === width && !isData(cells[first - 1]!) ? cells[first - 1]! : null;
  const headers = headerRow ?? Array.from({ length: width }, (_, i) => `Column ${i + 1}`);
  const rows: number[][] = [];
  for (let i = first; i < cells.length; i++) if (cells[i]!.length === width) rows.push(cells[i]!.map(numeric));
  return { headers, hasHeader: !!headerRow, rows, delimiter: delim, skipped: first - (headerRow ? 1 : 0) };
}

const norm = (h: string) => h.toLowerCase().replace(/[^a-z0-9]+/g, '');

/** Guess which columns hold time and altitude, and in what units. */
export function detectColumns(p: ParsedCsv): Detection {
  const n = p.headers.map(norm);
  const notes: string[] = [];
  const find = (...tests: Array<(h: string) => boolean>): number => { for (const t of tests) { const i = n.findIndex(t); if (i >= 0) return i; } return -1; };

  let timeCol = find((h) => h.startsWith('flighttime'), (h) => h === 'time' || h === 't' || h === 'times', (h) => h.startsWith('time') && !h.includes('stamp'), (h) => h.startsWith('sec'), (h) => h.includes('time'));
  let altCol = find(
    (h) => h.includes('altitudeagl') || h.includes('baroaltagl'), (h) => h.includes('heightagl'), (h) => h === 'height' || h.startsWith('height'),
    (h) => h === 'altitude' || h.startsWith('altitude') && !h.includes('asl') && !h.includes('gps'), (h) => h === 'alt' || h.startsWith('alt') && !h.includes('asl') && !h.includes('gps'), (h) => h.includes('baro'),
  );
  // fall back to column positions: first = time, second = altitude (two numeric columns), or a single altitude column
  if (altCol < 0) { altCol = p.headers.length >= 2 ? (timeCol === 1 ? 0 : 1) : 0; notes.push('No column is named like “altitude”; using column ' + (altCol + 1) + '. Check the pickers below.'); }
  if (timeCol < 0 && p.headers.length >= 2) { timeCol = altCol === 0 ? 1 : 0; notes.push('No column is named like “time”; using column ' + (timeCol + 1) + '.'); }
  if (timeCol === altCol) timeCol = -1;

  const hAlt = p.headers[altCol] ?? '', hTime = p.headers[timeCol] ?? '';
  let altUnit: AltUnit = 'm', unitsGuessed = true;
  if (/feet|\bft\b|\(ft\)|_ft\b|\bft$/i.test(hAlt) || /feet/i.test(hAlt)) { altUnit = 'ft'; unitsGuessed = false; }
  else if (/meter|metre|\(m\)|_m\b|\bm$/i.test(hAlt)) { altUnit = 'm'; unitsGuessed = false; }
  else notes.push('The file does not say whether altitude is in feet or metres. Pick the unit below.');
  let timeUnit: TimeUnit = 's';
  if (/\bms\b|millis|\(ms\)|_ms\b/i.test(hTime)) timeUnit = 'ms';
  else if (timeCol >= 0 && !/\bs\b|sec|\(s\)|_s\b/i.test(hTime)) {
    const col = p.rows.map((r) => r[timeCol]!).filter(Number.isFinite);
    const span = col.length > 1 ? col[col.length - 1]! - col[0]! : 0;
    if (span > 3000) timeUnit = 'ms';
  }
  let format = 'Generic CSV';
  const joined = n.join(' ');
  if (/baroaltitudeagl|flighttime/.test(joined)) format = 'Featherweight-style';
  else if (/\bheight\b/.test(joined) && /speed|accel|state/.test(joined)) format = 'Altus Metrum-style';
  else if (/stratologger|perfectflite|pfl/.test(joined)) format = 'PerfectFlite-style';
  else if (/eggtimer|quantum|quasar|apogee/.test(joined)) format = 'Eggtimer-style';
  if (timeCol < 0) notes.push('No time column found: using a sample rate (set below).');
  return { mapping: { timeCol, altCol, timeUnit, altUnit, sampleRate: 20 }, format, unitsGuessed, notes };
}

const median = (xs: number[]) => { const s = [...xs].sort((a, b) => a - b); return s.length ? (s.length % 2 ? s[(s.length - 1) / 2]! : (s[s.length / 2 - 1]! + s[s.length / 2]!) / 2) : NaN; };

/** Turn parsed rows into a flight aligned to liftoff, with the numbers needed for a comparison. */
export function buildFlightLog(p: ParsedCsv, m: LogMapping): FlightLog {
  const altK = m.altUnit === 'ft' ? FT : 1;
  const timeK = m.timeUnit === 'ms' ? 0.001 : 1;
  const raw: Array<[number, number]> = [];
  p.rows.forEach((r, i) => {
    const a = r[m.altCol]!;
    const t = m.timeCol >= 0 ? r[m.timeCol]! * timeK : i / Math.max(m.sampleRate, 0.1);
    if (Number.isFinite(a) && Number.isFinite(t)) raw.push([t, a * altK]);
  });
  if (raw.length < 20) throw new Error('Too few data points to look like a flight (need at least 20).');
  raw.sort((a, b) => a[0] - b[0]);
  const dts = raw.slice(1).map((r, i) => r[0] - raw[i]![0]).filter((d) => d > 0);
  const dt = median(dts);
  if (!(dt > 0)) throw new Error('The time column does not increase, so it cannot be a flight log. Check the time column and unit.');

  const nBase = Math.max(5, Math.min(40, Math.floor(raw.length / 10)));
  const baseline = median(raw.slice(0, nBase).map((r) => r[1]));
  const rel = raw.map(([t, a]) => [t, a - baseline] as [number, number]);

  const peak = Math.max(...rel.map((r) => r[1]));
  if (peak < 5) throw new Error(`The altitude never rises more than ${peak.toFixed(1)} m above the starting value. Check the altitude column and unit (feet vs metres).`);
  const threshold = Math.max(2, peak * 0.01);
  let lift = rel.findIndex((r, i) => r[1] > threshold && rel.slice(i, i + 3).every((q) => q[1] > threshold * 0.8));
  if (lift < 0) lift = 0;
  let start = lift;
  while (start > 0 && rel[start - 1]![1] > threshold * 0.25) start--;
  const t0 = rel[start]![0];

  let apIdx = start;
  for (let i = start; i < rel.length; i++) if (rel[i]![1] > rel[apIdx]![1]) apIdx = i;
  let land = rel.length - 1;
  while (land > apIdx && rel[land]![1] < threshold) land--;
  const end = Math.min(rel.length - 1, land + Math.ceil(1 / dt));

  const seg = rel.slice(start, end + 1);
  const t = seg.map((r) => r[0] - t0);
  const alt = seg.map((r) => Math.max(r[1], 0));
  const apogee = rel[apIdx]![1];
  const apogeeTime = rel[apIdx]![0] - t0;
  const flightTime = rel[land]![0] - t0;

  // smoothed vertical speed (central difference over ~0.3 s)
  const w = Math.max(1, Math.round(0.15 / dt));
  const vel = alt.map((_, i) => {
    const a = Math.max(0, i - w), b = Math.min(alt.length - 1, i + w);
    return (alt[b]! - alt[a]!) / Math.max(t[b]! - t[a]!, 1e-6);
  });
  const apLocal = t.findIndex((x) => x >= apogeeTime);
  const maxAscentSpeed = Math.max(...vel.slice(0, Math.max(apLocal, 1)));
  const desc = vel.map((v, i) => [v, alt[i]!, i] as const).filter(([, a, i]) => i > apLocal && a < apogee * 0.6 && a > apogee * 0.1);
  const descentRate = desc.length >= 5 ? -median(desc.map(([v]) => v)) : null;

  return { t, alt, apogee, apogeeTime, flightTime, maxAscentSpeed, descentRate: descentRate !== null && descentRate > 0 ? descentRate : null, sampleRate: 1 / dt, baseline };
}

/** Keep at most `max` points (for storage). */
export function downsampleLog(log: FlightLog, max = 1500): FlightLog {
  if (log.t.length <= max) return log;
  const step = log.t.length / max;
  const idx = Array.from({ length: max }, (_, i) => Math.floor(i * step));
  idx[idx.length - 1] = log.t.length - 1;
  return { ...log, t: idx.map((i) => log.t[i]!), alt: idx.map((i) => log.alt[i]!) };
}

export interface Comparison {
  apogee: { real: number; sim: number; pct: number };
  apogeeTime: { real: number; sim: number; diff: number };
  flightTime: { real: number; sim: number; pct: number } | null;
  descent: { real: number; sim: number; pct: number } | null;
  /** real apogee / simulated apogee: multiply a prediction by this for a personal correction factor. */
  correction: number;
}

export function compareWithSim(log: FlightLog, sim: { apogee: number; apogeeTime: number; flightTime: number; landingSpeed: number; descentSpeed: number; ok: boolean }): Comparison | null {
  if (!sim.ok || sim.apogee <= 0) return null;
  return {
    apogee: { real: log.apogee, sim: sim.apogee, pct: ((sim.apogee - log.apogee) / log.apogee) * 100 },
    apogeeTime: { real: log.apogeeTime, sim: sim.apogeeTime, diff: sim.apogeeTime - log.apogeeTime },
    flightTime: sim.flightTime > 0 ? { real: log.flightTime, sim: sim.flightTime, pct: ((sim.flightTime - log.flightTime) / log.flightTime) * 100 } : null,
    descent: log.descentRate !== null && sim.descentSpeed > 0 ? { real: log.descentRate, sim: sim.descentSpeed, pct: ((sim.descentSpeed - log.descentRate) / log.descentRate) * 100 } : null,
    correction: log.apogee / sim.apogee,
  };
}
