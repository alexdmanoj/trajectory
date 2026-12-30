import { CAN_CD, canPreset, isCanSat, type CanRules } from '../engine/cansat';
import { BAY_DEFAULT, bayDraw, bayPreset, isBay, placeBay, steeredFins } from '../engine/electronics';
import { fitLander, isLander, LAND_DEFAULT, landerPreset, placeLander } from '../engine/lander';
import { BayPanel } from './BayPanel';
import { CanSatPanel } from './CanSatPanel';
import { CIRCLE } from '../engine/glider';
import type { GlideRole } from '../engine/wing';
import { GLIDE_FIELDS } from './gliderFields';
import { GliderPanel } from './GliderPanel';
import { LanderPanel } from './LanderPanel';
import type { MassObject } from '../engine/model';
import { useSettledRocket } from '../store/drag';
import { useMemo } from 'react';
import { MATERIALS, STREAMER_DENSITY, densityOf, findById, findStage, motorMounts, typeLabel, type Component, type FinSet, type NoseShape, type Shoulder, type Stage } from '../engine/model';
import { planStaging } from '../engine/staging';
import { finSpan, freeformFrom } from '../engine/geometry';
import { HUGE, isNoLimits, rangeFor } from '../engine/limits';
import { analyze } from '../engine/analysis';
import { ALTIMETER_DEFAULT } from '../engine/altimeter';
import { getMotor } from '../engine/motors';
import { formatWithUnit, type Kind } from '../engine/units';
import { useDesign } from '../store/design';
import { useFlight } from '../store/flight';
import { useSettings } from '../store/settings';
import { useUI } from '../store/ui';
import { NumberField, PlainNumber, SelectField, TextField } from './fields';

/** `when` shows a field only for some parts (for example, tip chord only for trapezoid fins). */
type Spec<T> = T & { when?: (c: Record<string, unknown>) => boolean };
type FieldSpec =
  | Spec<{ t: 'len' | 'mass'; key: string; label: string; tip: string; advanced?: boolean; min?: number; max?: number }>
  | Spec<{ t: 'int'; key: string; label: string; tip: string; min: number; max: number; advanced?: boolean }>
  | Spec<{ t: 'num'; key: string; label: string; tip: string; min: number; max: number; step: number; advanced?: boolean }>
  | Spec<{ t: 'select'; key: string; label: string; tip: string; options: Array<{ value: string; label: string }>; advanced?: boolean }>
  | Spec<{ t: 'check'; key: string; label: string; tip: string; advanced?: boolean }>;
const shapeIs = (...names: string[]) => (c: Record<string, unknown>) => names.includes((c.shape as string | undefined) ?? 'trapezoid');

const materialOptions = MATERIALS.map((m) => ({ value: m.id, label: m.name }));
const material: FieldSpec = { t: 'select', key: 'material', label: 'Material', tip: 'What it is made of. Sets the weight. Cardboard and balsa are light; fiberglass and carbon are strong but heavier.', options: materialOptions, advanced: true };
const FINISHES: Array<{ value: string; label: string }> = [
  { value: 'rough', label: 'Rough (bare sand-blasted)' }, { value: 'roughunfinished', label: 'Rough, unfinished' }, { value: 'unfinished', label: 'Unfinished' },
  { value: 'normal', label: 'Regular paint' }, { value: 'smooth', label: 'Smooth paint' }, { value: 'optimum', label: 'Optimum (sanded, waxed)' }, { value: 'polished', label: 'Polished' },
];
const finish: FieldSpec = { t: 'select', key: 'finish', label: 'Surface finish', tip: 'How smooth the outside is. A rougher surface makes more air friction. Regular paint is the usual choice; wax and sanding give the least drag.', options: FINISHES, advanced: true };
const solid = (what: string): FieldSpec => ({ t: 'check', key: 'filled', label: 'Solid, not hollow', tip: `Make the ${what} a solid piece instead of a thin shell. It gets much heavier.`, advanced: true });
const SHAPE_PARAM_TIP = 'Ogive: 1 is the tangent ogive, less is a blunter secant ogive (0.5 is common). Parabolic: 0 to 1. Power series: the exponent, 0 to 1. Haack: 0 is LD-Haack (Von Karman), 0.333 is LV-Haack. Ignored for conical and ellipsoid.';
const anchorSpec: FieldSpec = { t: 'select', key: 'anchor', label: 'Measured from', tip: 'Whether the position below is measured from the top (nose end) or the bottom (tail end) of the part it sits on.', options: [{ value: 'top', label: 'Top of parent' }, { value: 'bottom', label: 'Bottom of parent' }] };
const offsetSpec: FieldSpec = { t: 'len', key: 'offset', label: 'Position', tip: 'Distance from that end of the parent part. 0 means flush with it.', min: -1 };

const SHAPES: Array<{ value: NoseShape; label: string }> = [
  { value: 'ogive', label: 'Ogive (classic rounded)' },
  { value: 'conical', label: 'Conical (straight cone)' },
  { value: 'ellipsoid', label: 'Ellipsoid (blunt)' },
  { value: 'parabolic', label: 'Parabolic' },
  { value: 'power', label: 'Power series' },
  { value: 'haack', label: 'Haack (low drag)' },
];

