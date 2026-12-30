/**
 * OpenRocket (.ork) exporter: the inverse of the importer in ork.ts. An .ork file is a zip holding one XML document
 * (OpenRocket also opens the bare XML). The file is written in the 1.9 format that OpenRocket 15 to 24 read.
 */
import { strToU8, zipSync } from 'fflate';
import { analyze } from '../analysis';
import { densityOf, getMaterial, uid, type Child, type MotorMount, type Parent, type Rocket, type Shoulder } from '../model';
import { getMotor } from '../motors';
import orMotors from '../../data/orMotors.json';
import { defaultShapeParam } from '../geometry';

/** What a mass object is, as OpenRocket names it. */
const MASS_KINDS: Record<string, string> = { payload: 'payload', cansat: 'payload', lander: 'flightcomputer', ebay: 'flightcomputer', recovery: 'deployment', altimeter: 'altimeter', computer: 'flightcomputer', battery: 'battery', ballast: 'ballast' };

/** Each catalogue motor as OpenRocket names it: [designation with its propellant letter, digest of the thrust curve, how far the curve differs from ours]. See scripts/openrocket/map-motors.py. */
const OR_MOTORS = orMotors as unknown as Record<string, [string, string, number]>;

export interface OrkExportOptions { railLength?: number; launchAngle?: number; /** degrees clockwise from straight into the wind */ launchDirection?: number; windSpeed?: number; launchAltitude?: number }

const esc = (s: string): string => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const n = (v: number): string => (Number.isFinite(v) ? String(+v.toPrecision(10)) : '0');
const tag = (name: string, value: string | number, attrs = ''): string => `<${name}${attrs}>${typeof value === 'number' ? n(value) : esc(value)}</${name}>`;

/** The name OpenRocket (and ThrustCurve.org) uses for a maker. */
const MAKERS: Record<string, string> = { Cesaroni: 'Cesaroni Technology', Loki: 'Loki Research' };

const material = (c: { material: string; density?: number }, type = 'bulk'): string =>
  `<material type="${type}" density="${n(densityOf(c))}">${esc(getMaterial(c.material).name)}</material>`;

const position = (c: { anchor: 'top' | 'bottom'; offset: number }): string =>
  `<axialoffset method="${c.anchor}">${n(c.anchor === 'bottom' ? -c.offset : c.offset)}</axialoffset>`;

const finishOf = (c: { finish?: string }): string => tag('finish', c.finish ?? 'normal');

export function exportOrk(r: Rocket, opts: OrkExportOptions = {}): Uint8Array {
  return zipSync({ 'rocket.ork': strToU8(exportOrkXml(r, opts)) });
}

