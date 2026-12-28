import { useEffect, useMemo, useRef, useState } from 'react';
import { analyze } from '../../engine/analysis';
import type { Rocket } from '../../engine/model';
import { indexAt, sampleTrack } from '../../engine/playback';
import type { SimResult } from '../../engine/sim';
import { toDisplay, unitSymbol } from '../../engine/units';
import { useSettings } from '../../store/settings';
import { silhouetteShapes } from '../Silhouette';
import { dynamicPressure, maxQ, sumsFor } from './equations';
import { Worked } from './Worked';
import { cameraAt, CHUTE_DELAY, follow, headingAt, momentAt, moments, opensAt, rulerLines, storyFlight, TILT, timeAt, WIND, type Moment } from './flightPlan';

const LEAN = (TILT * Math.PI) / 180;
const STAND = 0.03; // metres: the launch pad holds the rocket's tail this far off the ground
const FT = 3.28084;
const NAMES: Record<Moment['id'], string> = { pad: 'On the pad', rail: 'Rail exit', burnout: 'Burnout', top: 'Apogee', chute: 'Recovery', landing: 'Landing' };

/** The same scatter every time, so scrolling back plays the same smoke backwards. */
const chance = (n: number) => { const v = Math.sin(n * 127.1 + 11.7) * 43758.5453; return v - Math.floor(v); };
/** A soft round puff, painted once and then stamped. */
function puffOf(color: string): HTMLCanvasElement {
  const c = document.createElement('canvas'); c.width = c.height = 64;
  const x = c.getContext('2d')!, g = x.createRadialGradient(32, 32, 0, 32, 32, 32);
  for (let i = 0; i <= 8; i++) g.addColorStop(i / 8, `rgba(0, 0, 0, ${(Math.cos((Math.PI * i) / 8) + 1) / 2})`);
  x.fillStyle = g; x.fillRect(0, 0, 64, 64); x.globalCompositeOperation = 'source-in'; x.fillStyle = color; x.fillRect(0, 0, 64, 64);
  return c;
}

