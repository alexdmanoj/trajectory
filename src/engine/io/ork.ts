/**
 * OpenRocket (.ork) importer.
 * Supports designs made from nose cones, body tubes, transitions, fin sets, launch lugs, rail buttons, parachutes, shock cords, mass
 * components, rings, bulkheads, couplers, engine blocks and inner tubes (including tubes inside tubes and clusters), with any number of
 * stages, sets of strap-on boosters and pods, and motor mounts. What differs between flight configurations (motors, when they light, how
 * parachutes open, when each stage lets go, which stages are switched off) is kept and applied with `applyConfig`.
 * Anything else is reported in `warnings`, and `supported` is false when it would change the flight.
 */
import { strFromU8, unzipSync } from 'fflate';
import { defaultShapeParam } from '../geometry';
import { XMLParser } from 'fast-xml-parser';
import {
  makeComponent, makeStrapOn, motorMounts, uid, type Child, type Finish, type MassObject, type MotorMount, type NoseCone, type NoseShape, type Parachute, type Parent, type Rocket, type Shoulder, type Stage, type StrapOn,
} from '../model';
import { analyze } from '../analysis';
import { MOTORS, applyMotor, type Motor } from '../motors';

interface N { tag: string; attrs: Record<string, string>; kids: N[]; text: string }

const parser = new XMLParser({ preserveOrder: true, ignoreAttributes: false, attributeNamePrefix: '', parseTagValue: false, parseAttributeValue: false, trimValues: true });

function toTree(items: unknown[]): N[] {
  const out: N[] = [];
  for (const it of items as Array<Record<string, unknown>>) {
    const attrs = (it[':@'] as Record<string, string> | undefined) ?? {};
    for (const [tag, v] of Object.entries(it)) {
      if (tag === ':@') continue;
      if (tag === '#text') { continue; }
      const arr = v as unknown[];
      const text = arr.filter((x) => (x as Record<string, unknown>)['#text'] !== undefined).map((x) => String((x as Record<string, unknown>)['#text'])).join('');
      out.push({ tag, attrs, kids: toTree(arr.filter((x) => (x as Record<string, unknown>)['#text'] === undefined)), text });
    }
  }
  return out;
}

const kid = (n: N | undefined, tag: string) => n?.kids.find((k) => k.tag === tag);
const kids = (n: N | undefined, tag: string) => n?.kids.filter((k) => k.tag === tag) ?? [];
const str = (n: N | undefined, tag: string) => kid(n, tag)?.text;
const num = (n: N | undefined, tag: string, d = 0): number => { const t = str(n, tag); const v = t === undefined ? NaN : parseFloat(t); return Number.isFinite(v) ? v : d; };
/** A radius written as a plain number. "auto" and "auto 0.0125" return undefined: OpenRocket works those out from the neighbouring parts. */
const radiusOf = (n: N | undefined, tag: string): number | undefined => {
  const t = str(n, tag);
  if (t === undefined || /auto/i.test(t)) return undefined;
  const m = /([\d.]+(?:[eE][+-]?\d+)?)/.exec(t);
  return m ? parseFloat(m[1]!) : undefined;
};
/** The number OpenRocket cached beside an "auto" radius ("auto 0.0125"). It can be stale, so it is only a last resort. */
const cachedRadius = (n: N | undefined, tag: string): number | undefined => {
  const t = str(n, tag);
  const m = t && /auto\s+([\d.]+(?:[eE][+-]?\d+)?)/i.exec(t);
  return m ? parseFloat(m[1]!) : undefined;
};
const ovr = (n: N | undefined): number | undefined => { const t = str(n, 'overridemass'); const v = t === undefined ? NaN : parseFloat(t); return Number.isFinite(v) ? v : undefined; };
const numOf = (n: N | undefined, tag: string): number | undefined => { const t = str(n, tag); const v = t === undefined ? NaN : parseFloat(t); return Number.isFinite(v) ? v : undefined; };
/** The notes and hand-set balance point and drag a part can carry. */
function applyCommon(node: N | undefined, c: { comment?: string; cgOverride?: number; cdOverride?: number }): void {
  const cm = str(node, 'comment')?.trim(); if (cm) c.comment = cm;
  const cg = numOf(node, 'overridecg'); if (cg !== undefined) c.cgOverride = cg;
  const cd = numOf(node, 'overridecd'); if (cd !== undefined) c.cdOverride = cd;
}
const SHAPE_NAMES: Record<string, NoseShape> = { ogive: 'ogive', conical: 'conical', ellipsoid: 'ellipsoid', parabolic: 'parabolic', powerseries: 'power', power: 'power', haack: 'haack' };
function shoulderOf(node: N | undefined, side: 'fore' | 'aft'): Shoulder | undefined {
  const r = numOf(node, `${side}shoulderradius`) ?? 0, l = numOf(node, `${side}shoulderlength`) ?? 0;
  if (r <= 0 || l <= 0) return undefined;
  return { length: l, diameter: 2 * r, thickness: numOf(node, `${side}shoulderthickness`) ?? 0.002, capped: str(node, `${side}shouldercapped`) === 'true' };
}
const FINISHES: Finish[] = ['rough', 'roughunfinished', 'unfinished', 'normal', 'smooth', 'optimum', 'polished'];
const finishOf = (n: N | undefined): Finish | undefined => { const f = str(n, 'finish'); return FINISHES.includes(f as Finish) ? (f as Finish) : undefined; };
const density = (n: N | undefined, tag = 'material'): number | undefined => { const d = parseFloat(kid(n, tag)?.attrs.density ?? ''); return Number.isFinite(d) ? d : undefined; };

