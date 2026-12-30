/**
 * Coming down on water. None of this changes a flight or its numbers: it only decides how the splash and the rocket that floats in it are drawn.
 */
const WATER = 1000, G = 9.80665, STEP = 1 / 60, SUB = 6;

/** How long the flight goes on after it hits the water, to watch the splash and see the rocket come up again, s. */
export const SPLASH_TIME = 8;

/** Half the width of the hole that something of this mass (kg) and speed (m/s) knocks in the water, m. The water it throws up weighs what the energy can lift, so this grows with the fourth root of the energy. */
export const splashSize = (mass: number, speed: number): number => 1.1 * ((0.5 * Math.max(mass, 0) * speed * speed) / (WATER * G)) ** 0.25;

export interface Float {
  /** how much of it is under water once it lies still, 0 to 1 */ under: number;
  /** its state `t` seconds after it touched the water: the height of its middle over the water (m), and how far it has lain down (0 as it hit, 1 lying on the water; it rocks a little past 1) */
  at: (t: number) => { y: number; lay: number };
}

/** How steeply a floating rocket points up: the motor end lies a little deeper. */
export const FLOAT_NOSE = 0.12;

/**
 * A closed tube that drops into water: it goes under, is braked by the water, is pushed up again by the water it takes the place of, and lies down on it.
 * `nose` is how steeply it points as it hits: 1 straight up, -1 straight down. Worked out once, so the time can be moved back and forth.
 */
export function floating(o: { mass: number; long: number; r: number; speed: number; nose: number }): Float {
  const long = Math.max(o.long, 0.02), r = Math.max(o.r, 0.003), clamp = (x: number, a: number, b: number) => Math.min(Math.max(x, a), b);
  const under = clamp(o.mass / (WATER * Math.PI * r * r * long * 0.9), 0.12, 0.92); // even a heavy one floats low for a while, on the air inside
  const from = Math.acos(clamp(o.nose, -1, 1)), to = Math.acos(FLOAT_NOSE), n = Math.ceil((SPLASH_TIME + 2) / STEP) + 1, ys = new Float32Array(n), lays = new Float32Array(n);
  const tall = (lay: number) => { const a = from + (to - from) * lay; return long * Math.abs(Math.cos(a)) + 2 * r * Math.abs(Math.sin(a)); };
  const quick = 2.4 / Math.sqrt(clamp(long, 0.4, 4)), dt = STEP / SUB;
  let y = tall(0) / 2, v = -Math.max(o.speed, 0), lay = 0, turning = 0, stopped = false;
  for (let i = 0; i < n; i++) {
    ys[i] = y; lays[i] = lay;
    for (let k = 0; k < SUB; k++) {
      const h = tall(lay), wet = clamp(0.5 - y / h, 0, 1), a = from + (to - from) * lay, end = Math.cos(a) ** 2;
      // it has to push some water along as well, so it is slower to turn round than its own mass says
      v += (dt * (-G + (G * wet) / under)) / (1 + (0.5 * wet) / under);
      const brake = wet * (end * (0.4 / (under * long)) + (1 - end) * (0.35 / (under * r))) * Math.abs(v) + 1.6 * wet;
      v /= 1 + brake * dt; y += v * dt;
      if (v >= 0 && wet > 0) stopped = true;
      if (stopped) { turning += dt * (quick * quick * (1 - lay) - 1.15 * quick * turning); lay += turning * dt; }
    }
  }
  return { under, at: (t) => { const x = clamp(t / STEP, 0, n - 1.001), i = Math.floor(x), f = x - i; return { y: ys[i]! + (ys[i + 1]! - ys[i]!) * f, lay: lays[i]! + (lays[i + 1]! - lays[i]!) * f }; } };
}
