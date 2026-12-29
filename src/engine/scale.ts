import type { Child, Parent, Rocket } from './model';

const mapChild = (c: Child, k: number): void => {
  c.offset *= k;
  switch (c.type) {
    case 'fins': c.rootChord *= k; c.tipChord *= k; c.span *= k; c.sweep *= k; c.thickness *= k; if (c.points) c.points = c.points.map(([x, y]) => [x * k, y * k] as [number, number]); for (const key of ['tabLength', 'tabHeight', 'tabShift', 'filletRadius'] as const) if (c[key] !== undefined) c[key]! *= k; break;
    case 'lug': c.length *= k; c.outerDiameter *= k; c.thickness *= k; break;
    case 'railbutton': c.outerDiameter *= k; c.innerDiameter *= k; c.baseHeight *= k; c.flangeHeight *= k; c.separation *= k; if (c.height !== undefined) c.height *= k; if (c.screwHeight !== undefined) c.screwHeight *= k; break;
    case 'tubefins': c.length *= k; c.outerDiameter *= k; c.thickness *= k; break;
    case 'ring': c.length *= k; c.outerDiameter *= k; c.innerDiameter *= k; break;
    case 'innertube': c.length *= k; c.outerDiameter *= k; c.thickness *= k; break;
    case 'mass': c.length *= k; c.diameter *= k; c.mass *= k ** 3; if (c.landProp !== undefined) c.landProp *= k; if (c.landFeet !== undefined) c.landFeet *= k; if (c.landPush !== undefined) c.landPush *= k ** 3; if (c.landBattery !== undefined) c.landBattery *= k ** 3; break; // the same material, so weight grows with volume
    case 'parachute': c.diameter *= k; c.packedLength *= k; if (c.lineLength !== undefined) c.lineLength *= k; if (c.stripLength !== undefined) c.stripLength *= k; if (c.stripWidth !== undefined) c.stripWidth *= k; break;
    case 'motor': break; // a motor is a real product of a fixed size
    case 'strapon': c.radialOffset *= k; for (const p of c.components) mapParent(p, k); break;
  }
};

function mapParent(p: Parent, k: number): void {
  p.length *= k; p.thickness *= k;
  if (p.type === 'nose') p.baseDiameter *= k;
  else if (p.type === 'tube') p.outerDiameter *= k;
  else { p.foreDiameter *= k; p.aftDiameter *= k; }
  if (p.cgOverride !== undefined) p.cgOverride *= k;
  if (p.type !== 'tube') for (const sh of [p.aftShoulder, p.type === 'transition' ? p.foreShoulder : undefined]) if (sh) { sh.length *= k; sh.diameter *= k; sh.thickness *= k; }
  for (const c of p.children) mapChild(c, k);
}

/** Every length and width of the rocket multiplied by `k` (weights of loose masses by k cubed). The motor keeps its real size. */
export function scaleRocket(r: Rocket, k: number): void {
  for (const s of r.stages) for (const p of s.components) mapParent(p, k);
}

/** The width of the first body tube, which is how people think of a rocket's size. */
export function bodyDiameter(r: Rocket): number | null {
  for (const s of r.stages) for (const p of s.components) if (p.type === 'tube') return p.outerDiameter;
  return null;
}

/** Overall length from the nose tip to the back of the last body part. */
export function totalLength(r: Rocket): number {
  return r.stages.reduce((t, s) => t + s.components.reduce((u, p) => u + p.length, 0), 0);
}
