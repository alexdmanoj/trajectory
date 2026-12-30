/**
 * The launch pad of the 3D flight, sized to the rocket that stands on it: a tripod with a thin steel rod for a rocket with launch lugs, a heavier
 * one with an aluminium rail for a rocket with rail buttons. Only for the picture: the flight uses the length and the lean of the rod and nothing else.
 *
 * Lengths are in metres. The rocket's tail stands at the height `lift` over the pad's middle; "along" is measured from there up its axis.
 */
export interface PadMount {
  kind: 'lug' | 'rail' | 'none';
  /** Radians round the body, as the rocket is drawn (0 is +X, a quarter turn is -Z). */
  angle: number;
  /** Lug: from the rocket's axis to its own. Rail button: from the axis to the skin it is screwed to. */
  radius: number;
  /** Lug: the hole. Rail button: the neck and the head. */
  inner: number; outer: number;
  /** Rail button: how far the head's far face is from the skin. */
  reach: number;
  /** The lowest one, above the tail. */
  up: number;
}
export interface PadInput { railLength: number; bodyR: number; /** how far the motor stands out below the tail */ drop: number; mount: PadMount }
export interface PadPlan {
  kind: 'rod' | 'rail';
  /** The tail's height over the grass. */
  lift: number;
  /** From the tail down to the blast plate, and from there down to the hinge the head tilts on. */
  gap: number; hinge: number;
  /** Half the width of the blast plate. */
  plate: number;
  /** How far out the feet stand. */
  foot: number;
  /** The rod or rail: half its width, how far its middle is from the rocket's axis, which way round, how far it goes up from the tail. */
  guide: { half: number; off: number; angle: number; up: number };
  /** Everything stands within this distance. */
  reach: number;
}

const clamp = (x: number, lo: number, hi: number) => Math.min(Math.max(x, lo), hi);

export function padPlan({ railLength, bodyR, drop, mount }: PadInput): PadPlan {
  const u = clamp(railLength, 0.9, 3), kind = mount.kind === 'rail' || (mount.kind === 'none' && bodyR > 0.028) ? 'rail' : 'rod';
  // the flame needs room to spread, and the wider the motor the more of it
  const gap = drop + clamp(bodyR * 2.6, 0.045, 0.16), hinge = kind === 'rail' ? 0.075 : 0.042;
  const plate = kind === 'rail' ? clamp(Math.max(0.1 * u, bodyR * 2.4 + 0.05), 0.15, 0.4) : clamp(Math.max(0.125 * u, bodyR * 2 + 0.045), 0.11, 0.3);
  const lift = Math.max(kind === 'rail' ? clamp(0.2 * u, 0.34, 0.6) : clamp(0.2 * u, 0.18, 0.42), gap + hinge + (kind === 'rail' ? 0.17 : 0.085));
  const foot = Math.max((kind === 'rail' ? 0.3 : 0.34) * u, plate * 2.1, lift * 1.5);
  // a rod slides in the lug with a little play; a rail lets the button's neck through and holds its head
  const half = kind === 'rail' ? (mount.outer > 0.0135 ? 0.0381 : 0.0254) / 2 : clamp((mount.kind === 'lug' ? mount.inner : 0.0038) * 0.42, 0.0014, 0.0063);
  const off = kind === 'rail' ? (mount.kind === 'rail' ? mount.radius + Math.max(mount.reach - half * 0.5, 0.0015) : bodyR + 0.004) + half : mount.kind === 'lug' ? mount.radius : bodyR + half + 0.0015;
  return { kind, lift, gap, hinge, plate, foot, guide: { half, off, angle: mount.angle, up: Math.max(railLength, 0.2) }, reach: foot + 0.12 };
}

/** Which way the rod points, x along the wind, y up and z to the right of it, for a lean of `tilt` towards `aim` (radians, 0 is into the wind). */
export const rodWay = (tilt: number, aim: number): [number, number, number] => [-Math.sin(tilt) * Math.cos(aim), Math.cos(tilt), -Math.sin(tilt) * Math.sin(aim)];
