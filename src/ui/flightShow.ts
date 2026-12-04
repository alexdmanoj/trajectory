/**
 * The home page rocket's little flight, worked out frame by frame so it has weight: it builds speed, wobbles, trails
 * smoke, and either floats back on its parachute or flips and falls. It is an illustration of the stability verdict,
 * not a plot of the simulated flight.
 */
export type FlightKind = 'straight' | 'lean' | 'wander' | 'tumble';

export interface FlightStage {
  rocket: HTMLElement; flame: HTMLElement; smoke: HTMLElement;
  /** The drawn rocket inside its button: length, width, and where its middle sits (px, button coordinates). */
  length: number; width: number; midX: number; midY: number; buttonWidth: number;
  /** How far up it has to go to be out of sight (px). */
  exit: number;
  /** Above 1 for a weaker motor: everything takes longer. */
  pace: number;
}

const DEG = Math.PI / 180;
const smooth = (v: number) => { const t = Math.min(1, Math.max(0, v)); return t * t * (3 - 2 * t); };

/** Calls `step(t, dt)` every frame until it returns false or the rocket leaves the page. */
function frames(el: HTMLElement, step: (t: number, dt: number) => boolean): Promise<void> {
  return new Promise((done) => {
    let t = 0, last = performance.now();
    const tick = (now: number) => {
      const dt = Math.min((now - last) / 1000, 1 / 30);
      last = now; t += dt;
      if (el.isConnected && step(t, dt)) requestAnimationFrame(tick); else done();
    };
    requestAnimationFrame(tick);
  });
}

const place = (el: HTMLElement, x: number, y: number, angle: number, size = 1) => {
  el.style.transform = `translate(${x.toFixed(1)}px, ${y.toFixed(1)}px) rotate(${(angle / DEG).toFixed(2)}deg) scale(${size.toFixed(3)})`;
};

/** One soft puff left behind at the nozzle. */
function puff(s: FlightStage, x: number, y: number, angle: number, size: number) {
  const tail = (s.length / 2 + 8) * size;
  const dot = document.createElement('i');
  const d = s.width * size * (0.45 + Math.random() * 0.35);
  dot.style.cssText = `left:${s.midX + x - Math.sin(angle) * tail}px;top:${s.midY + y + Math.cos(angle) * tail}px;width:${d}px;height:${d}px`;
  s.smoke.appendChild(dot);
  const drift = (Math.random() - 0.5) * 30;
  dot.animate(
    [{ opacity: 0.5, transform: 'translate(-50%, -50%) scale(.5)' }, { opacity: 0, transform: `translate(calc(-50% + ${drift}px), calc(-50% + 14px)) scale(2.6)` }],
    { duration: 900 + Math.random() * 600, easing: 'ease-out', fill: 'forwards' },
  ).finished.then(() => dot.remove(), () => dot.remove());
}

/** Engine out. The flicker animation sets its own opacity and would beat an inline one, so the flame is switched off by its class. */
const cutEngine = (s: FlightStage) => s.flame.classList.remove('lit');

const flicker = (s: FlightStage, power: number) => {
  s.flame.style.opacity = power.toFixed(2);
  const now = performance.now() / 1000; // two beating waves: it flutters without jittering
  s.flame.style.height = `${Math.max(40, s.width * 1.6) * power * (1 + 0.14 * Math.sin(now * 47) + 0.09 * Math.sin(now * 29))}px`;
};

/** Stable, leaning into the wind, or wandering: the rocket goes where its nose points, picking up speed. */
async function climb(s: FlightStage, kind: Exclude<FlightKind, 'tumble'>): Promise<{ x: number }> {
  const side = kind === 'lean' ? -1 : Math.random() < 0.5 ? -1 : 1;
  let x = 0, y = 0, v = 0, phase = 0, since = 0;
  await frames(s.rocket, (t, dt) => {
    const u = t / s.pace;
    v += (260 + 900 * smooth(u / 0.5)) / s.pace * dt;
    phase += (kind === 'wander' ? 8 + 2 * Math.sin(u * 5) : 11) * dt;
    let angle: number;
    if (kind === 'wander') angle = (side * 26 * smooth(u / 1.3) + (5 + 22 * smooth(u / 0.9)) * Math.sin(phase)) * DEG;
    else angle = ((kind === 'lean' ? -24 * smooth(u / 1.1) : 0) + 2.6 * Math.exp(-2.4 * u) * Math.sin(phase)) * DEG;
    x += v * Math.sin(angle) * dt;
    y -= v * Math.cos(angle) * dt;
    place(s.rocket, x, y, angle);
    flicker(s, 1);
    if ((since += dt) > 0.03) { since = 0; puff(s, x, y, angle, 1); }
    return y > -s.exit && t < 6;
  });
  return { x };
}

