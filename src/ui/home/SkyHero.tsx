import { useEffect, useMemo, useRef, useState, type CSSProperties, type ReactNode } from 'react';
import { analyze, stabilityVerdict } from '../../engine/analysis';
import { motorMounts, type Rocket } from '../../engine/model';
import { applyMotor, findMotor } from '../../engine/motors';
import { buildStarter, STARTERS } from '../../engine/starters';
import { useSettings } from '../../store/settings';
import { RocketSilhouette, silhouetteShapes } from '../Silhouette';
import { climbsPast, LAST, piece, skyFlight, skyPoints, skyView, TALLEST, type SkyFlight } from './skyPath';

const FT = 3.28084;
/** The colours the rocket wears in the film and the introduction. */
export const PAINT = '#ea5b1c';
const MOTORS = ['A8', 'B6', 'C5', 'C6'].map((n) => findMotor('Estes', n)).filter((m) => m !== undefined);


/** The classic sport rocket with its fins resized and another motor in it, painted like the one in the film. */
export function paintedClassic(finPct = 100, motorId = ''): Rocket {
  const r = buildStarter(STARTERS[1]!);
  for (const p of r.stages[0]!.components) {
    if (p.type === 'nose') p.color = PAINT;
    if (p.type !== 'tube') continue;
    for (const c of p.children) if (c.type === 'fins') { c.span *= finPct / 100; c.color = PAINT; }
  }
  const m = MOTORS.find((x) => x.id === motorId);
  if (m) applyMotor(motorMounts(r)[0]!.mount, m);
  return r;
}

/** What to say about where the two points are, in body widths. */
function balance(margin: number): string {
  const n = Math.abs(margin).toFixed(1);
  if (margin <= 0) return `The air pushes ${n} body widths ahead of the balance point, so the nose swings round.`;
  return `The air pushes ${n} body widths behind the balance point${margin < 0.5 ? ', which isn’t enough to hold the nose straight' : ''}.`;
}

/** Shows how far a flight has got: the line drawn so far, the little rocket on its end, and its height beside it. */
interface Parts { burn: SVGPolylineElement; coast: SVGPolylineElement; fall: SVGPolylineElement; ghost: SVGGElement; flyer: HTMLElement; flame: HTMLElement; chute: SVGElement; read: SVGGElement; notes: SVGGElement }

