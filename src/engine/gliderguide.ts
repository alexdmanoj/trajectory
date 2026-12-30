import type { GuidePart } from './guide';
import { getMaterial, type FinSet } from './model';
import { CIRCLE } from './glider';

/** How to build a glider's wing, tailplane and upright fin: replaces the words written for a ring of fins. `at` is where the front of the root is, behind the nose tip. */
export function glideGuide(c: FinSet, at: number, D: (m: number) => string): Partial<GuidePart> {
  const DEG = Math.PI / 180, mm = (m: number) => `${+(m * 1000).toFixed(1)} mm`, wood = getMaterial(c.material).name.toLowerCase(), what = c.glide === 'wing' ? 'wing' : c.glide === 'tail' ? 'tailplane' : 'fin';
  const tilt = c.tilt ?? 0, drop = (deg: number) => mm(Math.abs(c.rootChord * Math.sin(deg * DEG)));
  const lean = (deg: number) => (Math.abs(deg) < 0.05 ? 'level' : `with its front edge ${drop(deg)} ${deg > 0 ? 'lower' : 'higher'} than its back edge`);
  const rise = c.span * Math.sin((c.dihedral ?? 0) * DEG), arch = c.rootChord * ((c.camber ?? 0) / 100), flat = Math.abs(c.thickness / 2 - arch) < c.rootChord * 0.01;
  const size = [
    { label: 'Width at the body', value: D(c.rootChord) }, { label: 'Width at the tip', value: D(c.tipChord) }, { label: 'Tip set back', value: D(c.sweep) },
    { label: c.glide === 'fin' ? 'Height' : 'Length of each half', value: D(c.span) }, { label: 'Thickness', value: D(c.thickness) }, { label: 'Material', value: getMaterial(c.material).name },
    { label: 'Front edge starts (from the nose tip)', value: D(at) },
  ];
  const sand = c.crossSection === 'airfoil'
    ? `Sand the section: round the front edge, keep the full ${mm(c.thickness)} about a third of the way back, and taper from there to a thin back edge.`
    : c.crossSection === 'square' ? 'The edges are left square in this design. Rounding them would lower the drag a little.' : 'Round the front edge and sand the back edge thin.';
  const cad = [
    `Draw the outline of one ${c.glide === 'fin' ? 'fin' : 'half'} from the points in the table, or bring in the DXF, and extrude it ${mm(c.thickness)}.`,
    ...(c.glide === 'fin' ? [] : ['Mirror it on the other side of the body.']), ...(c.dihedral ? [`Turn each half up by ${c.dihedral}° about the line where it meets the body.`] : []),
    'A flat plate is close enough to check the fit. The shaped section is sanded by hand on a real one.',
  ];
  if (c.glide === 'wing') return {
    kind: 'Wing', summary: `Two halves, each ${D(c.span)} long, joined with the tips raised ${c.dihedral ?? 0}°.`, cad,
    dims: [...size, { label: 'Tips raised', value: `${c.dihedral ?? 0}°, which is ${D(rise)} at the tip` }, { label: 'Arch', value: `${c.camber ?? 0}% of the width, ${D(arch)} at the body` }, { label: 'Circle in the glide', value: (c.circle ?? CIRCLE) > 0 ? `about ${c.circle ?? CIRCLE} m across` : 'straight on' }],
    real: [
      `Cut two halves, one the mirror image of the other, from ${mm(c.thickness)} ${wood}. The grain runs along the wing, from the body to the tip. Pick the lightest stiff sheets you can find${c.density ? `: this design counts on ${c.density} kg/m³` : ''}.`,
      sand, ...(arch > 0 ? [flat ? `Leave the underside flat and curve only the top. That alone gives the arch of ${c.camber}%.` : `Give it its arch: halfway back, the middle of the wood stands ${mm(arch)} above a straight line from the front edge to the back edge.`] : []),
      'Weigh both halves and sand the heavier one until they match.',
      ...(c.dihedral ? [`Bevel the two edges that meet, lay one half flat, prop the tip of the other ${mm(rise * 2)} above the table, and glue them. Each tip then stands ${mm(rise)} above the middle.`] : ['Glue the two halves together in a straight line.']),
      `Glue the wing on the fuselage with its front edge ${D(at)} from the nose tip. Look from behind: neither half may be twisted.`,
      ...((c.circle ?? CIRCLE) > 0 ? [`Set the circle by throwing it by hand: a pinch of clay on one wing tip, or the back edge of the fin bent slightly, makes it turn. Aim for about ${c.circle ?? CIRCLE} m across.`] : []),
    ],
  };
  if (c.glide === 'tail') return {
    kind: 'Tailplane', summary: `One flat piece across the back of the fuselage, ${D(c.span * 2)} from tip to tip.`, cad,
    dims: [...size, { label: c.popUp ? 'Tilt in the glide' : 'Tilt', value: lean(tilt) }, ...(c.popUp ? [{ label: 'Tilt on the way up', value: lean(c.tiltUp ?? 0) }] : [])],
    real: [
      `Cut it from ${mm(c.thickness)} ${wood} with the grain from tip to tip.`, sand,
      ...(c.popUp
        ? [`Hinge it at its front edge with a strip of cloth tape so it can move. Held down, it sits ${lean(c.tiltUp ?? 0)}. Let go, a small rubber band pulls it until it sits ${lean(tilt)}.`, 'The pod or a thread that the ejection charge burns through holds it down on the way up. Try it many times on the ground: if it does not pop up, the glider dives.']
        : [`Glue it on ${lean(tilt)}. This small angle sets the glide, so check it with a ruler.`]),
      `The front of it goes ${D(at)} from the nose tip, square to the body and level with the wing when you look from behind.`,
    ],
  };
  return {
    kind: 'Upright fin', summary: `One fin, ${D(c.span)} high, ${Math.sin((c.angle ?? 0) * DEG) < 0 ? 'under' : 'on top of'} the back of the fuselage.`, cad, dims: size,
    real: [`Cut one ${what} from ${mm(c.thickness)} ${wood} with the grain running away from the body.`, sand, `Glue it ${Math.sin((c.angle ?? 0) * DEG) < 0 ? 'under' : 'on top of'} the fuselage, its front ${D(at)} from the nose tip, exactly straight ahead: a fin that points to one side makes the glider roll on the way up.`],
  };
}
