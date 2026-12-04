import { useEffect, useId, useRef, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { formatValue, parseQuantity, toDisplay, unitSymbol, type Kind } from '../engine/units';
import { COUNT_HUGE, HUGE, isNoLimits } from '../engine/limits';
import { useSettings } from '../store/settings';
import { Select } from './Select';

/** An "i" icon with a hover/focus popover. Use next to jargon. The popover is drawn on top of the page, so no panel can clip it. */
export function InfoTip({ children, about }: { children: ReactNode; about?: string }) {
  const id = useId();
  const btn = useRef<HTMLButtonElement>(null);
  const [pos, setPos] = useState<{ x: number; y: number; below: boolean } | null>(null);
  const show = () => {
    const r = btn.current?.getBoundingClientRect();
    if (!r) return;
    const below = r.top < 190;
    setPos({ x: Math.min(Math.max(r.left + r.width / 2, 150), window.innerWidth - 150), y: below ? r.bottom + 8 : r.top - 8, below });
  };
  const hide = () => setPos(null);
  useEffect(() => {
    if (!pos) return;
    const k = (e: KeyboardEvent) => { if (e.key === 'Escape') setPos(null); };
    window.addEventListener('keydown', k); window.addEventListener('scroll', hide, true);
    return () => { window.removeEventListener('keydown', k); window.removeEventListener('scroll', hide, true); };
  }, [pos]);
  return (
    <span className="tip" onMouseEnter={show} onMouseLeave={hide}>
      <button ref={btn} type="button" className="tip-btn" aria-describedby={pos ? id : undefined} aria-label={about ? `More about ${about}` : 'More info'} onFocus={show} onBlur={hide}>i</button>
      {pos && createPortal(<span role="tooltip" id={id} className="tip-pop" style={{ left: pos.x, top: pos.y, transform: pos.below ? 'translate(-50%, 0)' : 'translate(-50%, -100%)' }}>{children}</span>, document.body)}
    </span>
  );
}

export function Label({ text, tip }: { text: string; tip?: ReactNode }) {
  return <span className="lbl">{text}{tip ? <InfoTip about={text}>{tip}</InfoTip> : null}</span>;
}

const STEP: Record<Kind, { metric: number; imperial: number }> = {
  length: { metric: 1, imperial: 0.05 },
  mass: { metric: 1, imperial: 0.05 },
  velocity: { metric: 0.5, imperial: 1 },
  wind: { metric: 0.5, imperial: 1 },
  angle: { metric: 1, imperial: 1 },
  area: { metric: 1, imperial: 0.1 },
  force: { metric: 1, imperial: 0.1 },
};

interface NumberFieldProps {
  label: string; tip: ReactNode; kind: Kind; value: number; onChange: (si: number) => void;
  min?: number; max?: number; // SI
}

const DEFAULT_MAX: Record<Kind, number> = { length: 10, mass: 100, velocity: 400, wind: 60, angle: 90, area: 100, force: 1e6 };

/** A short message under a field that disappears by itself. */
function useNote(): [string | null, (m: string | null, ms?: number) => void] {
  const [note, setNote] = useState<string | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const show = (m: string | null, ms = 3500) => { if (timer.current) clearTimeout(timer.current); setNote(m); if (m && ms) timer.current = setTimeout(() => setNote(null), ms); };
  useEffect(() => () => { if (timer.current) clearTimeout(timer.current); }, []);
  return [note, show];
}

/** Numeric input: accepts math ("2*25.4"), unit suffixes ("3 in"), and scroll-to-adjust while focused. Values outside the allowed range are brought back inside it, with a message. */
export function NumberField({ label, tip, kind, value, onChange, min = 0, max: maxIn = DEFAULT_MAX[kind] }: NumberFieldProps) {
  // no-limits mode lifts every ceiling a screen sets; angles stop just short of a right angle, where the flight maths would break
  const max = isNoLimits() ? (kind === 'angle' ? Math.max(maxIn, 89) : Math.max(maxIn, HUGE)) : maxIn;
  const units = useSettings((s) => s.units);
  const [text, setText] = useState<string | null>(null);
  const [bad, setBad] = useState(false);
  const [note, showNote] = useNote();
  const ref = useRef<HTMLInputElement>(null);
  const latest = useRef({ value, onChange, units, kind, min, max });
  latest.current = { value, onChange, units, kind, min, max };
  const shown = (si: number) => `${formatValue(si, kind, units)} ${unitSymbol(kind, units)}`;

  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const onWheel = (e: WheelEvent) => {
      if (document.activeElement !== el) return;
      e.preventDefault();
      const { value: v, onChange: change, units: u, kind: k, min: lo, max: hi } = latest.current;
      const step = STEP[k][u] * (e.shiftKey ? 10 : 1);
      const d = toDisplay(v, k, u) + (e.deltaY < 0 ? step : -step);
      const si = parseQuantity(String(Number(d.toFixed(4))), k, u);
      if (si !== null) { change(Math.min(Math.max(si, lo), hi)); setText(null); }
    };
    el.addEventListener('wheel', onWheel, { passive: false });
    return () => el.removeEventListener('wheel', onWheel);
  }, []);

  const commit = () => {
    if (text === null) return;
    const si = parseQuantity(text, kind, units);
    if (si === null) { setBad(true); showNote('That is not a number. Try 25, 3 in or 2*12.7.', 4500); setText(null); return; }
    const clamped = Math.min(Math.max(si, min), max);
    if (clamped !== si) showNote(si > max ? `The largest allowed is ${shown(max)}.` : `The smallest allowed is ${shown(min)}.`);
    setBad(false);
    onChange(clamped);
    setText(null);
  };

  return (
    <label className="field">
      <Label text={label} tip={tip} />
      <span className={`input-wrap${bad ? ' bad' : ''}`}>
        <input aria-label={label}
          ref={ref}
          inputMode="decimal"
          value={text ?? formatValue(value, kind, units)}
          aria-invalid={bad}
          onFocus={(e) => e.currentTarget.select()}
          onChange={(e) => { setText(e.target.value); setBad(false); }}
          onBlur={commit}
          onKeyDown={(e) => {
            if (e.key === 'Enter') { commit(); }
            if (e.key === 'Escape') { setText(null); setBad(false); e.currentTarget.blur(); }
          }}
        />
        <span className="unit">{unitSymbol(kind, units)}</span>
      </span>
      {note && <span className="field-note" role="alert">{note}</span>}
    </label>
  );
}