const isCan = (c: Record<string, unknown>) => c.kind === 'cansat';
const isKit = (c: Record<string, unknown>) => c.kind === 'lander';
const isEbay = (c: Record<string, unknown>) => c.kind === 'ebay';
const SPECS: Record<Component['type'], FieldSpec[]> = {
  nose: [
    { t: 'select', key: 'shape', label: 'Shape', tip: 'The nose profile. Ogive is the usual hobby choice; Haack has the least drag at high speed; conical is easiest to build.', options: SHAPES },
    { t: 'len', key: 'length', label: 'Length', tip: 'Tip to base. Longer noses have less drag. Typical: 2 to 5 times the diameter.', min: 0.005 },
    { t: 'len', key: 'baseDiameter', label: 'Base diameter', tip: 'Outside width where the nose meets the body. Match the body tube.', min: 0.003 },
    { t: 'len', key: 'thickness', label: 'Wall thickness', tip: 'Thickness of the hollow shell. Typical: 1 to 3 mm for plastic.', advanced: true, min: 0.0001 },
    { t: 'num', key: 'param', label: 'Shape parameter', tip: SHAPE_PARAM_TIP, min: 0, max: 2, step: 0.05, advanced: true },
    { t: 'check', key: 'whistle', label: 'Whistling nose cone', tip: 'Cuts a small hole in the tip and a window in the side, with a sharp edge inside, so the cone whistles as it flies up. It only works on a hollow cone wide enough to hold the window (about 15 mm or more across the base). The hole and window add a little drag that the flight estimate does not include.' },
    { t: 'check', key: 'altimeter', label: 'Altimeter holder (Estes)', tip: 'Adds a small box inside the base of the cone, printed with it, to hold an altimeter such as the Estes one, and adds the altimeter’s weight to the flight estimate. It needs a hollow cone with a body tube behind it, wide enough to hold the box (about 30 mm or more across for the starting size). Type the size of your altimeter below: the starting numbers are a guess, so measure yours.' },
    { t: 'len', key: 'altLength', label: 'Altimeter length', tip: 'Measure the altimeter along its longest side; it stands along the rocket. The starting number is a guess, not Estes’s figure.', min: 0.01, when: (c) => !!c.altimeter },
    { t: 'len', key: 'altWidth', label: 'Altimeter width', tip: 'The width of the altimeter, side to side. The starting number is a guess.', min: 0.005, when: (c) => !!c.altimeter },
    { t: 'len', key: 'altThickness', label: 'Altimeter thickness', tip: 'How thick the altimeter is, with its battery. The starting number is a guess.', min: 0.003, when: (c) => !!c.altimeter },
    { t: 'mass', key: 'altMass', label: 'Altimeter weight', tip: 'The altimeter with its battery. Retailers list about 9 g for the unit and about 4 g for the battery; weigh yours.', min: 0.001, when: (c) => !!c.altimeter },
    solid('nose cone'),
    material, finish,
  ],
  tube: [
    { t: 'len', key: 'length', label: 'Length', tip: 'Length of this tube section. Typical: 5 to 10 times the diameter for small rockets.', min: 0.005 },
    { t: 'len', key: 'outerDiameter', label: 'Outer diameter', tip: 'Outside width of the tube.', min: 0.003 },
    { t: 'len', key: 'thickness', label: 'Wall thickness', tip: 'Tube wall. Typical: 0.5 mm cardboard, 1.5 mm fiberglass.', advanced: true, min: 0.0001 },
    solid('tube'),
    material, finish,
  ],
  transition: [
    { t: 'len', key: 'length', label: 'Length', tip: 'Length of the taper. Longer tapers cause less drag.', min: 0.005 },
    { t: 'len', key: 'foreDiameter', label: 'Front diameter', tip: 'Outside width at the nose end.', min: 0 },
    { t: 'len', key: 'aftDiameter', label: 'Rear diameter', tip: 'Outside width at the tail end.', min: 0 },
    { t: 'select', key: 'shape', label: 'Profile', tip: 'The curve between the two widths. A straight cone is the usual choice; the others bulge like a nose cone.', options: [{ value: 'conical', label: 'Conical (straight)' }, ...SHAPES.filter((x) => x.value !== 'conical')], advanced: true },
    { t: 'num', key: 'param', label: 'Shape parameter', tip: SHAPE_PARAM_TIP, min: 0, max: 2, step: 0.05, advanced: true, when: (c) => !!c.shape && c.shape !== 'conical' && c.shape !== 'ellipsoid' },
    { t: 'len', key: 'thickness', label: 'Wall thickness', tip: 'Thickness of the hollow shell.', advanced: true, min: 0.0001 },
    solid('transition'),
    material, finish,
  ],
  fins: [
    { t: 'select', key: 'shape', label: 'Fin shape', tip: 'Trapezoidal is the usual choice. Elliptical is half an ellipse, popular for low drag. Freeform lets you place every corner of the fin yourself.', options: [{ value: 'trapezoid', label: 'Trapezoidal' }, { value: 'elliptical', label: 'Elliptical' }, { value: 'freeform', label: 'Freeform' }] },
    { t: 'int', key: 'count', label: 'Number of fins', tip: 'Three or four is standard. Barrowman math is most accurate for 3 or 4.', min: 1, max: 12 },
    { t: 'len', key: 'rootChord', label: 'Root chord', tip: 'Length of the fin edge glued to the body.', min: 0.002 },
    { t: 'len', key: 'tipChord', label: 'Tip chord', tip: 'Length of the outer edge of the fin. 0 makes a pointed (delta) fin.', min: 0, when: shapeIs('trapezoid') },
    { t: 'len', key: 'span', label: 'Span', tip: 'How far the fin sticks out from the body. Bigger span = more stability, more drag.', min: 0.002, when: shapeIs('trapezoid', 'elliptical') },
    { t: 'len', key: 'sweep', label: 'Sweep', tip: 'How far the outer front corner is set back from the root front corner. 0 is a straight leading edge.', min: -0.2, when: shapeIs('trapezoid') },
    { t: 'len', key: 'thickness', label: 'Thickness', tip: 'Fin material thickness. Typical: 2 to 3 mm for balsa, 1.5 mm for fiberglass.', advanced: true, min: 0.0001 },
    { t: 'select', key: 'crossSection', label: 'Edge shape', tip: 'How the fin edge is cut. Square edges cause the most drag, rounded is the usual sanded finish, and an airfoil (tapered to a point at the back) causes the least.', options: [{ value: 'square', label: 'Square' }, { value: 'rounded', label: 'Rounded' }, { value: 'airfoil', label: 'Airfoil' }], advanced: true },
    { t: 'num', key: 'angle', label: 'Rotation (°)', tip: 'Turns the whole set round the body. 0 puts the first fin on the side where the launch lug would sit if it were on a fin.', min: -180, max: 180, step: 5, advanced: true },
    { t: 'num', key: 'cant', label: 'Cant (°)', tip: 'Twists every fin a few degrees about its own root, so the air spins the rocket as it climbs. The 3D view and the flight playback show the rocket spinning, just for the look. The simulation itself has no roll, so cant does not change the height or stability (OpenRocket treats it the same way: roll only). Kept in OpenRocket files.', min: -45, max: 45, step: 0.5, advanced: true },
    { t: 'len', key: 'tabLength', label: 'Tab length', tip: 'A tab on the root edge that goes through the body wall (through-the-wall fins): how long it is along the body. 0 means no tab.', min: 0, advanced: true },
    { t: 'len', key: 'tabHeight', label: 'Tab depth', tip: 'How far the tab reaches into the body.', min: 0, advanced: true, when: (c) => ((c.tabLength as number | undefined) ?? 0) > 0 },
    { t: 'len', key: 'tabShift', label: 'Tab position', tip: 'Distance from the front of the root edge to the front of the tab.', min: 0, advanced: true, when: (c) => ((c.tabLength as number | undefined) ?? 0) > 0 },
    { t: 'len', key: 'filletRadius', label: 'Glue fillet radius', tip: 'The bead of glue where each fin meets the body. It adds a little weight (OpenRocket does not count any drag for it).', min: 0, advanced: true },
    material, finish, anchorSpec, offsetSpec,
  ],
  railbutton: [
    { t: 'int', key: 'count', label: 'Number of buttons', tip: 'Two buttons, one above the other, hold the rocket on a rail. Use one for a short rail.', min: 1, max: 4 },
    { t: 'len', key: 'separation', label: 'Spacing', tip: 'Distance between buttons along the body.', min: 0.005, when: (c) => (c.count as number) > 1 },
    { t: 'len', key: 'outerDiameter', label: 'Flange diameter', tip: 'Width of the wide outer part that holds the rocket on the rail.', min: 0.002 },
    { t: 'len', key: 'innerDiameter', label: 'Stem diameter', tip: 'Width of the narrow part that slides in the rail slot.', min: 0.001, advanced: true },
    { t: 'len', key: 'baseHeight', label: 'Stem height', tip: 'How far the stem stands out of the body before the flange starts.', min: 0.0005, advanced: true },
    { t: 'len', key: 'flangeHeight', label: 'Flange thickness', tip: 'Thickness of the outer flange.', min: 0.0005, advanced: true },
    { t: 'len', key: 'height', label: 'Total height', tip: 'Height of the whole button above the body. The part between the stem and the flange is the neck. It sets how far the button reaches into the air.', min: 0.001, advanced: true },
    { t: 'len', key: 'screwHeight', label: 'Screw height', tip: 'A screw that sticks out beyond the flange (adds a little weight).', min: 0, advanced: true },
    material, finish, anchorSpec, offsetSpec,
  ],
  tubefins: [
    { t: 'int', key: 'count', label: 'Number of tubes', tip: 'How many tubes sit round the body.', min: 2, max: 12 },
    { t: 'len', key: 'length', label: 'Length', tip: 'Length of each tube.', min: 0.005 },
    { t: 'len', key: 'outerDiameter', label: 'Outer diameter', tip: 'Outside width of each tube.', min: 0.003 },
    { t: 'len', key: 'thickness', label: 'Wall thickness', tip: 'Wall of each tube.', advanced: true, min: 0.0001 },
    { t: 'num', key: 'angle', label: 'Rotation (°)', tip: 'Turns the ring of tubes round the body.', min: -180, max: 180, step: 5, advanced: true },
    material, finish, anchorSpec, offsetSpec,
  ],
  ring: [
    { t: 'select', key: 'kind', label: 'Type', tip: 'A centering ring holds the motor tube in the middle of the body, a bulkhead closes the tube, and an engine block stops the motor sliding forward. They all weigh the same way: a flat ring.', options: [{ value: 'centering', label: 'Centering ring' }, { value: 'bulkhead', label: 'Bulkhead' }, { value: 'engineblock', label: 'Engine block' }] },
    { t: 'len', key: 'length', label: 'Thickness', tip: 'How thick the ring is along the rocket.', min: 0.0005 },
    { t: 'len', key: 'outerDiameter', label: 'Outer diameter', tip: 'Outside width of the ring. It fits the inside of the body tube.', min: 0.003 },
    { t: 'len', key: 'innerDiameter', label: 'Inner diameter', tip: 'Width of the hole. 0 makes a solid bulkhead.', min: 0 },
    material, anchorSpec, offsetSpec,
  ],
  innertube: [
    { t: 'len', key: 'length', label: 'Length', tip: 'Length of the inner tube (a motor mount tube or a coupler).', min: 0.005 },
    { t: 'len', key: 'outerDiameter', label: 'Outer diameter', tip: 'Outside width of the tube.', min: 0.003 },
    { t: 'len', key: 'thickness', label: 'Wall thickness', tip: 'Wall of the tube.', advanced: true, min: 0.0001 },
    material, anchorSpec, offsetSpec,
  ],
  lug: [
    { t: 'len', key: 'length', label: 'Length', tip: 'Length of the launch lug tube.', min: 0.002 },
    { t: 'len', key: 'outerDiameter', label: 'Outer diameter', tip: 'Outside width. It must slide freely on your launch rod.', min: 0.002 },
    { t: 'len', key: 'thickness', label: 'Wall thickness', tip: 'Wall of the lug tube.', advanced: true, min: 0.0001 },
    material, finish, anchorSpec, offsetSpec,
  ],
  mass: [
    { t: 'select', key: 'canRules', label: 'Competition rules', tip: 'Sets the size, weight and parachute to that competition’s limits, and checks them. The European rules are used by ESA and most national CanSat contests. Rules change every year: check the current ones.', options: [{ value: 'esa', label: 'European CanSat (66 × 115 mm)' }, { value: 'us', label: 'US CanSat 2026 (1 kg)' }, { value: 'custom', label: 'My own size' }], when: isCan },
    { t: 'int', key: 'landProps', label: 'Propellers', tip: 'How many motors and propellers, spaced evenly round the body. With four, one breaking means the landing is lost. Six or eight can lose one and still land.', min: 4, max: 8, when: isKit },
    { t: 'len', key: 'landProp', label: 'Propeller width', tip: 'Across the whole propeller. Larger ones make the same push with less power.', min: 0.03, when: isKit },
    { t: 'num', key: 'landPush', label: 'Push of each motor (N)', tip: 'The most one motor and propeller can push, from the maker’s table. 1 N lifts about 100 g.', min: 0.2, max: 500, step: 0.5, when: isKit },
    { t: 'num', key: 'landBattery', label: 'Battery (Wh)', tip: 'Watt-hours: the volts times the amp-hours printed on it. An 11.1 V, 1300 mAh pack holds 14.4 Wh.', min: 0.5, max: 2000, step: 0.5, when: isKit },
    { t: 'len', key: 'landFeet', label: 'Feet, from the middle', tip: 'How far each of the four feet stands from the middle of the rocket. Wider is harder to tip over, but adds drag.', min: 0.02, when: isKit },
    { t: 'select', key: 'landStart', label: 'Start the propellers', tip: 'At the top they hold it upright all the way down. At a height it falls freely until then, which saves battery but leaves less time to recover.', options: [{ value: 'top', label: 'At the highest point' }, { value: 'height', label: 'At a height, on the way down' }], when: isKit },
    { t: 'len', key: 'landHeight', label: 'Height to start at', tip: 'Height above the launch site.', min: 5, when: (c) => isKit(c) && c.landStart === 'height' },
    { t: 'check', key: 'landHome', label: 'Steer back to the pad', tip: 'It aims for a spot 5 m downwind of the pad. Off, it only stops its drift and lands where it is.', when: isKit },
    { t: 'mass', key: 'mass', label: 'Weight', tip: 'Worked out from the sizes above with typical parts. Weigh your real one and type it in: from then on the sizes no longer change it.', min: 0, when: isKit },
    { t: 'select', key: 'bayComputer', label: 'What opens the parachute', tip: 'A flight computer feels the push of the launch and notices the top at once. An altimeter only measures air pressure: it is simpler and lighter, and a little slower to be sure of the top.', options: [{ value: 'computer', label: 'Flight computer' }, { value: 'altimeter', label: 'Altimeter' }, { value: 'none', label: 'Neither' }], when: isEbay },
    { t: 'num', key: 'bayBattery', label: 'Battery (mAh)', tip: 'The milliamp-hours printed on it. It is taken to be a pack of two lithium cells (7.4 V) that runs everything in the bay.', min: 0, max: 20000, step: 50, when: isEbay },
    { t: 'num', key: 'bayCurrent', label: 'Current it draws (mA)', tip: 'A typical figure for what is in the bay, while it waits on the pad. Measure your own and type it in: from then on the parts no longer change it.', min: 0, max: 20000, step: 5, when: isEbay },
    { t: 'num', key: 'bayWait', label: 'Time on the pad (min)', tip: 'How long the electronics are on before the launch. This is what empties the battery, not the flight.', min: 0, max: 600, step: 5, when: isEbay },
    { t: 'check', key: 'baySwitch', label: 'Arming switch', tip: 'A switch on the outside of the tube, turned on at the pad. Without one, everything is on from the moment the battery is plugged in.', when: isEbay },
    { t: 'check', key: 'bayRadio', label: 'GPS and telemetry radio', tip: 'Sends the height, the position and the state of the bay to you on the ground.', when: isEbay },
    { t: 'num', key: 'bayRadioRange', label: 'Telemetry range (m)', tip: 'How far its radio reaches in the open, from the maker’s figures. On the ground it reaches only about a fifth of that.', min: 10, max: 200000, step: 100, when: (c) => isEbay(c) && !!c.bayRadio },
    { t: 'check', key: 'bayReceiver', label: 'Radio control receiver', tip: 'Hears your transmitter: the sticks in the 3D flight, and the switch that opens the parachute.', when: isEbay },
    { t: 'num', key: 'bayRcRange', label: 'Radio control range (m)', tip: 'How far the receiver hears the transmitter. When it loses the signal, the tabs centre after half a second.', min: 10, max: 50000, step: 50, when: (c) => isEbay(c) && !!c.bayReceiver },
    { t: 'check', key: 'bayServos', label: 'Servos on the fins', tip: 'One small motor per fin, turning a tab along its back edge, so that the sticks steer the rocket.', when: isEbay },
    { t: 'num', key: 'bayTab', label: 'Tab size (% of the fin)', tip: 'How much of each fin, from its back edge, turns. Larger tabs steer harder.', min: 5, max: 50, step: 5, when: (c) => isEbay(c) && !!c.bayServos },
    { t: 'num', key: 'bayThrow', label: 'Tabs turn up to (°)', tip: 'How far a tab turns at full stick.', min: 1, max: 30, step: 1, when: (c) => isEbay(c) && !!c.bayServos },
    { t: 'num', key: 'bayServo', label: 'Servo speed (s for 60°)', tip: 'The time the servo needs to turn 60 degrees, as printed on it. Smaller is faster.', min: 0.02, max: 1, step: 0.01, when: (c) => isEbay(c) && !!c.bayServos },
    { t: 'mass', key: 'mass', label: 'Weight', tip: 'Typical figures for what is in it, with its plywood sled and end discs. Weigh your real one and type it in: from then on the parts no longer change it.', min: 0, when: isEbay },
    { t: 'check', key: 'bayClear', label: 'Show the inside in 3D', tip: 'Draws the tube clear around the bay, so that the boards can be seen.', when: isEbay },
    { t: 'mass', key: 'mass', label: 'Mass', when: (c) => !isKit(c) && !isEbay(c), tip: 'Weight of this item. Use it for ballast, electronics, or anything not otherwise modeled. For a CanSat, include its parachute.', min: 0 },
    { t: 'len', key: 'length', label: 'Length', tip: 'How long the item is along the rocket.', min: 0.001, advanced: false, when: (c) => !isKit(c) },
    { t: 'select', key: 'kind', label: 'What it is', tip: 'A label for you: payload, recovery gear, electronics, ballast. Only a CanSat, an electronics bay and a propeller landing change the flight.', options: [{ value: '', label: 'Mass object' }, { value: 'cansat', label: 'CanSat' }, { value: 'ebay', label: 'Electronics bay' }, { value: 'lander', label: 'Propeller landing (experimental)' }, { value: 'payload', label: 'Payload' }, { value: 'recovery', label: 'Recovery hardware' }, { value: 'altimeter', label: 'Altimeter' }, { value: 'computer', label: 'Flight computer' }, { value: 'battery', label: 'Batteries' }, { value: 'ballast', label: 'Ballast' }], advanced: true },
    { t: 'len', key: 'diameter', label: 'Diameter', tip: 'Width of the item (for drawing only).', min: 0.001, advanced: true, when: (c) => !isCan(c) && !isKit(c) && !isEbay(c) },
    { t: 'len', key: 'diameter', label: 'Diameter', tip: 'Width of the CanSat. It has to slide freely out of the tube.', min: 0.01, when: isCan },
    { t: 'len', key: 'canChute', label: 'Its parachute', tip: 'Width of the CanSat’s own parachute. Bigger = slower.', min: 0, when: isCan },
    { t: 'len', key: 'canPacked', label: 'Its parachute, packed', tip: 'Space the CanSat’s folded parachute takes up in front of it. European rules leave 45 mm.', min: 0, when: isCan },
    { t: 'num', key: 'canCd', label: 'Its parachute’s drag coefficient', tip: 'How well the CanSat’s canopy catches air. Typical: 0.75 to 0.9 for a round one.', min: 0.3, max: 2, step: 0.05, advanced: true, when: isCan },
    { t: 'select', key: 'canRelease', label: 'Let it out', tip: 'With the rocket’s parachute: the ejection charge pushes both out. At a height: it stays with the open rocket until then.', options: [{ value: 'chute', label: 'With the rocket’s parachute' }, { value: 'height', label: 'At a height, on the way down' }], when: isCan },
    { t: 'len', key: 'canHeight', label: 'Height to let it out', tip: 'Height above the launch site. If the rocket never gets that high, it is let out as soon as the rocket opens.', min: 1, when: (c) => isCan(c) && c.canRelease === 'height' },
    anchorSpec, offsetSpec,
  ],
  parachute: [
    { t: 'select', key: 'shape', label: 'Kind', tip: 'A round parachute, or a streamer: a long strip of Mylar or crepe paper that flutters. Streamers suit small, light rockets (A and B motors) and small fields: they land faster but drift much less. Streamer drag follows OpenRocket’s streamer formula.', options: [{ value: 'canopy', label: 'Parachute' }, { value: 'streamer', label: 'Streamer' }] },
    { t: 'len', key: 'diameter', label: 'Canopy diameter', tip: 'Width of the open parachute. Bigger = slower descent. A 30 cm chute suits a ~100 g rocket (about 5 m/s).', min: 0.02, when: (c) => c.shape !== 'streamer' },
    { t: 'num', key: 'cd', label: 'Drag coefficient', tip: 'How well the canopy catches air. Typical: 0.75 to 0.9 for a round chute.', min: 0.3, max: 2, step: 0.05, advanced: true, when: (c) => c.shape !== 'streamer' },
    { t: 'len', key: 'stripLength', label: 'Streamer length', tip: 'Length of the strip. Longer slows the rocket more. A common rule is about 10 times the width; 50 to 100 cm is usual for small rockets.', min: 0.05, when: (c) => c.shape === 'streamer' },
    { t: 'len', key: 'stripWidth', label: 'Streamer width', tip: 'Width of the strip. 2.5 to 10 cm is usual.', min: 0.005, when: (c) => c.shape === 'streamer' },
    { t: 'len', key: 'packedLength', label: 'Packed length', tip: 'Space the folded parachute takes up inside the tube.', min: 0.005 },
    { t: 'num', key: 'surfaceDensity', label: 'Material (g per m²)', tip: 'How heavy the cloth or strip is. Ripstop nylon is about 67 g per square metre (the usual hobby parachute); thin Mylar is about 35 and crepe paper about 25. For a streamer it also sets the drag: heavier material flutters with more drag.', min: 5, max: 400, step: 1, advanced: true },
    { t: 'int', key: 'lineCount', label: 'Number of shroud lines', tip: 'The strings from the canopy to the rocket. Six or eight is usual.', min: 0, max: 64, advanced: true, when: (c) => c.shape !== 'streamer' },
    { t: 'len', key: 'lineLength', label: 'Shroud line length', tip: 'Length of each string. About the canopy width is usual.', min: 0, advanced: true, when: (c) => c.shape !== 'streamer' },
    { t: 'num', key: 'lineDensity', label: 'Line weight (g per m)', tip: 'Weight of the string per metre. Thin cord is about 1.8 g per metre.', min: 0.1, max: 50, step: 0.1, advanced: true, when: (c) => c.shape !== 'streamer' },
    anchorSpec, offsetSpec,
  ],
  strapon: [
    { t: 'select', key: 'mode', label: 'Kind', tip: 'Boosters are extra motors that let go once they have burned out. Pods are extra bodies (payload, extra weight, more motors) that stay on the rocket the whole flight.', options: [{ value: 'booster', label: 'Boosters (let go after they burn)' }, { value: 'pod', label: 'Pods (stay on the rocket)' }] },
    { t: 'int', key: 'count', label: 'How many', tip: 'Identical copies, spaced evenly round the body. Two or more keep the thrust straight; a single one pushes the rocket to one side.', min: 1, max: 12 },
    { t: 'len', key: 'radialOffset', label: 'Distance from the middle', tip: 'From the middle of the body to the middle of each one. The two radii added together makes them touch the body.', min: 0 },
    { t: 'num', key: 'separationDelay', label: 'Let go after burnout (s)', tip: 'Seconds after the boosters’ motors have burned out before they separate. 0 lets go at once.', min: 0, max: 60, step: 0.1, when: (c) => c.mode !== 'pod' && !c.atEjection },
    { t: 'check', key: 'atEjection', label: 'Pushed off by the ejection charge', tip: 'The engine pod of a glider: it stays on after its motor has burned out, until the ejection charge fires.', when: (c) => c.mode !== 'pod' },
    { t: 'num', key: 'angle', label: 'Rotation (°)', tip: 'Turns the whole set round the body. 0 puts the first on the same side as the first fin.', min: -180, max: 180, step: 5, advanced: true },
    anchorSpec, offsetSpec,
  ],
  motor: [
    { t: 'len', key: 'motorDiameter', label: 'Motor diameter', tip: 'Outside width of the motor casing. Common model sizes: 18, 24, 29 mm.', min: 0.005 },
    { t: 'len', key: 'motorLength', label: 'Motor length', tip: 'Length of the motor.', min: 0.01 },
    { t: 'mass', key: 'loadedMass', label: 'Loaded mass', tip: 'Weight of the motor before it is lit. Stability is checked at this launch weight.', min: 0 },
    { t: 'mass', key: 'propellantMass', label: 'Propellant mass', tip: 'Weight of the fuel that burns away.', min: 0, advanced: true },
    { t: 'int', key: 'cluster', label: 'Motors side by side', tip: 'A cluster: this many identical motors in the mount, lit together. Thrust and weight are multiplied.', min: 1, max: 12, advanced: true },
    { t: 'num', key: 'delay', label: 'Ejection delay (s)', tip: 'Seconds between burnout and the ejection charge, which pops the parachute out. Pick it so ejection happens just after the highest point. Typical: 3 to 7 s for small motors.', min: 0, max: 30, step: 0.5 },
    anchorSpec, offsetSpec,
  ],
};

