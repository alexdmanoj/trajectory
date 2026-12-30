/** Rocket component model. All dimensions are SI: metres, kilograms. */

export interface Material { id: string; name: string; density: number /* kg/m³ */; costPerKg: number /* USD */ }

export const MATERIALS: Material[] = [
  { id: 'cardboard', name: 'Cardboard (kraft tube)', density: 680, costPerKg: 8 },
  { id: 'balsa', name: 'Balsa', density: 170, costPerKg: 40 },
  { id: 'basswood', name: 'Basswood', density: 500, costPerKg: 25 },
  { id: 'birch-ply', name: 'Birch plywood', density: 630, costPerKg: 15 },
  { id: 'fiberglass', name: 'Fiberglass (G10)', density: 1850, costPerKg: 35 },
  { id: 'carbon', name: 'Carbon fiber', density: 1550, costPerKg: 120 },
  { id: 'aluminum', name: 'Aluminum', density: 2700, costPerKg: 8 },
  { id: 'abs', name: 'ABS plastic', density: 1050, costPerKg: 25 },
  { id: 'pla', name: 'PLA (3D printed)', density: 1240, costPerKg: 22 },
  { id: 'polystyrene', name: 'Polystyrene', density: 1050, costPerKg: 10 },
  { id: 'phenolic', name: 'Phenolic', density: 950, costPerKg: 30 },
];
export const getMaterial = (id: string): Material => MATERIALS.find((m) => m.id === id) ?? MATERIALS[0]!;
/** Density in kg/m³ of a component: its own override if set, otherwise its material preset. */
export const densityOf = (c: { material: string; density?: number }): number => c.density ?? getMaterial(c.material).density;

export type NoseShape = 'conical' | 'ogive' | 'ellipsoid' | 'parabolic' | 'power' | 'haack';
export type Anchor = 'top' | 'bottom';

/** Surface finish: sets skin-friction roughness (rough 500 µm … polished 2 µm). */
export type Finish = 'rough' | 'roughunfinished' | 'unfinished' | 'normal' | 'smooth' | 'optimum' | 'polished';
interface Base {
  id: string; name: string;
  /** paint colour for the drawing and the 3D model, such as "#e8470b"; missing means the standard colour */
  color?: string;
  /** Replaces the weight worked out from size and material. */
  massOverride?: number;
  /** Replaces the balance point of this part: distance from its top, m. */
  cgOverride?: number;
  /** Replaces the drag of this part: its own drag coefficient, measured against the rocket's cross-section. */
  cdOverride?: number;
  /** kg/m³, overrides the material preset (set by imports) */
  density?: number;
  finish?: Finish;
  /** A note for the person; changes nothing. */
  comment?: string;
}
/** A short tube on the end of a body part that slides into its neighbour (a nose cone's shoulder), with an optional cap. */
export interface Shoulder { length: number; diameter: number; thickness: number; capped?: boolean }

export interface NoseCone extends Base {
  type: 'nose'; shape: NoseShape; length: number; baseDiameter: number; thickness: number;
  /** parabolic: K (0–1); power: exponent n; haack: C (0 = LD-Haack/Von Kármán, 1/3 = LV-Haack). */
  param: number; material: string; children: Child[];
  /** A solid cone instead of a hollow shell. */
  filled?: boolean;
  /** A hole in the tip and a window in the side that make it whistle in flight. */
  whistle?: boolean;
  /** A box inside the base of the cone that holds a small altimeter (the Estes one), with its size (metres) and weight (kg). */
  altimeter?: boolean; altLength?: number; altWidth?: number; altThickness?: number; altMass?: number;
  /** The short tube at the base that slides into the body. */
  aftShoulder?: Shoulder;
}
export interface BodyTube extends Base {
  type: 'tube'; length: number; outerDiameter: number; thickness: number; material: string; children: Child[];
  /** A solid rod instead of a hollow tube. */
  filled?: boolean;
}
export interface Transition extends Base {
  type: 'transition'; length: number; foreDiameter: number; aftDiameter: number; thickness: number; material: string; children: Child[];
  /** The profile between the two widths; missing means a straight cone. */
  shape?: NoseShape;
  /** Shape parameter, as for a nose cone. */
  param?: number;
  filled?: boolean;
  foreShoulder?: Shoulder;
  aftShoulder?: Shoulder;
}
export type Parent = NoseCone | BodyTube | Transition;