/** Floats back down under a parachute, swinging, and settles on the pad. */
async function parachute(s: FlightStage, fromX: number): Promise<void> {
  cutEngine(s);
  const noseTop = s.midY - s.length / 2;
  const chute = document.createElement('span');
  chute.className = 'chute';
  chute.setAttribute('aria-hidden', 'true');
  chute.style.cssText = `left:${s.midX}px;top:${noseTop}px`;
  chute.innerHTML = '<svg viewBox="0 0 100 80"><path class="lines" d="M4 34 L50 80 M34 38 L50 80 M66 38 L50 80 M96 34 L50 80"/><path class="canopy" d="M4 34 C8 -8 92 -8 96 34 Q81 24 66 38 Q50 26 34 38 Q19 24 4 34 Z"/></svg>';
  s.rocket.appendChild(chute);
  // it comes down at half size, so the canopy fits on the card with it all the way to the ground
  const small = 0.5, startY = -s.length * 0.75, floorY = (s.length / 2) * (1 - small), startX = Math.max(-60, Math.min(60, fromX * 0.35));
  const takes = 3.1;
  s.rocket.style.opacity = '0';
  await frames(s.rocket, (t) => {
    const u = Math.min(1, t / takes);
    const settle = 1 - smooth((u - 0.7) / 0.3); // the swinging dies away as it nears the ground
    const swing = (1 - 0.6 * smooth(u)) * settle;
    const y = startY + (floorY - startY) * (1 - Math.pow(1 - u, 1.35));
    const x = startX * (1 - u * 0.7) * settle + 22 * swing * Math.sin(t * 2.7);
    place(s.rocket, x, y, -11 * swing * Math.cos(t * 2.7) * DEG, small);
    s.rocket.style.opacity = String(smooth(t / 0.35));
    chute.style.setProperty('--open', String(smooth(t / 0.45)));
    return u < 1;
  });
  await chute.animate([{ opacity: 1 }, { opacity: 0, transform: 'translate(-30%, 40px) scale(.9, .4) rotate(-20deg)' }], { duration: 550, easing: 'ease-in', fill: 'forwards' }).finished;
  chute.remove();
  // down safely: it grows back to its full size on the pad
  let u = 0;
  await frames(s.rocket, (_, dt) => {
    u = Math.min(1, u + dt / 0.55);
    const size = small + (1 - small) * smooth(u);
    place(s.rocket, 0, (s.length / 2) * (1 - size), 0, size);
    return u < 1;
  });
}

/** Unstable: thrust pushes wherever the nose happens to point while it flips, then it falls, bounces and rolls flat. */
async function tumble(s: FlightStage): Promise<void> {
  const floor = s.length / 2, reach = Math.max(40, s.buttonWidth / 2 - s.length * 0.25);
  const side = Math.random() < 0.5 ? -1 : 1;
  let x = 0, y = 0, vx = 0, vy = 0, angle = 0, spin = side * (0.9 + Math.random() * 0.6), size = 1, since = 0, rest = 0;
  await frames(s.rocket, (t, dt) => {
    const burning = t < 1.35;
    size += (0.48 - size) * Math.min(1, dt * 3.2);
    const half = (s.length * size) / 2, thin = (s.width * size) / 2;
    const ext = half * Math.abs(Math.cos(angle)) + thin * Math.abs(Math.sin(angle));
    if (burning) {
      const push = 820 * smooth(t / 0.2) * (1 - smooth((t - 1.05) / 0.3));
      vx += Math.sin(angle) * push * dt;
      vy -= Math.cos(angle) * push * dt;
      spin += (side * 9 + 4 * Math.sin(t * 9)) * dt * smooth(t / 0.35);
      spin = Math.max(-10.5, Math.min(10.5, spin));
      flicker(s, 1 - smooth((t - 1) / 0.35));
      if ((since += dt) > 0.028) { since = 0; puff(s, x, y, angle, size); }
    } else cutEngine(s);
    vy += 430 * dt;
    const air = Math.exp(-1.25 * dt);
    vx *= air; vy *= air; spin *= Math.exp(-0.35 * dt);
    // keep it over the card: ease it back from the sides and the top
    vx -= (Math.max(0, Math.abs(x) - reach * 0.6) * Math.sign(x)) * 22 * dt;
    if (y - ext < -floor - 10) vy += 1500 * dt;
    x += vx * dt; y += vy * dt; angle += spin * dt;
    x = Math.max(-reach, Math.min(reach, x));
    if (y + ext >= floor) {
      y = floor - ext;
      if (vy > 60) { spin += vx * 0.012 + (Math.random() - 0.5) * 3; vy = -vy * 0.34; } else vy = 0;
      vx *= Math.exp(-4 * dt);
      spin += -22 * Math.sin(2 * (angle - Math.PI / 2)) * dt; // gravity lays it on its side
      spin *= Math.exp(-5 * dt);
      if (!burning && Math.abs(spin) < 0.35 && Math.abs(vy) < 8) rest += dt;
    }
    place(s.rocket, x, y, angle, size);
    return rest < 0.4 && t < 6;
  });
}

/** Flies one whole flight and leaves the rocket wherever it ended up; the caller puts it back on the pad. */
export async function flyShow(s: FlightStage, kind: FlightKind): Promise<void> {
  s.rocket.style.transition = 'none';
  s.rocket.style.transformOrigin = '50% 50%';
  if (kind === 'tumble') { await tumble(s); return; }
  const { x } = await climb(s, kind);
  if (kind === 'wander') return;
  await new Promise<void>((r) => setTimeout(r, 300));
  await parachute(s, x);
}

/** Undoes everything a flight set on the elements. */
export function landReset(rocket: HTMLElement, flame: HTMLElement): void {
  rocket.style.transform = ''; rocket.style.transformOrigin = ''; rocket.style.transition = ''; rocket.style.opacity = '';
  flame.style.opacity = ''; flame.classList.remove('lit');
  rocket.querySelector('.chute')?.remove();
}