/** Value shown for an optional numeric field that has not been set yet. */
function defaultFor(c: Component & Record<string, unknown>, key: string): number {
  if (key === 'delay' && c.type === 'motor') {
    const first = (getMotor(c.motorId as string | undefined)?.delays ?? '').split(/[,\s]+/).map(Number.parseFloat).find((x) => Number.isFinite(x) && x > 0);
    return first ?? 5;
  }
  if (key === 'cluster') return 1;
  if (key === 'canCd') return CAN_CD;
  if (key === 'canPacked') return 0.045;
  if (key === 'landHeight') return 60;
  if (key === 'bayCurrent') return bayDraw(c as unknown as MassObject, steeredFins(useDesign.getState().rocket)?.count);
  if (key in BAY_DEFAULT) return BAY_DEFAULT[key as keyof typeof BAY_DEFAULT] as number;
  if (key in LAND_DEFAULT) return LAND_DEFAULT[key as keyof typeof LAND_DEFAULT];
  if (key === 'canHeight') return 150;
  if (key === 'circle') return CIRCLE;
  if (key === 'twist') return 1;
  if (key === 'altLength') return ALTIMETER_DEFAULT.length;
  if (key === 'altWidth') return ALTIMETER_DEFAULT.width;
  if (key === 'altThickness') return ALTIMETER_DEFAULT.thickness;
  if (key === 'altMass') return ALTIMETER_DEFAULT.mass;
  if (key === 'surfaceDensity') return c.shape === 'streamer' ? STREAMER_DENSITY : 0.067;
  if (key === 'stripLength') return 0.5;
  if (key === 'stripWidth') return 0.05;
  if (key === 'lineDensity') return 0.0018;
  if (key === 'lineCount') return 6;
  if (key === 'lineLength') return (c.diameter as number | undefined) ?? 0;
  if (key === 'param' && c.type === 'transition') return c.shape === 'ogive' || c.shape === 'parabolic' ? 1 : c.shape === 'power' ? 0.5 : 0;
  if (key === 'height' && c.type === 'railbutton') return (c.baseHeight as number) + (c.flangeHeight as number);
  return 0;
}