export interface OrkMotorConfig {
  maker: string; designation: string; delay: number;
  /** When this motor lights in this flight configuration (missing: the usual time for its stage). */
  ignition?: MotorMount['ignition'];
}
/** What lets a stage or a set of boosters go, in OpenRocket's words, with the seconds after it. */
export interface OrkSeparation { event: string; delay: number }
/** The settings that can differ from one flight configuration to the next, other than the motors themselves. */
export interface OrkConfigData {
  configIds: string[];
  /** OpenRocket stage numbers switched off in a configuration. */
  inactive: Record<string, number[]>;
  /** OpenRocket's numbering of stages and sets of boosters, by our ids. */
  stageNumbers: Array<{ number: number; stageId?: string; strapOnId?: string }>;
  chutes: Array<{ chuteId: string; base: Parachute['deploy']; byConfig: Record<string, Parachute['deploy']> }>;
  separations: Array<{ stageId?: string; strapOnId?: string; base: OrkSeparation; byConfig: Record<string, OrkSeparation> }>;
}
export interface OrkSimSpec { name: string; configId: string; railLength: number; launchAngle: number; /** degrees clockwise from straight into the wind */ launchDirection: number; windSpeed: number; launchAltitude: number }
export interface OrkImport {
  rocket: Rocket; designName: string; supported: boolean;
  /** Things that change the flight if left out (unsupported parts). `supported` is false when this is not empty. */
  problems: string[];
  /** Smaller notes (approximations, ignored details). */
  warnings: string[];
  /** The motors of the first motor mount, by flight configuration (what the older single-motor screens use). */
  configs: Record<string, OrkMotorConfig>; defaultConfig?: string; sims: OrkSimSpec[];
  /** Every motor mount in the design, with its motor in each flight configuration. */
  mountConfigs: Array<{ mountId: string; byConfig: Record<string, OrkMotorConfig> }>;
  config: OrkConfigData;
  /** Every flight configuration in the file, described by the motors in it, for a list to choose from. */
  configList: Array<{ id: string; label: string; inCatalog: boolean }>;
}

const UNSUPPORTED: Record<string, string> = {
  freeformfinset: 'Freeform fins', ellipticalfinset: 'Elliptical fins', tubefinset: 'Tube fins', rocketpod: 'Pods',
};
const unsupportedMsg = (tag: string) => `${UNSUPPORTED[tag] ?? tag} are not supported yet and were left out, so mass, stability and drag will be wrong.`;

export function readOrkText(data: Uint8Array | string): string {
  if (typeof data === 'string') return data;
  if (data[0] === 0x50 && data[1] === 0x4b) {
    const files = unzipSync(data);
    const name = Object.keys(files).find((k) => k.endsWith('.ork')) ?? Object.keys(files)[0]!;
    return strFromU8(files[name]!);
  }
  return strFromU8(data);
}

interface Pos { method: string; value: number }
const posOf = (n: N): Pos => { const a = kid(n, 'axialoffset'); return { method: a?.attrs.method ?? 'top', value: parseFloat(a?.text ?? '0') || 0 }; };

/** Convert an OpenRocket axial offset into our (anchor, offset) pair. */
function place(p: Pos, parentLen: number, parentX: number, childLen: number): { anchor: 'top' | 'bottom'; offset: number } {
  switch (p.method) {
    case 'bottom': return { anchor: 'bottom', offset: -p.value };
    case 'middle': return { anchor: 'top', offset: parentLen / 2 + p.value - childLen / 2 };
    case 'absolute': return { anchor: 'top', offset: p.value - parentX };
    default: return { anchor: 'top', offset: p.value };
  }
}

const ringMass = (ro: number, ri: number, len: number, rho: number) => rho * Math.PI * Math.max(ro * ro - ri * ri, 0) * len;

function mass(name: string, m: number, len: number, dia: number, pl: { anchor: 'top' | 'bottom'; offset: number }, override?: number): MassObject {
  return { ...(makeComponent('mass') as MassObject), name, mass: override ?? m, length: Math.max(len, 0.001), diameter: dia, anchor: pl.anchor, offset: pl.offset };
}

