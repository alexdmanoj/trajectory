import { whenStill } from '../demos/still';
import { useEffect, useMemo, useRef, useState } from 'react';
import { analyze } from '../../engine/analysis';
import type { Rocket } from '../../engine/model';
import { useSettings } from '../../store/settings';
import { Bounce } from '../particles/bounce';
import { cloudFrom, Particles } from '../particles/engine';
import { silhouetteShapes } from '../Silhouette';
import { diagramsFor, type Inks } from './mathDiagrams';
import { equationsFor, paintFormula } from './equations';
import { storyFlight } from './flightPlan';

const NAMES: Record<string, string> = { fins: 'Fin lift', margin: 'Stability', impulse: 'Impulse', ideal: 'Ideal speed', motion: 'Forces', descent: 'Descent' };
interface Spot { x: number; y: number; w: number; h: number }

/** Which two pictures the particles are between, and how far. Each picture holds still for half of its share of the scrolling. */
export function between(p: number, pictures: number): { i: number; k: number } {
  const f = Math.min(1, Math.max(0, p)) * (pictures - 1), i = Math.min(pictures - 2, Math.floor(f));
  return { i, k: Math.min(1, Math.max(0, (f - i - 0.22) / 0.5)) };
}

/** The motor's measured thrust against time, with the area that is its impulse filled in. */
function ThrustCurve({ curve }: { curve: Array<[number, number]> }) {
  const end = curve[curve.length - 1]![0], peak = Math.max(...curve.map((c) => c[1])), W = 300, H = 92;
  const line = curve.map(([t, n]) => `${((t / end) * W).toFixed(1)} ${(H - (n / peak) * (H - 6)).toFixed(1)}`).join(' L');
  return (
    <figure className="ms-curve">
      <svg viewBox={`0 -2 ${W} ${H + 3}`} preserveAspectRatio="none" role="img" aria-label={`Thrust curve: a peak of ${peak.toFixed(1)} newtons early on, then a steady burn until ${end.toFixed(1)} seconds`}>
        <path className="fill" d={`M0 ${H} L${line} Z`} /><path className="line" pathLength={1} d={`M${line}`} /><path className="axis" d={`M0 0 V${H} H${W}`} />
      </svg>
      <figcaption><span>0 s</span><span>Measured thrust</span><span>{end.toFixed(1)} s</span></figcaption>
    </figure>
  );
}

/** Subscripts are written X_CP in the data. */
const Symbol = ({ s }: { s: string }) => { const [base, low] = s.split('_'); return <i>{base}{low && <sub>{low}</sub>}</i>; };

/**
 * "The maths": the rocket's own outline comes apart into particles and they become each equation in turn as you scroll,
 * with this rocket's values under it and what it means acted out beside it. Without motion (or without a graphics card) the equations are simply listed.
 */