export function Properties() {
  const rocket = useSettledRocket();
  const selectedId = useDesign((s) => s.selectedId);
  const edit = useDesign((s) => s.edit);
  const setAllMaterials = useDesign((s) => s.setAllMaterials);
  const advanced = useSettings((s) => s.advanced);
  useSettings((s) => s.noLimits); // redraw the fields' ranges when the experimental switch changes
  const units = useSettings((s) => s.units);
  const a = useMemo(() => analyze(rocket), [rocket]);

  const stage = selectedId ? findStage(rocket, selectedId) : null;
  if (stage) return <StagePanel stage={stage} index={rocket.stages.indexOf(stage)} />;
  const entry = selectedId ? findById(rocket, selectedId) : null;
  if (!entry) {
    return (
      <div className="panel-body">
        <h2 className="panel-title">Properties</h2>
        <p className="muted">Click a part in the drawing or the parts list to change it.</p>
        <p className="muted small">Tip: you can type math (<code>2*25.4</code>) or units (<code>3 in</code>) into any number field, and scroll the mouse wheel over a focused field to nudge it.</p>
      </div>
    );
  }
  const c = entry.c as Component & Record<string, unknown>;
  const part = a.parts.find((p) => p.id === c.id);
  // a strap-on set has no weight of its own: it is the sum of its parts
  const setParts = c.type === 'strapon' ? a.parts.filter((p) => p.parentId === c.id || a.parts.some((q) => q.id === p.parentId && q.parentId === c.id)) : [];
  const glides = c.type === 'fins' && c.glide ? (c.glide as GlideRole) : null, onGlider = glides !== null || (c.type === 'strapon' && !!c.atEjection);
  const fields = (glides ? [...GLIDE_FIELDS[glides], material, finish, anchorSpec, offsetSpec] : SPECS[c.type]).filter((f) => (advanced || !f.advanced) && (!f.when || f.when(c)));
  const hasOverride = c.massOverride !== undefined;

  return (
    <div className="panel-body reveal quick" key={c.id}>
      <h2 className="panel-title">{typeLabel(c)}</h2>
      {c.type === 'motor' && (
        <div className="motor-pick">
          <div className="muted small">Current motor</div>
          <div className="motor-name">{c.designation as string}</div>
          <button className="btn primary small" onClick={() => useUI.getState().openLibrary('motors')}>Choose a motor…</button>
        </div>
      )}
      {(c.type === 'nose' || c.type === 'tube' || c.type === 'transition' || c.type === 'fins') && <ColorRow id={c.id} color={c.color as string | undefined} />}
      <TextField label="Name" tip="A label for you. It does not affect the simulation." value={c.name} onChange={(v) => edit(c.id, { name: v })} />
      {fields.map((f) => {
        const val = c[f.key];
        const nl = isNoLimits();
        switch (f.t) {
          case 'len':
          case 'mass': {
            const kind: Kind = f.t === 'len' ? 'length' : 'mass';
            {
              const rg = rangeFor(c.type, f.key);
              const field = <NumberField key={f.key} label={f.label} tip={f.tip} kind={kind} value={(val as number | undefined) ?? defaultFor(c, f.key)} min={nl && (f.min ?? 0) < 0 ? -HUGE : f.min ?? rg?.min} max={nl ? HUGE : f.max ?? rg?.max} onChange={(v) => edit(c.id, { [f.key]: v })} />;
              // a position inside a body part also gets a slider along that part, so it can be dragged instead of typed
              const host = entry.parent as { length?: number } | null;
              if (f.key !== 'offset' || !host?.length) return field;
              const span = host.length, pos = Math.min(Math.max((val as number | undefined) ?? 0, 0), span);
              return (
                <div key={f.key}>
                  {field}
                  <input type="range" className="pos-slider" min={0} max={span} step={span / 400} value={pos} aria-label={`${f.label} along the ${typeLabel(host as Component).toLowerCase()}`}
                    onChange={(e) => edit(c.id, { offset: Number(e.target.value) })} style={{ width: '100%', margin: '0 0 10px' }} />
                </div>
              );
            }
          }
          case 'int': return <PlainNumber key={f.key} label={f.label} tip={f.tip} value={(val as number | undefined) ?? defaultFor(c, f.key)} min={f.min} max={f.max} integer onChange={(v) => edit(c.id, { [f.key]: v })} />;
          case 'num': {
            const k = f.key === 'surfaceDensity' || f.key === 'lineDensity' ? 1000 : f.key === 'bayTab' ? 100 : 1; // stored in kg, shown in grams; a share, shown in per cent
            return <PlainNumber key={f.key} label={f.label} tip={f.tip} value={Math.round((((val as number | undefined) ?? defaultFor(c, f.key)) * k) * 1000) / 1000} min={f.min} max={f.max} step={f.step} keepMax={f.key === 'param'} onChange={(v) => edit(c.id, { [f.key]: v / k })} />;
          }
          case 'check': return (
            <label key={f.key} className="check"><input type="checkbox" checked={!!val} onChange={(e) => edit(c.id, { [f.key]: e.target.checked })} /><span>{f.label}</span></label>
          );
          case 'select': {
            const shown = (val as string | number | undefined)?.toString() ?? (f.key === 'shape' ? (c.type === 'transition' ? 'conical' : c.type === 'parachute' ? 'canopy' : 'trapezoid') : f.key === 'crossSection' ? 'rounded' : f.key === 'glideStart' ? 'ejection' : f.key === 'finish' ? 'normal' : f.key === 'canRules' ? 'esa' : f.key === 'canRelease' ? 'chute' : '');
            const change = (v: string) => {
              // switching a fin to freeform starts from its current outline so nothing jumps
              if (c.type === 'fins' && f.key === 'shape' && v === 'freeform' && !(c.points as unknown[] | undefined)?.length) edit(c.id, { shape: v, points: freeformFrom(c as unknown as FinSet) });
              else if (f.key === 'material') edit(c.id, { material: v, density: undefined }); // a new material brings its own density
              else if (c.type === 'parachute' && f.key === 'shape') edit(c.id, { shape: v, surfaceDensity: undefined, name: c.name === (v === 'streamer' ? 'Parachute' : 'Streamer') ? (v === 'streamer' ? 'Streamer' : 'Parachute') : c.name }); // each kind has its own usual material
              else if (glides && f.key === 'angle') edit(c.id, { angle: Number(v) });
              else if (f.key === 'canRules') edit(c.id, canPreset(v as CanRules) as Record<string, unknown>);
              else if (f.key === 'canRelease') edit(c.id, { canRelease: v, ...(v === 'height' && c.canHeight === undefined ? { canHeight: 150 } : {}) });
              else if (c.type === 'mass' && f.key === 'kind' && v === 'cansat') edit(c.id, { ...canPreset('esa'), name: c.name === 'Mass object' ? 'CanSat' : c.name });
              else if (c.type === 'mass' && f.key === 'kind' && v === 'lander') useDesign.getState().update((r) => { const e = findById(r, c.id); if (e) { Object.assign(e.c, landerPreset(), { name: c.name === 'Mass object' ? 'Propeller landing' : c.name }); placeLander(r); fitLander(r); } });
              else if (c.type === 'mass' && f.key === 'kind' && v === 'ebay') useDesign.getState().update((r) => { const e = findById(r, c.id); if (e) { Object.assign(e.c, bayPreset(), { name: c.name === 'Mass object' ? 'Electronics bay' : c.name }); placeBay(r); } });
              else edit(c.id, { [f.key]: v });
            };
            const field = <SelectField key={f.key} label={f.label} tip={f.tip} value={shown} options={f.options} onChange={change} />;
            if (f.key !== 'material') return field;
            const name = f.options.find((o) => o.value === shown)?.label ?? 'this material';
            return <div key={f.key}>{field}<button className="btn small" style={{ margin: '2px 0 8px' }} title="Changes the material of every body tube, nose cone, fin and ring in the rocket. Weights and motors are left alone." onClick={() => setAllMaterials(shown)}>Use {name} for every part</button></div>;
          }
        }
      })}
      {(c.type === 'lug' || c.type === 'railbutton') && <AroundBody id={c.id} angle={c.angle as number | undefined} />}
      {c.type === 'fins' && c.shape === 'freeform' && <FreeformPoints fin={c as unknown as FinSet} />}
      {onGlider && <GliderPanel />}
      {isLander(c) && <LanderPanel kit={c as unknown as MassObject} />}
      {isBay(c) && <BayPanel bay={c as unknown as MassObject} />}
      {isCanSat(c) && <CanSatPanel can={c as unknown as MassObject} />}
      {c.type === 'tubefins' && <p className="muted small">Each tube works like a short ring-shaped wing and steers the rocket (using OpenRocket’s published model). The tubes are assumed to touch the body and each other.</p>}
      {c.type === 'parachute' && <DeployFields id={c.id} deploy={c.deploy} />}
      {c.type === 'motor' && motorMounts(rocket).length === 1 && <DelayHint id={c.id} motorId={c.motorId as string | undefined} delay={c.delay as number | undefined} />}
      {c.type === 'motor' && <IgnitionFields id={c.id} ignition={c.ignition as { after: 'launch' | 'separation' | 'never'; delay: number } | undefined} inSet={!!entry.strapOn} stageIndex={rocket.stages.indexOf(entry.stage)} stages={rocket.stages.length} several={motorMounts(rocket).length > 1} />}
      {c.type === 'strapon' && <p className="muted small">The parts of {c.name.toLowerCase()} are listed under it in the parts tree: click them to edit. {c.mode === 'pod' ? 'Pods stay on for the whole flight.' : c.atEjection ? 'The motor lights at launch, and the ejection charge pushes the pod off so the glider can fly home.' : 'They light at launch and let go after they burn out.'} Each copy adds weight, drag and lift.</p>}
      {c.type === 'strapon' && setParts.length > 0 && (
        <dl className="readout">
          <div><dt>Weight of all {Math.round(c.count as number)}</dt><dd>{formatWithUnit(setParts.filter((p) => p.type !== 'motor' || true).reduce((t, p) => t + p.mass, 0), 'mass', units)}</dd></div>
        </dl>
      )}
      {part && (
        <dl className="readout">
          <div><dt>Weight</dt><dd>{formatWithUnit(part.mass, 'mass', units)}</dd></div>
          <div><dt>Starts at</dt><dd>{formatWithUnit(part.x, 'length', units)} from nose tip</dd></div>
        </dl>
      )}
      {advanced && (c.type === 'nose' || c.type === 'transition') && (
        <>
          {c.type === 'transition' && <ShoulderFields id={c.id} label="Front shoulder" shoulder={c.foreShoulder as Shoulder | undefined} field="foreShoulder" body={(c.foreDiameter as number) || 0.02} />}
          <ShoulderFields id={c.id} label={c.type === 'nose' ? 'Shoulder' : 'Rear shoulder'} shoulder={c.aftShoulder as Shoulder | undefined} field="aftShoulder" body={(c.type === 'nose' ? (c.baseDiameter as number) : (c.aftDiameter as number)) || 0.02} />
        </>
      )}
      {advanced && c.type !== 'strapon' && (
        <div className="override">
          {c.type !== 'motor' && (
            <>
              <label className="check">
                <input type="checkbox" checked={c.cgOverride !== undefined} onChange={(e) => edit(c.id, { cgOverride: e.target.checked ? part ? part.cg - part.x : 0 : undefined })} />
                <span>Use my own balance point</span>
              </label>
              {c.cgOverride !== undefined && <NumberField label="Balance point" tip="Where this part balances, measured from its top. Replaces the one worked out from its shape." kind="length" value={c.cgOverride as number} onChange={(v) => edit(c.id, { cgOverride: v })} />}
              <label className="check">
                <input type="checkbox" checked={c.cdOverride !== undefined} onChange={(e) => edit(c.id, { cdOverride: e.target.checked ? 0 : undefined })} />
                <span>Use my own drag</span>
              </label>
              {c.cdOverride !== undefined && <PlainNumber label="Drag coefficient" tip="This part's own drag, measured against the rocket's cross-section. Replaces the drag worked out from its shape (and its parts, if it has any)." value={c.cdOverride as number} min={0} max={5} step={0.005} onChange={(v) => edit(c.id, { cdOverride: v })} />}
            </>
          )}
          {'material' in c && c.type !== 'mass' && <PlainNumber label="Density (kg/m³)" tip="How dense the material is. Changing it replaces the density of the material chosen above (for a special laminate or a different wood)." value={Math.round(densityOf(c as unknown as { material: string; density?: number }))} min={1} max={25000} step={10} onChange={(v) => edit(c.id, { density: v })} />}
          <TextField label="Note" tip="Anything you want to remember about this part. It changes nothing." value={(c.comment as string | undefined) ?? ''} onChange={(v) => edit(c.id, { comment: v || undefined })} />
        </div>
      )}
      {advanced && c.type !== 'mass' && c.type !== 'motor' && c.type !== 'strapon' && (
        <div className="override">
          <label className="check">
            <input type="checkbox" checked={hasOverride} onChange={(e) => edit(c.id, { massOverride: e.target.checked ? part?.mass ?? 0 : undefined })} />
            <span>Use my own weight (mass override)</span>
          </label>
          {hasOverride && (
            <NumberField label="Weight" tip="Replaces the weight calculated from size and material. Handy when you have weighed the real part." kind="mass" value={c.massOverride as number} onChange={(v) => edit(c.id, { massOverride: v })} />
          )}
        </div>
      )}
    </div>
  );
}