export function exportOrkXml(r: Rocket, opts: OrkExportOptions = {}): string {
  const analysis = analyze(r);
  const massOf = (id: string) => analysis.parts.find((p) => p.id === id)?.mass ?? 0;
  const configId = uid();
  let motorXml = '';
  /** Where the part being written sits: the stage it is in, and whether it is part of a set of boosters or pods. */
  const here = { stage: 0, inSet: false };

  const override = (c: { id: string; massOverride?: number; cgOverride?: number; cdOverride?: number }, force = false): string => {
    const v = c.massOverride ?? (force ? massOf(c.id) : undefined);
    return (v === undefined ? '' : tag('overridemass', v)) + (c.cgOverride === undefined ? '' : tag('overridecg', c.cgOverride)) + (c.cdOverride === undefined ? '' : tag('overridecd', c.cdOverride))
      + (v === undefined && c.cgOverride === undefined && c.cdOverride === undefined ? '' : tag('overridesubcomponents', 'false'));
  };
  const note = (c: { comment?: string }): string => (c.comment ? tag('comment', c.comment) : '');
  /** A shoulder as OpenRocket spells it: radius, length, thickness and whether it has a cap. */
  const shoulderXml = (side: 'fore' | 'aft', s: Shoulder | undefined): string =>
    tag(`${side}shoulderradius`, (s?.diameter ?? 0) / 2) + tag(`${side}shoulderlength`, s?.length ?? 0) + tag(`${side}shoulderthickness`, s?.thickness ?? 0) + tag(`${side}shouldercapped`, s?.capped ? 'true' : 'false');

  /** OpenRocket's name for when a motor lights: "automatic" is at launch for the bottom stage and for boosters, and when the stage below lets go for an upper one. */
  const ignitionEvent = (m: MotorMount): string => {
    const usual: 'launch' | 'separation' = here.inSet || here.stage === r.stages.length - 1 ? 'launch' : 'separation';
    const after = m.ignition?.after ?? usual;
    if (after === 'never') return 'never';
    if (after === usual) return 'automatic';
    return after === 'launch' ? 'launch' : 'burnout';
  };

  /** OpenRocket's name for a group of motors side by side: "single", "double", "3-ring" and so on. */
  const clusterXml = (count: number | undefined): string => {
    const k = Math.max(1, Math.round(count ?? 1));
    return tag('clusterconfiguration', k === 1 ? 'single' : k === 2 ? 'double' : k <= 6 ? `${k}-ring` : '9-star');
  };

  const child = (c: Child, parent: Parent): string => {
    const common = tag('name', c.name) + note(c);
    switch (c.type) {
      case 'fins': {
        const base = common + finishOf(c) + material(c) + position(c) + tag('fincount', c.count) + tag('rotation', c.angle ?? 0) + tag('thickness', c.thickness)
          + tag('crosssection', c.crossSection ?? 'rounded') + tag('cant', c.cant ?? 0) + override(c)
          + ((c.tabLength ?? 0) > 0 && (c.tabHeight ?? 0) > 0 ? tag('tabheight', c.tabHeight!) + tag('tablength', c.tabLength!) + tag('tabposition', c.tabShift ?? 0, ' relativeto="front"') : '')
          + ((c.filletRadius ?? 0) > 0 ? tag('filletradius', c.filletRadius!) + `<filletmaterial type="bulk" density="${n(densityOf(c))}">${esc(getMaterial(c.material).name)}</filletmaterial>` : '');
        if (c.shape === 'elliptical') return `<ellipticalfinset>${base}${tag('rootchord', c.rootChord)}${tag('height', c.span)}</ellipticalfinset>`;
        if (c.shape === 'freeform' && c.points?.length) {
          const pts = [[0, 0] as [number, number], ...[...c.points].reverse(), [c.rootChord, 0] as [number, number]];
          return `<freeformfinset>${base}<finpoints>${pts.map(([x, y]) => `<point x="${n(x)}" y="${n(y)}"/>`).join('')}</finpoints></freeformfinset>`;
        }
        return `<trapezoidfinset>${base}${tag('rootchord', c.rootChord)}${tag('tipchord', c.tipChord)}${tag('sweeplength', c.sweep)}${tag('height', c.span)}</trapezoidfinset>`;
      }
      case 'tubefins':
        return `<tubefinset>${common}${finishOf(c)}${material(c)}${position(c)}${tag('fincount', c.count)}${tag('rotation', c.angle ?? 0)}${tag('length', c.length)}${tag('radius', c.outerDiameter / 2)}${tag('thickness', c.thickness)}${override(c)}</tubefinset>`;
      case 'lug':
        return `<launchlug>${common}${finishOf(c)}${material(c)}${position(c)}${tag('radialdirection', c.angle ?? 0)}${tag('length', c.length)}${tag('radius', c.outerDiameter / 2)}${tag('thickness', c.thickness)}${override(c)}</launchlug>`;
      case 'railbutton':
        return `<railbutton>${common}${finishOf(c)}${material(c)}${position(c)}${tag('instancecount', c.count)}${tag('instanceseparation', c.separation)}${tag('outerdiameter', c.outerDiameter)}${tag('innerdiameter', c.innerDiameter)}${tag('height', Math.max(c.height ?? c.baseHeight + c.flangeHeight, c.baseHeight + c.flangeHeight))}${tag('baseheight', c.baseHeight)}${tag('flangeheight', c.flangeHeight)}${tag('screwheight', c.screwHeight ?? 0)}${c.massOverride === undefined ? '' : tag('overridemass', c.massOverride / Math.max(c.count, 1)) + tag('overridesubcomponents', 'false')}</railbutton>`;
      case 'ring': {
        const ro = c.outerDiameter / 2, ri = c.innerDiameter / 2;
        if (c.kind === 'bulkhead') return `<bulkhead>${common}${finishOf(c)}${material(c)}${position(c)}${tag('length', c.length)}${tag('outerradius', ro)}${override(c)}</bulkhead>`;
        return `<centeringring>${common}${finishOf(c)}${material(c)}${position(c)}${tag('length', c.length)}${tag('outerradius', ro)}${tag('innerradius', ri)}${override(c)}</centeringring>`;
      }
      case 'innertube':
        return `<innertube>${common}${finishOf(c)}${material(c)}${position(c)}${tag('length', c.length)}${tag('outerradius', c.outerDiameter / 2)}${tag('thickness', c.thickness)}${override(c)}</innertube>`;
      case 'mass':
        return `<masscomponent>${common}${position(c)}${tag('packedlength', c.length)}${tag('packedradius', c.diameter / 2)}${tag('mass', c.mass)}${tag('masscomponenttype', MASS_KINDS[c.kind ?? ''] ?? 'massobject')}${override({ id: c.id, cgOverride: c.cgOverride, cdOverride: c.cdOverride })}</masscomponent>`;
      case 'parachute': {
        const ev = c.deploy.event;
        const deploy = ev === 'apogee' ? tag('deployevent', 'apogee') + tag('deploydelay', 0)
          : ev === 'delay' ? tag('deployevent', 'apogee') + tag('deploydelay', c.deploy.value)
          : ev === 'altitude' ? tag('deployevent', 'altitude') + tag('deployaltitude', c.deploy.value) + tag('deploydelay', 0)
          : ev === 'timer' ? tag('deployevent', 'launch') + tag('deploydelay', c.deploy.value)
          : ev === 'separation' ? tag('deployevent', 'lowerstageseparation') + tag('deploydelay', 0)
          : tag('deployevent', 'ejection') + tag('deploydelay', 0);
        if (c.shape === 'streamer') return `<streamer>${common}${position(c)}${tag('packedlength', c.packedLength)}${tag('packedradius', Math.max(c.packedLength * 0.2, 0.005))}`
          + `<material type="surface" density="${n(c.surfaceDensity ?? 0.035)}">Streamer material</material><cd>auto</cd>${tag('striplength', c.stripLength ?? 0.5)}${tag('stripwidth', c.stripWidth ?? 0.05)}${deploy}${override(c)}</streamer>`;
        return `<parachute>${common}${position(c)}${tag('packedlength', c.packedLength)}${tag('packedradius', Math.max(c.packedLength * 0.2, 0.005))}`
          + `<material type="surface" density="${n(c.surfaceDensity ?? 0.067)}">Ripstop nylon</material>${tag('cd', c.cd)}${tag('diameter', c.diameter)}`
          + `<linematerial type="line" density="${n(c.lineDensity ?? 0.0018)}">Shroud line</linematerial>${tag('linecount', c.lineCount ?? 6)}${tag('linelength', c.lineLength ?? c.diameter)}${deploy}${override(c)}</parachute>`;
      }
      case 'strapon': {
        // boosters are a "parallel stage" in OpenRocket, pods a "pod set"; both repeat n times round the body at a set distance from its axis
        const pod = c.mode === 'pod';
        const was = { ...here };
        here.inSet = true;
        const inner = c.components.map(parentXml).join('');
        here.stage = was.stage; here.inSet = was.inSet;
        const set = `${common}${position(c)}${tag('instancecount', c.count)}${tag('radiusoffset', c.radialOffset, ' method="free"')}${tag('angleoffset', c.angle ?? 0, ' method="relative"')}`
          + (pod ? '' : `<separationevent>${c.neverSeparates ? 'never' : 'burnout'}</separationevent>${tag('separationdelay', c.separationDelay)}`) + `<subcomponents>${inner}</subcomponents>`;
        return pod ? `<podset>${set}</podset>` : `<parallelstage>${set}</parallelstage>`;
      }
      case 'motor': {
        // OpenRocket hangs a motor on a tube: a thin one sized to the motor, which adds no weight (the motor mount's weight is in Trajectory's numbers already)
        const m = c as MotorMount, motor = getMotor(m.motorId);
        const len = Math.max(m.motorLength, 0.01), dia = Math.max(m.motorDiameter, 0.005);
        const aft = m.anchor === 'bottom' ? -m.offset : m.offset + len - parentLength(parent);
        const delayList = (motor?.delays ?? '').split(/[,\s]+/).map(Number).filter((x) => Number.isFinite(x) && x > 0);
        const delay = m.delay ?? delayList[0] ?? 5;
        const maker = motor ? (MAKERS[motor.maker] ?? motor.maker) : '';
        const parts = m.designation.split(' ');
        const known = motor ? OR_MOTORS[motor.id] : undefined; // OpenRocket's own name for it ("D24T", not "D24"), or it would pick some other motor
        const designation = known ? known[0] : motor ? motor.name : parts[parts.length - 1] ?? m.designation;
        motorXml = configId;
        return `<innertube><name>Motor tube</name>${finishOf({})}<material type="bulk" density="680">Cardboard</material>${tag('axialoffset', aft, ' method="bottom"')}`
          + `${tag('length', len)}${tag('outerradius', dia / 2 + 0.0005)}${tag('thickness', 0.0005)}${clusterXml(m.cluster)}${tag('overridemass', 0)}${tag('overridesubcomponents', 'false')}`
          + `<motormount><ignitionevent>${ignitionEvent(m)}</ignitionevent><ignitiondelay>${n(m.ignition?.delay ?? 0)}</ignitiondelay><overhang>0.0</overhang>`
          + `<motor configid="${configId}"><type>${motor && motor.type === 'hybrid' ? 'hybrid' : motor && motor.type === 'reload' ? 'reload' : 'single'}</type>${tag('manufacturer', maker)}${known ? tag('digest', known[1]) : ''}${tag('designation', designation)}${tag('diameter', dia)}${tag('length', len)}${tag('delay', delay)}</motor></motormount></innertube>`;
      }
    }
  };

  const parentXml = (p: Parent): string => {
    const kids = p.children.map((c) => child(c, p)).join('');
    const sub = kids ? `<subcomponents>${kids}</subcomponents>` : '';
    const head = tag('name', p.name) + note(p) + finishOf(p) + material(p);
    if (p.type === 'nose') {
      const thick = p.filled || p.thickness >= p.baseDiameter / 2 ? 'filled' : n(p.thickness);
      return `<nosecone>${head}${tag('length', p.length)}<thickness>${thick}</thickness>${tag('shape', p.shape)}${tag('shapeparameter', p.param)}${tag('aftradius', p.baseDiameter / 2)}`
        + `${shoulderXml('aft', p.aftShoulder)}${override(p)}${sub}</nosecone>`;
    }
    if (p.type === 'tube') return `<bodytube>${head}${tag('length', p.length)}${tag('thickness', p.filled ? p.outerDiameter / 2 : Math.min(p.thickness, p.outerDiameter / 2))}${tag('radius', p.outerDiameter / 2)}${override(p)}${sub}</bodytube>`;
    return `<transition>${head}${tag('length', p.length)}${tag('thickness', p.filled ? Math.max(p.foreDiameter, p.aftDiameter) / 2 : p.thickness)}${tag('shape', p.shape ?? 'conical')}${tag('shapeparameter', p.param ?? defaultShapeParam(p.shape ?? 'conical'))}${tag('clipped', 'false')}${tag('foreradius', p.foreDiameter / 2)}${tag('aftradius', p.aftDiameter / 2)}${shoulderXml('fore', p.foreShoulder)}${shoulderXml('aft', p.aftShoulder)}${override(p)}${sub}</transition>`;
  };

  // stages from the top down; every stage after the first says when it lets go of the ones above
  const stageXml = r.stages.map((st, k) => {
    here.stage = k; here.inSet = false;
    const body = st.components.map(parentXml).join('');
    const sep = k > 0 ? `<separationevent>${st.neverSeparates ? 'never' : 'burnout'}</separationevent>${tag('separationdelay', st.separationDelay ?? 0)}` : '';
    return `<stage>${tag('name', st.name)}${sep}<subcomponents>${body}</subcomponents></stage>`;
  }).join('');
  const sim = motorXml
    ? `<simulations><simulation status="outdated">${tag('name', 'Trajectory launch')}${tag('simulator', 'RK4Simulator')}${tag('calculator', 'BarrowmanCalculator')}`
      + `<conditions>${tag('configid', motorXml)}${tag('launchrodlength', opts.railLength ?? 1)}${tag('launchintowind', opts.launchDirection ? 'false' : 'true')}${tag('launchrodangle', opts.launchAngle ?? 0)}${tag('launchroddirection', (90 + (opts.launchDirection ?? 0)) % 360)}${tag('windaverage', opts.windSpeed ?? 0)}${tag('windturbulence', 0)}${tag('winddirection', Math.PI / 2)}${tag('launchaltitude', opts.launchAltitude ?? 0)}${tag('timestep', 0.05)}${tag('maxtime', 1200)}</conditions></simulation></simulations>`
    : '<simulations/>';
  return `<?xml version="1.0" encoding="UTF-8"?>\n<openrocket version="1.9" creator="Trajectory">`
    + `<rocket>${tag('name', r.name)}${tag('referencetype', 'maximum')}<subcomponents>${stageXml}</subcomponents>`
    + (motorXml ? `<motorconfiguration configid="${motorXml}" default="true">${r.stages.map((_, k) => `<stage number="${k}" active="true"/>`).join('')}</motorconfiguration>` : '')
    + `</rocket>${sim}</openrocket>\n`;
}

const parentLength = (p: Parent): number => p.length;