interface Placed { anchor: Anchor; offset: number }
export type FinShape = 'trapezoid' | 'elliptical' | 'freeform';
/** Edge profile of a fin: a flat plate (square), a rounded leading edge, or a streamlined airfoil. Changes drag only. */
export type FinCrossSection = 'square' | 'rounded' | 'airfoil';
export interface FinSet extends Base, Placed {
  type: 'fins'; count: number; rootChord: number; tipChord: number; span: number; sweep: number; thickness: number; material: string;
  /** A tab on the root edge that goes inside the body (through-the-wall fins): how far along it runs, how deep it goes, and how far it is from the front of the root. */
  tabLength?: number; tabHeight?: number; tabShift?: number;
  /** Radius of the glue fillet along the root of each fin (adds weight, not drag). */
  filletRadius?: number;
  /** Outline. Missing means trapezoid (older saved designs). Elliptical uses rootChord and span only. */
  shape?: FinShape;
  /** Freeform outline: the vertices after the two root corners (0,0) and (rootChord,0), going from the trailing edge up and round to the leading edge. Metres: [along the body, out from it]. */
  points?: Array<[number, number]>;
  crossSection?: FinCrossSection; // missing means rounded
  /** Degrees each fin is twisted about its own root, as on a spin-stabilised rocket. Drawn and saved, but the flight has no roll, so it does not change the numbers (OpenRocket also uses it only for roll). */
  cant?: number;
  /** Degrees round the body of the first fin (0 = the same side as the launch lug would be if it sat on the first fin). */
  angle?: number;
  /**
   * What this is on a glider (see glider.ts and docs/GLIDING.md): the wing and the tailplane are a left and a right half (count 2, angle 0), the
   * upright fin is one (count 1, angle 90 on top or 270 underneath). A rocket with a wing glides down. Missing means ordinary fins.
   */
  glide?: 'wing' | 'tail' | 'fin';
  /** Wings and tailplanes: degrees the tips are higher than the middle. */
  dihedral?: number;
  /** Wings: how high the section arches, in % of its chord (0: a flat sheet). */
  camber?: number;
  /** Tailplanes: degrees the front edge points down ("up elevator"); whether it only does so once the glide starts, and the angle it is held at until then (missing: 0). */
  tilt?: number; popUp?: boolean; tiltUp?: number;
  /** Wings: how wide a circle the glider is set to fly, m (0: straight on; missing: 40), and when it starts to glide (missing: when the ejection charge fires). */
  circle?: number; glideStart?: 'ejection' | 'top';
  /** Wings: degrees between the left and the right half, by accident or on purpose (missing: 1). It makes the glider roll slowly while it climbs. */
  twist?: number;
}
export interface LaunchLug extends Base, Placed {
  type: 'lug'; length: number; outerDiameter: number; thickness: number; material: string;
  /** Degrees round the body. Missing means halfway between two fins. */
  angle?: number;
}
export interface RailButton extends Base, Placed {
  type: 'railbutton'; outerDiameter: number; innerDiameter: number; baseHeight: number; flangeHeight: number; material: string;
  count: number; separation: number; // how many, and the distance between them along the body
  /** Height of the whole button above the body; missing means just the base and the flange (no neck between them). */
  height?: number;
  /** Height of a screw that sticks out beyond the flange (mass only). */
  screwHeight?: number;
  angle?: number; // degrees round the body; missing means halfway between two fins
}
/** A ring of tubes around the body (a "tube fin"). */
export interface TubeFins extends Base, Placed {
  type: 'tubefins'; count: number; length: number; outerDiameter: number; thickness: number; material: string; angle?: number;
}
/** Centering ring, bulkhead or engine block: a flat ring inside the body. */
export interface Ring extends Base, Placed {
  type: 'ring'; kind: 'centering' | 'bulkhead' | 'engineblock'; length: number; outerDiameter: number; innerDiameter: number; material: string;
}
/** Inner tube or coupler: a tube inside the body (weight and balance only). */
export interface InnerTube extends Base, Placed {
  type: 'innertube'; length: number; outerDiameter: number; thickness: number; material: string;
}
export interface MassObject extends Base, Placed {
  type: 'mass'; length: number; diameter: number; mass: number;
  /** What it is (payload, recovery gear, altimeter, batteries, ballast, …): a label for the person. 'cansat' is more than a label: the rocket lets it out and it flies down by itself (see cansat.ts). */
  kind?: string;
  /** CanSats only: whose rules it follows, its own parachute (width, drag coefficient, packed length), and when it is let out: with the rocket's parachute, or at a height on the way down. */
  canRules?: 'esa' | 'us' | 'custom'; canChute?: number; canCd?: number; canPacked?: number; canRelease?: 'chute' | 'height'; canHeight?: number;
  /** Propeller landing kits only (kind 'lander', see lander.ts): how many propellers, their width (m), the most one motor pushes (N), the battery (Wh), distance of the feet from the axis (m), when it starts, whether it steers back to the pad, and whether the weight was typed in by hand. */
  landProps?: number; landProp?: number; landPush?: number; landBattery?: number; landFeet?: number; landStart?: 'top' | 'height'; landHeight?: number; landHome?: boolean; landWeighed?: boolean;
  /** Electronics bays only (kind 'ebay', see electronics.ts): what is in it, the battery (mAh, two cells), the reach of each radio (m), the tabs on the fins (their part of the fin's chord, how far they turn in degrees, seconds for 60 degrees), the wait on the pad (minutes), the current it draws when measured (mA), whether the tube round it is clear, and whether the weight was typed in by hand. */
  bayComputer?: 'none' | 'altimeter' | 'computer'; bayBattery?: number; baySwitch?: boolean; bayRadio?: boolean; bayRadioRange?: number; bayReceiver?: boolean; bayRcRange?: number; bayServos?: boolean; bayTab?: number; bayThrow?: number; bayServo?: number; bayWait?: number; bayCurrent?: number; bayClear?: boolean; bayWeighed?: boolean;
}
export interface Parachute extends Base, Placed {
  type: 'parachute'; diameter: number; cd: number; packedLength: number;
  /** 'streamer' is a long strip of cloth or plastic instead of a canopy (small rockets, small fields). Missing means a round canopy. */
  shape?: 'canopy' | 'streamer';
  /** A streamer's length and width (m). */
  stripLength?: number; stripWidth?: number;
  /** Canopy cloth, kg per square metre (ripstop nylon is about 0.067), the number and length of the shroud lines, and their weight per metre. Missing values mean those typical ones. */
  surfaceDensity?: number; lineCount?: number; lineLength?: number; lineDensity?: number;
  /** 'separation' opens it when the stage below lets go (for a payload section above a booster). */
  deploy: { event: 'apogee' | 'altitude' | 'delay' | 'timer' | 'ejection' | 'separation'; value: number };
}
export interface MotorMount extends Base, Placed {
  type: 'motor'; motorDiameter: number; motorLength: number; loadedMass: number; propellantMass: number; designation: string; motorId?: string; /** ejection delay in seconds after burnout */ delay?: number;
  /**
   * When this motor lights. Missing means: at launch for the bottom stage and for strap-on boosters, and when the stage below lets go for an
   * upper stage. `delay` is seconds after that moment. "never" keeps the motor on board unlit.
   */
  ignition?: { after: 'launch' | 'separation' | 'never'; delay: number };
  /** How many identical motors are in this mount, side by side (a cluster). Missing means one. */
  cluster?: number;
}
/**
 * A set of identical bodies hung on the side of a body tube: strap-on boosters (they let go after their motors have burned) or pods (they stay).
 * Each has its own nose cone, tubes, fins and motors, listed in `components` from the front.
 */