const DEPLOY_OPTIONS = [
  { value: 'ejection', label: 'Motor ejection charge (after delay)' },
  { value: 'apogee', label: 'At the top of the flight (apogee)' },
  { value: 'delay', label: 'A set time after apogee' },
  { value: 'altitude', label: 'On the way down at an altitude' },
  { value: 'timer', label: 'A set time after launch' },
  { value: 'separation', label: 'When the stage below lets go' },
];

/** The short tube on the end of a nose cone or transition that slides into the next part. */
function ShoulderFields({ id, label, shoulder, field, body }: { id: string; label: string; shoulder?: Shoulder; field: 'foreShoulder' | 'aftShoulder'; body: number }) {
  const edit = useDesign((s) => s.edit);
  const on = !!shoulder;
  const set = (patch: Partial<Shoulder>) => edit(id, { [field]: { ...(shoulder ?? { length: Math.max(body * 0.8, 0.01), diameter: body * 0.95, thickness: 0.0015, capped: false }), ...patch } });
  return (
    <div className="override">
      <label className="check">
        <input type="checkbox" checked={on} onChange={(e) => edit(id, { [field]: e.target.checked ? { length: Math.max(body * 0.8, 0.01), diameter: body * 0.95, thickness: 0.0015, capped: false } : undefined })} />
        <span>{label}</span>
      </label>
      {shoulder && (
        <>
          <NumberField label="Length" tip="How far the shoulder reaches into the neighbouring part." kind="length" value={shoulder.length} min={0.001} onChange={(v) => set({ length: v })} />
          <NumberField label="Diameter" tip="Outside width of the shoulder. It fits inside the next part." kind="length" value={shoulder.diameter} min={0.002} onChange={(v) => set({ diameter: v })} />
          <NumberField label="Wall thickness" tip="Wall of the shoulder tube." kind="length" value={shoulder.thickness} min={0.0001} onChange={(v) => set({ thickness: v })} />
          <label className="check"><input type="checkbox" checked={!!shoulder.capped} onChange={(e) => set({ capped: e.target.checked })} /><span>Closed with a cap</span></label>
        </>
      )}
    </div>
  );
}

