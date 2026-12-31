import { useEffect, useMemo, useRef, useState } from 'react';
import { analyze, stabilityVerdict } from '../../engine/analysis';
import { DEFAULT_FLIGHT, simulateAscent } from '../../engine/flight';
import { finOutline, parentRadius, profile } from '../../engine/geometry';
import type { BodyTube, FinSet, NoseCone, Rocket } from '../../engine/model';
import { useSettings } from '../../store/settings';
import { classic, ease, useFormat, useLive, useTick } from './live';

type Part = 'nose' | 'tube' | 'fins';
type Key = 'nose' | 'body' | 'span' | 'root';
type Values = Record<Key, number>; // metres

const NAMES: Record<Part, string> = { nose: 'Nose cone', tube: 'Body tube', fins: 'Fins' };
const FIELDS: Record<Part, Array<{ key: Key; label: string; min: number; max: number }>> = {
  nose: [{ key: 'nose', label: 'Length', min: 0.05, max: 0.125 }],
  tube: [{ key: 'body', label: 'Length', min: 0.16, max: 0.245 }],
  fins: [{ key: 'span', label: 'Span', min: 0.014, max: 0.055 }, { key: 'root', label: 'Root chord', min: 0.035, max: 0.08 }],
};
const limit = (key: Key, v: number): number => {
  const f = Object.values(FIELDS).flat().find((x) => x.key === key)!;
  return Math.min(f.max, Math.max(f.min, v));
};

const partsOf = (r: Rocket) => {
  const [nose, tube] = r.stages[0]!.components as [NoseCone, BodyTube];
  return { nose, tube, fins: tube.children.find((c): c is FinSet => c.type === 'fins')! };
};
const baseValues = (): Values => {
  const p = partsOf(classic());
  return { nose: p.nose.length, body: p.tube.length, span: p.fins.span, root: p.fins.rootChord };
};
function shaped(v: Values): Rocket {
  const r = structuredClone(classic());
  const p = partsOf(r);
  p.nose.length = v.nose;
  p.tube.length = v.body;
  // keep the sweep and tip in step with the root so the fin keeps a sensible shape
  p.fins.sweep = Math.max(0, p.fins.sweep + (v.root - p.fins.rootChord));
  p.fins.rootChord = v.root;
  p.fins.span = v.span;
  return r;
}

const K = 1000, W = 400, H = 150; // drawn in millimetres in a box that never rescales

function draw(v: Values) {
  const r = shaped(v);
  const a = analyze(r);
  const p = partsOf(r);
  const x0 = (W - a.length * K) / 2;
  const X = (m: number) => x0 + m * K;
  const outline = (part: NoseCone | BodyTube) => {
    const at = a.layout[part.id]!.x;
    const pts = profile(part, 40);
    return `M${[...pts.map(([x, rad]) => `${X(at + x).toFixed(2)},${(-rad * K).toFixed(2)}`), ...[...pts].reverse().map(([x, rad]) => `${X(at + x).toFixed(2)},${(rad * K).toFixed(2)}`)].join('L')}Z`;
  };
  const finAt = a.parts.find((q) => q.id === p.fins.id)!.x;
  const R = parentRadius(p.tube, p.tube.length / 2);
  const finPath = (side: 1 | -1) => `M${finOutline(p.fins).map(([px, py]) => `${X(finAt + px).toFixed(2)},${(side * (R + py) * K).toFixed(2)}`).join('L')}Z`;
  const grips: Record<Part, [number, number]> = {
    nose: [X(0), 0],
    tube: [X(a.length), 0],
    fins: [X(finAt + p.fins.sweep + p.fins.tipChord / 2), -(R + p.fins.span) * K],
  };
  return { a, p, R, X, nose: outline(p.nose), tube: outline(p.tube), finUp: finPath(-1), finDown: finPath(1), grips, rocket: r };
}