export interface StrapOn extends Base, Placed {
  type: 'strapon'; mode: 'booster' | 'pod'; count: number;
  /** Distance from the axis of the body tube to the axis of each one, m. */
  radialOffset: number;
  /** Degrees round the body of the first one (0 is the +X side, like the fins). */
  angle?: number;
  /** Boosters only: seconds after their motors have burned out before they let go. */
  separationDelay: number;
  /** Boosters that stay on after their motors burn out (a design that never lets go of them). */
  neverSeparates?: boolean;
  /** The ejection charge pushes it off (the engine pod of a boost glider), so it lets go after the motor's delay, not after burnout. */
  atEjection?: boolean;
  components: Parent[];
}
export type Child = FinSet | LaunchLug | RailButton | TubeFins | Ring | InnerTube | MassObject | Parachute | MotorMount | StrapOn;
export type Component = Parent | Child;
export type ComponentType = Component['type'];

/** Stages are listed from the top (the part that keeps flying) to the bottom (the part that lights first). */
export interface Stage {
  id: string; name: string; components: Parent[];
  /** Seconds after this stage's motors burn out before it lets go of the stages above (not used by the top stage). */
  separationDelay?: number;
  /** A stage that never lets go (the stage below it stays on). */
  neverSeparates?: boolean;
}
export interface Rocket { id: string; name: string; stages: Stage[] }

