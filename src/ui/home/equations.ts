import { analyze } from '../../engine/analysis';
import { makeDragModel } from '../../engine/drag';
import { finTrapezoid } from '../../engine/geometry';
import { motorMounts, type BodyTube, type FinSet, type Parachute, type Rocket } from '../../engine/model';
import { getMotor } from '../../engine/motors';
import { sampleTrack } from '../../engine/playback';
import { isa, type SimResult } from '../../engine/sim';

/** A formula as a small tree: plain text, a fraction, a root, or something raised or lowered. `hot` is drawn in the accent colour. */
export type Maths = string | { over: Maths[]; under: Maths[] } | { root: Maths[] } | { low: string } | { high: string } | { hot: Maths[] } | { integral: string; to: Maths[] };
export interface Equation {
  id: string; title: string; text: string;
  formula: Maths[];
  /** The formula in one line, for screen readers and for anyone without the animation. */
  plain: string;
  /** Symbol, what it is, its value on this rocket. */
  where: Array<[string, string, string]>;
  result: string;
  /** Drawn beside the values: thrust against time. */
  curve?: Array<[number, number]>;
}

const G = 9.80665;
/** Air pressure from speed: the load the airframe feels. */
export const dynamicPressure = (altitude: number, speed: number): number => 0.5 * isa(altitude).rho * speed * speed;
/** The moment the airframe is loaded hardest. */
export function maxQ(f: SimResult): { t: number; q: number } {
  const tr = f.track!; let best = { t: 0, q: 0 };
  for (let i = 0; i < tr.t.length; i++) { const q = dynamicPressure(tr.z[i]!, Math.hypot(tr.vx[i]!, tr.vz[i]!)); if (q > best.q) best = { t: tr.t[i]!, q }; }
  return best;
}

/** Everything the equations need, worked out from the same rocket and the same flight as the rest of the page. */
export function figures(rocket: Rocket, f: SimResult) {
  const a = analyze(rocket), body = rocket.stages[0]!.components.find((p): p is BodyTube => p.type === 'tube')!;
  const fins = body.children.find((c): c is FinSet => c.type === 'fins')!, chute = body.children.find((c): c is Parachute => c.type === 'parachute')!;
  const motor = getMotor(motorMounts(rocket)[0]!.mount.motorId!)!;
  const { span: s, rootChord: root, tipChord: tip, sweep } = finTrapezoid(fins), d = a.refDiameter, R = d / 2;
  const mid = Math.hypot(s, sweep + (tip - root) / 2), K = 1 + R / (s + R);
  const finLift = (K * 4 * fins.count * (s / d) ** 2) / (1 + Math.sqrt(1 + ((2 * mid) / (root + tip)) ** 2));
  const area = Math.PI * R * R, peak = maxQ(f), at = sampleTrack(f.track!, peak.t), air = isa(at.z);
  const cd = makeDragModel(rocket)({ speed: at.speed, altitude: at.z, mach: at.speed / air.a, density: air.rho, temperature: air.T });
  const m0 = a.mass, m1 = a.mass - motor.propG / 1000, exhaust = motor.impNs / (motor.propG / 1000);
  const canopy = Math.PI * (chute.diameter / 2) ** 2;
  return {
    a, d, count: fins.count, s, root, tip, mid, K, finLift, area, cd, q: peak.q, qTime: peak.t, qSpeed: at.speed, rho: air.rho, drag: peak.q * cd * area,
    m0, m1, exhaust, ideal: exhaust * Math.log(m0 / m1), canopy, chuteCd: chute.cd, chuteSize: chute.diameter,
    descent: Math.sqrt((2 * m1 * G) / (isa(0).rho * chute.cd * canopy)), motor, thrustToWeight: motor.avgN / (m0 * G),
  };
}

const mm = (m: number) => `${(m * 1000).toFixed(1)} mm`, g = (kg: number) => `${(kg * 1000).toFixed(1)} g`;