/** What the demo does on its own: pick a part, drag its handle there and back. */
const SCRIPT: Array<{ part: Part; key: Key; by: number; seconds: number }> = [
  { part: 'fins', key: 'span', by: 0.012, seconds: 1.5 },
  { part: 'fins', key: 'span', by: -0.022, seconds: 2.2 },
  { part: 'fins', key: 'span', by: 0, seconds: 1.4 },
  { part: 'nose', key: 'nose', by: 0.03, seconds: 1.6 },
  { part: 'nose', key: 'nose', by: 0, seconds: 1.2 },
  { part: 'tube', key: 'body', by: -0.05, seconds: 1.6 },
  { part: 'tube', key: 'body', by: 0, seconds: 1.4 },
];
const MOVE = 0.7, CLICK = 0.35, PAUSE = 0.45;

export function EditDemo() {
  const box = useRef<HTMLDivElement>(null);
  const svg = useRef<SVGSVGElement>(null);
  const live = useLive(box);
  const base = useMemo(baseValues, []);
  const thresholds = useSettings((s) => s.thresholds);
  const fmt = useFormat();

  const [values, setValues] = useState<Values>(base);
  const [part, setPart] = useState<Part>('fins');
  const [cursor, setCursor] = useState<{ x: number; y: number; click: number } | null>(null);
  const run = useRef({ step: 0, t: 0, from: base, at: [W * 0.62, H * 0.3] as [number, number] });
  const now = useRef(values);
  now.current = values;
  const wasHeld = useRef(false);
  if (live.held) wasHeld.current = true;

  useTick(live.playing, (dt) => {
    const s = run.current;
    if (wasHeld.current) { // someone changed things: carry on from what they left, starting with the next move
      wasHeld.current = false;
      s.t = 0;
      s.from = now.current;
      s.at = draw(now.current).grips[part];
    }
    const step = SCRIPT[s.step]!;
    s.t += dt;
    const target = limit(step.key, base[step.key] + step.by);
    const grip = draw(s.from).grips[step.part];
    const newPart = s.step === 0 || SCRIPT[s.step - 1]!.part !== step.part;
    const move = newPart ? MOVE : 0, click = newPart ? CLICK : 0;
    if (s.t < move) {
      const k = ease(s.t / move);
      setCursor({ x: s.at[0] + (grip[0] - s.at[0]) * k, y: s.at[1] + (grip[1] - s.at[1]) * k, click: 0 });
      return;
    }
    setPart(step.part);
    if (s.t < move + click) { setCursor({ x: grip[0], y: grip[1], click: (s.t - move) / click }); return; }
    const k = ease((s.t - move - click) / step.seconds);
    const next = { ...s.from, [step.key]: s.from[step.key] + (target - s.from[step.key]) * k };
    setValues(next);
    const g = draw(next).grips[step.part];
    setCursor({ x: g[0], y: g[1], click: 0 });
    if (s.t >= move + click + step.seconds + PAUSE) {
      s.step = (s.step + 1) % SCRIPT.length;
      s.t = 0;
      s.from = next;
      s.at = g;
    }
  });

  const d = useMemo(() => draw(values), [values]);
  // the flight is only worked out again when something has moved by a visible amount
  const flightKey = `${Math.round(values.nose * 500)}/${Math.round(values.body * 500)}/${Math.round(values.span * 1000)}/${Math.round(values.root * 500)}`;
  const [apogee, setApogee] = useState<number | null>(null);
  const latest = useRef(d.rocket), flownAt = useRef(-Infinity);
  latest.current = d.rocket;
  useEffect(() => {
    // at most a few flights a second, and always one of the final shape
    const t = window.setTimeout(() => {
      flownAt.current = performance.now();
      const sim = simulateAscent(latest.current, { ...DEFAULT_FLIGHT, apogeeOnly: true });
      setApogee(sim.ok ? sim.apogee : null);
    }, Math.max(0, 220 - (performance.now() - flownAt.current)));
    return () => window.clearTimeout(t);
  }, [flightKey]);
  const verdict = stabilityVerdict(d.a.margin, thresholds);

  const choose = (p: Part) => { live.use(); setPart(p); setCursor(null); };
  const set = (key: Key, v: number) => { live.use(); setCursor(null); setValues((s) => ({ ...s, [key]: limit(key, v) })); };

  /** Drag a handle on the drawing itself. */
  const grab = (e: React.PointerEvent, p: Part) => {
    e.preventDefault();
    e.stopPropagation();
    choose(p);
    const el = svg.current!;
    const at = (ev: { clientX: number; clientY: number }) => new DOMPoint(ev.clientX, ev.clientY).matrixTransform(el.getScreenCTM()!.inverse());
    const start = at(e), from = now.current;
    const move = (ev: PointerEvent) => {
      const q = at(ev);
      if (p === 'fins') set('span', from.span + (start.y - q.y) / K);
      // the drawing stays centred, so a length grows from both ends: twice the pointer's travel keeps the handle under it
      else if (p === 'nose') set('nose', from.nose + (2 * (start.x - q.x)) / K);
      else set('body', from.body + (2 * (q.x - start.x)) / K);
    };
    const up = () => { window.removeEventListener('pointermove', move); window.removeEventListener('pointerup', up); window.removeEventListener('pointercancel', up); };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
    window.addEventListener('pointercancel', up);
  };

  const body = (p: Part, path: string, fill: string | undefined) => (
    <path d={path} className={`demo-part${part === p ? ' on' : ''}`} style={{ fill }} onPointerDown={(e) => { e.preventDefault(); choose(p); }} />
  );
  const grip = d.grips[part];

  return (
    <div className="demo demo-edit" ref={box} data-playing={live.playing}>
      <dl className="demo-stats">
        <div><dt>Stability</dt><dd><i className={`demo-dot ${verdict.color}`} />{d.a.margin.toFixed(2)} cal</dd></div>
        <div><dt>Height</dt><dd>{apogee === null ? '—' : fmt.height(apogee)}</dd></div>
        <div><dt>Length</dt><dd>{fmt.size(d.a.length)}</dd></div>
        <div><dt>Weight</dt><dd>{fmt.weight(d.a.mass)}</dd></div>
      </dl>
      <svg ref={svg} className="demo-side" viewBox={`0 ${-H / 2} ${W} ${H}`} role="img" aria-label="Side view of the rocket. Pick a part to change it.">
        <line className="demo-axis" x1="6" y1="0" x2={W - 6} y2="0" />
        {body('fins', d.finUp, d.p.fins.color)}
        {body('fins', d.finDown, d.p.fins.color)}
        {body('nose', d.nose, d.p.nose.color)}
        {body('tube', d.tube, d.p.tube.color)}
        <g className="demo-marks">
          <circle className="cg" cx={d.X(d.a.cg)} cy="0" r="5" />
          <text x={d.X(d.a.cg)} y={d.R * K + 15}>CG</text>
          <circle className="cp" cx={d.X(d.a.cp)} cy="0" r="5" />
          <text className="cp" x={d.X(d.a.cp)} y={-d.R * K - 8}>CP</text>
        </g>
        <circle className={`demo-grip ${part === 'fins' ? 'ud' : 'lr'}`} cx={grip[0]} cy={grip[1]} r="6.5" onPointerDown={(e) => grab(e, part)} />
        {cursor && live.playing && (
          <g className="demo-cursor" transform={`translate(${cursor.x} ${cursor.y})`}>
            {cursor.click > 0 && <circle className="ripple" r={4 + cursor.click * 14} style={{ opacity: 1 - cursor.click }} />}
            <path d="M0 0 L0 17 L4.4 13 L7.4 19.6 L10.4 18.2 L7.5 11.8 L13.2 11.6 Z" />
          </g>
        )}
      </svg>
      <div className="demo-controls">
        <div className="demo-chips" role="group" aria-label="Part">
          {(Object.keys(NAMES) as Part[]).map((p) => <button key={p} type="button" className="demo-chip" aria-pressed={part === p} onClick={() => choose(p)}>{NAMES[p]}</button>)}
        </div>
        <div className="demo-sliders">
          {FIELDS[part].map((f) => (
            <label key={f.key}>
              <span>{f.label}</span>
              <input type="range" min={f.min * 1000} max={f.max * 1000} step={0.5} value={values[f.key] * 1000} onChange={(e) => set(f.key, Number(e.target.value) / 1000)} />
              <output>{fmt.size(values[f.key])}</output>
            </label>
          ))}
        </div>
      </div>
      {!live.allowed && <button type="button" className="demo-play" onClick={live.play}>▶ Play</button>}
    </div>
  );
}