export const uid = (): string => crypto.randomUUID();

export const TYPE_LABEL: Record<ComponentType, string> = {
  nose: 'Nose cone', tube: 'Body tube', transition: 'Transition', fins: 'Fin set', lug: 'Launch lug', railbutton: 'Rail button', tubefins: 'Tube fins',
  ring: 'Ring', innertube: 'Inner tube', mass: 'Mass object', parachute: 'Parachute', motor: 'Motor mount', strapon: 'Boosters',
};

/** The name shown for a part: strap-on sets are "Boosters" or "Pods". */
export const typeLabel = (c: Component): string => (c.type === 'fins' && c.glide ? { wing: 'Wing', tail: 'Tailplane', fin: 'Upright fin' }[c.glide] : c.type === 'strapon' ? (c.mode === 'pod' ? 'Pods' : c.atEjection ? 'Engine pod' : 'Boosters') : c.type === 'parachute' && c.shape === 'streamer' ? 'Streamer' : c.type === 'mass' && c.kind === 'cansat' ? 'CanSat' : c.type === 'mass' && c.kind === 'lander' ? 'Propeller landing' : c.type === 'mass' && c.kind === 'ebay' ? 'Electronics bay' : TYPE_LABEL[c.type]);

export const isParent = (c: Component): c is Parent => c.type === 'nose' || c.type === 'tube' || c.type === 'transition';

const mm = (v: number) => v / 1000;

export function makeComponent(type: ComponentType, refDiameter = mm(24.8)): Component {
  const dia = refDiameter;
  switch (type) {
    case 'nose': return { id: uid(), type, name: 'Nose cone', shape: 'ogive', length: mm(90), baseDiameter: dia, thickness: mm(1.5), param: 0.5, material: 'pla', children: [] };
    case 'tube': return { id: uid(), type, name: 'Body tube', length: mm(200), outerDiameter: dia, thickness: mm(0.5), material: 'cardboard', children: [] };
    case 'transition': return { id: uid(), type, name: 'Transition', length: mm(40), foreDiameter: dia, aftDiameter: dia * 1.5, thickness: mm(1.5), material: 'pla', children: [] };
    case 'fins': return { id: uid(), type, name: 'Fin set', count: 3, rootChord: mm(50), tipChord: mm(25), span: mm(40), sweep: mm(25), thickness: mm(3), material: 'balsa', anchor: 'bottom', offset: 0 };
    case 'lug': return { id: uid(), type, name: 'Launch lug', length: mm(25), outerDiameter: mm(4.5), thickness: mm(0.4), material: 'cardboard', anchor: 'top', offset: mm(60) };
    case 'railbutton': return { id: uid(), type, name: 'Rail button', outerDiameter: mm(10), innerDiameter: mm(6), baseHeight: mm(2), flangeHeight: mm(2), height: mm(8), material: 'abs', count: 1, separation: mm(100), anchor: 'top', offset: mm(80) };
    case 'tubefins': return { id: uid(), type, name: 'Tube fins', count: 3, length: mm(60), outerDiameter: mm(14), thickness: mm(0.5), material: 'cardboard', anchor: 'bottom', offset: 0 };
    case 'ring': return { id: uid(), type, name: 'Centering ring', kind: 'centering', length: mm(3), outerDiameter: dia - mm(1), innerDiameter: mm(18.5), material: 'birch-ply', anchor: 'bottom', offset: mm(5) };
    case 'innertube': return { id: uid(), type, name: 'Inner tube', length: mm(80), outerDiameter: mm(19), thickness: mm(0.5), material: 'cardboard', anchor: 'bottom', offset: 0 };
    case 'mass': return { id: uid(), type, name: 'Mass object', length: mm(20), diameter: mm(18), mass: 0.005, anchor: 'top', offset: 0 };
    case 'parachute': return { id: uid(), type, name: 'Parachute', diameter: mm(300), cd: 0.8, packedLength: mm(60), anchor: 'top', offset: mm(20), deploy: { event: 'apogee', value: 0 } };
    case 'motor': return { id: uid(), type, name: 'Motor', motorDiameter: mm(18), motorLength: mm(70), loadedMass: 0.0244, propellantMass: 0.0125, designation: 'C6-5', anchor: 'bottom', offset: 0 };
    case 'strapon': return makeStrapOn('booster', dia);
  }
}

