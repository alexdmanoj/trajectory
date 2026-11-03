import { analyze } from './analysis';
import { makeDragModel } from './drag';
import type { Rocket } from './model';
import { isa } from './sim';

export interface ComponentRow {
  id: string; name: string; type: string;
  mass: number; // kg
  cg: number; // m from the nose tip
  cnAlpha: number; // normal-force slope per radian (dimensionless, on the reference area)
  cp: number; // m from the nose tip, meaningful only when cnAlpha is not 0
  cd: number; // this component's share of the zero-lift drag coefficient
}

export interface RocketAnalysis {
  mach: number; altitude: number;
  rows: ComponentRow[];
  total: { mass: number; cg: number; cnAlpha: number; cp: number; cd: number; friction: number; pressure: number; margin: number; refDiameter: number };
}

/** Per-component mass, balance, lift slope, centre of pressure and drag at one Mach number: the table OpenRocket calls "component analysis". */
export function componentAnalysis(r: Rocket, mach = 0.3, altitude = 0): RocketAnalysis {
  const a = analyze(r);
  const air = isa(altitude);
  let by: Record<string, number> = {};
  let split = { friction: 0, pressure: 0 };
  const model = makeDragModel(r, 'normal', (parts, byComponent) => { by = byComponent; split = { friction: parts.friction ?? 0, pressure: parts.pressure ?? 0 }; });
  const cd = model({ speed: mach * air.a, altitude, mach, density: air.rho, temperature: air.T });
  const rows: ComponentRow[] = a.parts.map((p) => ({ id: p.id, name: p.name, type: p.type, mass: p.mass, cg: p.cg, cnAlpha: p.cnAlpha, cp: p.cp, cd: by[p.id] ?? 0 }));
  return { mach, altitude, rows, total: { mass: a.mass, cg: a.cg, cnAlpha: a.cnAlpha, cp: a.cp, cd, friction: split.friction, pressure: split.pressure, margin: a.margin, refDiameter: a.refDiameter } };
}

export interface DragPoint { mach: number; cd: number; friction: number; pressure: number }

/** Zero-lift drag against Mach number, for the whole rocket. */
export function dragCurve(r: Rocket, altitude = 0, from = 0.02, to = 3, steps = 120): DragPoint[] {
  const air = isa(altitude);
  const out: DragPoint[] = [];
  for (let i = 0; i <= steps; i++) {
    const mach = from + ((to - from) * i) / steps;
    let split = { friction: 0, pressure: 0 };
    const model = makeDragModel(r, 'normal', (parts) => { split = { friction: parts.friction ?? 0, pressure: parts.pressure ?? 0 }; });
    out.push({ mach, cd: model({ speed: mach * air.a, altitude, mach, density: air.rho, temperature: air.T }), ...split });
  }
  return out;
}
