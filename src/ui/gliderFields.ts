import type { GlideRole } from '../engine/wing';

/** The settings of a glider's wing, tailplane and upright fin, in plain words. The shared ones (material and so on) come from Properties.tsx. */
type Shown = (c: Record<string, unknown>) => boolean;
interface Base { key: string; label: string; tip: string; advanced?: boolean; when?: Shown }
type GlideField =
  | (Base & { t: 'len'; min?: number; max?: number })
  | (Base & { t: 'num'; min: number; max: number; step: number })
  | (Base & { t: 'select'; options: Array<{ value: string; label: string }> })
  | (Base & { t: 'check' });

const SECTION = [{ value: 'airfoil', label: 'Shaped (thin at the back)' }, { value: 'rounded', label: 'Flat, rounded edges' }, { value: 'square', label: 'Flat, square edges' }];
const outline = (what: string): GlideField[] => [
  { t: 'len', key: 'rootChord', label: 'Width at the body', tip: `Front to back, where the ${what} meets the body. Flyers call it the root chord.`, min: 0.005 },
  { t: 'len', key: 'tipChord', label: 'Width at the tip', tip: `Front to back, at the outer end of the ${what}.`, min: 0 },
  { t: 'len', key: 'sweep', label: 'Sweep', tip: 'How far the front corner of the tip is set back from the front corner at the body.', min: -0.2 },
  { t: 'len', key: 'thickness', label: 'Thickness', tip: 'The thickest part. A thin wing bends and breaks more easily on the way up, a thick one is heavier.', min: 0.0003 },
  { t: 'select', key: 'crossSection', label: 'Cross-section', tip: 'How the wood is sanded. A rounded front with a thin back edge has the least drag.', options: SECTION },
];

export const GLIDE_FIELDS: Record<GlideRole, GlideField[]> = {
  wing: [
    { t: 'len', key: 'span', label: 'Length of each half', tip: 'From the body to the wing tip. A longer, narrower wing glides further but breaks more easily.', min: 0.02 },
    ...outline('wing'),
    { t: 'num', key: 'camber', label: 'Arch (% of the width)', tip: 'How far the wing is curved upwards between its front and back edge. A little arch, about 3%, makes the glide slower and flatter. 0 is flat.', min: 0, max: 12, step: 0.5 },
    { t: 'num', key: 'dihedral', label: 'Tips raised (°)', tip: 'How far each half points up. It brings the glider level again after a bump. Free-flying gliders use about 8 to 15 degrees.', min: -10, max: 45, step: 1 },
    { t: 'num', key: 'circle', label: 'Circle in the glide (m)', tip: 'How wide a circle it is trimmed to fly, so it stays near the field. Flyers set this with a little weight in one wing tip or a bent fin. 0 is straight ahead.', min: 0, max: 1000, step: 5 },
    { t: 'select', key: 'glideStart', label: 'The glide starts', tip: 'With the ejection charge: it pushes the pod off or frees the tailplane. At the highest point: for a glider that changes over by itself.', options: [{ value: 'ejection', label: 'When the ejection charge fires' }, { value: 'top', label: 'At the highest point' }] },
    { t: 'num', key: 'twist', label: 'Twist between the halves (°)', tip: 'No wing is built perfectly straight. A small twist makes the glider roll slowly as it climbs, which keeps it from looping. 1 degree is a guess for a careful build.', min: -10, max: 10, step: 0.5, advanced: true },
  ],
  tail: [
    { t: 'len', key: 'span', label: 'Length of each half', tip: 'From the body to the tip.', min: 0.01 },
    ...outline('tailplane'),
    { t: 'num', key: 'tilt', label: 'Tilt (°)', tip: 'How far the front edge points down. It holds the nose up in the glide. “Trim the glider” finds the angle for you.', min: -15, max: 15, step: 0.25 },
    { t: 'check', key: 'popUp', label: 'Tilts only when the glide starts', tip: 'A pop-up tailplane: a thread or the pod holds it flat while it climbs, and a rubber band pulls it up when it is let go.' },
    { t: 'num', key: 'tiltUp', label: 'Tilt on the way up (°)', tip: 'The angle it is held at until the glide starts.', min: -15, max: 15, step: 0.25, when: (c) => !!c.popUp },
  ],
  fin: [
    { t: 'len', key: 'span', label: 'Height', tip: 'From the body to the end of the fin.', min: 0.005 },
    ...outline('fin'),
    { t: 'select', key: 'angle', label: 'Which side', tip: 'Under the body keeps it out of the flame of a pod that rides on top.', options: [{ value: '270', label: 'Under the body' }, { value: '90', label: 'On top of the body' }] },
  ],
};