/** A starting set of strap-on boosters (a nose cone, a tube with fins and a small motor) or pods (a nose cone and a tube) for a body of this width. */
export function makeStrapOn(mode: 'booster' | 'pod', mainDiameter: number): StrapOn {
  const d = Math.max(mm(20), Math.min(mainDiameter * 0.8, mm(30)));
  const nose = makeComponent('nose', d) as NoseCone;
  nose.length = d * 3; nose.name = mode === 'pod' ? 'Pod nose' : 'Booster nose';
  const tube = makeComponent('tube', d) as BodyTube;
  tube.length = mm(150); tube.name = mode === 'pod' ? 'Pod tube' : 'Booster tube'; tube.thickness = mm(0.5);
  if (mode === 'booster') {
    const fins = makeComponent('fins') as FinSet; fins.name = 'Booster fins'; fins.count = 3; fins.rootChord = mm(35); fins.tipChord = mm(15); fins.span = mm(25); fins.sweep = mm(15);
    tube.children.push(fins, motorWith(findMotor('Estes', 'C6')));
  } else {
    const pay = makeComponent('mass') as MassObject; pay.name = 'Payload'; pay.mass = 0.01; pay.length = mm(40); pay.diameter = d * 0.8;
    tube.children.push(pay);
  }
  return {
    id: uid(), type: 'strapon', name: mode === 'pod' ? 'Pods' : 'Boosters', mode, count: 2, radialOffset: mainDiameter / 2 + d / 2,
    separationDelay: 0, anchor: 'bottom', offset: 0, components: [nose, tube],
  };
}

import { applyMotor, findMotor } from './motors';

/** A small, stable starter rocket (Estes-class). */
export function defaultRocket(): Rocket {
  const nose = makeComponent('nose') as NoseCone;
  nose.children.push({ ...(makeComponent('mass') as MassObject), name: 'Nose weight', mass: 0.006, length: mm(15), anchor: 'bottom', offset: 0 } as MassObject);
  const body = makeComponent('tube') as BodyTube;
  body.children.push(
    makeComponent('parachute') as Parachute,
    makeComponent('fins') as FinSet,
    makeComponent('lug') as LaunchLug,
    motorWith(findMotor('Estes', 'C6')),
  );
  return { id: uid(), name: 'My first rocket', stages: [{ id: uid(), name: 'Sustainer', components: [nose, body] }] };
}

export function motorWith(m: ReturnType<typeof findMotor>): MotorMount {
  const mount = makeComponent('motor') as MotorMount;
  if (m) applyMotor(mount, m);
  return mount;
}