/** One paint of the flight at time `t`. Everything but the rocket's size is to scale. `clock` (seconds, running) moves the wind and the flame; null = a still picture. */
function paint(ctx: CanvasRenderingContext2D, el: HTMLElement, f: SimResult, body: { paths: Path2D[]; length: number; cg: number; cp: number }, t: number, metric: boolean, puff: HTMLCanvasElement, clock: number | null) {
  const w = ctx.canvas.clientWidth, h = ctx.canvas.clientHeight, narrow = w < 800;
  const css = getComputedStyle(el);
  const ink = css.getPropertyValue('--fs-ink').trim(), soft = css.getPropertyValue('--fs-soft').trim(), line = css.getPropertyValue('--fs-line').trim();
  const ground = css.getPropertyValue('--fs-ground').trim(), fire = css.getPropertyValue('--fs-fire').trim(), paper = css.getPropertyValue('--fs-bg').trim();
  const tr = f.track!, now = sampleTrack(tr, t), landed = t >= tr.t[tr.t.length - 1]!;
  const cam = cameraAt(f, t, { width: w, height: h, narrow });
  const X = (m: number) => cam.padX + m * cam.scale, Y = (m: number) => cam.groundY - (m + STAND) * cam.scale;
  ctx.clearRect(0, 0, w, h);
  ctx.font = `500 12px ${css.fontFamily}`;
  ctx.lineCap = 'round'; ctx.lineJoin = 'round';

  // the ruler: lines across the sky, their heights written at the right edge
  const unit = metric ? 1 : 1 / FT;
  ctx.textAlign = 'right'; ctx.textBaseline = 'alphabetic';
  const words = el.querySelector<HTMLElement>('.fs-words'), clear = narrow || !words ? 0 : words.offsetLeft + words.offsetWidth; // the lines start beside the words, not behind them
  const fade = ctx.createLinearGradient(clear, 0, clear + 90, 0);
  fade.addColorStop(0, clear ? 'rgba(128, 128, 128, 0)' : line); fade.addColorStop(1, line);
  for (const { value, alpha } of rulerLines(cam.scale, cam.groundY / cam.scale, unit)) {
    const y = Math.round(cam.groundY - value * unit * cam.scale) + 0.5;
    ctx.globalAlpha = alpha;
    ctx.strokeStyle = fade; ctx.lineWidth = 1;
    ctx.beginPath(); ctx.moveTo(clear, y); ctx.lineTo(w, y); ctx.stroke();
    if (y > 100) { ctx.fillStyle = soft; ctx.fillText(`${value} ${metric ? 'm' : 'ft'}`, w - (narrow ? 14 : 24), y - 6); }
  }
  ctx.globalAlpha = 1;

  // the wind: faint streaks that run faster the higher they are, as the simulator's wind does
  if (clock !== null) {
    ctx.strokeStyle = soft; ctx.lineWidth = 1.2;
    for (let i = 0; i < 22; i++) {
      const up = 0.06 + 0.9 * chance(i), y = cam.groundY * (1 - up), fast = 26 + 74 * Math.pow(up, 0.6), room = w - clear, x = (chance(i + 50) * room + clock * fast) % room, long = fast * (0.35 + 0.4 * chance(i + 90));
      ctx.globalAlpha = 0.3 * Math.sin((Math.PI * x) / room) ** 0.6;
      ctx.beginPath(); ctx.moveTo(clear + x, y); ctx.lineTo(clear + Math.min(room, x + long), y); ctx.stroke();
    }
    ctx.globalAlpha = 1;
  }

  // ground, launch rail and blast plate
  ctx.fillStyle = ground; ctx.fillRect(0, cam.groundY, w, h - cam.groundY);
  ctx.strokeStyle = soft; ctx.lineWidth = 1.5;
  ctx.beginPath(); ctx.moveTo(0, cam.groundY); ctx.lineTo(w, cam.groundY); ctx.stroke();
  // the rail is a metre long and leans the way the rocket will go; the rocket rides on its upper side
  const long = Math.max(cam.scale, 12), foot = X(0.022 / Math.cos(LEAN) - STAND * Math.tan(LEAN));
  ctx.lineWidth = Math.min(5, Math.max(1.5, 0.008 * cam.scale));
  ctx.beginPath(); ctx.moveTo(foot, cam.groundY); ctx.lineTo(foot + Math.sin(LEAN) * long, cam.groundY - Math.cos(LEAN) * long); ctx.stroke();

  // smoke: a cloud at the pad, and a trail where the motor burned that drifts off downwind and thins out
  const grown = Math.max((body.length / 1000) * cam.scale, narrow ? 54 : 70);
  const stamp = (x: number, y: number, r: number, alpha: number) => { if (alpha > 0.01 && r > 0.5) { ctx.globalAlpha = alpha; ctx.drawImage(puff, x - r, y - r, r * 2, r * 2); } };
  if (t > 0) for (let i = 0; i < 26; i++) {
    const age = t - i * 0.012, side = chance(i + 200) - 0.42;
    if (age <= 0) continue;
    const out = 1 - Math.exp(-age * 3.2);
    stamp(X(-0.02 + side * 1.5 * out + age * 0.12), Y(-STAND + (0.05 + 0.22 * chance(i + 300)) * out), (0.05 + 0.2 * out * (0.6 + chance(i + 400))) * cam.scale, 0.42 * Math.max(0, 1 - age / 5));
  }
  for (let i = 0; i < 90; i++) {
    const born = ((i + 0.5) / 90) * f.burnout, age = t - born;
    if (age <= 0 || age > 5.5) continue;
    const s = sampleTrack(tr, born), swell = 1 + 1.6 * Math.sqrt(age);
    stamp(X(s.x + WIND * age * 1.4) + (chance(i) - 0.5) * grown * 0.09 * swell, Y(s.z) + (chance(i + 500) - 0.5) * grown * 0.09 * swell, grown * 0.075 * swell, 0.4 * (1 - age / 5.5) ** 1.4 * Math.min(1, age * 12));
  }
  ctx.globalAlpha = 1;

  // the path so far: burning, coasting, then hanging from the parachute
  const upTo = indexAt(tr, t);
  const trace = (from: number, to: number) => {
    const a = indexAt(tr, from), b = Math.min(indexAt(tr, to), upTo);
    if (b <= a && t <= from) return;
    ctx.beginPath(); ctx.moveTo(X(tr.x[a]!), Y(tr.z[a]!));
    const step = Math.max(1, Math.floor((b - a) / 300));
    for (let i = a + step; i < b; i += step) ctx.lineTo(X(tr.x[i]!), Y(tr.z[i]!));
    if (t < to) ctx.lineTo(X(now.x), Y(now.z)); else ctx.lineTo(X(tr.x[b]!), Y(tr.z[b]!));
    ctx.stroke();
  };
  const opens = opensAt(f);
  ctx.lineWidth = 2.5; ctx.strokeStyle = fire; trace(0, f.burnout);
  ctx.lineWidth = 2; ctx.strokeStyle = ink; if (t > f.burnout) trace(f.burnout, opens);
  ctx.setLineDash([2, 7]); if (t > opens) trace(opens, tr.t[tr.t.length - 1]!); ctx.setLineDash([]);

  // labels on the path, each once the rocket has passed it
  ctx.textAlign = 'left'; ctx.fillStyle = ink;
  const dot = (at: number, label: string, dx: number, dy: number, color: string) => {
    const s = sampleTrack(tr, at);
    ctx.fillStyle = color; ctx.beginPath(); ctx.arc(X(s.x), Y(s.z), 4, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = ink; ctx.fillText(label, X(s.x) + dx, Y(s.z) + dy);
  };
  const peak = maxQ(f), together = Math.abs(peak.t - f.burnout) < 0.15; // a small motor like this one is fastest, and loaded hardest, just as it burns out
  if (t > f.burnout + 0.4) dot(f.burnout, together ? `Burnout, max q ${(peak.q / 1000).toFixed(1)} kPa` : 'Burnout', 13, 4, fire);
  if (!together && t > peak.t + 0.4) dot(peak.t, `Max q ${(peak.q / 1000).toFixed(1)} kPa`, 13, 4, fire);
  if (t > opens + 12) dot(f.apogeeTime, `Apogee, ${metric ? `${Math.round(f.apogee)} m` : `${Math.round(f.apogee * FT)} ft`}`, -34, -14, ink);

  // the rocket: true size while you stand beside it, then never smaller than you can see
  const real = (body.length / 1000) * cam.scale, size = Math.max(real, narrow ? 54 : 70), k = size / body.length;
  // standing on its tail at first; once it is drawn larger than life its middle rides on the path
  const angle = landed ? 1.5 : headingAt(f, now);
  const cx = X(now.x) + (landed ? 0 : Math.sin(angle) * real / 2), cy = landed ? cam.groundY - size * 0.045 : Y(now.z) - Math.cos(angle) * real / 2;
  if (now.chute > 0.02 && !landed) {
    // drawn as wide as the real one is next to this rocket
    const wide = size * 1.05 * Math.sqrt(now.chute), sway = Math.sin(angle), noseX = cx + sway * size * 0.5, noseY = cy - Math.cos(angle) * size * 0.5;
    const topX = noseX + sway * size * 0.9, topY = noseY - size * 0.95;
    ctx.strokeStyle = soft; ctx.lineWidth = 1;
    ctx.beginPath(); for (const q of [-0.5, -0.17, 0.17, 0.5]) { ctx.moveTo(noseX, noseY); ctx.lineTo(topX + q * wide, topY); } ctx.stroke();
    ctx.fillStyle = fire;
    ctx.beginPath(); ctx.moveTo(topX - wide / 2, topY);
    ctx.bezierCurveTo(topX - wide * 0.46, topY - wide * 0.52, topX + wide * 0.46, topY - wide * 0.52, topX + wide / 2, topY);
    ctx.quadraticCurveTo(topX + wide * 0.33, topY - wide * 0.1, topX + wide * 0.17, topY); ctx.quadraticCurveTo(topX, topY - wide * 0.1, topX - wide * 0.17, topY); ctx.quadraticCurveTo(topX - wide * 0.33, topY - wide * 0.1, topX - wide / 2, topY);
    ctx.fill();
  }
  ctx.save();
  ctx.translate(cx, cy); ctx.rotate(angle);
  if (now.thrust > 0.3 && t > 0) {
    const flick = clock === null ? 0 : 0.5 * Math.sin(clock * 61) + 0.5 * Math.sin(clock * 97 + 1);
    const push = 0.75 + 0.45 * Math.min(1, now.thrust / Math.max(1, tr.thrust.reduce((a, b) => Math.max(a, b), 0))), burn = size * 0.42 * push * (1 + 0.09 * flick), fat = size * 0.036;
    const g = ctx.createLinearGradient(0, size / 2, 0, size / 2 + burn);
    g.addColorStop(0, '#fff'); g.addColorStop(0.3, fire); g.addColorStop(1, 'rgba(255, 120, 40, 0)');
    ctx.fillStyle = g;
    ctx.beginPath(); ctx.moveTo(-fat, size / 2); ctx.quadraticCurveTo(-fat * 1.7, size / 2 + burn * 0.45, 0, size / 2 + burn); ctx.quadraticCurveTo(fat * 1.7, size / 2 + burn * 0.45, fat, size / 2); ctx.fill();
  }
  // the outline runs nose to tail along x: stand it on its tail, centred
  ctx.transform(0, k, -k, 0, 0, -size / 2);
  ctx.fillStyle = paper; ctx.strokeStyle = ink; ctx.lineWidth = Math.min(2.5, Math.max(1.4, size / 130)) / k;
  for (const p of body.paths) { ctx.fill(p); ctx.stroke(p); }
  ctx.restore();

  // beside the pad, the two points the first caption is about; they fade as it leaves
  const near = Math.max(0, 1 - t / 0.06);
  if (near > 0) {
    ctx.globalAlpha = near;
    ctx.textAlign = 'right'; ctx.textBaseline = 'middle';
    for (const [mm, label, color] of [[body.cg, `Center of gravity, ${metric ? `${Math.round(body.cg)} mm` : `${(body.cg / 25.4).toFixed(1)} in`}`, ink], [body.cp, `Center of pressure, ${metric ? `${Math.round(body.cp)} mm` : `${(body.cp / 25.4).toFixed(1)} in`}`, fire]] as const) {
      const along = mm * k - size / 2, px = cx - Math.sin(angle) * along, y = cy + Math.cos(angle) * along, out = px - size * 0.3;
      ctx.strokeStyle = color; ctx.lineWidth = 1.2; ctx.beginPath(); ctx.moveTo(px, y); ctx.lineTo(out, y); ctx.stroke();
      ctx.fillStyle = color; ctx.beginPath(); ctx.arc(px, y, 5, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = ink; ctx.fillText(label, out - 9, y);
    }
    ctx.globalAlpha = 1; ctx.textBaseline = 'alphabetic';
  }

  // how far away it came down
  if (landed) {
    const y = cam.groundY + 20, a = X(0), b = X(now.x);
    ctx.strokeStyle = soft; ctx.lineWidth = 1.2;
    ctx.beginPath(); ctx.moveTo(a, y); ctx.lineTo(b, y); ctx.moveTo(a, y - 5); ctx.lineTo(a, y + 5); ctx.moveTo(b, y - 5); ctx.lineTo(b, y + 5); ctx.stroke();
    ctx.textAlign = 'center'; ctx.fillStyle = ink;
    ctx.fillText(metric ? `${Math.round(now.x)} m` : `${Math.round(now.x * FT)} ft`, (a + b) / 2, y + 18);
  }
}

/**
 * "One flight, start to finish": scrolling plays the simulator's own flight of the Classic sport rocket, from beside the
 * pad to the landing. With reduced motion it is one still picture of the whole flight with every caption beside it.
 */
export function FlightStory({ rocket, calm, onOpen }: { rocket: Rocket; calm: boolean; onOpen: () => void }) {
  const units = useSettings((s) => s.units), dark = useSettings((s) => s.dark), look = useSettings((s) => s.look);
  const metric = units === 'metric';
  const section = useRef<HTMLElement>(null), stage = useRef<HTMLDivElement>(null), canvas = useRef<HTMLCanvasElement>(null);
  const figures = useRef<HTMLDListElement>(null);
  const [active, setActive] = useState(0);
  const flight = useMemo(() => storyFlight(rocket), [rocket]);
  const list = useMemo(() => moments(flight), [flight]);
  const margin = useMemo(() => analyze(rocket).margin, [rocket]);
  const body = useMemo(() => { const s = silhouetteShapes(rocket); const a = analyze(rocket); return { paths: s.shapes.map((x) => new Path2D(x.d)), length: s.length, cg: a.cg * 1000, cp: a.cp * 1000 }; }, [rocket]);

  const far = (m: number) => (metric ? `${Math.round(m)}\u00a0m` : `${Math.round(m * FT)}\u00a0ft`);
  const fast = (v: number) => `${Math.round(toDisplay(v, 'velocity', units))}\u00a0${unitSymbol('velocity', units)}`;
  const breeze = `${Number(toDisplay(WIND, 'wind', units).toFixed(0))} ${unitSymbol('wind', units)}`;

  useEffect(() => {
    const root = section.current, box = stage.current, cv = canvas.current, ctx = cv?.getContext('2d');
    if (!root || !box || !cv || !ctx || !list) return;
    let shown = -1, raf = 0, last = 0;
    const [timeEl, heightEl, speedEl, machEl, loadEl, marginEl] = [...(figures.current?.querySelectorAll('dd') ?? [])];
    const puff = puffOf(getComputedStyle(box).getPropertyValue('--fs-smoke').trim() || '#b9c8df');
    const target = () => {
      if (calm) return 1;
      const r = root.getBoundingClientRect(), room = r.height - box.clientHeight;
      return room > 0 ? Math.min(1, Math.max(0, -r.top / room)) : 1;
    };
    const draw = (p: number, clock: number | null = calm ? null : performance.now() / 1000) => {
      const dpr = Math.min(2, window.devicePixelRatio || 1), w = cv.clientWidth, h = cv.clientHeight;
      if (cv.width !== Math.round(w * dpr) || cv.height !== Math.round(h * dpr)) { cv.width = Math.round(w * dpr); cv.height = Math.round(h * dpr); }
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      const t = timeAt(list, p), s = sampleTrack(flight.track!, t), still = p >= list[list.length - 1]!.at || t === 0;
      paint(ctx, box, flight, body, t, metric, puff, clock);
      root.dataset.t = t.toFixed(2);
      if (timeEl) timeEl.textContent = `${t.toFixed(t < 10 ? 1 : 0)} s`;
      if (heightEl) heightEl.textContent = far(Math.max(0, s.z));
      if (speedEl) speedEl.textContent = fast(still ? 0 : s.speed);
      const tr = flight.track!, i = indexAt(tr, t), hung = tr.phase[i]! >= 3;
      if (machEl) machEl.textContent = (still ? 0 : tr.mach[i]!).toFixed(2);
      if (loadEl) loadEl.textContent = `${((still ? 0 : dynamicPressure(s.z, s.speed)) / 1000).toFixed(2)} kPa`;
      if (marginEl) marginEl.textContent = hung ? 'on chute' : `${tr.stab[i]!.toFixed(2)} cal`;
      setActive(momentAt(list, p));
    };
    // eases towards the scroll position, so a mouse wheel's steps don't show
    const tick = (time: number) => {
      if (!root.isConnected) return; // the page has just changed
      const goal = target(), dt = last ? Math.min(0.05, (time - last) / 1000) : 1 / 60;
      last = time;
      shown = shown < 0 ? goal : follow(shown, goal, dt);
      draw(shown);
      raf = near() ? requestAnimationFrame(tick) : 0; // the wind, smoke and flame keep moving while it is on screen
    };
    const near = () => { const r = root.getBoundingClientRect(); return !calm && !document.hidden && r.bottom > -100 && r.top < innerHeight + 100; };
    const wake = () => {
      if (!near()) { shown = -1; return; } // out of sight: jump there when it comes back
      if (!raf) { last = 0; raf = requestAnimationFrame(tick); }
    };
    draw(target());
    const sized = new ResizeObserver(() => { shown = -1; draw(target()); });
    sized.observe(box);
    document.fonts?.ready.then(() => { if (box.isConnected) draw(target()); }, () => {});
    window.addEventListener('scroll', wake, { passive: true }); document.addEventListener('visibilitychange', wake); wake();
    return () => { cancelAnimationFrame(raf); sized.disconnect(); window.removeEventListener('scroll', wake); document.removeEventListener('visibilitychange', wake); };
  }, [flight, list, body, metric, calm, dark, look, units]);

  const sums = useMemo(() => list && sumsFor(rocket, flight, { rail: list[1]!.t, burnout: list[2]!.t }), [rocket, flight, list]);
  if (!list || !sums) return null;
  const seconds = (id: Moment['id']) => list.find((m) => m.id === id)!.t;
  const at = (id: Moment['id']) => sampleTrack(flight.track!, seconds(id));
  const words: Record<Moment['id'], [string, string]> = {
    pad: ['First, is it stable?', `Yes. Its center of gravity is ${margin.toFixed(2)} calibers (body widths) ahead of its center of pressure, so the air keeps the nose in front.${calm ? '' : ' Scroll to launch.'}`],
    rail: [`${fast(flight.railExitSpeed)} off the rail`, `A ${metric ? '1 m' : '3.3 ft'} rail, tilted ${TILT}° for this launch, guides it until it’s moving fast enough for the fins to steer.`],
    burnout: ['The motor burns out', `The ${flight.motorName} peaks at ${(flight.maxAccel / 9.80665).toFixed(0)} g and takes it to ${fast(flight.maxVelocity)} in ${flight.burnout.toFixed(0)} seconds. It’s only ${far(at('burnout').z)} up, and coasts the rest.`],
    top: [`It tops out at ${far(flight.apogee)}`, `${flight.apogeeTime.toFixed(1)} seconds after launch it stops climbing, noses over and starts back down.`],
    chute: ['The parachute opens', `${CHUTE_DELAY} seconds past the top. Now it falls at ${fast(flight.descentSpeed)} and drifts with the wind.`],
    landing: [`It lands ${far(Math.abs(at('landing').x))} away`, `The tilted rail and a ${breeze} wind carried it there. Better to find that out here than at the edge of the field.`],
  };
  const jump = (m: Moment, i: number) => {
    const root = section.current!, box = stage.current!;
    const p = i === 0 ? 0 : m.at + 0.01;
    window.scrollTo({ top: window.scrollY + root.getBoundingClientRect().top + p * (root.offsetHeight - box.clientHeight), behavior: calm ? 'auto' : 'smooth' });
  };

  return (
    <section id="flight" className="fs" ref={section} data-calm={calm || undefined} aria-labelledby="fs-title">
      <div className="fs-stage" ref={stage}>
        <canvas ref={canvas} aria-hidden="true" />
        <div className="fs-words">
          <h2 id="fs-title">One flight, start to finish</h2>
          <ol className="fs-caps">
            {list.map((m, i) => (
              <li key={m.id} data-on={calm || i === active || undefined}>
                <h3>{words[m.id][0]}</h3>
                <p>{words[m.id][1]}</p>
                <Worked sum={sums[m.id]} />
                {m.id === 'landing' && <button type="button" className="fs-open" tabIndex={calm || i === active ? 0 : -1} onClick={onOpen}>Open this rocket in the editor</button>}
              </li>
            ))}
          </ol>
        </div>
        {!calm && (
          <dl className="fs-figures" ref={figures} aria-hidden="true">
            <div><dt>Time</dt><dd /></div><div><dt>Height</dt><dd /></div><div><dt>Speed</dt><dd /></div>
            <div><dt>Mach</dt><dd /></div><div><dt>Dynamic pressure</dt><dd /></div><div><dt>Stability</dt><dd /></div>
          </dl>
        )}
        {!calm && (
          <nav className="fs-moments" aria-label="Moments in the flight">
            {list.map((m, i) => <button key={m.id} type="button" aria-current={i === active ? 'step' : undefined} data-past={i < active || undefined} onClick={() => jump(m, i)}><span>{NAMES[m.id]}</span></button>)}
          </nav>
        )}
      </div>
    </section>
  );
}
