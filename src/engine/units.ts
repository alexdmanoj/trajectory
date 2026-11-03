/** Unit handling. All internal values are SI (m, kg, s, m/s). Angles are degrees. */
export type UnitSystem = 'metric' | 'imperial';
export type Kind = 'length' | 'mass' | 'velocity' | 'wind' | 'angle' | 'area' | 'force';

interface UnitDef { symbol: string; factor: number } // SI = display * factor

/** How speeds are shown, whichever unit system is chosen. "auto" follows the unit system (m/s or ft/s). */
export type SpeedUnit = 'auto' | 'ms' | 'kmh' | 'mph' | 'fts' | 'kn';
const SPEEDS: Record<Exclude<SpeedUnit, 'auto'>, UnitDef> = {
  ms: { symbol: 'm/s', factor: 1 }, kmh: { symbol: 'km/h', factor: 1 / 3.6 }, mph: { symbol: 'mph', factor: 0.44704 }, fts: { symbol: 'ft/s', factor: 0.3048 }, kn: { symbol: 'kn', factor: 0.514444 },
};
let speedUnit: SpeedUnit = 'auto';
export const setSpeedUnit = (u: SpeedUnit): void => { speedUnit = u; };
const def = (kind: Kind, sys: UnitSystem): UnitDef => ((kind === 'velocity' || kind === 'wind') && speedUnit !== 'auto' ? SPEEDS[speedUnit] : DISPLAY[kind][sys]);

const DISPLAY: Record<Kind, Record<UnitSystem, UnitDef>> = {
  length: { metric: { symbol: 'mm', factor: 0.001 }, imperial: { symbol: 'in', factor: 0.0254 } },
  mass: { metric: { symbol: 'g', factor: 0.001 }, imperial: { symbol: 'oz', factor: 0.028349523125 } },
  velocity: { metric: { symbol: 'm/s', factor: 1 }, imperial: { symbol: 'ft/s', factor: 0.3048 } },
  // wind is quoted in miles per hour where feet and pounds are used
  wind: { metric: { symbol: 'm/s', factor: 1 }, imperial: { symbol: 'mph', factor: 0.44704 } },
  angle: { metric: { symbol: '°', factor: 1 }, imperial: { symbol: '°', factor: 1 } },
  area: { metric: { symbol: 'cm²', factor: 1e-4 }, imperial: { symbol: 'in²', factor: 0.00064516 } },
  force: { metric: { symbol: 'N', factor: 1 }, imperial: { symbol: 'lbf', factor: 4.4482216 } },
};

/** Suffixes accepted when typing, e.g. "3 in" or "25.4mm". */
const SUFFIXES: Record<string, { kind: Kind; factor: number }> = {
  mm: { kind: 'length', factor: 0.001 }, cm: { kind: 'length', factor: 0.01 }, m: { kind: 'length', factor: 1 },
  in: { kind: 'length', factor: 0.0254 }, '"': { kind: 'length', factor: 0.0254 },
  ft: { kind: 'length', factor: 0.3048 }, "'": { kind: 'length', factor: 0.3048 },
  g: { kind: 'mass', factor: 0.001 }, kg: { kind: 'mass', factor: 1 }, oz: { kind: 'mass', factor: 0.028349523125 }, lb: { kind: 'mass', factor: 0.45359237 },
  'm/s': { kind: 'velocity', factor: 1 }, 'ft/s': { kind: 'velocity', factor: 0.3048 }, mph: { kind: 'velocity', factor: 0.44704 }, 'km/h': { kind: 'velocity', factor: 1 / 3.6 }, kn: { kind: 'velocity', factor: 0.514444 },
  '°': { kind: 'angle', factor: 1 }, deg: { kind: 'angle', factor: 1 },
  n: { kind: 'force', factor: 1 }, lbf: { kind: 'force', factor: 4.4482216 },
  'cm²': { kind: 'area', factor: 1e-4 }, 'in²': { kind: 'area', factor: 0.00064516 },
};

export const unitSymbol = (kind: Kind, sys: UnitSystem): string => def(kind, sys).symbol;
export const toDisplay = (si: number, kind: Kind, sys: UnitSystem): number => si / def(kind, sys).factor;
export const fromDisplay = (v: number, kind: Kind, sys: UnitSystem): number => v * def(kind, sys).factor;

/** Format an SI value for display (without the symbol). */
export function formatValue(si: number, kind: Kind, sys: UnitSystem): string {
  const v = toDisplay(si, kind, sys);
  const decimals = kind === 'length' ? (sys === 'metric' ? 1 : 3) : kind === 'mass' ? (sys === 'metric' ? 1 : 2) : kind === 'angle' ? 1 : 2;
  return String(Number(v.toFixed(decimals)));
}

/** Format with symbol, e.g. "24.8 mm". */
export const formatWithUnit = (si: number, kind: Kind, sys: UnitSystem): string =>
  `${formatValue(si, kind, sys)} ${unitSymbol(kind, sys)}`;

/** Safe arithmetic evaluator (no eval): + - * / ^ unary minus, parentheses, decimals. */
export function evalExpression(src: string): number | null {
  let i = 0;
  const s = src.replace(/\s+/g, '').replace(/,/g, '.');
  const peek = () => s[i];
  function number(): number | null {
    const m = /^(\d+\.?\d*|\.\d+)(e[+-]?\d+)?/i.exec(s.slice(i));
    if (!m) return null;
    i += m[0].length;
    return parseFloat(m[0]);
  }
  function primary(): number | null {
    if (peek() === '(') {
      i++;
      const v = expr();
      if (v === null || peek() !== ')') return null;
      i++;
      return v;
    }
    if (peek() === '-') { i++; const v = primary(); return v === null ? null : -v; }
    if (peek() === '+') { i++; return primary(); }
    return number();
  }
  function power(): number | null {
    const base = primary();
    if (base === null) return null;
    if (peek() === '^') { i++; const e = power(); return e === null ? null : Math.pow(base, e); }
    return base;
  }
  function term(): number | null {
    let v = power();
    while (v !== null && (peek() === '*' || peek() === '/')) {
      const op = s[i++];
      const r = power();
      if (r === null) return null;
      v = op === '*' ? v * r : v / r;
    }
    return v;
  }
  function expr(): number | null {
    let v = term();
    while (v !== null && (peek() === '+' || peek() === '-')) {
      const op = s[i++];
      const r = term();
      if (r === null) return null;
      v = op === '+' ? v + r : v - r;
    }
    return v;
  }
  const v = expr();
  return v !== null && i === s.length && Number.isFinite(v) ? v : null;
}

/**
 * Parse user text such as "2*25.4", "3 in", "(1+2) cm" into an SI value.
 * Unitless input is interpreted in the current display unit. Returns null if invalid
 * or if the suffix is for a different kind of quantity.
 */
export function parseQuantity(text: string, kind: Kind, sys: UnitSystem): number | null {
  const t = text.trim();
  if (!t) return null;
  const m = /^(.*?)([a-zA-Z"'°²/]+)$/.exec(t);
  if (m && m[1] !== undefined && m[2] !== undefined && !/\de$/i.test(m[1] + m[2])) {
    const unit = SUFFIXES[m[2].toLowerCase()] ?? SUFFIXES[m[2]];
    if (!unit || (unit.kind !== kind && !(unit.kind === 'velocity' && kind === 'wind'))) return null;
    const v = evalExpression(m[1]);
    return v === null ? null : v * unit.factor;
  }
  const v = evalExpression(t);
  return v === null ? null : fromDisplay(v, kind, sys);
}
