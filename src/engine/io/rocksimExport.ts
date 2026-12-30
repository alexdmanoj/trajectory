/**
 * RockSim (.rkt) exporter. The layout of the file follows what OpenRocket 24.12 reads and writes: millimetres, grams and radians, with the
 * top stage in Stage3Parts and the ones below it in Stage2Parts and Stage1Parts. tests/openrocket-exports.test.ts has OpenRocket load the result.
 */
import { analyze } from '../analysis';
import { closestPower, defaultShapeParam, finOutline } from '../geometry';
import { densityOf, getMaterial, type Child, type Finish, type NoseShape, type Parent, type Rocket } from '../model';
import { esc, num as n, type ExportFile } from './shared';

const mm = (m: number) => n(m * 1000), g = (kg: number) => n(kg * 1000), rad = (deg: number) => n((deg * Math.PI) / 180);
const tag = (name: string, v: string | number) => `<${name}>${typeof v === 'number' ? n(v) : esc(v)}</${name}>`;
const SHAPE: Record<NoseShape, number> = { conical: 0, ogive: 1, ellipsoid: 3, power: 4, parabolic: 5, haack: 6 };
const FINISH: Partial<Record<Finish, number>> = { polished: 0, optimum: 0, smooth: 1, normal: 2 };

export function exportRockSim(r: Rocket): ExportFile {
  const a = analyze(r), notes = new Set<string>();
  /** How many copies of the part being written the analysis has weighed together: it adds up a whole strap-on set. */
  let serial = 0, copies = 1;
  const place = (id: string) => a.parts.find((p) => p.id === id)!;

  type Any = Parent | Child;
  /** What every part has: its name, material, finish, weight and where it sits, measured from the front of the part that holds it. */
  const base = (c: Any, x: number, len: number, over = false, more: { at?: number; angle?: number } = {}): string => {
    const p = place(c.id), own = 'massOverride' in c && c.massOverride !== undefined, fixed = own || over || ('cgOverride' in c && c.cgOverride !== undefined);
    const m = (p?.mass ?? 0) / copies, cg = p ? p.cg - p.x : len / 2, mat = 'material' in c ? (c as { material: string; density?: number }) : null;
    return tag('Name', c.name) + tag('KnownMass', g(m)) + tag('Density', mat ? densityOf(mat) : 0) + tag('Material', mat ? getMaterial(mat.material).name : '')
      + tag('KnownCG', mm(cg)) + tag('UseKnownCG', fixed ? 1 : 0) + tag('Xb', mm(x)) + tag('CalcMass', g(m)) + tag('CalcCG', mm(cg)) + tag('DensityType', 0)
      + tag('RadialLoc', mm(more.at ?? 0)) + tag('RadialAngle', rad(more.angle ?? 0)) + tag('LocationMode', 0) + tag('Len', mm(len))
      + tag('FinishCode', FINISH[(c as { finish?: Finish }).finish ?? 'normal'] ?? 3) + tag('SerialNo', ++serial);
  };
  const tubeSizes = (od: number, wall: number) => tag('OD', mm(od)) + tag('ID', mm(Math.max(od - 2 * wall, 0)));

  const child = (c: Child, host: Parent): string => {
    const x = (c.type === 'strapon' ? a.layout[c.id]!.x : place(c.id).x) - a.layout[host.id]!.x;
    switch (c.type) {
      case 'fins': {
        if (c.glide) notes.add('The wing, tailplane and upright fin of a glider are written as flat fins: their arch, tilt and raised tips have no place in the file.');
        const free = c.shape === 'freeform' && !!c.points?.length, oval = c.shape === 'elliptical', tab = (c.tabLength ?? 0) > 0 && (c.tabHeight ?? 0) > 0;
        const body = base(c, x, 0) + tag('FinCount', c.count) + tag('RootChord', mm(c.rootChord)) + tag('TipChord', mm(free || oval ? 0 : c.tipChord)) + tag('SemiSpan', mm(c.span)) + tag('SweepDistance', mm(free || oval ? 0 : c.sweep))
          + tag('Thickness', mm(c.thickness)) + tag('ShapeCode', free ? 2 : oval ? 1 : 0) + tag('TipShapeCode', c.crossSection === 'square' ? 0 : c.crossSection === 'airfoil' ? 2 : 1)
          + tag('TabLength', mm(tab ? c.tabLength! : 0)) + tag('TabDepth', mm(tab ? c.tabHeight! : 0)) + tag('TabOffset', mm(tab ? c.tabShift ?? 0 : 0)) + tag('SweepMode', 1) + tag('CantAngle', rad(c.cant ?? 0));
        const turned = body.replace(/<RadialAngle>[^<]*/, `<RadialAngle>${rad(c.angle ?? 0)}`);
        if (!free) return `<FinSet>${turned}</FinSet>`;
        // from the back of the root, up and round to the front of it
        const pts = finOutline(c).filter(([px, py]) => !(px === 0 && py === 0));
        return `<CustomFinSet>${turned}<PointList>${[...pts, [0, 0] as [number, number]].map(([px, py]) => `${mm(px)},${mm(py)}`).join('|')}|</PointList></CustomFinSet>`;
      }
      case 'tubefins': return `<TubeFinSet>${base(c, x, c.length, false, { angle: c.angle })}${tubeSizes(c.outerDiameter, c.thickness)}${tag('TubeCount', c.count)}${tag('MaxTubesAllowed', c.count)}${tag('TubesPerPlate', 1)}</TubeFinSet>`;
      case 'lug': return `<LaunchLug>${base(c, x, c.length, false, { angle: c.angle })}${tubeSizes(c.outerDiameter, c.thickness)}</LaunchLug>`;
      case 'railbutton': {
        notes.add('RockSim has no rail buttons, so they are in the file as weights of the same mass.');
        return `<MassObject>${base({ ...c, massOverride: place(c.id).mass / copies } as Child, x, c.outerDiameter, true)}${tag('TypeCode', 0)}</MassObject>`;
      }
      case 'ring': return `<Ring>${base(c, x, c.length)}${tag('OD', mm(c.outerDiameter))}${tag('ID', mm(c.innerDiameter))}${tag('UsageCode', c.kind === 'bulkhead' ? 1 : c.kind === 'engineblock' ? 2 : 0)}${tag('AutoSize', 0)}</Ring>`;
      case 'innertube': return `<BodyTube>${base(c, x, c.length)}${tubeSizes(c.outerDiameter, c.thickness)}${tag('IsMotorMount', 0)}${tag('MotorDia', 0)}${tag('EngineOverhang', 0)}${tag('IsInsideTube', 1)}<AttachedParts/></BodyTube>`;
      case 'mass': return `<MassObject>${base(c, x, c.length, true)}${tag('TypeCode', 0)}</MassObject>`;
      case 'parachute':
        if (c.shape === 'streamer') return `<Streamer>${base(c, x, c.stripLength ?? 0.5, true)}${tag('Width', mm(c.stripWidth ?? 0.05))}${tag('DragCoefficient', c.cd)}</Streamer>`;
        return `<Parachute>${base(c, x, c.packedLength, true)}${tag('Dia', mm(c.diameter))}${tag('ShroudLineCount', c.lineCount ?? 6)}${tag('Thickness', 0)}${tag('ShroudLineLen', mm(c.lineLength ?? c.diameter))}${tag('ChuteCount', 1)}${tag('DragCoefficient', c.cd)}</Parachute>`;
      case 'motor': {
        // a mount without weight: the motor itself is chosen in RockSim, which adds its mass
        notes.add('The motor mount is in the file, but not the motor: choose it again in RockSim.');
        if ((c.cluster ?? 1) > 1) notes.add('A cluster is written as one motor mount: add the others in RockSim.');
        const len = Math.max(c.motorLength, 0.01), dia = Math.max(c.motorDiameter, 0.005);
        return `<BodyTube>${base({ ...c, name: 'Motor mount', material: 'cardboard' } as unknown as Child, x, len, true).replace(/<KnownMass>[^<]*/, '<KnownMass>0').replace(/<CalcMass>[^<]*/, '<CalcMass>0')}${tag('OD', mm(dia + 0.001))}${tag('ID', mm(dia))}${tag('IsMotorMount', 1)}${tag('MotorDia', mm(dia))}${tag('EngineOverhang', mm(Math.max(x + len - host.length, 0)))}${tag('IsInsideTube', 1)}<AttachedParts/></BodyTube>`;
      }
      case 'strapon': {
        const count = Math.max(1, Math.round(c.count)), was = copies;
        copies *= count;
        const pods = Array.from({ length: count }, (_, k) => `<ExternalPod>${tag('Name', `${c.name} ${k + 1}`)}${tag('Xb', mm(x))}${tag('RadialLoc', mm(c.radialOffset))}${tag('RadialAngle', rad((c.angle ?? 0) + (360 * k) / c.count))}${tag('LocationMode', 0)}${tag('Len', mm(a.layout[c.id]!.length))}${tag('SerialNo', ++serial)}${tag('AutoCalcRadialDistance', 0)}${tag('AutoCalcRadialAngle', 0)}${tag('Detachable', c.mode === 'booster' && !c.neverSeparates ? 1 : 0)}${tag('Removed', 0)}<AttachedParts>${c.components.map(parent).join('')}</AttachedParts></ExternalPod>`).join('');
        copies = was;
        return pods;
      }
    }
  };

  const parent = (p: Parent): string => {
    const kids = `<AttachedParts>${p.children.map((c) => child(c, p)).join('')}</AttachedParts>`;
    if (p.type === 'tube') return `<BodyTube>${base(p, 0, p.length)}${tubeSizes(p.outerDiameter, p.filled ? p.outerDiameter / 2 : p.thickness)}${tag('IsMotorMount', 0)}${tag('MotorDia', 0)}${tag('EngineOverhang', 0)}${tag('IsInsideTube', 0)}${kids}</BodyTube>`;
    let shape = p.shape ?? 'conical', param = p.param ?? defaultShapeParam(shape);
    if (shape === 'ogive' && Math.abs(param - 1) > 0.01) {
      // RockSim has the tangent ogive only: another ogive is written as the power series closest to it
      const small = p.type === 'nose' ? 0 : Math.min(p.foreDiameter, p.aftDiameter), wide = p.type === 'nose' ? p.baseDiameter : Math.max(p.foreDiameter, p.aftDiameter);
      param = closestPower({ shape, param, length: p.length, baseDiameter: wide - small }).param; shape = 'power';
      notes.add(`RockSim does not have the exact ogive of “${p.name}”, so the closest curve it has is used.`);
    }
    const solid = !!p.filled, form = tag('ShapeCode', SHAPE[shape]) + tag('ConstructionType', solid ? 0 : 1) + tag('WallThickness', mm(solid ? 0 : p.thickness)) + tag('ShapeParameter', shape === 'power' || shape === 'parabolic' || shape === 'haack' ? param : 0);
    const fore = p.type === 'transition' ? p.foreShoulder : undefined, aft = p.aftShoulder;
    if (p.type === 'nose') return `<NoseCone>${base(p, 0, p.length)}${form}${kids}${tag('BaseDia', mm(p.baseDiameter))}${tag('ShoulderLen', mm(aft?.length ?? 0))}${tag('ShoulderOD', mm(aft?.diameter ?? 0))}</NoseCone>`;
    return `<Transition>${base(p, 0, p.length)}${form}${kids}${tag('FrontShoulderLen', mm(fore?.length ?? 0))}${tag('RearShoulderLen', mm(aft?.length ?? 0))}${tag('FrontShoulderDia', mm(fore?.diameter ?? 0))}${tag('RearShoulderDia', mm(aft?.diameter ?? 0))}${tag('FrontDia', mm(p.foreDiameter))}${tag('RearDia', mm(p.aftDiameter))}</Transition>`;
  };

  // RockSim flies three stages at most; a design with more keeps its lowest ones together
  const groups = r.stages.map((s) => s.components);
  if (groups.length > 3) { notes.add('RockSim has three stages at most, so the lowest ones are joined into one.'); groups.splice(2, groups.length, groups.slice(2).flat()); }
  const slot = (i: number) => (groups[i] ? groups[i]!.map(parent).join('') : '');
  const text = `<RockSimDocument>\n<FileVersion>4</FileVersion>\n<DesignInformation><RocketDesign>${tag('Name', r.name)}${tag('StageCount', groups.length)}${tag('DisplayFlags', 7)}${tag('ViewType', 0)}${tag('ViewStageCount', 3)}${tag('CPCalcFlags', 1)}${tag('CPSimFlags', 1)}${tag('UseKnownMass', 0)}`
    + `<Stage3Parts>${slot(0)}</Stage3Parts><Stage2Parts>${slot(1)}</Stage2Parts><Stage1Parts>${slot(2)}</Stage1Parts></RocketDesign></DesignInformation>\n</RockSimDocument>\n`;
  return { text, notes: [...notes] };
}