interface PlainNumberProps {
  label: string; tip: ReactNode; value: number; onChange: (v: number) => void; min?: number; max?: number; step?: number; integer?: boolean;
  /** Keep the maximum even in no-limits mode (for a value the maths cannot take past it). */
  keepMax?: boolean;
}
/** Unitless numeric input (counts, ratios). Typing is free; the number is checked when you leave the box or press Enter. */
export function PlainNumber({ label, tip, value, onChange, min = -Infinity, max: maxIn = Infinity, step = 1, integer, keepMax }: PlainNumberProps) {
  const max = isNoLimits() && !keepMax ? (integer ? Math.max(maxIn, COUNT_HUGE) : Math.max(maxIn, HUGE)) : maxIn;
  const [text, setText] = useState<string | null>(null);
  const [bad, setBad] = useState(false);
  const [note, showNote] = useNote();
  const clean = (v: number) => (integer ? Math.round(v) : v);
  const commit = () => {
    if (text === null) return;
    const q = parseQuantity(text.replace(/,/g, '.'), 'angle', 'metric'); // plain numbers and simple sums like 2*3
    if (q === null) { setBad(true); showNote('Please type a number.', 4500); setText(null); return; }
    const v = Math.min(Math.max(clean(q), min), max);
    if (v !== clean(q) || (integer && q !== Math.round(q))) showNote(q > max ? `The largest allowed is ${max}.` : q < min ? `The smallest allowed is ${min}.` : `Whole numbers only: using ${v}.`);
    setBad(false); onChange(v); setText(null);
  };
  const bump = (dir: 1 | -1) => { const v = Math.min(Math.max(clean(value + dir * step), min), max); onChange(Number(v.toFixed(6))); setText(null); };
  return (
    <label className="field">
      <Label text={label} tip={tip} />
      <span className={`input-wrap${bad ? ' bad' : ''}`}>
        <input aria-label={label} inputMode="decimal" aria-invalid={bad}
          value={text ?? String(Number(value.toFixed(4)))}
          onFocus={(e) => e.currentTarget.select()}
          onChange={(e) => { setText(e.target.value); setBad(false); }}
          onBlur={commit}
          onKeyDown={(e) => {
            if (e.key === 'Enter') commit();
            else if (e.key === 'ArrowUp') { e.preventDefault(); bump(1); }
            else if (e.key === 'ArrowDown') { e.preventDefault(); bump(-1); }
            else if (e.key === 'Escape') { setText(null); setBad(false); e.currentTarget.blur(); }
          }}
        />
      </span>
      {note && <span className="field-note" role="alert">{note}</span>}
    </label>
  );
}

export function SelectField({ label, tip, value, options, onChange }: {
  label: string; tip: ReactNode; value: string; options: Array<{ value: string; label: string }>; onChange: (v: string) => void;
}) {
  return (
    <label className="field">
      <Label text={label} tip={tip} />
      <span className="input-wrap">
        <Select aria-label={label} value={value} onChange={(e) => onChange(e.target.value)}>
          {options.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
        </Select>
      </span>
    </label>
  );
}

export function TextField({ label, tip, value, onChange }: { label: string; tip: ReactNode; value: string; onChange: (v: string) => void }) {
  return (
    <label className="field">
      <Label text={label} tip={tip} />
      <span className="input-wrap"><input aria-label={label} value={value} onChange={(e) => onChange(e.target.value)} /></span>
    </label>
  );
}
