import { useEffect, useId, useRef, useState, type KeyboardEvent, type PointerEvent } from 'react';
import { createPortal } from 'react-dom';
import { SAFE_TILT } from '../engine/flight';
import { compassName } from '../engine/weather';
import { planeBearingOf } from '../engine/windprofile';
import { useExtensions } from '../store/extensions';
import { useMC } from '../store/montecarlo';
import { useRealSite } from '../store/realsite';
import { useWeather } from '../store/weather';

const turn = (d: number) => ((d % 360) + 360) % 360;

/** A number box for an angle: type any value, or use the arrow keys. */
function Degrees({ value, max, wrap, label, disabled, onChange }: { value: number; max: number; /** past the end it starts again */ wrap?: boolean; label: string; disabled?: boolean; onChange: (v: number) => void }) {
  const [text, setText] = useState<string | null>(null);
  const shown = String(Math.round(value * 10) / 10);
  const put = (t: string) => { const n = parseFloat(t.replace(',', '.')); if (Number.isFinite(n)) onChange(wrap ? turn(n) : Math.min(Math.max(n, 0), max)); };
  return (
    <span className="deg-box"><input inputMode="decimal" aria-label={label} disabled={disabled} value={text ?? shown} onFocus={(e) => e.target.select()} onChange={(e) => { setText(e.target.value); put(e.target.value); }} onBlur={() => setText(null)}
      onKeyDown={(e) => {
        e.stopPropagation(); // the flight screen has its own number keys
        if (e.key === 'Enter') e.currentTarget.blur();
        const by = e.key === 'ArrowUp' ? 1 : e.key === 'ArrowDown' ? -1 : 0;
        if (by) { e.preventDefault(); setText(null); put(String(value + by * (e.shiftKey ? 10 : 1))); }
      }} />°</span>
  );
}

/** How far the rod leans: a slider for a quick change, and a box for an exact number. */
export function TiltAmount({ value, max, onChange }: { value: number; max: number; onChange: (v: number) => void }) {
  return (
    <div className="slider tilt-amount">
      <span>Launch tilt <Degrees value={value} max={max} label="Launch tilt in degrees" onChange={onChange} /></span>
      <input type="range" min={0} max={max} step={1} value={value} onChange={(e) => onChange(Number(e.target.value))} aria-label="Launch tilt" />
      <TiltNote tilt={value} />
    </div>
  );
}

/** Said once the rod leans further than people may launch at. */
export const TiltNote = ({ tilt }: { tilt: number }) => (tilt > SAFE_TILT ? <span className="muted small tilt-note" role="status">Fine to try here. Real launches stay within {SAFE_TILT}°, or 20° for high-power.</span> : null);

/** Which way the rod leans, in words: left and right are as you face into the wind. `dir` is degrees clockwise, seen from above, from straight into the wind; `toward` is the compass bearing the wind blows to, when it is known. */
export function leanWords(dir: number, toward: number | null, calm = false): string {
  const d = turn(dir);
  if (toward !== null) return `Toward ${compassName(toward + 180 + d)}`;
  if (calm) { const w = ['To the left', 'Left, away from you', 'Away from you', 'Right, away from you', 'To the right', 'Right, toward you', 'Toward you', 'Left, toward you']; return w[Math.round(d / 45) % 8]!; }
  const off = Math.round(Math.min(d, 360 - d)), side = d < 180 ? 'right' : 'left';
  return off < 3 ? 'Into the wind' : off > 177 ? 'With the wind' : Math.abs(off - 90) < 3 ? `Across the wind, ${side}` : `${off}° ${side} of the wind`;
}

/** The compass bearing the wind blows to, when the wind has a real direction: a forecast, or a launch at a real place. */
export function useWindToward(): number | null {
  const applied = useWeather((s) => s.applied), real = useRealSite((s) => s.on), from = useMC((s) => s.settings.windFromDeg);
  const planet = useExtensions((e) => !!e.flightPatch?.planet);
  if (planet) return null;
  return applied ? planeBearingOf(applied.hour.profile) : real ? turn(from + 180) : null;
}

interface DialProps {
  /** degrees clockwise from straight into the wind */
  value: number; onChange: (dir: number) => void;
  /** how far the rod leans, degrees */
  tilt: number;
  /** compass bearing the wind blows to; null draws the wind from left to right, as in the 3D picture */
  toward: number | null;
  calm?: boolean; onDone?: () => void;
}