export function parseOrk(data: Uint8Array | string): OrkImport {
  const warnings: string[] = [];
  const root = toTree(parser.parse(readOrkText(data)) as unknown[]).find((n) => n.tag === 'openrocket');
  const rocketN = kid(root, 'rocket');
  if (!rocketN) throw new Error('Not an OpenRocket file: no <rocket> element.');
  let supported = true;
  const problems: string[] = [];
  const bad = (msg: string) => { problems.push(msg); supported = false; };
  /** How a parachute (or one of its per-configuration settings) opens. */
  const deployFrom = (n: N): Parachute['deploy'] => {
    const ev = str(n, 'deployevent') ?? 'ejection', delay = num(n, 'deploydelay');
    if (ev === 'ejection') return { event: 'ejection', value: 0 };
    if (ev === 'apogee') return delay > 0 ? { event: 'delay', value: delay } : { event: 'apogee', value: 0 };
    if (ev === 'altitude') return { event: 'altitude', value: num(n, 'deployaltitude', 200) };
    if (ev === 'launch') return { event: 'timer', value: delay };
    if (ev === 'lowerstageseparation') return { event: 'separation', value: 0 };
    warnings.push(`Parachute deploy setting "${ev}" is not supported; it opens at motor ejection instead.`);
    return { event: 'ejection', value: 0 };
  };
  /** How many motors a cluster holds: "single", "double", "3-ring", "9-star" and so on. */
  const clusterOf = (n: N): number => {
    const t = str(n, 'clusterconfiguration') ?? 'single';
    if (t === 'single') return 1;
    if (t === 'double') return 2;
    const m = /^(\d+)-/.exec(t);
    return m ? Math.min(Math.max(parseInt(m[1]!, 10), 1), 12) : 1;
  };
  const chuteConfigs: OrkConfigData['chutes'] = [];
  const setNodes: Array<{ node: N; set: StrapOn }> = [];
  const setIds = new Map<N, string>();
  // OpenRocket numbers stages, and sets of boosters, in the order they appear
  const stageNumber = new Map<N, number>();
  { let k = 0; const visit = (node: N): void => { for (const c of node.kids) { if (c.tag === 'stage' || c.tag === 'parallelstage' || c.tag === 'boosterset') stageNumber.set(c, k++); visit(c); } }; visit(rocketN); }

  const stages = kids(kid(rocketN, 'subcomponents'), 'stage');
  if (stages.length === 0) throw new Error('This OpenRocket file has no stage in it.');
  const stageNodes = stages;

  // ---- first pass: parents with possibly-auto radii ----
  interface Draft { node: N; parent: Parent; stage: number }
  const auto: Array<{ parent: Parent; field: 'baseDiameter' | 'outerDiameter' | 'foreDiameter' | 'aftDiameter'; r?: number; cached?: number }> = [];
  /** The body parts (nose cones, tubes, transitions) listed in a stage, or in a set of boosters or pods. */
  const makeParents = (compNodes: N[], stage: number): Draft[] => {
  const drafts: Draft[] = [];
  for (const node of compNodes) {
    if (node.tag === 'nosecone') {
      const nose = makeComponent('nose') as NoseCone;
      const shapeName = str(node, 'shape') ?? 'ogive';
      nose.shape = SHAPE_NAMES[shapeName] ?? 'ogive';
      if (!SHAPE_NAMES[shapeName]) warnings.push(`Nose shape "${shapeName}" is not supported; drawn as an ogive.`);
      nose.param = num(node, 'shapeparameter', defaultShapeParam(nose.shape));
      nose.name = str(node, 'name') ?? 'Nose cone';
      nose.length = num(node, 'length', 0.1);
      if (str(node, 'thickness') === 'filled') { nose.filled = true; nose.thickness = 0.002; } else nose.thickness = num(node, 'thickness', 0.002);
      const sh = shoulderOf(node, 'aft'); if (sh) nose.aftShoulder = sh;
      applyCommon(node, nose);
      nose.density = density(node); nose.finish = finishOf(node);
      const r = radiusOf(node, 'aftradius');
      if (ovr(node) !== undefined) nose.massOverride = ovr(node);
      drafts.push({ node, parent: nose, stage }); auto.push({ parent: nose, field: 'baseDiameter', r, cached: cachedRadius(node, 'aftradius') });
    } else if (node.tag === 'bodytube') {
      const t = makeComponent('tube') as Extract<Parent, { type: 'tube' }>;
      t.name = str(node, 'name') ?? 'Body tube'; t.length = num(node, 'length', 0.2); t.thickness = num(node, 'thickness', 0.0005);
      t.density = density(node); t.finish = finishOf(node);
      if (ovr(node) !== undefined) t.massOverride = ovr(node);
      applyCommon(node, t);
      drafts.push({ node, parent: t, stage }); auto.push({ parent: t, field: 'outerDiameter', r: radiusOf(node, 'radius'), cached: cachedRadius(node, 'radius') });
    } else if (node.tag === 'transition') {
      const t = makeComponent('transition') as Extract<Parent, { type: 'transition' }>;
      t.name = str(node, 'name') ?? 'Transition'; t.length = num(node, 'length', 0.05); t.thickness = num(node, 'thickness', 0.002);
      t.density = density(node); t.finish = finishOf(node);
      if (ovr(node) !== undefined) t.massOverride = ovr(node);
      const tshape = str(node, 'shape') ?? 'conical';
      if (SHAPE_NAMES[tshape] && SHAPE_NAMES[tshape] !== 'conical') { t.shape = SHAPE_NAMES[tshape]; t.param = num(node, 'shapeparameter', defaultShapeParam(t.shape)); }
      else if (!SHAPE_NAMES[tshape]) warnings.push(`Transition shape "${tshape}" is not supported; drawn as a straight cone.`);
      if (str(node, 'clipped') === 'true' && t.shape && ['ellipsoid', 'power', 'haack'].includes(t.shape)) warnings.push(`${t.name} is clipped in OpenRocket (the curve starts part-way along); here the whole curve is used.`);
      if (str(node, 'thickness') === 'filled') t.filled = true;
      const fs = shoulderOf(node, 'fore'), as = shoulderOf(node, 'aft'); if (fs) t.foreShoulder = fs; if (as) t.aftShoulder = as;
      applyCommon(node, t);
      drafts.push({ node, parent: t, stage });
      auto.push({ parent: t, field: 'foreDiameter', r: radiusOf(node, 'foreradius'), cached: cachedRadius(node, 'foreradius') }, { parent: t, field: 'aftDiameter', r: radiusOf(node, 'aftradius'), cached: cachedRadius(node, 'aftradius') });
    } else if (['stage', 'name', 'id', 'subcomponents'].includes(node.tag)) {
      /* ignore */
    } else if (node.tag in UNSUPPORTED) bad(unsupportedMsg(node.tag));
    else warnings.push(`Left out: ${node.tag} (not modelled by Trajectory).`);
  }
  return drafts;
  };

  // Resolve "auto" radii the way OpenRocket does: from the neighbouring parts, starting from the ones with a stated radius. The number
  // cached beside "auto" is only a last resort, because it can be out of date.
  const resolveAutos = (drafts: Draft[]) => {
  const mine = auto.filter((q) => drafts.some((d) => d.parent === q.parent));
  const radiusAt = (p: Parent, end: 'fore' | 'aft'): number | undefined => {
    const e = mine.filter((q) => q.parent === p);
    const pick = e.find((q) => (end === 'aft' ? ['baseDiameter', 'outerDiameter', 'aftDiameter'] : ['outerDiameter', 'foreDiameter']).includes(q.field) && q.r !== undefined);
    return pick?.r;
  };
  for (let progress = true; progress;) {
    progress = false;
    drafts.forEach((d, i) => {
      for (const q of mine.filter((x) => x.parent === d.parent && x.r === undefined)) {
        // fore radius <- previous aft radius ; aft/base/outer radius <- next fore radius, else previous aft radius
        let r = q.field === 'foreDiameter' ? (drafts[i - 1] ? radiusAt(drafts[i - 1]!.parent, 'aft') : undefined) : (drafts[i + 1] ? radiusAt(drafts[i + 1]!.parent, 'fore') : undefined);
        r ??= drafts[i - 1] ? radiusAt(drafts[i - 1]!.parent, 'aft') : undefined;
        if (r !== undefined) { q.r = r; progress = true; }
      }
    });
  }
  for (const q of mine) {
    q.r ??= q.cached ?? 0.0125;
    (q.parent as unknown as Record<string, number>)[q.field] = q.r * 2;
  }
  };

  // ---- second pass: children ----
  interface MountDraft { parent: Parent; node: N; tubeEnd: number; overhang: number; stage: number; inSet: boolean; cluster: number }
  const mounts: MountDraft[] = [];
  const radiusOfBody = (q: Parent) => (q.type === 'tube' ? q.outerDiameter / 2 : q.type === 'nose' ? q.baseDiameter / 2 : Math.max(q.foreDiameter, q.aftDiameter) / 2);
  const fillChildren = (drafts: Draft[], startX: number, inSet: boolean) => {
  let xCursor = startX;
  for (const d of drafts) {
    const parent = d.parent;
    const L = parent.length;
    const parentInnerR = parent.type === 'tube' ? parent.outerDiameter / 2 - parent.thickness : parent.type === 'nose' ? parent.baseDiameter / 2 - parent.thickness : Math.min(parent.foreDiameter, parent.aftDiameter) / 2 - parent.thickness;

    const sub = kid(d.node, 'subcomponents')?.kids ?? [];
    const innerTubes = sub.filter((s) => s.tag === 'innertube');
    /** A parachute from the file, with the ways it opens in each flight configuration. */
    const makeChute = (c: N, name: string, pl: { anchor: 'top' | 'bottom'; offset: number }, plen: number): Parachute => {
      const pc = makeComponent('parachute') as Parachute;
      const dia = num(c, 'diameter', 0.3);
      const cdTxt = str(c, 'cd') ?? 'auto';
      const surf = density(c) ?? 0.067;
      const lineRho = density(c, 'linematerial') ?? 0.0018;
      const m = Math.PI * (dia / 2) ** 2 * surf + num(c, 'linecount', 6) * num(c, 'linelength', dia) * lineRho;
      const deploy = deployFrom(c);
      const byConfig: Record<string, Parachute['deploy']> = {};
      for (const dc of kids(c, 'deploymentconfiguration')) byConfig[dc.attrs.configid ?? ''] = deployFrom(dc);
      if (Object.keys(byConfig).length) chuteConfigs.push({ chuteId: pc.id, base: deploy, byConfig });
      Object.assign(pc, { name, diameter: dia, cd: cdTxt === 'auto' ? 0.8 : parseFloat(cdTxt) || 0.8, packedLength: plen, deploy, ...pl });
      // the canopy cloth, the shroud lines and their weights, so the weight comes out as OpenRocket's does
      pc.surfaceDensity = surf; pc.lineCount = Math.round(num(c, 'linecount', 6)); pc.lineLength = num(c, 'linelength', dia); pc.lineDensity = lineRho;
      void m;
      if (c.tag === 'streamer') {
        // a streamer: a strip, with OpenRocket's own drag formula (so no canopy, no lines)
        Object.assign(pc, { shape: 'streamer' as const, stripLength: num(c, 'striplength', 0.5), stripWidth: num(c, 'stripwidth', 0.05), surfaceDensity: density(c) ?? 0.035 });
        delete pc.lineCount; delete pc.lineLength; delete pc.lineDensity;
      }
      if (ovr(c) !== undefined) pc.massOverride = ovr(c);
      applyCommon(c, pc);
      return pc;
    };

    /**
     * What sits inside a tube coupler or an inner tube (rings, bulkheads, smaller couplers and tubes, engine blocks): only its mass counts.
     * Each is placed by its top edge, measured down from the top of the body part that holds the whole stack.
     */
    const internals = (host: N, hostLen: number, hostTop: number, hostInnerR: number, depth: number): void => {
      const subs = kid(host, 'subcomponents')?.kids ?? [];
      const sibling = subs.find((q) => q.tag === 'innertube');
      for (const e of subs) {
        const thin = e.tag === 'bulkhead' || e.tag === 'centeringring' || e.tag === 'engineblock';
        const packed = e.tag === 'parachute' || e.tag === 'streamer' || e.tag === 'masscomponent' || e.tag === 'shockcord';
        const el = packed ? num(e, 'packedlength', e.tag === 'masscomponent' ? 0.02 : 0.05) : num(e, 'length', thin ? 0.002 : 0.07);
        const ep = posOf(e);
        const top = hostTop + (ep.method === 'bottom' ? hostLen - el + ep.value : ep.method === 'middle' ? hostLen / 2 + ep.value - el / 2 : ep.value);
        const at = { anchor: 'top' as const, offset: top };
        const nm = str(e, 'name') ?? e.tag;
        if (e.tag === 'engineblock') {
          const eth = num(e, 'thickness', 0.003);
          parent.children.push(mass(nm, ringMass(hostInnerR, hostInnerR - eth, el, density(e) ?? 680), el, hostInnerR * 2, at, ovr(e)));
        } else if (e.tag === 'centeringring' || e.tag === 'bulkhead') {
          const ro = radiusOf(e, 'outerradius') ?? hostInnerR;
          const ri = e.tag === 'bulkhead' ? 0 : (radiusOf(e, 'innerradius') ?? (sibling ? num(sibling, 'outerradius') : 0));
          parent.children.push(mass(nm, ringMass(ro, ri, el, density(e) ?? 680), el, ro * 2, at, ovr(e)));
        } else if (e.tag === 'tubecoupler') {
          const ro = radiusOf(e, 'outerradius') ?? hostInnerR, th = num(e, 'thickness', 0.001);
          parent.children.push(mass(nm, ringMass(ro, Math.max(ro - th, 0), el, density(e) ?? 680), el, ro * 2, at, ovr(e)));
          if (depth < 4) internals(e, el, top, Math.max(ro - th, 0), depth + 1);
        } else if (e.tag === 'innertube') {
          const ro = num(e, 'outerradius'), th = num(e, 'thickness');
          const cl = clusterOf(e);
          parent.children.push(mass(nm, ringMass(ro, ro - th, el, density(e) ?? 680) * cl, el, ro * 2, at, ovr(e)));
          if (depth < 4) internals(e, el, top, ro - th, depth + 1);
          const mm = kid(e, 'motormount');
          if (mm) mounts.push({ parent, node: mm, tubeEnd: top + el - L, overhang: num(mm, 'overhang'), stage: d.stage, inSet, cluster: cl });
        } else if (e.tag === 'parachute' || e.tag === 'streamer') {
          parent.children.push(makeChute(e, nm, at, el));
        } else if (e.tag === 'masscomponent') {
          parent.children.push(mass(nm, num(e, 'mass'), el, num(e, 'packedradius', 0.01) * 2, at, ovr(e)));
        } else if (e.tag === 'shockcord') {
          parent.children.push(mass(nm, num(e, 'cordlength') * (density(e) ?? 0.0018), el, num(e, 'packedradius', 0.006) * 2, at, ovr(e)));
        } else warnings.push(`Left out: ${e.tag} inside the motor tube (not modelled).`);
      }
    };

    for (const c of sub) {
      const p = posOf(c);
      const name = str(c, 'name') ?? c.tag;
      switch (c.tag) {
        case 'trapezoidfinset': case 'ellipticalfinset': case 'freeformfinset': {
          const f = makeComponent('fins') as Extract<Child, { type: 'fins' }>;
          const xs = c.tag === 'freeformfinset' ? kids(kid(c, 'finpoints'), 'point').map((q) => [Number(q.attrs.x), Number(q.attrs.y)] as [number, number]).filter((q) => Number.isFinite(q[0]) && Number.isFinite(q[1])) : [];
          const base = { name, count: Math.round(num(c, 'fincount', 3)), thickness: num(c, 'thickness', 0.002), density: density(c), finish: finishOf(c) };
          const cross = str(c, 'crosssection');
          const rotation = num(c, 'rotation', 0);
          if (c.tag === 'trapezoidfinset') {
            Object.assign(f, base, { rootChord: num(c, 'rootchord'), tipChord: num(c, 'tipchord'), span: num(c, 'height'), sweep: num(c, 'sweeplength') });
          } else if (c.tag === 'ellipticalfinset') {
            Object.assign(f, base, { shape: 'elliptical', rootChord: num(c, 'rootchord'), span: num(c, 'height'), tipChord: 0, sweep: 0 });
          } else {
            // OpenRocket lists the corners from the front of the root, round the fin, to the back of the root
            const first = xs[0], last = xs[xs.length - 1];
            if (xs.length < 3 || !first || !last) { bad('A freeform fin with too few corners was left out.'); break; }
            const inner = xs.slice(1, -1).map(([x, y]) => [x - first[0], y] as [number, number]).reverse();
            Object.assign(f, base, { shape: 'freeform', rootChord: last[0] - first[0], points: inner, span: Math.max(...inner.map((q) => q[1])), tipChord: 0, sweep: 0 });
          }
          if (cross === 'square' || cross === 'rounded' || cross === 'airfoil') f.crossSection = cross;
          if (Math.abs(rotation) > 1e-6) f.angle = rotation;
          Object.assign(f, place(p, L, xCursor, f.rootChord));
          if (Math.abs(num(c, 'cant')) > 1e-6) { f.cant = num(c, 'cant'); warnings.push('Fin cant is kept and drawn, but the flight has no roll, so spin is not simulated (OpenRocket uses it only for roll too).'); }
          if (ovr(c) !== undefined) f.massOverride = ovr(c);
          if (num(c, 'tabheight') > 0 && num(c, 'tablength') > 0) { f.tabHeight = num(c, 'tabheight'); f.tabLength = num(c, 'tablength'); f.tabShift = num(c, 'tabposition'); }
          if (num(c, 'filletradius') > 0) { f.filletRadius = num(c, 'filletradius'); }
          applyCommon(c, f);
          parent.children.push(f);
          break;
        }
        case 'tubefinset': {
          const t = makeComponent('tubefins') as Extract<Child, { type: 'tubefins' }>;
          const n = Math.max(2, Math.round(num(c, 'fincount', 3)));
          const radiusTxt = str(c, 'radius');
          const bodyR = parent.type === 'tube' ? parent.outerDiameter / 2 : parent.type === 'nose' ? parent.baseDiameter / 2 : parent.aftDiameter / 2;
          const sinv = Math.sin(Math.PI / n);
          const r = radiusTxt && radiusTxt !== 'auto' && Number.isFinite(Number(radiusTxt)) ? Number(radiusTxt) : (bodyR * sinv) / (1 - sinv); // auto: tubes touching the body and each other
          const len = num(c, 'length', 0.07);
          Object.assign(t, { name, count: n, length: len, outerDiameter: r * 2, thickness: num(c, 'thickness', 0.0005), density: density(c), finish: finishOf(c), ...place(p, L, xCursor, len) });
          if (Math.abs(num(c, 'rotation', 0)) > 1e-6) t.angle = num(c, 'rotation', 0);
          if (ovr(c) !== undefined) t.massOverride = ovr(c);
          applyCommon(c, t);
          parent.children.push(t);
          break;
        }
        case 'launchlug': {
          const l = makeComponent('lug') as Extract<Child, { type: 'lug' }>;
          const len = num(c, 'length', 0.03);
          Object.assign(l, { name, length: len, outerDiameter: num(c, 'radius', 0.003) * 2, thickness: num(c, 'thickness', 0.001), density: density(c), ...place(p, L, xCursor, len) });
          if (ovr(c) !== undefined) l.massOverride = ovr(c);
          applyCommon(c, l);
          parent.children.push(l);
          break;
        }
        case 'parachute':
        case 'streamer': {
          const plen = num(c, 'packedlength', 0.05);
          parent.children.push(makeChute(c, name, place(p, L, xCursor, plen), plen));
          break;
        }
        case 'shockcord': {
          const len = num(c, 'packedlength', 0.05);
          parent.children.push(mass(name, num(c, 'cordlength') * (density(c) ?? 0.0018), len, (num(c, 'packedradius', 0.006)) * 2, place(p, L, xCursor, len), ovr(c)));
          break;
        }
        case 'masscomponent': {
          const len = num(c, 'packedlength', 0.02);
          const mo = mass(name, num(c, 'mass'), len, num(c, 'packedradius', 0.01) * 2, place(p, L, xCursor, len), ovr(c));
          const kind = { payload: 'payload', deployment: 'recovery', altimeter: 'altimeter', flightcomputer: 'computer', battery: 'battery', ballast: 'ballast' }[str(c, 'masscomponenttype') ?? ''];
          if (kind) mo.kind = kind;
          applyCommon(c, mo);
          parent.children.push(mo);
          break;
        }
        case 'centeringring': case 'bulkhead': case 'tubecoupler': {
          const len = num(c, 'length', 0.002);
          const ro = radiusOf(c, 'outerradius') ?? parentInnerR;
          const ri = c.tag === 'bulkhead' ? 0 : (radiusOf(c, 'innerradius') ?? (innerTubes[0] ? num(innerTubes[0], 'outerradius') : 0));
          const rho = density(c) ?? 680;
          const m = c.tag === 'tubecoupler' ? ringMass(ro, Math.max(ro - num(c, 'thickness', 0.001), 0), len, rho) : ringMass(ro, ri, len, rho);
          const cpl = place(p, L, xCursor, len);
          parent.children.push(mass(name, m, len, ro * 2, cpl, ovr(c)));
          if (c.tag === 'tubecoupler') internals(c, len, cpl.anchor === 'top' ? cpl.offset : L - len - cpl.offset, Math.max(ro - num(c, 'thickness', 0.001), 0), 1);
          break;
        }
        case 'railbutton': {
          const cnt = Math.max(1, Math.round(num(c, 'instancecount', 1)));
          const od = num(c, 'outerdiameter', 0.01), idm = num(c, 'innerdiameter', 0.005);
          const bh = num(c, 'baseheight', 0.002), fh = num(c, 'flangeheight', 0.002);
          const b = makeComponent('railbutton') as Extract<Child, { type: 'railbutton' }>;
          Object.assign(b, { name, count: cnt, separation: num(c, 'instanceseparation', 0.1), outerDiameter: od, innerDiameter: idm, baseHeight: bh, flangeHeight: fh, height: Math.max(num(c, 'height', bh + fh), bh + fh), ...(num(c, 'screwheight') > 0 ? { screwHeight: num(c, 'screwheight') } : {}), density: density(c), finish: finishOf(c), ...place(p, L, xCursor, od) });
          // the file's own weight is the total for every button
          const each = ovr(c);
          if (each !== undefined) b.massOverride = each * cnt;
          parent.children.push(b);
          break;
        }
        case 'innertube': {
          const len = num(c, 'length', 0.07), ro = num(c, 'outerradius'), th = num(c, 'thickness');
          const pl = place(p, L, xCursor, len);
          const cl = clusterOf(c);
          parent.children.push(mass(name, ringMass(ro, ro - th, len, density(c) ?? 680) * cl, len, ro * 2, pl, ovr(c)));
          const tubeTop = pl.anchor === 'top' ? pl.offset : L - len - pl.offset;
          internals(c, len, tubeTop, ro - th, 1);
          const mm = kid(c, 'motormount');
          if (mm) mounts.push({ parent, node: mm, tubeEnd: pl.anchor === 'bottom' ? -pl.offset : (pl.offset + len) - L, overhang: num(mm, 'overhang'), stage: d.stage, inSet, cluster: cl });
          break;
        }
        case 'parallelstage': case 'boosterset': case 'podset': {
          // strap-on boosters (they let go after their motors burn out) and pods (they stay on)
          const pod = c.tag === 'podset';
          const subDrafts = makeParents(kid(c, 'subcomponents')?.kids ?? [], d.stage);
          if (!subDrafts.length) { warnings.push(`${name} has no body parts and was left out.`); break; }
          resolveAutos(subDrafts);
          const set: StrapOn = makeStrapOn(pod ? 'pod' : 'booster', 0.025);
          set.name = name; set.components = subDrafts.map((sd) => sd.parent);
          set.count = Math.min(Math.max(Math.round(num(c, 'instancecount', 1)), 1), 12);
          set.separationDelay = pod ? 0 : Math.max(num(c, 'separationdelay', 0), 0);
          const subLen = subDrafts.reduce((t, sd) => t + sd.parent.length, 0);
          const own = Math.max(...set.components.map(radiusOfBody));
          const rm = kid(c, 'radiusoffset'), rv = Number.parseFloat(rm?.text ?? '0') || 0, how = rm?.attrs.method ?? 'free';
          const hostR = radiusOfBody(parent);
          set.radialOffset = how === 'surface' ? hostR + own : how === 'relative' ? rv + hostR + own : how === 'coaxial' ? 0 : rv;
          const ang = Number.parseFloat(kid(c, 'angleoffset')?.text ?? '0') || 0;
          if (Math.abs(ang) > 1e-6) set.angle = ang;
          Object.assign(set, place(p, L, xCursor, subLen));
          if (inSet) { warnings.push(`${name} sits on another set of boosters or pods, which is not supported: it was left out.`); break; }
          fillChildren(subDrafts, 0, true);
          parent.children.push(set);
          setIds.set(c, set.id);
          if (!pod) setNodes.push({ node: c, set });
          break;
        }
        default:
          if (c.tag in UNSUPPORTED) bad(unsupportedMsg(c.tag));
          else if (c.tag !== 'name' && c.tag !== 'id') warnings.push(`Left out: ${c.tag} (not modelled by Trajectory).`);
      }
    }
    // a body tube can hold the motor itself, with no inner tube (small model rockets)
    const ownMount = kid(d.node, 'motormount');
    if (ownMount && parent.type === 'tube' && !mounts.some((m) => m.parent === parent)) mounts.push({ parent, node: ownMount, tubeEnd: 0, overhang: num(ownMount, 'overhang'), stage: d.stage, inSet, cluster: 1 });
    xCursor += L;
  }
  };

  // ---- build every stage ----
  const stageDrafts = stageNodes.map((sn, k) => makeParents(kid(sn, 'subcomponents')?.kids ?? [], k));
  const allDrafts = stageDrafts.flat();
  resolveAutos(allDrafts);
  fillChildren(allDrafts, 0, false);

  // ---- motors ----
  const mountConfigs: OrkImport['mountConfigs'] = [];
  /** When a motor lights: OpenRocket's "automatic" is at launch for the bottom stage and boosters, and when the stage below lets go for an upper stage. */
  const ignitionOf = (n: N | undefined, mt: MountDraft): MotorMount['ignition'] => {
    const ev = str(n, 'ignitionevent'), idelay = Math.max(num(n, 'ignitiondelay', 0), 0);
    const usual: 'launch' | 'separation' = mt.inSet || mt.stage === stageNodes.length - 1 ? 'launch' : 'separation';
    if (ev === 'never') return { after: 'never', delay: 0 };
    const after: 'launch' | 'separation' = ev === 'launch' ? 'launch' : ev === 'ejectioncharge' || ev === 'burnout' ? 'separation' : usual;
    return (ev && ev !== 'automatic') || idelay > 0 ? { after, delay: idelay } : undefined;
  };
  for (const mt of mounts) {
    const byConfig: Record<string, OrkMotorConfig> = {};
    const motorNodes = kids(mt.node, 'motor');
    const base = ignitionOf(mt.node, mt);
    for (const m of motorNodes) {
      const id = m.attrs.configid ?? '';
      const own = kids(mt.node, 'ignitionconfiguration').find((q) => q.attrs.configid === id);
      const ignition = own ? ignitionOf(own, mt) : base;
      byConfig[id] = { maker: str(m, 'manufacturer') ?? '', designation: str(m, 'designation') ?? '', delay: num(m, 'delay', 5), ...(ignition ? { ignition } : {}) };
    }
    const mm = makeComponent('motor') as MotorMount;
    mm.anchor = 'bottom';
    mm.offset = -(mt.tubeEnd + mt.overhang);
    if (motorNodes[0]) { mm.motorDiameter = num(motorNodes[0], 'diameter', 0.018); mm.motorLength = num(motorNodes[0], 'length', 0.07); }
    if (mt.cluster > 1) mm.cluster = mt.cluster;
    mt.parent.children.push(mm);
    mountConfigs.push({ mountId: mm.id, byConfig });
  }
  if (!mounts.length) warnings.push('No motor tube with a motor was found, so no flight can be simulated until you pick a motor.');
  const configs = mountConfigs[0]?.byConfig ?? {};
  const mountDefaultCfg = kids(rocketN, 'motorconfiguration').find((k) => k.attrs.default === 'true')?.attrs.configid ?? Object.keys(configs)[0];

  const rocket: Rocket = {
    id: uid(), name: str(rocketN, 'name') ?? 'Imported rocket',
    stages: stageNodes.map((sn, k) => ({
      id: uid(), name: str(sn, 'name') ?? (k === 0 ? 'Sustainer' : `Stage ${k + 1}`), components: stageDrafts[k]!.map((d) => d.parent),
      ...(k > 0 ? { separationDelay: 0 } : {}),
    })),
  };

  // ---- settings that differ by flight configuration ----
  const sepOf = (n: N | undefined): OrkSeparation => ({ event: str(n, 'separationevent') ?? 'burnout', delay: Math.max(num(n, 'separationdelay', 0), 0) });
  const stageIdOf = new Map<N, string>(stageNodes.map((sn, k) => [sn, rocket.stages[k]!.id]));
  const config: OrkConfigData = {
    configIds: kids(rocketN, 'motorconfiguration').map((q) => q.attrs.configid ?? ''),
    inactive: {},
    stageNumbers: [],
    chutes: chuteConfigs,
    separations: [],
  };
  for (const mcn of kids(rocketN, 'motorconfiguration')) {
    const off = kids(mcn, 'stage').filter((q) => q.attrs.active === 'false').map((q) => parseInt(q.attrs.number ?? '', 10)).filter(Number.isFinite);
    if (off.length) config.inactive[mcn.attrs.configid ?? ''] = off;
  }
  for (const [node, number] of stageNumber) {
    const stageId = stageIdOf.get(node), strapOnId = setIds.get(node);
    if (stageId) config.stageNumbers.push({ number, stageId }); else if (strapOnId) config.stageNumbers.push({ number, strapOnId });
  }
  stageNodes.forEach((sn, k) => {
    if (k === 0) return;
    const byConfig: Record<string, OrkSeparation> = {};
    for (const q of kids(sn, 'separationconfiguration')) byConfig[q.attrs.configid ?? ''] = sepOf(q);
    config.separations.push({ stageId: rocket.stages[k]!.id, base: sepOf(sn), byConfig });
  });
  for (const { node, set } of setNodes) {
    const byConfig: Record<string, OrkSeparation> = {};
    for (const q of kids(node, 'separationconfiguration')) byConfig[q.attrs.configid ?? ''] = sepOf(q);
    config.separations.push({ strapOnId: set.id, base: sepOf(node), byConfig });
  }
  for (const sp of config.separations) for (const e of [sp.base, ...Object.values(sp.byConfig)]) {
    if (['launch', 'altitude'].includes(e.event)) warnings.push(`A stage lets go "${e.event}" in OpenRocket; here it lets go when its motor has burned out.`);
  }

  // ---- simulation settings stored in the file ----
  const sims: OrkSimSpec[] = kids(kid(root, 'simulations'), 'simulation').map((s) => {
    const cond = kid(s, 'conditions');
    // the rod's direction is in degrees and the wind's in radians, both as compass bearings; the wind's is where it comes from
    const intoWind = str(cond, 'launchintowind') !== 'false', off = num(cond, 'launchroddirection', 90) - (num(cond, 'winddirection', Math.PI / 2) * 180) / Math.PI;
    return {
      name: str(s, 'name') ?? 'Simulation', configId: str(cond, 'configid') ?? '', railLength: num(cond, 'launchrodlength', 1),
      launchAngle: num(cond, 'launchrodangle', 0), launchDirection: intoWind ? 0 : Math.round((((off % 360) + 360) % 360) * 10) / 10 % 360, windSpeed: num(cond, 'windaverage', 0), launchAltitude: num(cond, 'launchaltitude', 0),
    };
  });

  // a whole-stage mass override (with sub-components) rescales every non-motor component, keeping the mass distribution
  const stageOverride = ovr(stageNodes[0]) ?? ovr(rocketN);
  const overridesSub = (str(stageNodes[0], 'overridesubcomponentsmass') ?? str(rocketN, 'overridesubcomponentsmass')) === 'true';
  if (stageOverride !== undefined && overridesSub) {
    const a = analyze(rocket);
    const dry = a.parts.filter((p) => p.type !== 'motor').reduce((t, p) => t + p.mass, 0);
    const k = dry > 0 ? stageOverride / dry : 1;
    const scale = (c: { id: string; massOverride?: number }) => { const part = a.parts.find((q) => q.id === c.id); if (part) c.massOverride = part.mass * k; };
    for (const p of rocket.stages[0]!.components) { scale(p); for (const c of p.children) if (c.type !== 'motor') scale(c); }
  }

  if (!config.configIds.length) config.configIds = [...new Set(mountConfigs.flatMap((mc) => Object.keys(mc.byConfig)))];
  const configNames = new Map(kids(rocketN, 'motorconfiguration').map((q) => [q.attrs.configid ?? '', str(q, 'name') ?? '']));
  const configList = config.configIds.map((id) => {
    const here = mountConfigs.map((mc) => mc.byConfig[id]).filter((c): c is OrkMotorConfig => !!c);
    const motors = here.map((c) => `${c.designation}${c.ignition?.after === 'never' ? ' (not lit)' : ''}`);
    const named = configNames.get(id);
    const own = named && !/^\[.*\]$/.test(named) ? `${named}: ` : ''; // OpenRocket's own names for a plain configuration are just the motor list in brackets
    const label = motors.length ? `${own}${[...new Set(motors)].join(' + ')}${mountConfigs.length === 1 && here[0] ? `, ${here[0].delay} s ejection delay` : ''}` : `${own}no motors`;
    return { id, label, inCatalog: here.every((c) => !!findCatalogMotor(c)) };
  });
  const out: OrkImport = { rocket, designName: rocket.name, supported, problems: [...new Set(problems)], warnings: [...new Set(warnings)], configs, sims, mountConfigs, config, configList };
  if (mountDefaultCfg) out.defaultConfig = mountDefaultCfg;
  if (mountDefaultCfg) applyConfig(rocket, out, mountDefaultCfg, { keepInactive: true });
  out.warnings = [...new Set(warnings)];
  return out;
}

