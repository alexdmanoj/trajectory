import type { Rocket } from '../../engine/model';
import { indexAt, sampleTrack } from '../../engine/playback';
import type { SimResult } from '../../engine/sim';
import { silhouetteShapes } from '../Silhouette';
import { figures } from './equations';
import { opensAt } from './flightPlan';

/** What each equation means, acted out by this rocket: small moving diagrams drawn beside the formula. */
export interface Inks { ink: string; soft: string; hot: string; fire: string; paper: string; font: string; mono: string }
type Ctx = CanvasRenderingContext2D;
export type Diagram = (ctx: Ctx, w: number, h: number, s: number, c: Inks) => void;

const clamp = (v: number) => Math.min(1, Math.max(0, v));
const ease = (k: number) => { const c = clamp(k); return c * c * (3 - 2 * c); };

function arrow(ctx: Ctx, x: number, y: number, dx: number, dy: number, color: string, thick = 3) {
  const long = Math.hypot(dx, dy);
  if (long < 3) return;
  const ux = dx / long, uy = dy / long, head = Math.min(13, long * 0.55), ex = x + dx, ey = y + dy;
  ctx.strokeStyle = ctx.fillStyle = color; ctx.lineWidth = thick; ctx.lineCap = 'butt';
  ctx.beginPath(); ctx.moveTo(x, y); ctx.lineTo(ex - ux * head * 0.8, ey - uy * head * 0.8); ctx.stroke();
  ctx.beginPath(); ctx.moveTo(ex, ey); ctx.lineTo(ex - ux * head - uy * head * 0.42, ey - uy * head + ux * head * 0.42); ctx.lineTo(ex - ux * head + uy * head * 0.42, ey - uy * head - ux * head * 0.42); ctx.fill();
}
/** A drafting dimension: a line with a tick at each end and its value in the middle. */
function measure(ctx: Ctx, x0: number, y0: number, x1: number, y1: number, label: string, color: string, c: Inks, side = -1) {
  const a = Math.atan2(y1 - y0, x1 - x0), nx = -Math.sin(a) * 5, ny = Math.cos(a) * 5;
  ctx.strokeStyle = color; ctx.lineWidth = 1.3; ctx.lineCap = 'butt';
  ctx.beginPath(); ctx.moveTo(x0, y0); ctx.lineTo(x1, y1);
  for (const [x, y] of [[x0, y0], [x1, y1]] as const) { ctx.moveTo(x - nx, y - ny); ctx.lineTo(x + nx, y + ny); }
  ctx.stroke();
  words(ctx, label, (x0 + x1) / 2 + nx * 2.8 * side, (y0 + y1) / 2 + ny * 2.8 * side, color, c, Math.abs(Math.sin(a)) > 0.7 ? (nx * side > 0 ? 'left' : 'right') : 'center');
}
function words(ctx: Ctx, text: string, x: number, y: number, color: string, c: Inks, align: CanvasTextAlign = 'left', size = 14, weight = 600) {
  ctx.font = `${weight} ${size}px ${c.font}`; ctx.fillStyle = color; ctx.textAlign = align; ctx.textBaseline = 'middle'; ctx.fillText(text, x, y);
}
function dot(ctx: Ctx, x: number, y: number, r: number, color: string, c: Inks) {
  ctx.fillStyle = color; ctx.strokeStyle = c.paper; ctx.lineWidth = 2; ctx.beginPath(); ctx.arc(x, y, r, 0, 7); ctx.fill(); ctx.stroke();
}
/** Air moving left to right past whatever is drawn. */
function air(ctx: Ctx, w: number, h: number, s: number, c: Inks, down = false) {
  ctx.strokeStyle = c.soft; ctx.lineWidth = 1.3; ctx.lineCap = 'round';
  const [run, across] = down ? [h, w] : [w, h];
  for (let i = 0; i < 15; i++) {
    const lane = ((i * 0.618) % 1) * across, at = ((i * 0.377) % 1 * run + s * (110 + (i % 4) * 24)) % run, long = 34 + (i % 3) * 14;
    ctx.globalAlpha = 0.34 * Math.sin((Math.PI * at) / run);
    ctx.beginPath(); if (down) { ctx.moveTo(lane, h - at); ctx.lineTo(lane, h - at + long); } else { ctx.moveTo(at, lane); ctx.lineTo(at - long, lane); } ctx.stroke();
  }
  ctx.globalAlpha = 1;
}