/** The launch pad seen from straight above: the wind as an arrow, and the rod as a needle to drag round. */
export function TiltDial({ value, onChange, tilt, toward, calm, onDone }: DialProps) {
  const svg = useRef<SVGSVGElement>(null);
  const wind = toward ?? 90, needle = turn(wind + 180 + value), off = tilt < 0.05;
  const put = (d: number) => onChange(turn(Math.round(d)));
  /** Dragging goes degree by degree, and settles on straight into, across or with the wind when it is close. */
  const drag = (d: number) => { const near = Math.round(d / 90) * 90; put(Math.abs(d - near) <= 3 ? near : d); };
  const aim = (e: PointerEvent) => {
    const r = svg.current!.getBoundingClientRect(), x = e.clientX - r.left - r.width / 2, y = e.clientY - r.top - r.height / 2;
    if (Math.hypot(x, y) > 5) drag((Math.atan2(x, -y) * 180) / Math.PI - wind - 180);
  };
  const key = (e: KeyboardEvent) => {
    const by = e.key === 'ArrowRight' || e.key === 'ArrowUp' ? 1 : e.key === 'ArrowLeft' || e.key === 'ArrowDown' ? -1 : 0;
    if (!by && e.key !== 'Home') return;
    e.preventDefault(); e.stopPropagation(); put(by ? value + by * (e.shiftKey ? 15 : 1) : 0);
  };
  const reach = 15 + Math.min(Math.sqrt(tilt / 60), 1) * 19; // a rod that leans more reaches further from the pad
  const words = leanWords(value, toward, calm);
  return (
    <div className={`tilt-dial${off ? ' off' : ''}`}>
      <svg ref={svg} viewBox="-50 -50 100 100" role="slider" tabIndex={off ? -1 : 0} aria-disabled={off} aria-label="Direction the launch rod leans" aria-valuemin={0} aria-valuemax={359} aria-valuenow={Math.round(turn(value))} aria-valuetext={words}
        onKeyDown={off ? undefined : key}
        onPointerDown={off ? undefined : (e) => { e.currentTarget.setPointerCapture(e.pointerId); aim(e); }}
        onPointerMove={off ? undefined : (e) => { if (e.buttons) aim(e); }} onPointerUp={onDone}>
        <title>{toward !== null ? 'The pad from above, north at the top. The arrows are the wind.' : calm ? 'The pad from above.' : 'The pad from above. The arrows are the wind; left and right are as you face into it.'}</title>
        <circle r="47" className="td-ring" />
        {Array.from({ length: 24 }, (_, i) => <line key={i} y1={-47} y2={i % 6 ? -44 : -41} transform={`rotate(${i * 15 + (toward === null ? 0 : turn(wind) % 15)})`} className="td-tick" />)}
        {toward !== null && ['N', 'E', 'S', 'W'].map((c, i) => <text key={c} x={Math.sin((i * Math.PI) / 2) * 33} y={-Math.cos((i * Math.PI) / 2) * 33} className="td-letter">{c}</text>)}
        {!calm && <g transform={`rotate(${wind})`} className="td-wind">{[-14, 0, 14].map((x) => <path key={x} d={`M${x},${x ? 15 : 22} V${x ? -12 : -19} m-4,5 l4,-5 l4,5`} />)}</g>}
        {!off && <g transform={`rotate(${needle})`}><line y2={-reach} className="td-rod" /><circle cy={-reach} r="5.5" className="td-tip" /></g>}
        <circle r="3.5" className="td-pad" />
      </svg>
      <div className="td-text">
        {off ? <span>Straight up. Add some tilt to aim it.</span> : <>
          <strong>{words}</strong>
          <span className="td-exact">{toward !== null ? 'Bearing' : 'Turned'} <Degrees value={toward !== null ? turn(toward + 180 + value) : turn(value)} max={360} wrap label="Direction in degrees" onChange={(v) => onChange(toward !== null ? turn(v - toward - 180) : v)} /></span>
          {turn(value) !== 0 ? <button type="button" className="link small" onClick={() => { onChange(0); onDone?.(); }}>{calm ? 'Back to the left' : 'Point into the wind'}</button> : <span>Drag, or type an angle</span>}
        </>}
      </div>
    </div>
  );
}

/** A button that says which way the rod leans and opens the dial. */
export function TiltDirection(p: DialProps) {
  const [at, setAt] = useState<{ x: number; y: number; up: boolean } | null>(null);
  const btn = useRef<HTMLButtonElement>(null), pop = useRef<HTMLDivElement>(null), id = useId();
  const off = p.tilt < 0.05;
  useEffect(() => {
    if (!at) return;
    const close = (e: Event) => { if (!pop.current?.contains(e.target as Node) && !btn.current?.contains(e.target as Node)) setAt(null); };
    const esc = (e: globalThis.KeyboardEvent) => { if (e.key === 'Escape') { e.stopPropagation(); setAt(null); btn.current?.focus(); } };
    document.addEventListener('pointerdown', close, true); document.addEventListener('scroll', close, true); window.addEventListener('keydown', esc, true); window.addEventListener('resize', close);
    pop.current?.querySelector<SVGSVGElement>('svg')?.focus();
    return () => { document.removeEventListener('pointerdown', close, true); document.removeEventListener('scroll', close, true); window.removeEventListener('keydown', esc, true); window.removeEventListener('resize', close); };
  }, [at]);
  const open = () => {
    if (at) { setAt(null); return; }
    const r = btn.current!.getBoundingClientRect(), up = r.bottom + 150 > window.innerHeight;
    setAt({ x: Math.min(Math.max(r.left, 8), window.innerWidth - 268), y: up ? r.top - 6 : r.bottom + 6, up });
  };
  return (
    <>
      <button ref={btn} type="button" className="btn small tilt-btn" aria-haspopup="dialog" aria-expanded={!!at} aria-controls={at ? id : undefined} onClick={open} title="Which way the launch rod leans">
        <svg viewBox="-10 -10 20 20" aria-hidden="true"><circle r="8.5" /><g transform={`rotate(${(p.toward ?? 90) + 180 + p.value})`}>{!off && <path d="M0,0 V-6" />}<circle r="1.6" cy={off ? 0 : -6} className="dot" /></g></svg>
        {off ? 'Straight up' : leanWords(p.value, p.toward, p.calm)}
      </button>
      {at && createPortal(<div ref={pop} id={id} role="dialog" aria-label="Launch tilt direction" className="tilt-pop" onBlur={(e) => { if (e.relatedTarget && !e.currentTarget.contains(e.relatedTarget) && e.relatedTarget !== btn.current) setAt(null); }} style={{ left: at.x, top: at.y, transform: at.up ? 'translateY(-100%)' : undefined }}><TiltDial {...p} /></div>, document.body)}
    </>
  );
}