export function SkyHero({ calm, children, onOpen }: { calm: boolean; children: ReactNode; onOpen: (r: Rocket) => void }) {
  const metric = useSettings((s) => s.units) === 'metric';
  const thresholds = useSettings((s) => s.thresholds);
  const [finPct, setFinPct] = useState(100);
  const [motorId, setMotorId] = useState('');
  const rocket = useMemo(() => paintedClassic(finPct, motorId), [finPct, motorId]);
  const a = useMemo(() => analyze(rocket), [rocket]);
  const verdict = stabilityVerdict(a.margin, thresholds);
  const flight = useMemo(() => skyFlight(rocket, a.margin, verdict.level), [rocket, a.margin, verdict.level]);
  const high = (m: number) => (metric ? `${Math.round(m)} m` : `${Math.round(m * FT)} ft`);

  // the stage is measured, so its lines and words are drawn at their true size on every screen
  const stage = useRef<HTMLDivElement>(null);
  const say = useRef<HTMLDivElement>(null);
  const [box, setBox] = useState({ w: 0, h: 0, left: 0 });
  useEffect(() => {
    const el = stage.current, words = say.current;
    if (!el || !words) return;
    const measure = () => {
      const s = el.getBoundingClientRect(), t = words.getBoundingClientRect();
      const beside = t.bottom > s.top + 40; // the words stand next to the flight, not above it
      setBox({ w: Math.round(s.width), h: Math.round(s.height), left: beside ? Math.round(t.right - s.left) + 44 : 26 });
    };
    measure();
    const o = new ResizeObserver(measure);
    o.observe(el); o.observe(words);
    return () => o.disconnect();
  }, []);
  const narrow = box.left < 100;
  const view = useMemo(() => skyView(box.w, box.h, box.left, narrow), [box, narrow]);
  const pts = useMemo(() => skyPoints(flight, view), [flight, view]);

  const parts = useRef<Partial<Parts>>({});
  const put = <K extends keyof Parts>(k: K) => (el: Parts[K] | null) => { parts.current[k] = el ?? undefined; };
  const raf = useRef(0);
  const [flying, setFlying] = useState(false);
  const [said, setSaid] = useState('');

  const place = (i: number, scale = 1) => {
    const el = parts.current.flyer;
    if (!el) return;
    const w = Math.floor(i), k = i - w, j = Math.min(LAST, w + 1);
    const x = pts.x[w]! + (pts.x[j]! - pts.x[w]!) * k, y = pts.y[w]! + (pts.y[j]! - pts.y[w]!) * k;
    let turn = pts.a[j]! - pts.a[w]!; turn -= Math.round(turn / (2 * Math.PI)) * 2 * Math.PI;
    el.style.transform = `translate(${x.toFixed(1)}px, ${y.toFixed(1)}px) rotate(${(pts.a[w]! + turn * k).toFixed(3)}rad) scale(${scale})`;
  };
  /** The picture at rest: the whole path, its words, and the rocket waiting on the pad. */
  const rest = () => {
    cancelAnimationFrame(raf.current);
    const p = parts.current, f = flight;
    p.burn?.setAttribute('points', piece(pts, 0, f.burnout));
    p.coast?.setAttribute('points', piece(pts, f.burnout, f.open));
    p.fall?.setAttribute('points', piece(pts, f.open, LAST));
    if (p.notes) p.notes.style.opacity = '1';
    if (p.read) { p.read.style.opacity = f.apogee === null ? '0' : '1'; p.read.setAttribute('transform', `translate(${Math.max(82, pts.x[f.top]!).toFixed(1)}, ${(pts.y[f.top]! - 14).toFixed(1)})`); const t = p.read.querySelector('text'); if (t) t.textContent = f.apogee === null ? '' : `Apogee ${high(f.apogee)}`; }
    if (p.flame) p.flame.style.opacity = '0';
    if (p.chute) p.chute.style.transform = 'scale(0)';
    if (p.flyer) p.flyer.style.opacity = '1';
    place(0);
  };
  const latest = useRef({ rest, pts, flight }); latest.current = { rest, pts, flight };

  /** One flight along the path. The climb takes a couple of seconds and the ride down a little longer, whatever the real times are. */
  const fly = (then?: () => void) => {
    const p = parts.current, f: SkyFlight = flight;
    if (!p.flyer || !p.burn || !p.coast || !p.fall || !p.read || !p.flame || !p.chute || !p.notes) return;
    cancelAnimationFrame(raf.current);
    const label = p.read.querySelector('text')!;
    const UPTIME = f.tumbles ? 3100 : 1500 + 1100 * Math.min(1, (f.apogee ?? 0) / TALLEST), DOWNTIME = f.tumbles ? 0 : 1100 + 2300 * Math.min(1, (f.apogee ?? 0) / TALLEST);
    const began = performance.now();
    p.notes.style.opacity = '0'; p.read.style.opacity = '0'; p.flyer.style.opacity = '1'; p.chute.style.transform = 'scale(0)';
    const step = (now: number) => {
      const ms = now - began, up = Math.min(1, ms / UPTIME), down = DOWNTIME ? Math.min(1, Math.max(0, (ms - UPTIME) / DOWNTIME)) : up >= 1 ? 1 : 0;
      // off the pad it gathers speed over the first tenth of a second or so, as the real one does
      const i = f.tumbles ? up * LAST : down > 0 ? f.open + down * (LAST - f.open) : up * f.open;
      p.burn!.setAttribute('points', piece(pts, 0, Math.min(i, f.burnout)));
      p.coast!.setAttribute('points', i > f.burnout ? piece(pts, f.burnout, Math.min(i, f.open)) : '');
      p.fall!.setAttribute('points', i > f.open ? piece(pts, f.open, i) : '');
      place(i);
      p.flame!.style.opacity = i < f.burnout ? String(0.86 + 0.14 * Math.sin(ms * 0.09)) : '0';
      if (!f.tumbles) {
        p.chute!.style.transform = `scale(${Math.min(1, Math.max(0, (i - f.open) / 5)).toFixed(2)})`;
        const topped = i >= f.top, k = topped ? f.top : i, w = Math.floor(k);
        label.textContent = topped ? `Apogee ${high(f.apogee!)}` : high(f.z[w]!);
        p.read!.style.opacity = i > 3 ? '1' : '0';
        p.read!.setAttribute('transform', topped ? `translate(${Math.max(82, pts.x[f.top]!).toFixed(1)}, ${(pts.y[f.top]! - 14).toFixed(1)})` : `translate(${Math.max(44, pts.x[w]! - 34).toFixed(1)}, ${(pts.y[w]! - 34).toFixed(1)})`);
      }
      if (up < 1 || down < 1) { raf.current = requestAnimationFrame(step); return; }
      p.notes!.style.opacity = '1';
      then?.();
      raf.current = 0;
    };
    raf.current = requestAnimationFrame(step);
  };

  // a changed rocket stands on its pad again, with its new path already drawn
  const opened = useRef(false);
  useEffect(() => {
    if (!box.w) return;
    rest(); setFlying(false); setSaid('');
    if (opened.current || calm) return;
    // the one flight nobody asked for: the page opens with it
    const t = setTimeout(() => { opened.current = true; fly(() => { window.setTimeout(() => { if (!raf.current) latest.current.rest(); }, 1400); }); }, 350);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pts, metric]);
  useEffect(() => () => cancelAnimationFrame(raf.current), []);

  const launch = () => {
    const outcome = { unstable: 'It flipped over and came tumbling down.', marginal: 'It wobbled on the way up, then came down on its parachute.', good: 'Straight up its path, and down on its parachute.', high: 'It turned into the wind, then came down on its parachute.', extreme: 'It turned hard into the wind, then came down on its parachute.' }[verdict.level];
    if (calm) { setSaid(outcome); return; }
    setFlying(true); setSaid('');
    stage.current?.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
    fly(() => { setFlying(false); setSaid(outcome); });
  };

  const drawing = useMemo(() => silhouetteShapes(rocket), [rocket]);
  const mm = drawing.length, wide = a.refDiameter * 1000;
  const lines = metric ? [100, 200, 300, 400] : [250, 500, 750, 1000, 1250];
  const mount = motorMounts(rocket)[0]!.mount.designation;
  const changed = finPct !== 100 || motorId !== '';
  const landX = pts.x[LAST] ?? 0, small = landX - view.padX < (narrow ? 190 : 290); // a short flight has no room for words inside its arc

  return (
    <section className="skyhome" aria-label="Design a rocket and see how it flies">
      <div className="sky-top">
        <div className="sky-say" ref={say}>{children}</div>
        <div className="sky-stage" ref={stage} style={{ '--fly': `${Math.round(Math.min(128, Math.max(48, box.h * 0.115)))}px` } as CSSProperties}>
          {box.w > 0 && <>
            <svg className="sky-chart" width={box.w} height={box.h} role="img" aria-label={flight.apogee === null ? 'This rocket would tumble, so there is no flight to predict.' : `The predicted flight: up to ${high(flight.apogee)}, landing ${high(flight.range!)} away.`}>
              {lines.map((v) => {
                const y = Math.round(view.groundY - (metric ? v : v / FT) * view.scale) + 0.5, i = climbsPast(flight, metric ? v : v / FT);
                if (y < 26) return null;
                return <g key={v} className="sky-line"><line x1={i === null ? box.w - (narrow ? 44 : 60) : pts.x[i]! + 12} x2={box.w} y1={y} y2={y} /><text x={box.w - (narrow ? 12 : 22)} y={y - 7} textAnchor="end">{v} {metric ? 'm' : 'ft'}</text></g>;
              })}
              <line className="sky-rod" x1={view.padX} y1={box.h} x2={view.padX + Math.sin(0.349) * 62} y2={box.h - Math.cos(0.349) * 62} />
              <polyline className="sky-coast" ref={put('coast')} />
              <polyline className="sky-fall" ref={put('fall')} />
              <polyline className="sky-burn" ref={put('burn')} />
              <g className="sky-notes" ref={put('notes')}>
                {!flight.tumbles && !narrow && !small && <text x={pts.x[flight.burnout]! - 14} y={pts.y[flight.burnout]! + 4} textAnchor="end">Motor burns out</text>}
                {flight.tumbles
                  ? <text x={landX + 18} y={box.h - 42}><tspan>It tumbles, so there’s</tspan><tspan x={landX + 18} dy="19">no height to predict</tspan></text>
                  : <text x={landX + (small ? 14 : -14)} y={box.h - 14} textAnchor={small ? 'start' : 'end'}>Lands {high(flight.range!)} away</text>}
              </g>
              <g className="sky-read" ref={put('read')}><text textAnchor="middle" /></g>
            </svg>
            <div className="sky-flyer" ref={put('flyer')} aria-hidden="true">
              <svg className="sky-chute" ref={put('chute')} viewBox="0 0 60 62"><path className="lines" d="M4 26 L30 62 L56 26 M19 29 L30 62 L41 29" /><path className="dome" d="M3 26 A27 25 0 0 1 57 26 Q48 20 40 27 Q30 20 20 27 Q12 20 3 26Z" /></svg>
              <RocketSilhouette rocket={rocket} />
              <i className="sky-flame" ref={put('flame')} />
            </div>
          </>}
        </div>
      </div>

      <div className="sky-ground">
        <figure className="sky-draw">
          <svg viewBox={`-8 -78 ${mm + 16} 156`} role="img" aria-label={`The rocket from the side, with its balance point and the point where the air pushes. ${balance(a.margin)}`}>
            {drawing.shapes.map((s, i) => <path key={i} d={s.d} style={s.fill && s.fill === PAINT ? { fill: s.fill } : undefined} />)}
            <g className="sky-cg" style={{ transform: `translateX(${(a.cg * 1000).toFixed(1)}px)` }}>
              <path d={`M0 ${-wide / 2 - 2} V-52`} /><text y="-58" textAnchor="middle">Balance point</text>
              <circle r="6.5" /><path className="q" d="M0 0 V-6.5 A6.5 6.5 0 0 1 6.5 0Z M0 0 V6.5 A6.5 6.5 0 0 1 -6.5 0Z" />
            </g>
            <g className="sky-cp" style={{ transform: `translateX(${(a.cp * 1000).toFixed(1)}px)` }}>
              <path d={`M0 ${wide / 2 + 2} V52`} /><text y="64" textAnchor="middle">Where the air pushes</text>
              <circle r="6.5" /><circle className="dot" r="2.2" />
            </g>
          </svg>
        </figure>
        <div className="sky-knobs">
          <label className="sky-fins">
            <span>Fin size</span>
            <input type="range" min={20} max={160} step={5} value={finPct} onChange={(e) => setFinPct(Number(e.target.value))} aria-valuetext={`${finPct} percent`} />
            <output>{finPct}%</output>
          </label>
          <div className="sky-motors" role="group" aria-label="Motor">
            <span>Motor</span>
            {MOTORS.map((m) => <button key={m.id} type="button" aria-pressed={mount === `Estes ${m.name}`} onClick={() => setMotorId(m.id)}>{m.name}</button>)}
            {changed && <button type="button" className="sky-reset" onClick={() => { setFinPct(100); setMotorId(''); }}>Reset</button>}
          </div>
        </div>
        <div className="sky-verdict" role="status">
          <strong data-level={verdict.color}>{verdict.title}</strong>
          <p>{said || balance(a.margin)}</p>
        </div>
        <div className="sky-go">
          <button type="button" className="sky-launch" onClick={launch} disabled={flying}>Launch it</button>
          <button type="button" className="sky-open" onClick={() => onOpen(paintedClassic(finPct, motorId))}>Open in the editor</button>
        </div>
      </div>
    </section>
  );
}