const MAKER_ALIASES: Record<string, string> = { 'Cesaroni Technology': 'Cesaroni', 'Cesaroni Technology Inc.': 'Cesaroni', 'Aerotech': 'AeroTech', 'AeroTech': 'AeroTech', 'Estes': 'Estes', 'Quest': 'Quest', 'Loki Research': 'Loki', 'Apogee': 'Apogee' };

/** Find a catalog motor for an OpenRocket motor entry (maker + designation such as "C6" or "F32T"). */
export function findCatalogMotor(cfg: OrkMotorConfig): Motor | undefined {
  const maker = MAKER_ALIASES[cfg.maker] ?? cfg.maker;
  const des = cfg.designation.replace(/\s+/g, '');
  const exact = MOTORS.find((m) => m.maker === maker && m.name === des);
  if (exact) return exact;
  const stripped = des.replace(/[A-Za-z]+$/, '');
  return MOTORS.find((m) => m.maker === maker && (m.name === stripped || m.name.replace(/[A-Za-z]+$/, '') === stripped));
}

/** Apply an imported motor configuration (motor + ejection delay) to one motor mount (the first one unless a mount id is given). Returns false if the motor is unknown. */
export function configureMotor(r: Rocket, cfg: OrkMotorConfig, mountId?: string): boolean {
  const mount = motorMounts(r).find((m) => !mountId || m.mount.id === mountId)?.mount;
  const motor = findCatalogMotor(cfg);
  if (!mount || !motor) return false;
  const keepOffset = mount.offset;
  applyMotor(mount, motor);
  mount.offset = keepOffset;
  mount.delay = cfg.delay;
  return true;
}