export function MathStory({ rocket, calm }: { rocket: Rocket; calm: boolean }) {
  const dark = useSettings((s) => s.dark), look = useSettings((s) => s.editorStyle);
  const section = useRef<HTMLElement>(null), stage = useRef<HTMLDivElement>(null), canvas = useRef<HTMLCanvasElement>(null), top = useRef<HTMLCanvasElement>(null);
  const list = useMemo(() => equationsFor(rocket, storyFlight(rocket)), [rocket]);
  const [still, setStill] = useState(calm);
  const [active, setActive] = useState(0); // 0 is the rocket itself
  // the particles are set up while the flight above is being read, not while the page is loading
  const [close, setClose] = useState(false);
  useEffect(() => {
    const el = section.current;
    if (!el || close || still) return;
    if (!('IntersectionObserver' in window)) { setClose(true); return; }
    let leave: (() => void) | null = null;
    const soon = new IntersectionObserver(([e]) => { if (e?.isIntersecting && !leave) leave = whenStill(() => setClose(true)); }, { rootMargin: '300% 0px' });
    const here = new IntersectionObserver(([e]) => { if (e?.isIntersecting) setClose(true); }); // arrived without ever stopping on the way
    soon.observe(el); here.observe(el);
    return () => { soon.disconnect(); here.disconnect(); leave?.(); };
  }, [close, still]);

  useEffect(() => {
    const root = section.current, box = stage.current, cv = canvas.current, over = top.current, ctx = over?.getContext('2d');
    if (!close || still || !root || !box || !cv || !over || !ctx) return;
    const particles = Particles.on(cv);
    if (!particles) { setStill(true); return; }
    const count = list.length + 1, flight = storyFlight(rocket), diagrams = diagramsFor(rocket, flight), shape = silhouetteShapes(rocket), a = analyze(rocket);
    const paths = shape.shapes.map((x) => new Path2D(x.d));
    let clouds: Array<ReturnType<typeof cloudFrom> | undefined> = [], w = 0, h = 0, pair = -1, shown = -1, raf = 0, last = 0, solid = 0, since = 0, on = -1, ahead = 0;
    let inks: Inks, spark: [number, number, number] = [1, 0.6, 0.27], spots: { words: Spot; picture: Spot } = { words: { x: 0, y: 0, w: 1, h: 1 }, picture: { x: 0, y: 0, w: 1, h: 1 } };
    const pointer = { x: 0, y: 0, fromX: 0, fromY: 0, here: false }, bounce = new Bounce(), scratch = document.createElement('canvas').getContext('2d', { willReadFrequently: true })!;
    /** Picture 0 is the rocket, the rest are the formulas. The same painting makes the particles and the sharp version they settle into. */
    const picture = (to: CanvasRenderingContext2D, i: number) => {
      if (i > 0) { const s = spots.words; paintFormula(to, list[i - 1]!.formula, s.x, s.y, s.w, s.h, inks.ink, inks.hot, 150); return; }
      const side = spots.words.x, tall = Number(shape.vb.split(' ')[3]) / 1.29, k = Math.min((w - side * 2) / shape.length, (h * 0.44) / tall), x = (w - shape.length * k) / 2, y = h * 0.6;
      to.save(); to.translate(x, y); to.scale(k, k); to.strokeStyle = inks.ink; to.lineWidth = 3 / k; to.lineJoin = 'round';
      for (const p of paths) to.stroke(p);
      to.restore();
      for (const [at, color] of [[a.cg, inks.ink], [a.cp, inks.hot]] as const) { to.fillStyle = color; to.beginPath(); to.arc(x + at * 1000 * k, y, 9, 0, 7); to.fill(); }
    };
    const cloud = (i: number) => { if (!clouds[i]) { scratch.clearRect(0, 0, w, h); picture(scratch, i); clouds[i] = cloudFrom(scratch, w, h, 1, 60000); } return clouds[i]!; };
    const build = () => {
      w = box.clientWidth; h = box.clientHeight;
      const css = getComputedStyle(box), v = (n: string) => css.getPropertyValue(n).trim(), dpr = Math.min(2, devicePixelRatio || 1);
      inks = { ink: css.color, soft: v('--muted') || '#667', hot: v('--ms-hot') || css.color, fire: v('--ms-fire') || '#e0662b', paper: v('--bg') || '#fff', font: css.fontFamily, mono: css.fontFamily };
      const f = /^#(..)(..)(..)$/.exec(inks.fire); if (f) spark = [1, 2, 3].map((i) => parseInt(f[i]!, 16) / 255) as typeof spark;
      const at = box.getBoundingClientRect(), spot = (sel: string): Spot => { const r = box.querySelector(sel)!.getBoundingClientRect(); return { x: r.left - at.left, y: r.top - at.top, w: r.width, h: r.height }; };
      spots = { words: spot('.ms-formula'), picture: spot('.ms-picture') };
      scratch.canvas.width = w; scratch.canvas.height = h;
      over.width = Math.round(w * dpr); over.height = Math.round(h * dpr); ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      particles.resize(w, h); clouds = []; pair = -1; ahead = 0; bounce.clear();
    };
    const target = () => { const r = root.getBoundingClientRect(), room = r.height - box.clientHeight; return room > 0 ? Math.min(1, Math.max(0, -r.top / room)) : 0; };
    const visible = () => { const r = root.getBoundingClientRect(); return r.bottom > 0 && r.top < innerHeight && !document.hidden; };
    const tick = (now: number) => {
      raf = 0;
      if (!root.isConnected || !visible()) { last = 0; return; }
      const dt = last ? Math.min(0.05, (now - last) / 1000) : 1 / 60, goal = target();
      last = now;
      shown = shown < 0 ? goal : shown + (goal - shown) * (1 - Math.exp(-9 * dt));
      const { i, k } = between(shown, count), here = k > 0.5 ? i + 1 : i, resting = k === 0 || k === 1, s = spots.words;
      // the cursor knocks the particles of a formula about while it moves through them
      const near = resting && here > 0 && pointer.here && (pointer.x !== pointer.fromX || pointer.y !== pointer.fromY)
        && Math.max(pointer.x, pointer.fromX) > s.x - 40 && Math.min(pointer.x, pointer.fromX) < s.x + s.w + 40 && Math.max(pointer.y, pointer.fromY) > s.y - 40 && Math.min(pointer.y, pointer.fromY) < s.y + s.h + 40;
      if ((near || bounce.busy) && i !== pair) { particles.journey(cloud(i), cloud(i + 1)); pair = i; }
      if (near || bounce.busy) { const home = k > 0.5 ? particles.to : particles.from; bounce.fit(home.length / 2); bounce.step(dt, home, { left: 4, right: w - 4, floor: s.y + s.h }, near ? pointer : undefined); }
      pointer.fromX = pointer.x; pointer.fromY = pointer.y;
      const poked = bounce.busy;
      if (here !== on) { on = here; since = now; setActive(here); }
      // at rest the particles hand over to sharp type; they take it back to travel, or when the pointer hits them
      solid += ((resting && !poked ? 1 : 0) - solid) * (1 - Math.exp(-(resting && !poked ? 7 : poked ? 34 : 16) * dt));
      if (solid > 0.995) solid = 1; else if (solid < 0.005) solid = 0;
      cv.style.opacity = String(Math.min(1, (1 - solid) * 1.6));
      if (solid < 1) {
        if (i !== pair) { particles.journey(cloud(i), cloud(i + 1)); pair = i; }
        particles.draw({ p: k, time: now / 1000, size: Math.max(cloud(i).step, cloud(i + 1).step) * 1.35, swirl: Math.min(110, h * 0.11), drift: 0.4, stagger: 1.1, ease: 'both', off: poked ? bounce.off : undefined, spark });
      } else if (ahead < count) cloud(ahead++); // gets the next pictures ready while nothing is moving
      ctx.clearRect(0, 0, w, h);
      if (solid > 0) { ctx.globalAlpha = solid; picture(ctx, here); ctx.globalAlpha = 1; }
      const e = list[here - 1];
      if (e) {
        const p = spots.picture, calmed = Math.min(1, Math.abs(k - 0.5) / 0.32);
        ctx.save(); ctx.translate(p.x, p.y); ctx.beginPath(); ctx.rect(-14, -14, p.w + 28, p.h + 28); ctx.clip();
        // painted whole, then faded as one, so parts that overlap don't show through each other
        diagrams[e.id]!(ctx, p.w, p.h, Math.max(0, (now - since) / 1000), inks);
        ctx.setTransform(1, 0, 0, 1, 0, 0);
        const d = over.width / w, fade = 1 - calmed * calmed * (3 - 2 * calmed);
        if (fade > 0) { ctx.globalCompositeOperation = 'destination-out'; ctx.globalAlpha = fade; ctx.fillRect((p.x - 14) * d, (p.y - 14) * d, (p.w + 28) * d, (p.h + 28) * d); }
        ctx.restore();
      }
      raf = requestAnimationFrame(tick);
    };
    const wake = () => { if (!raf && visible()) raf = requestAnimationFrame(tick); };
    const move = (e: PointerEvent) => { if (e.pointerType === 'touch') return; const r = box.getBoundingClientRect(); pointer.x = e.clientX - r.left; pointer.y = e.clientY - r.top; if (!pointer.here) { pointer.here = true; pointer.fromX = pointer.x; pointer.fromY = pointer.y; } };
    const leave = () => { pointer.here = false; };
    const lost = () => setStill(true);
    build(); wake();
    let early: (() => void) | null = null;
    const ready = () => { early = null; if (ahead < count) { cloud(ahead++); early = whenStill(ready); } };
    early = whenStill(ready);
    const sized = new ResizeObserver(() => { if (box.clientWidth !== w || box.clientHeight !== h) { build(); wake(); } });
    sized.observe(box);
    window.addEventListener('scroll', wake, { passive: true }); document.addEventListener('visibilitychange', wake);
    box.addEventListener('pointermove', move); box.addEventListener('pointerleave', leave); cv.addEventListener('webglcontextlost', lost);
    return () => {
      cancelAnimationFrame(raf); sized.disconnect(); early?.();
      window.removeEventListener('scroll', wake); document.removeEventListener('visibilitychange', wake);
      box.removeEventListener('pointermove', move); box.removeEventListener('pointerleave', leave); cv.removeEventListener('webglcontextlost', lost);
    };
  }, [close, still, list, rocket, dark, look]);

  const jump = (i: number) => {
    const root = section.current!, box = stage.current!;
    window.scrollTo({ top: window.scrollY + root.getBoundingClientRect().top + ((i + 1) / list.length) * (root.offsetHeight - box.clientHeight), behavior: 'smooth' });
  };

  return (
    <section id="maths" className="ms" ref={section} data-still={still || undefined} aria-labelledby="ms-title">
      <div className="ms-stage" ref={stage}>
        {!still && <><canvas ref={canvas} aria-hidden="true" /><canvas ref={top} aria-hidden="true" /><i className="ms-formula" aria-hidden="true" /><i className="ms-picture" aria-hidden="true" /></>}
        <div className="ms-head" data-on={still || active === 0 || undefined}>
          <h2 id="ms-title">The math behind that flight</h2>
          <p>Every number you just saw comes from these six equations, or from the simulator solving them over and over, a few milliseconds of flight at a time. Here they are with this rocket&rsquo;s own values.</p>
        </div>
        <ol className="ms-list">
          {list.map((e, i) => (
            <li key={e.id} data-on={still || active === i + 1 || undefined}>
              <div className="ms-say"><h3>{e.title}</h3><p>{e.text}</p></div>
              <p className="ms-plain">{e.plain}</p>
              <div className="ms-values">
                <dl>{e.where.map(([s, what, value]) => <div key={s + what}><dt><Symbol s={s} /> {what}</dt><dd>{value}</dd></div>)}</dl>
              </div>
              <div className="ms-answer">{still && e.curve && <ThrustCurve curve={e.curve} />}<p className="ms-result">{e.result}</p></div>
            </li>
          ))}
        </ol>
        {!still && (
          <nav className="fs-moments ms-moments" aria-label="Equations">
            {list.map((e, i) => <button key={e.id} type="button" aria-current={i + 1 === active ? 'step' : undefined} data-past={i + 1 < active || undefined} onClick={() => jump(i)}><span>{NAMES[e.id]}</span></button>)}
          </nav>
        )}
      </div>
    </section>
  );
}
