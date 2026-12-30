/**
 * The hands on the transmitter, for a rocket with radio control: the stick on the screen, the keys W A S D or the arrows, and a game controller.
 * All three end up as one stick, `x` to the right and `y` up, from -1 to 1, and one switch that opens the parachute.
 */
export const pilot = {
  x: 0, y: 0,
  /** the parachute switch: once it is on it stays on until the next launch */ chute: false,
  /** where a finger or the mouse holds the stick on the screen */ hand: null as [number, number] | null,
  /** a game controller has been moved */ pad: false,
};
const held = new Set<string>();
const KEYS: Record<string, [number, number]> = { KeyW: [0, 1], ArrowUp: [0, 1], KeyS: [0, -1], ArrowDown: [0, -1], KeyA: [-1, 0], ArrowLeft: [-1, 0], KeyD: [1, 0], ArrowRight: [1, 0] };
/** Notes a key going down or up. True when it is one that moves the stick. */
export function pilotKey(code: string, down: boolean): boolean {
  if (!KEYS[code]) return false;
  if (down) held.add(code); else held.delete(code);
  return true;
}
/** Lets go of everything, as when the window loses the keyboard. */
export function letGo(): void { held.clear(); pilot.hand = null; }
/** Everything in the middle and the switch off, for a new launch. A key that is still down counts again at once. */
export function readyPilot(): void { pilot.chute = false; }

const DEAD = 0.12;
let pressed = false;
/** The stick of a game controller, without the small wobble round the middle. The left stick counts, or the right one when that is pushed further. */
function controller(open: () => void): [number, number] | null {
  const pads = typeof navigator !== 'undefined' && navigator.getGamepads ? navigator.getGamepads() : [];
  let best: [number, number] | null = null, size = DEAD, button = false;
  for (const p of pads) {
    if (!p?.connected) continue;
    if (p.buttons[0]?.pressed) button = true;
    for (const i of [0, 2]) {
      const x = p.axes[i] ?? 0, y = -(p.axes[i + 1] ?? 0), m = Math.hypot(x, y);
      if (m > size) { size = m; const k = Math.min((m - DEAD) / (1 - DEAD), 1) / m; best = [x * k, y * k]; }
    }
  }
  if (button && !pressed) open();
  pressed = button;
  if (best || button) pilot.pad = true;
  return best;
}

/** Works out where the stick is now. `dt` is the time since the last call in real seconds: a key pushes the stick over in a fifth of a second. `open` is called when the controller's first button is pressed. */
export function readPilot(dt: number, open: () => void): void {
  const pad = controller(open), at = pilot.hand ?? pad;
  if (at) { [pilot.x, pilot.y] = at; return; }
  let x = 0, y = 0;
  for (const k of held) { x += KEYS[k]![0]; y += KEYS[k]![1]; }
  x = Math.sign(x); y = Math.sign(y);
  const m = Math.hypot(x, y); if (m > 1) { x /= m; y /= m; }
  const go = (from: number, to: number) => { const step = dt * (to ? 5 : 8); return Math.abs(to - from) <= step ? to : from + Math.sign(to - from) * step; };
  pilot.x = go(pilot.x, x); pilot.y = go(pilot.y, y);
}

type Dir = readonly [number, number, number];
const dot = (p: Dir, q: Dir) => p[0] * q[0] + p[1] * q[1] + p[2] * q[2];
/**
 * What the stick asks for, along the rocket's own two directions. Right on the stick tips the nose to the right of the picture and up tips it away from
 * the viewer, whichever way the camera looks and also when the rocket lies on its side. `right` is the picture's right in the scene (its height does not
 * matter), `a` and `b` are the two directions fixed to the rocket and `nose` is where it points; y is up in all of them.
 */
export function stickToRocket(x: number, y: number, right: Dir, a: Dir, b: Dir, nose: Dir): [number, number] {
  if (!x && !y) return [0, 0];
  const m = Math.hypot(right[0], right[2]) || 1, rx = right[0] / m, rz = right[2] / m;
  const w: Dir = [x * rx + y * rz, 0, x * rz - y * rx], lift = -dot(w, nose), d: Dir = [w[0], lift, w[2]]; // tipping it over the way it already leans takes the nose down
  const p = dot(d, a), q = dot(d, b), size = Math.hypot(p, q);
  return size > 1 ? [p / size, q / size] : [p, q];
}