export function diagramsFor(rocket: Rocket, f: SimResult): Record<string, Diagram> {
  const v = figures(rocket, f), tr = f.track!, sil = silhouetteShapes(rocket), paths = sil.shapes.map((x) => new Path2D(x.d));
  const L = sil.length, D = v.d * 1000, cg = v.a.cg * 1000, cp = v.a.cp * 1000, wide = D + v.s * 2000;
  /** The rocket, nose at -x, turned by `angle` about the point `about` (mm from the nose), which sits at x, y. */
  const body = (ctx: Ctx, x: number, y: number, k: number, angle: number, about: number, c: Inks) => {
    ctx.save(); ctx.translate(x, y); ctx.rotate(angle); ctx.scale(k, k); ctx.translate(-about, 0);
    ctx.fillStyle = c.paper; ctx.strokeStyle = c.ink; ctx.lineWidth = 2.2 / k; ctx.lineJoin = 'round';
    for (const p of paths) { ctx.fill(p); ctx.stroke(p); }
    ctx.restore();
  };
  const curve = v.motor.curve, end = curve[curve.length - 1]![0];
  const thrustAt = (t: number) => { for (let i = 1; i < curve.length; i++) if (t <= curve[i]![0]) { const [a, p] = curve[i - 1]!, [b, q] = curve[i]!; return b > a ? p + ((q - p) * (t - a)) / (b - a) : q; } return 0; };
  const N = 240, pushed = [0]; // impulse so far
  for (let i = 1; i <= N; i++) pushed.push(pushed[i - 1]! + ((thrustAt((i / N) * end) + thrustAt(((i - 1) / N) * end)) / 2) * (end / N));
  const total = pushed[N]!, given = (t: number) => (pushed[Math.min(N, Math.round((t / end) * N))]! / total) * v.motor.impNs;

  /** Axes with a few round marks; returns where a value lands. */
  const plot = (ctx: Ctx, x: number, y: number, w: number, h: number, maxX: number, maxY: number, c: Inks, stepX: number, stepY: number, unitX: string, unitY: string) => {
    const X = (n: number) => x + (n / maxX) * w, Y = (n: number) => y + h - (n / maxY) * h;
    ctx.lineCap = 'butt'; ctx.lineWidth = 1;
    for (let n = stepY; n <= maxY; n += stepY) { ctx.strokeStyle = c.soft; ctx.globalAlpha = 0.28; ctx.beginPath(); ctx.moveTo(x, Y(n)); ctx.lineTo(x + w, Y(n)); ctx.stroke(); ctx.globalAlpha = 1; words(ctx, String(n), x - 9, Y(n), c.soft, c, 'right', 12, 500); }
    for (let n = 0; n <= maxX + 1e-9; n += stepX) words(ctx, `${Number(n.toFixed(2))}`, X(n), y + h + 15, c.soft, c, 'center', 12, 500);
    words(ctx, unitY, x - 9, y - 18, c.soft, c, 'right', 12, 500); words(ctx, unitX, x + w, y + h + 32, c.soft, c, 'right', 12, 500);
    ctx.strokeStyle = c.soft; ctx.lineWidth = 1.4; ctx.beginPath(); ctx.moveTo(x, y); ctx.lineTo(x, y + h); ctx.lineTo(x + w, y + h); ctx.stroke();
    return { X, Y };
  };

  return {
    // the rocket meets the air at a small angle: both ends make lift, the fins nearly eight times as much
    fins(ctx, w, h, s, c) {
      air(ctx, w, h, s, c);
      const k = Math.min((w * 0.84) / L, (h * 0.62) / wide), tilt = 0.12 * Math.sin(s * 1.25), x = w * 0.5, y = h * 0.52, mid = L * 0.56;
      body(ctx, x, y, k, tilt, mid, c);
      const at = (mm: number, out = 0) => [x + ((mm - mid) * Math.cos(tilt) - out * Math.sin(tilt)) * k, y + ((mm - mid) * Math.sin(tilt) + out * Math.cos(tilt)) * k] as const;
      const fin = v.a.parts.find((p) => p.type === 'fins')!, nose = v.a.parts.find((p) => p.type === 'nose')!, per = (h * 0.4) / (v.finLift * 0.12), sign = tilt / 0.12;
      const [fx, fy] = at(fin.cp * 1000), [nx, ny] = at(nose.cp * 1000);
      arrow(ctx, fx, fy, 0, -per * v.finLift * tilt * 0.9, c.hot, 5); arrow(ctx, nx, ny, 0, -per * 2 * tilt * 0.9, c.ink, 3);
      dot(ctx, fx, fy, 5, c.hot, c); dot(ctx, nx, ny, 5, c.ink, c);
      const up = sign > 0 ? -1 : 1;
      words(ctx, `Fins ${v.finLift.toFixed(1)}`, fx - 14, fy + up * h * 0.3, c.hot, c, 'right', 15); words(ctx, 'Nose 2.0', nx, ny + up * h * 0.16, c.ink, c, 'center', 15);
      const [r0x, r0y] = at(L + 11, -D / 2), [r1x, r1y] = at(L + 11, -D / 2 - v.s * 1000);
      measure(ctx, r0x, r0y, r1x, r1y, 's', c.soft, c, 1);
      const [q0x, q0y] = at(L + 11, D / 2), [q1x, q1y] = at(L + 11, -D / 2 + 1.5);
      measure(ctx, q0x, q0y, q1x, q1y, 'd', c.soft, c, 1);
    },
    // a gust knocks it sideways, and the air on its tail swings it straight again
    margin(ctx, w, h, s, c) {
      air(ctx, w, h, s, c);
      const loop = s % 4.6, hit = 0.55, t = loop - hit, swing = t < 0 ? 0 : 0.34 * Math.exp(-1.05 * t) * Math.sin(4.6 * t + 0.01) / 0.8;
      const k = Math.min((w * 0.84) / L, (h * 0.62) / wide), x = w * (0.08 + 0.84 * (cg / L)), y = h * 0.5;
      body(ctx, x, y, k, swing, cg, c);
      const px = x + (cp - cg) * k * Math.cos(swing), py = y + (cp - cg) * k * Math.sin(swing);
      arrow(ctx, px, py, 0, -swing * h * 1.15, c.hot, 5);
      if (loop < hit + 0.35) { ctx.globalAlpha = Math.sin((Math.PI * loop) / (hit + 0.35)); arrow(ctx, x + (12 - cg) * k, y + h * 0.38, 0, -h * 0.22, c.fire, 5); words(ctx, 'Gust', x + (12 - cg) * k + 14, y + h * 0.3, c.fire, c); ctx.globalAlpha = 1; }
      dot(ctx, x, y, 7, c.ink, c); dot(ctx, px, py, 7, c.hot, c);
      const low = y + h * 0.36;
      ctx.strokeStyle = c.soft; ctx.globalAlpha = 0.6; ctx.setLineDash([3, 4]); ctx.lineWidth = 1; ctx.beginPath(); ctx.moveTo(x, y + 10); ctx.lineTo(x, low); ctx.moveTo(px, py + 10); ctx.lineTo(px, low); ctx.stroke(); ctx.setLineDash([]); ctx.globalAlpha = 1;
      measure(ctx, x, low, px, low, `${v.a.margin.toFixed(2)} d`, c.hot, c, 1);
      words(ctx, 'CG', x, y - D * k * 0.5 - 15, c.ink, c, 'center'); words(ctx, 'CP', px, py - D * k * 0.5 - 15 + (swing > 0.03 ? D * k + 30 : 0), c.hot, c, 'center');
    },
    // the area under the curve fills up as the motor burns
    impulse(ctx, w, h, s, c) {
      const pad = 46, { X, Y } = plot(ctx, pad, 26, w - pad - 12, h - 84, 2, 22, c, 0.5, 5, 'seconds', 'N');
      const t = Math.min(end, ((s % 6) / 4.2) * end), line = (upTo: number) => { ctx.beginPath(); ctx.moveTo(X(0), Y(0)); for (const [a, n] of curve) { if (a > upTo) break; ctx.lineTo(X(a), Y(n)); } ctx.lineTo(X(upTo), Y(thrustAt(upTo))); };
      line(t); ctx.lineTo(X(t), Y(0)); ctx.closePath(); ctx.fillStyle = c.hot; ctx.globalAlpha = 0.2; ctx.fill(); ctx.globalAlpha = 1;
      line(end); ctx.strokeStyle = c.soft; ctx.lineWidth = 1.5; ctx.stroke();
      line(t); ctx.strokeStyle = c.hot; ctx.lineWidth = 3; ctx.lineJoin = 'round'; ctx.stroke();
      ctx.strokeStyle = c.hot; ctx.lineWidth = 1.2; ctx.beginPath(); ctx.moveTo(X(t), Y(0)); ctx.lineTo(X(t), Y(thrustAt(t))); ctx.stroke();
      if (t < end) dot(ctx, X(t), Y(thrustAt(t)), 6, c.fire, c);
      words(ctx, `${given(t).toFixed(2)} N·s`, w - 12, 48, c.hot, c, 'right', Math.min(34, w * 0.07), 700);
      words(ctx, `Thrust ${thrustAt(t).toFixed(1)} N`, w - 12, 82, c.soft, c, 'right', 14, 500);
    },
    // what the propellant is worth, against what the rocket really does with it
    ideal(ctx, w, h, s, c) {
      const pad = 46, { X, Y } = plot(ctx, pad, 26, w - pad - 12, h - 84, 2, 200, c, 0.5, 50, 'seconds', 'm/s');
      const t = Math.min(end, ((s % 6) / 3.6) * end), worth = (a: number) => v.exhaust * Math.log(v.m0 / (v.m0 - (v.m0 - v.m1) * (given(a) / v.motor.impNs))), flown = (a: number) => sampleTrack(tr, a).speed;
      const line = (g: (a: number) => number, back = false) => { for (let i = 0; i <= 70; i++) { const a = ((back ? 70 - i : i) / 70) * t; if (i === 0 && !back) ctx.moveTo(X(a), Y(g(a))); else ctx.lineTo(X(a), Y(g(a))); } };
      ctx.beginPath(); line(worth); line(flown, true); ctx.closePath(); ctx.fillStyle = c.soft; ctx.globalAlpha = 0.16; ctx.fill(); ctx.globalAlpha = 1;
      ctx.lineJoin = 'round'; ctx.lineWidth = 3;
      ctx.beginPath(); line(worth); ctx.strokeStyle = c.hot; ctx.stroke(); ctx.beginPath(); line(flown); ctx.strokeStyle = c.fire; ctx.stroke();
      dot(ctx, X(t), Y(worth(t)), 6, c.hot, c); dot(ctx, X(t), Y(flown(t)), 6, c.fire, c);
      const seen = ease((t - end * 0.55) / (end * 0.3)); ctx.globalAlpha = seen;
      words(ctx, `In theory ${Math.round(worth(t))}`, X(t) - 14, Y(worth(t)) - 20, c.hot, c, 'right', 15); words(ctx, `In flight ${Math.round(flown(t))}`, X(t) - 6, Y(flown(t)) + 26, c.fire, c, 'right', 15);
      { const m = (Y(worth(t)) + Y(flown(t))) / 2 + 8; words(ctx, 'lost to drag', X(t) - 12, m - 8, c.ink, c, 'right', 13, 500); words(ctx, 'and gravity', X(t) - 12, m + 9, c.ink, c, 'right', 13, 500); } ctx.globalAlpha = 1;
    },
    // thrust, drag and weight through the climb, each arrow with its force
    motion(ctx, w, h, s, c) {
      const t = Math.min(f.apogeeTime, ((s % 9) / 7.6) * f.apogeeTime), now = sampleTrack(tr, t), i = indexAt(tr, t), lean = Math.atan2(now.vx, Math.max(now.vz, 0.01));
      const angle = now.speed > 1 ? Math.min(1.5, lean) : 0.35, q = 0.5 * 1.2 * now.speed ** 2, drag = q * v.cd * v.area, thrust = tr.thrust[i]!, mass = v.m0 - (v.m0 - v.m1) * (given(Math.min(t, end)) / v.motor.impNs);
      const k = Math.min((h * 0.42) / L, (w * 0.5) / L), x = w * 0.42, y = h * 0.5, ux = Math.sin(angle), uy = -Math.cos(angle), px = (n: number) => Math.min(h * 0.32, Math.sqrt(n) * h * 0.15);
      body(ctx, x, y, k, angle + Math.PI / 2, L / 2, c);
      const tail = (L / 2) * k, tipX = x + ux * tail, tipY = y + uy * tail;
      if (thrust > 0.05) { arrow(ctx, tipX + ux * 8, tipY + uy * 8, ux * px(thrust), uy * px(thrust), c.fire, 5); words(ctx, `Thrust ${thrust.toFixed(1)} N`, tipX + ux * (px(thrust) + 8) + 16, tipY + uy * (px(thrust) + 8) + 6, c.fire, c, 'left', 15); }
      if (drag > 0.004) { arrow(ctx, x - ux * (tail + 6), y - uy * (tail + 6), -ux * px(drag), -uy * px(drag), c.hot, 5); }
      words(ctx, `Drag ${drag.toFixed(2)} N`, x - ux * (tail + 6 + px(drag)) - 14, y - uy * (tail + 6 + px(drag)), c.hot, c, 'right', 15);
      const weight = mass * 9.80665; arrow(ctx, x, y, 0, px(weight) * 1.25, c.ink, 5); dot(ctx, x, y, 5, c.ink, c); words(ctx, `Weight ${weight.toFixed(2)} N`, x + 16, y + px(weight) * 1.25, c.ink, c, 'left', 15);
      words(ctx, `${t.toFixed(1)} s`, w - 12, 26, c.ink, c, 'right', 24, 700); words(ctx, `${Math.round(now.speed)} m/s, ${Math.round(now.z)} m up`, w - 12, 52, c.soft, c, 'right', 14, 500);
    },
    // the parachute opens and the fall settles to the speed where drag equals weight
    descent(ctx, w, h, s, c) {
      const from = opensAt(f) - 1.5, span = 5, t = Math.min(span, ((s % 7) / 5.4) * span), now = sampleTrack(tr, from + t), fall = (a: number) => Math.max(0, -sampleTrack(tr, from + a).vz), falling = fall(t), split = w * 0.36, sway = 0.1 * Math.sin(s * 1.7);
      ctx.save(); ctx.beginPath(); ctx.rect(0, 0, split - 10, h); ctx.clip(); air(ctx, split - 10, h, s, c, true);
      const cx = split * 0.48, top = h * 0.2, wideC = Math.min(split * 0.66, h * 0.34) * Math.sqrt(Math.max(0.02, now.chute)), drop = h * 0.32;
      ctx.translate(cx, top); ctx.rotate(sway);
      if (now.chute > 0.02) {
        ctx.strokeStyle = c.soft; ctx.lineWidth = 1.2; ctx.beginPath(); for (const q of [-0.5, -0.17, 0.17, 0.5]) { ctx.moveTo(q * wideC, 0); ctx.lineTo(0, drop); } ctx.stroke();
        ctx.fillStyle = c.fire; ctx.beginPath(); ctx.moveTo(-wideC / 2, 0); ctx.bezierCurveTo(-wideC * 0.46, -wideC * 0.55, wideC * 0.46, -wideC * 0.55, wideC / 2, 0); for (const q of [0.33, 0, -0.33]) ctx.quadraticCurveTo(q * wideC, -wideC * 0.1, (q - 1 / 6) * wideC, 0); ctx.fill();
      }
      body(ctx, 0, drop + h * 0.17, (h * 0.34) / L, Math.PI / 2, L / 2, c); ctx.restore();
      const { X, Y } = plot(ctx, split + 46, 26, w - split - 58, h - 84, span, 16, c, 1, 4, 'seconds', 'm/s');
      ctx.strokeStyle = c.hot; ctx.setLineDash([6, 5]); ctx.lineWidth = 1.5; ctx.beginPath(); ctx.moveTo(X(0), Y(v.descent)); ctx.lineTo(X(span), Y(v.descent)); ctx.stroke(); ctx.setLineDash([]);
      words(ctx, `drag = weight at ${v.descent.toFixed(1)}`, X(span), Y(v.descent) + 18, c.hot, c, 'right', 14);
      ctx.beginPath(); for (let i = 0; i <= 90; i++) { const a = (i / 90) * t; ctx[i ? 'lineTo' : 'moveTo'](X(a), Y(Math.min(16, fall(a)))); } ctx.strokeStyle = c.fire; ctx.lineWidth = 3; ctx.lineJoin = 'round'; ctx.stroke();
      dot(ctx, X(t), Y(Math.min(16, falling)), 6, c.fire, c);
      words(ctx, `${falling.toFixed(1)} m/s`, w - 12, 42, c.ink, c, 'right', 24, 700); words(ctx, 'falling speed', w - 12, 66, c.soft, c, 'right', 14, 500);
    },
  };
}