export function equationsFor(rocket: Rocket, f: SimResult): Equation[] {
  const v = figures(rocket, f);
  return [
    {
      id: 'fins', title: 'How hard do the fins steer?', text: 'Barrowman’s 1966 result for the lift slope of a set of fins, with the extra lift they get from the body beside them.',
      formula: [{ hot: ['C', { low: 'Nα' }] }, ' = ', { over: ['4', 'N', 'K', ' (', 's', ' / ', 'd', ')', { high: '2' }], under: ['1 + ', { root: ['1 + (', { over: ['2', 'ℓ'], under: ['a', ' + ', 'b'] }, ')', { high: '2' }] }] }],
      plain: 'C_Nα = 4NK (s/d)² / (1 + √(1 + (2ℓ / (a + b))²))',
      where: [['N', 'fins', String(v.count)], ['s', 'semi-span', mm(v.s)], ['d', 'body diameter', mm(v.d)], ['ℓ', 'mid-chord line', mm(v.mid)], ['a, b', 'root and tip chord', `${(v.root * 1000).toFixed(1)}, ${mm(v.tip)}`], ['K', 'body interference', v.K.toFixed(3)]],
      result: `${v.finLift.toFixed(1)} per radian. The nose cone makes just 2.0, so the center of pressure sits back near the fins.`,
    },
    {
      id: 'margin', title: 'Will it fly straight?', text: 'If the center of pressure is behind the center of gravity, any wobble makes the air push the nose back in line.',
      formula: [{ hot: ['SM'] }, ' = ', { over: ['X', { low: 'CP' }, ' − ', 'X', { low: 'CG' }], under: ['d'] }],
      plain: 'SM = (X_CP − X_CG) / d',
      where: [['X_CP', 'center of pressure, from the nose', mm(v.a.cp)], ['X_CG', 'center of gravity, motor loaded', mm(v.a.cg)], ['d', 'body diameter', mm(v.d)]],
      result: `${v.a.margin.toFixed(2)} calibers. The usual target is 1 to 2: less may wander, much more turns hard into the wind.`,
    },
    {
      id: 'impulse', title: 'How much push is in the motor?', text: 'Total impulse is the area under the measured thrust curve. It sets the motor’s letter, and each letter is worth twice the one before.',
      formula: [{ hot: ['I', { low: 't' }] }, ' = ', { integral: '0', to: ['t', { low: 'b' }] }, ' ', 'T', ' d', 't'],
      plain: 'I_t = ∫ T dt, from ignition to burnout',
      where: [['T', 'peak thrust', `${v.motor.maxN.toFixed(1)} N`], ['T', 'average thrust', `${v.motor.avgN.toFixed(1)} N`], ['t_b', 'burn time', `${v.motor.burn.toFixed(2)} s`]],
      result: `${v.motor.impNs.toFixed(2)} N·s, a class ${v.motor.cls} motor. The early spike gets it off the rail; the long, flat part keeps it climbing.`,
      curve: v.motor.curve,
    },
    {
      id: 'ideal', title: 'How fast could it go?', text: 'Tsiolkovsky’s rocket equation: the speed the propellant is worth with no air and no gravity.',
      formula: [{ hot: ['Δ', 'v'] }, ' = ', 'v', { low: 'e' }, ' ln ', { over: ['m', { low: '0' }], under: ['m', { low: 'f' }] }],
      plain: 'Δv = v_e ln(m₀ / m_f)',
      where: [['v_e', 'effective exhaust velocity', `${Math.round(v.exhaust)} m/s`], ['m₀', 'liftoff mass', g(v.m0)], ['m_f', 'burnout mass', g(v.m1)]],
      result: `${Math.round(v.ideal)} m/s in theory. In flight it reaches ${Math.round(f.maxVelocity)} m/s: drag and gravity take the other ${Math.round(v.ideal - f.maxVelocity)}.`,
    },
    {
      id: 'motion', title: 'What is it fighting?', text: 'Newton’s second law along the flight path. The simulator solves it, with wind and pitch, in small steps with 4th-order Runge–Kutta.',
      formula: ['m', ' ', { over: ['d', 'v'], under: ['d', 't'] }, ' = ', 'T', ' − ', { hot: [{ over: ['1'], under: ['2'] }, ' ', 'ρ', 'v', { high: '2' }, 'C', { low: 'D' }, 'A'] }, ' − ', 'm', 'g', ' cos ', 'θ'],
      plain: 'm dv/dt = T − ½ρv²C_D A − mg cos θ',
      where: [['ρ', 'air density', `${v.rho.toFixed(3)} kg/m³`], ['v', `airspeed at max q`, `${v.qSpeed.toFixed(1)} m/s`], ['C_D', 'drag coefficient there', v.cd.toFixed(2)], ['A', 'frontal area', `${(v.area * 1e4).toFixed(2)} cm²`]],
      result: `${v.drag.toFixed(1)} N of drag at max q, ${(v.drag / (v.m0 * G)).toFixed(1)} times the rocket’s own weight.`,
    },
    {
      id: 'descent', title: 'Will it survive the landing?', text: 'Under the parachute, drag settles until it exactly balances weight. That fixes the descent rate.',
      formula: [{ hot: ['v', { low: 'd' }] }, ' = ', { root: [{ over: ['2', 'm', 'g'], under: ['ρ', 'C', { low: 'D' }, 'A'] }] }],
      plain: 'v_d = √(2mg / (ρ C_D A))',
      where: [['m', 'mass coming down', g(v.m1)], ['C_D', 'parachute drag coefficient', v.chuteCd.toFixed(2)], ['A', `canopy area, ${Math.round(v.chuteSize * 100)} cm across`, `${(v.canopy * 1e4).toFixed(0)} cm²`]],
      result: `${v.descent.toFixed(1)} m/s at sea level, about the speed of something dropped from ${((v.descent ** 2) / (2 * G)).toFixed(1)} m.`,
    },
  ];
}