// ---- tree helpers ----
/** `strapOn` is set for a part that sits inside a strap-on set (the set itself, which hangs on `parent`, has it unset). */
export interface Entry { c: Component; parent: Parent | null; stage: Stage; strapOn?: StrapOn }
export function* walk(r: Rocket): Generator<Entry> {
  for (const stage of r.stages) {
    for (const p of stage.components) {
      yield { c: p, parent: null, stage };
      for (const ch of p.children) {
        yield { c: ch, parent: p, stage };
        if (ch.type === 'strapon') {
          for (const sp of ch.components) {
            yield { c: sp, parent: null, stage, strapOn: ch };
            for (const sc of sp.children) yield { c: sc, parent: sp, stage, strapOn: ch };
          }
        }
      }
    }
  }
}
export const findById = (r: Rocket, id: string): Entry | null => {
  for (const e of walk(r)) if (e.c.id === id) return e;
  return null;
};
export const findStage = (r: Rocket, id: string): Stage | null => r.stages.find((s) => s.id === id) ?? null;

/** The list that holds a part, in the order it is drawn: the body tube's children, a strap-on set's own parts, or the stage's parts. */
export function siblingsOf(e: Entry): Component[] {
  if (e.parent) return e.parent.children;
  return e.strapOn ? e.strapOn.components : e.stage.components;
}

/** All motor mounts in a rocket, with where each one is. */
export function motorMounts(r: Rocket): Array<{ mount: MotorMount; stageIndex: number; strapOn: StrapOn | null; host: Parent }> {
  const out: Array<{ mount: MotorMount; stageIndex: number; strapOn: StrapOn | null; host: Parent }> = [];
  r.stages.forEach((st, stageIndex) => {
    for (const p of st.components) for (const c of p.children) {
      if (c.type === 'motor') out.push({ mount: c, stageIndex, strapOn: null, host: p });
      else if (c.type === 'strapon') for (const sp of c.components) for (const sc of sp.children) if (sc.type === 'motor') out.push({ mount: sc, stageIndex, strapOn: c, host: sp });
    }
  });
  return out;
}

function renew(c: Component): void {
  c.id = uid();
  if (isParent(c)) c.children.forEach(renew);
  else if (c.type === 'strapon') c.components.forEach(renew);
}
export function cloneWithNewIds<T extends Component>(c: T): T {
  const copy = structuredClone(c);
  renew(copy);
  return copy;
}


/** Typical streamer material weight (kg per m²): thin Mylar is about 0.035, crepe paper about 0.025. */
export const STREAMER_DENSITY = 0.035;

/**
 * Drag coefficient of a streamer, as OpenRocket works it out (Streamer.getComponentCD):
 * CD = 0.034 × ((ρ + 0.025) / 0.105) × (L + 1) / L, at most 0.4, with ρ the material weight per area (kg/m²) and L the strip length (m).
 * It applies to the strip's own area, length × width.
 */
export function streamerCd(c: Parachute): number {
  const L = Math.max(c.stripLength ?? 0.5, 1e-3), rho = c.surfaceDensity ?? STREAMER_DENSITY;
  return Math.min(0.034 * ((rho + 0.025) / 0.105) * (L + 1) / L, 0.4);
}

/** Drag area (drag coefficient × area, m²) of a parachute or streamer once it is open. */
export function recoveryCdA(c: Parachute): number {
  if (c.shape === 'streamer') return streamerCd(c) * (c.stripLength ?? 0.5) * (c.stripWidth ?? 0.05);
  return c.cd * Math.PI * (c.diameter / 2) ** 2;
}

/** Weight (kg) of a parachute (canopy cloth plus shroud lines, as OpenRocket works it out) or a streamer (its strip). */
export function recoveryMass(c: Parachute): number {
  if (c.shape === 'streamer') return (c.stripLength ?? 0.5) * (c.stripWidth ?? 0.05) * (c.surfaceDensity ?? STREAMER_DENSITY);
  return Math.PI * (c.diameter / 2) ** 2 * (c.surfaceDensity ?? 0.067) + (c.lineCount ?? 6) * (c.lineLength ?? c.diameter) * (c.lineDensity ?? 0.0018);
}

/** A short name for a parachute or streamer and its size, for build sheets and checklists. */
export function recoveryLabel(c: Parachute, size: (m: number) => string): string {
  return c.shape === 'streamer' ? `${size(c.stripLength ?? 0.5)} × ${size(c.stripWidth ?? 0.05)} streamer` : `${size(c.diameter)} parachute`;
}