function DeployFields({ id, deploy }: { id: string; deploy: { event: 'apogee' | 'altitude' | 'delay' | 'timer' | 'ejection' | 'separation'; value: number } }) {
  const edit = useDesign((s) => s.edit);
  return (
    <>
      <SelectField label="Opens" tip="When the parachute deploys. Apogee is simplest. Deploying lower (altitude) reduces drift in wind, but needs an altimeter. A delay mimics a motor ejection charge." value={deploy.event} options={DEPLOY_OPTIONS} onChange={(v) => edit(id, { deploy: { event: v, value: v === 'altitude' ? 100 : v === 'apogee' || v === 'ejection' || v === 'separation' ? 0 : 3 } })} />
      {deploy.event === 'altitude' && <NumberField label="Opens at height" tip="Height above the ground where the parachute opens on the way down. Typical main chute: 150 to 300 m (500 to 1000 ft)." kind="length" value={deploy.value} max={3000} onChange={(v) => edit(id, { deploy: { ...deploy, value: v } })} />}
      {(deploy.event === 'delay' || deploy.event === 'timer') && <PlainNumber label="Seconds" tip={deploy.event === 'delay' ? 'Seconds after apogee. Motor delay grains are typically 3 to 10 s.' : 'Seconds after launch.'} value={deploy.value} min={0} max={120} step={0.5} onChange={(v) => edit(id, { deploy: { ...deploy, value: v } })} />}
    </>
  );
}