const clearMotor = (m: MotorMount): void => {
  delete m.motorId; delete m.ignition; delete m.delay;
  m.designation = 'None'; m.loadedMass = 0; m.propellantMass = 0;
};

/** Where in the rocket a part with this id is, if it still is. */
function findPart(r: Rocket, id: string): Child | undefined {
  for (const st of r.stages) for (const p of st.components) for (const c of p.children) {
    if (c.id === id) return c;
    if (c.type === 'strapon') for (const sp of c.components) for (const k of sp.children) if (k.id === id) return k;
  }
  return undefined;
}

/**
 * Put one flight configuration on the rocket: its motors, when they light, how the parachutes open, when each stage and set of boosters lets go,
 * and which stages are switched off. Returns false if a motor of the configuration is not in the catalogue.
 */
export function applyConfig(r: Rocket, imp: Pick<OrkImport, 'mountConfigs' | 'config'>, configId: string, opt: { keepInactive?: boolean } = {}): boolean {
  const cd = imp.config;
  const known = !!cd && cd.configIds.includes(configId);
  // stages switched off in this configuration are not part of the rocket that flies
  if (cd && !opt.keepInactive) {
    const stageIds = new Set<string>(), setIds = new Set<string>();
    for (const number of cd.inactive[configId] ?? []) {
      const q = cd.stageNumbers.find((x) => x.number === number);
      if (q?.stageId) stageIds.add(q.stageId);
      if (q?.strapOnId) setIds.add(q.strapOnId);
    }
    if (stageIds.size || setIds.size) {
      r.stages = r.stages.filter((st) => !stageIds.has(st.id));
      for (const st of r.stages) for (const p of st.components) p.children = p.children.filter((c) => !(c.type === 'strapon' && setIds.has(c.id)));
    }
  }
  let ok = true;
  const present = motorMounts(r);
  for (const mc of imp.mountConfigs) {
    const found = present.find((m) => m.mount.id === mc.mountId);
    if (!found) continue;
    const cfg = mc.byConfig[configId] ?? (known ? undefined : Object.values(mc.byConfig)[0]);
    if (!cfg) { clearMotor(found.mount); continue; } // this configuration has no motor in this mount
    if (!configureMotor(r, cfg, mc.mountId)) { ok = false; continue; }
    if (cfg.ignition) found.mount.ignition = { ...cfg.ignition }; else delete found.mount.ignition;
  }
  if (!cd) return ok;
  for (const ch of cd.chutes) {
    const part = findPart(r, ch.chuteId);
    if (part?.type === 'parachute') part.deploy = { ...(ch.byConfig[configId] ?? ch.base) };
  }
  // when each stage and set of boosters lets go
  const mountsOf = (stageId: string | undefined, strapOnId: string | undefined) => motorMounts(r).filter((m) => (strapOnId ? m.strapOn?.id === strapOnId : !m.strapOn && r.stages[m.stageIndex]?.id === stageId));
  for (const sp of cd.separations) {
    const set = sp.strapOnId ? findPart(r, sp.strapOnId) : undefined;
    const target: Stage | StrapOn | undefined = set?.type === 'strapon' ? set : r.stages.find((st) => st.id === sp.stageId);
    if (!target) continue;
    const e = sp.byConfig[configId] ?? sp.base;
    delete target.neverSeparates;
    let delay = e.delay;
    if (e.event === 'never') target.neverSeparates = true;
    else if (e.event === 'ejection') delay += Math.max(0, ...mountsOf(sp.stageId, sp.strapOnId).filter((m) => m.mount.motorId).map((m) => m.mount.delay ?? 0));
    else if (e.event === 'upperignition' && sp.stageId) {
      // it lets go at the moment the stage above lights: carry that wait over to the let-go, and light the stage above at once
      const k = r.stages.findIndex((st) => st.id === sp.stageId);
      const above = k > 0 ? mountsOf(r.stages[k - 1]!.id, undefined).filter((m) => m.mount.motorId && m.mount.ignition?.after !== 'launch' && m.mount.ignition?.after !== 'never') : [];
      if (above.length) {
        const wait = Math.min(...above.map((m) => m.mount.ignition?.delay ?? 0));
        delay += wait;
        for (const m of above) m.mount.ignition = { after: 'separation', delay: (m.mount.ignition?.delay ?? 0) - wait };
      }
    }
    target.separationDelay = delay;
  }
  return ok;
}