const FACE = '"Cambria Math", Cambria, "STIX Two Math", "STIX Two Text", Georgia, "Times New Roman", serif';
interface Box { w: number; up: number; down: number; draw: (x: number, y: number) => void }

/** Lays a formula out like a textbook would, and paints it at the left of the given box, as large as fits. */
export function paintFormula(ctx: CanvasRenderingContext2D, formula: Maths[], x: number, y: number, w: number, h: number, ink: string, accent: string, biggest = 104): void {
  const letters = (text: string, size: number, color: string): Box => {
    // variables lean, numbers and signs stand, as in print
    const lean = /^[A-Za-zℓθρα]$|^SM$/.test(text) && text !== 'Δ', font = `${lean ? 'italic ' : ''}${size}px ${FACE}`;
    ctx.font = font; const w = ctx.measureText(text).width + (lean ? size * 0.04 : 0);
    return { w, up: size * 0.72, down: size * 0.22, draw: (x, y) => { ctx.font = font; ctx.fillStyle = color; ctx.textAlign = 'left'; ctx.textBaseline = 'alphabetic'; ctx.fillText(text, x, y); } };
  };
  const row = (items: Maths[], size: number, color: string): Box => {
    const boxes = items.map((m) => one(m, size, color));
    return {
      w: boxes.reduce((s, b) => s + b.w, 0), up: Math.max(...boxes.map((b) => b.up)), down: Math.max(...boxes.map((b) => b.down)),
      draw: (x, y) => { for (const b of boxes) { b.draw(x, y); x += b.w; } },
    };
  };
  const one = (m: Maths, size: number, color: string): Box => {
    if (typeof m === 'string') return letters(m, size, color);
    if ('hot' in m) return row(m.hot, size, accent);
    if ('low' in m) { const b = letters(m.low, size * 0.56, color); return { w: b.w + size * 0.05, up: 0, down: size * 0.36, draw: (x, y) => b.draw(x + size * 0.02, y + size * 0.2) }; }
    if ('high' in m) { const b = letters(m.high, size * 0.58, color); return { w: b.w + size * 0.05, up: size * 0.98, down: 0, draw: (x, y) => b.draw(x + size * 0.03, y - size * 0.42) }; }
    if ('integral' in m) {
      const from = letters(m.integral, size * 0.5, color), to = row(m.to, size * 0.5, color);
      return { w: size * 0.62 + Math.max(from.w, to.w), up: size * 1.25, down: size * 0.72, draw: (x, y) => {
        ctx.strokeStyle = color; ctx.lineWidth = size * 0.07; ctx.lineCap = 'round';
        ctx.beginPath(); ctx.moveTo(x + size * 0.56, y - size * 1.02); ctx.bezierCurveTo(x + size * 0.4, y - size * 1.24, x + size * 0.36, y - size * 0.9, x + size * 0.33, y - size * 0.27);
        ctx.bezierCurveTo(x + size * 0.3, y + size * 0.36, x + size * 0.26, y + size * 0.7, x + size * 0.1, y + size * 0.48); ctx.stroke();
        from.draw(x + size * 0.42, y + size * 0.62); to.draw(x + size * 0.62, y - size * 0.92);
      } };
    }
    if ('root' in m) {
      const b = row(m.root, size, color), lead = size * 0.5, line = size * 0.055;
      return { w: b.w + lead + size * 0.12, up: b.up + size * 0.2, down: b.down, draw: (x, y) => {
        const top = y - b.up - size * 0.12;
        ctx.strokeStyle = color; ctx.lineWidth = line; ctx.lineJoin = 'round';
        ctx.beginPath(); ctx.moveTo(x + size * 0.04, y - size * 0.18); ctx.lineTo(x + size * 0.15, y - size * 0.26); ctx.lineTo(x + size * 0.28, y + b.down * 0.95); ctx.lineTo(x + size * 0.45, top); ctx.lineTo(x + lead + b.w + size * 0.08, top); ctx.stroke();
        b.draw(x + lead, y);
      } };
    }
    const inner = size * 0.84, n = row(m.over, inner, color), u = row(m.under, inner, color), w = Math.max(n.w, u.w) + size * 0.28, axis = size * 0.27, gap = size * 0.14;
    return { w: w + size * 0.12, up: axis + gap + n.up + n.down, down: gap - axis + u.up + u.down, draw: (x, y) => {
      ctx.fillStyle = color; ctx.fillRect(x + size * 0.06, y - axis - size * 0.028, w, size * 0.056);
      n.draw(x + size * 0.06 + (w - n.w) / 2, y - axis - gap - n.down); u.draw(x + size * 0.06 + (w - u.w) / 2, y - axis + gap + u.up);
    } };
  };
  const probe = row(formula, 100, ink), size = Math.min(biggest, (w / probe.w) * 100, (h / (probe.up + probe.down)) * 100), box = row(formula, size, ink);
  box.draw(x, y + h / 2 + (box.up - box.down) / 2);
}