/** Where a lug or rail button sits round the body: automatically between two fins, or at an angle you choose. */
function AroundBody({ id, angle }: { id: string; angle: number | undefined }) {
  const edit = useDesign((s) => s.edit);
  const auto = angle === undefined;
  return (
    <>
      <label className="check small" title="The usual place: on the body halfway between two fins, so the fins clear the launch rod.">
        <input type="checkbox" checked={auto} onChange={(e) => edit(id, { angle: e.target.checked ? undefined : 0 })} /> Place between two fins
      </label>
      {!auto && <PlainNumber label="Angle round the body (°)" tip="0 is the same side as the first fin. 180 is the opposite side." value={angle} min={-180} max={180} step={5} onChange={(v) => edit(id, { angle: v })} />}
    </>
  );
}

/** The corners of a freeform fin, one row each. Drag them on the drawing or in 3D, or type exact numbers here. */
function FreeformPoints({ fin }: { fin: FinSet }) {
  const edit = useDesign((s) => s.edit);
  const units = useSettings((s) => s.units);
  const pts = fin.points ?? [];
  const set = (next: Array<[number, number]>) => edit(fin.id, { points: next });
  return (
    <div className="freeform">
      <div className="panel-title">Fin corners</div>
      <p className="muted small">After the two corners on the body (the root), go up the back edge and round to the front. Drag the dots in the side view or in 3D, or type numbers.</p>
      {pts.map(([x, y], i) => (
        <div key={i} className="freeform-row">
          <span className="freeform-n">{i + 1}</span>
          <NumberField label="Back" tip="Distance along the body from the front of the root." kind="length" value={x} min={-1} onChange={(v) => set(pts.map((p, k) => (k === i ? [v, p[1]] : p)) as Array<[number, number]>)} />
          <NumberField label="Out" tip="How far this corner is from the body." kind="length" value={y} min={0.0005} onChange={(v) => set(pts.map((p, k) => (k === i ? [p[0], v] : p)) as Array<[number, number]>)} />
          <button className="btn small" disabled={pts.length <= 2} onClick={() => set(pts.filter((_, k) => k !== i))} aria-label={`Remove corner ${i + 1}`}>Remove</button>
        </div>
      ))}
      <div className="mc-actions">
        <button className="btn small" onClick={() => {
          const last = pts[pts.length - 1] ?? [fin.rootChord, fin.span], first = pts[0] ?? [fin.rootChord, 0];
          set([...pts, [(last[0] + first[0]) / 2, (last[1] + first[1]) / 2 + 0.005]]);
        }}>Add a corner</button>
      </div>
      <dl className="readout"><div><dt>Span</dt><dd>{formatWithUnit(finSpan(fin), 'length', units)}</dd></div></dl>
    </div>
  );
}

const PAINTS = ['#f6f5f2', '#e8470b', '#d1302a', '#f2b01e', '#2f9e5f', '#1f5fd1', '#34435e', '#7a3fd1', '#e05a9c', '#111111', '#8a8f98'];
/** Paint colour for a part: shown in the side view, the 3D model and the flight playback. */
function ColorRow({ id, color }: { id: string; color?: string }) {
  const edit = useDesign((s) => s.edit);
  return (
    <div className="color-row" role="group" aria-label="Colour">
      <span className="lbl">Colour</span>
      <div className="swatches small">
        {PAINTS.map((c) => <button key={c} className="swatch" style={{ background: c }} aria-pressed={color?.toLowerCase() === c} aria-label={`Colour ${c}`} title={c} onClick={() => edit(id, { color: c })} />)}
        <label className="swatch custom" title="Pick any colour"><input type="color" value={color ?? '#f6f5f2'} onChange={(e) => edit(id, { color: e.target.value })} aria-label="Custom colour" /><span aria-hidden="true">+</span></label>
        {color && <button className="link small" onClick={() => edit(id, { color: undefined })}>Standard</button>}
      </div>
    </div>
  );
}

/** When a motor lights. Only meaningful with more than one motor (stage, booster, or airstart), so a rocket with one motor does not show it. */
/**
 * The recommended ejection delay, right by the motor: the time from burnout to the highest point of the simulated flight,
 * and the closest delay this motor is sold with, with a button to use it.
 */
function DelayHint({ id, motorId, delay }: { id: string; motorId?: string; delay?: number }) {
  const flight = useFlight((s) => s.result);
  const edit = useDesign((s) => s.edit);
  if (!flight?.ok || !(flight.apogeeTime > flight.burnout)) return null;
  const coast = flight.apogeeTime - flight.burnout;
  const offered = (getMotor(motorId)?.delays ?? '').split(/[,\s]+/).map(Number.parseFloat).filter((x) => Number.isFinite(x) && x > 0);
  const best = offered.length ? offered.reduce((b, d) => (Math.abs(d - coast) < Math.abs(b - coast) ? d : b)) : Math.round(coast * 2) / 2;
  const now = delay ?? offered[0] ?? 5;
  return (
    <div className="delay-hint muted small" role="note" style={{ margin: '-4px 0 10px' }}>
      <strong>Best ejection delay: {coast.toFixed(1)} s</strong>: apogee (the highest point) comes {coast.toFixed(1)} s after burnout.{' '}
      {offered.length ? <>This motor comes with {offered.join(', ')} s delays: the closest is <strong>{best} s</strong>.</> : null}{' '}
      {Math.abs(now - best) > 0.01 && <button className="btn small" onClick={() => edit(id, { delay: best })}>Use {best} s</button>}
    </div>
  );
}

function IgnitionFields({ id, ignition, inSet, stageIndex, stages, several }: { id: string; ignition?: { after: 'launch' | 'separation' | 'never'; delay: number }; inSet: boolean; stageIndex: number; stages: number; several: boolean }) {
  const edit = useDesign((s) => s.edit);
  if (!inSet && stages < 2 && !several && !ignition) return null; // one motor in one stage always lights at launch
  const bottom = stageIndex === stages - 1;
  const after = ignition?.after ?? (bottom || inSet ? 'launch' : 'separation');
  const delay = ignition?.delay ?? 0;
  const never = { value: 'never', label: 'Never (kept on board, not lit)' };
  return (
    <>
      <SelectField label="Lights" tip="At launch, or when the stage below has burned out and let go (the usual way for an upper stage). “Never” keeps the motor on board without lighting it." value={after}
        options={bottom || inSet ? [{ value: 'launch', label: 'At launch' }, never] : [{ value: 'separation', label: 'After the stage below lets go' }, { value: 'launch', label: 'At launch' }, never]}
        onChange={(v) => edit(id, { ignition: { after: v as 'launch' | 'separation' | 'never', delay } })} />
      {after !== 'never' && <PlainNumber label={after === 'launch' ? 'Lights this long after launch (s)' : 'Lights this long after separation (s)'} tip={after === 'launch' ? 'Delay before this motor lights. 0 lights it with the others at launch.' : 'How long the stage coasts before this motor lights. A short coast (0.5 to 2 s) is usual; a long one lets the rocket slow down first.'} value={delay} min={0} max={600} step={0.1}
        onChange={(v) => edit(id, { ignition: { after: inSet ? 'launch' : after, delay: v } })} />}
    </>
  );
}

/** A stage: when its motor lights and when it lets go of the stages above. */
function StagePanel({ stage, index }: { stage: Stage; index: number }) {
  const rocket = useSettledRocket();
  const edit = useDesign((s) => s.edit);
  const remove = useDesign((s) => s.remove);
  const plan = useMemo(() => planStaging(rocket), [rocket]);
  const mine = plan.slots.filter((s) => s.stageIndex === index && !s.strapOnId);
  const cut = plan.cuts.find((c) => c.stageIds.includes(stage.id) && c.stageIds[0] === stage.id);
  const top = index === 0;
  const at = (t: number) => (Number.isFinite(t) ? `${t.toFixed(1)} s` : 'never');
  return (
    <div className="panel-body reveal quick" key={stage.id}>
      <h2 className="panel-title">Stage</h2>
      <TextField label="Name" tip="A label for you." value={stage.name} onChange={(v) => edit(stage.id, { name: v })} />
      {top
        ? <p className="muted small">This is the top stage: it keeps flying to the top and comes down under its parachute. Stages below it let go when their motors have burned out.</p>
        : <PlainNumber label="Lets go after burnout (s)" tip="Seconds after this stage's motors have burned out before it separates from the stages above. 0 lets go at once." value={stage.separationDelay ?? 0} min={0} max={60} step={0.1} onChange={(v) => edit(stage.id, { separationDelay: v })} />}
      <dl className="readout">
        {mine.map((s) => <div key={s.mount.id}><dt>{s.motor.name} lights</dt><dd>{at(s.tIgn)}{Number.isFinite(s.tIgn) ? `, burns out at ${at(s.tIgn + s.burn)}` : ''}</dd></div>)}
        {!top && <div><dt>Lets go</dt><dd>{cut ? at(cut.t) : mine.length ? 'never' : 'with the stage below'}</dd></div>}
      </dl>
      <p className="muted small">Select a motor in this stage to set when it lights. Boosters and pods are added with “+ Add part”.</p>
      {rocket.stages.length > 1 && <button className="btn small" onClick={() => remove(stage.id)}>Remove this stage</button>}
    </div>
  );
}