/** One small sum for a moment of the flight: the formula, the same with this rocket's numbers in it (SI units), and the answer. */
export interface Sum { left: Maths[]; formula: Maths[]; filled: Maths[]; answer: string; note: string; spoken: string }
export function sumsFor(rocket: Rocket, f: SimResult, times: { rail: number; burnout: number }): Record<'pad' | 'rail' | 'burnout' | 'top' | 'chute' | 'landing', Sum> {
  const v = figures(rocket, f), tr = f.track!, off = sampleTrack(tr, times.rail), out = sampleTrack(tr, times.burnout);
  const run = Math.hypot(off.x, off.z), pull = off.speed ** 2 / (2 * run), coast = out.z + out.vz ** 2 / (2 * G), hit = 0.5 * v.m1 * f.landingSpeed ** 2;
  const half = { over: ['1'], under: ['2'] }, cp = (v.a.cp * 1000).toFixed(1), cg = (v.a.cg * 1000).toFixed(1), d = (v.d * 1000).toFixed(1);
  return {
    pad: {
      left: ['SM'], formula: [{ over: ['X', { low: 'CP' }, ' − ', 'X', { low: 'CG' }], under: ['d'] }], filled: [{ over: [cp, ' − ', cg], under: [d] }],
      answer: `${v.a.margin.toFixed(2)} calibers`, note: 'stability margin', spoken: `Stability margin: ${cp} minus ${cg}, over ${d} millimetres, is ${v.a.margin.toFixed(2)} calibers.`,
    },
    rail: {
      left: ['a'], formula: [{ over: ['v', { high: '2' }], under: ['2', 'L'] }], filled: [{ over: [off.speed.toFixed(1), { high: '2' }], under: ['2 × ', run.toFixed(2)] }],
      answer: `${(pull / G).toFixed(0)} g`, note: 'average pull along the rail', spoken: `Average acceleration along the rail: ${off.speed.toFixed(1)} squared over 2 times ${run.toFixed(2)} metres is ${(pull / G).toFixed(0)} g.`,
    },
    burnout: {
      left: ['q'], formula: [half, ' ', 'ρ', 'v', { high: '2' }], filled: [half, ' × ', v.rho.toFixed(2), ' × ', v.qSpeed.toFixed(1), { high: '2' }],
      answer: `${(v.q / 1000).toFixed(1)} kPa`, note: 'max q, the hardest the air pushes', spoken: `Largest dynamic pressure: one half times ${v.rho.toFixed(2)} times ${v.qSpeed.toFixed(1)} squared is ${(v.q / 1000).toFixed(1)} kilopascals.`,
    },
    top: {
      left: ['h'], formula: ['z', { low: 'b' }, ' + ', { over: ['v', { low: 'z' }, { high: '2' }], under: ['2', 'g'] }], filled: [out.z.toFixed(0), ' + ', { over: [out.vz.toFixed(1), { high: '2' }], under: ['2 × ', '9.81'] }],
      answer: `${coast.toFixed(0)} m`, note: `with no air. Drag keeps it to ${f.apogee.toFixed(0)} m`, spoken: `Coasting with no air it would reach ${coast.toFixed(0)} metres; drag keeps it to ${f.apogee.toFixed(0)}.`,
    },
    chute: {
      left: ['v', { low: 'd' }], formula: [{ root: [{ over: ['2', 'm', 'g'], under: ['ρ', 'C', { low: 'D' }, 'A'] }] }], filled: [{ root: [{ over: ['2 × ', v.m1.toFixed(4), ' × ', '9.81'], under: ['1.225', ' × ', v.chuteCd.toFixed(1), ' × ', v.canopy.toFixed(4)] }] }],
      answer: `${v.descent.toFixed(1)} m/s`, note: 'where drag balances weight', spoken: `Descent speed: ${v.descent.toFixed(1)} metres per second, where drag balances weight.`,
    },
    landing: {
      left: ['E'], formula: [half, ' ', 'm', 'v', { high: '2' }], filled: [half, ' × ', v.m1.toFixed(4), ' × ', f.landingSpeed.toFixed(1), { high: '2' }],
      answer: `${hit.toFixed(1)} J`, note: 'energy when it touches down', spoken: `Energy at landing: one half times ${v.m1.toFixed(4)} kilograms times ${f.landingSpeed.toFixed(1)} squared is ${hit.toFixed(1)} joules.`,
    },
  };
}
