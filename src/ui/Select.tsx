import { Children, Fragment, isValidElement, useEffect, useId, useLayoutEffect, useMemo, useRef, useState, type ReactElement, type ReactNode } from 'react';
import { createPortal } from 'react-dom';

interface Opt { value: string; label: ReactNode; text: string; disabled: boolean }

/** Reads the <option> children, so a Select is written exactly like a native <select>. */
function collect(children: ReactNode, out: Opt[] = []): Opt[] {
  Children.forEach(children, (c) => {
    if (!isValidElement(c)) return;
    const el = c as ReactElement<{ value?: string | number; disabled?: boolean; children?: ReactNode }>;
    if (el.type === Fragment) { collect(el.props.children, out); return; }
    if (el.type !== 'option') return;
    const text = Children.toArray(el.props.children).join('');
    out.push({ value: String(el.props.value ?? text), label: el.props.children, text, disabled: !!el.props.disabled });
  });
  return out;
}

interface Props {
  value: string | number;
  onChange: (e: { target: { value: string } }) => void;
  children: ReactNode;
  'aria-label'?: string;
  className?: string;
}

/** A dropdown in the app's own style. Same props as a native <select>, but the list is drawn by us (so it matches the rest of the page, and in the dark theme). */
export function Select({ value, onChange, children, 'aria-label': ariaLabel, className }: Props) {
  const opts = useMemo(() => collect(children), [children]);
  const cur = opts.findIndex((o) => o.value === String(value));
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(0);
  const [pos, setPos] = useState<{ left: number; top?: number; bottom?: number; minWidth: number; maxHeight: number } | null>(null);
  const btn = useRef<HTMLButtonElement>(null);
  const list = useRef<HTMLDivElement>(null);
  const typed = useRef({ text: '', at: 0 });
  const id = useId();

  const show = () => {
    const b = btn.current;
    if (!b) return;
    const r = b.getBoundingClientRect();
    const below = window.innerHeight - r.bottom - 10, above = r.top - 10;
    const up = below < 180 && above > below;
    setPos({ left: r.left, minWidth: r.width, maxHeight: Math.max(120, Math.min(340, up ? above : below)), ...(up ? { bottom: window.innerHeight - r.top + 4 } : { top: r.bottom + 4 }) });
    setActive(cur >= 0 ? cur : Math.max(0, opts.findIndex((o) => !o.disabled)));
    setOpen(true);
  };
  const close = () => setOpen(false);
  const choose = (i: number) => {
    const o = opts[i];
    if (!o || o.disabled) return;
    if (i !== cur) onChange({ target: { value: o.value } });
    close();
    btn.current?.focus();
  };
  const step = (from: number, dir: 1 | -1) => {
    for (let i = from + dir; i >= 0 && i < opts.length; i += dir) if (!opts[i]!.disabled) return i;
    return from;
  };

  // keep the list on screen horizontally once its width is known
  useLayoutEffect(() => {
    if (!open || !list.current || !pos) return;
    const w = list.current.offsetWidth, max = window.innerWidth - w - 8;
    if (pos.left > max) setPos({ ...pos, left: Math.max(8, max) });
  }, [open]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    if (!open) return;
    const down = (e: PointerEvent) => { const t = e.target as Node; if (!btn.current?.contains(t) && !list.current?.contains(t)) close(); };
    const away = (e: Event) => { if (!list.current?.contains(e.target as Node)) close(); };
    document.addEventListener('pointerdown', down);
    window.addEventListener('scroll', away, true);
    window.addEventListener('resize', close);
    return () => { document.removeEventListener('pointerdown', down); window.removeEventListener('scroll', away, true); window.removeEventListener('resize', close); };
  }, [open]);

  // keep the highlighted row in view by moving only the list (scrollIntoView would also scroll the page behind it)
  useEffect(() => {
    const l = list.current, el = l?.querySelector<HTMLElement>(`[data-i="${active}"]`);
    if (!open || !l || !el) return;
    if (el.offsetTop < l.scrollTop + 5) l.scrollTop = el.offsetTop - 5;
    else if (el.offsetTop + el.offsetHeight > l.scrollTop + l.clientHeight - 5) l.scrollTop = el.offsetTop + el.offsetHeight - l.clientHeight + 5;
  }, [open, active]);

  const onKey = (e: React.KeyboardEvent) => {
    if (e.ctrlKey || e.metaKey || e.altKey) return;
    const k = e.key;
    const eat = () => { e.preventDefault(); e.stopPropagation(); };
    if (k === 'Tab') { close(); return; }
    if (!open) {
      if (k === 'ArrowDown' || k === 'ArrowUp' || k === 'Enter' || k === ' ') { eat(); show(); }
      return;
    }
    if (k === 'Escape') eat(), close();
    else if (k === 'ArrowDown') eat(), setActive((a) => step(a, 1));
    else if (k === 'ArrowUp') eat(), setActive((a) => step(a, -1));
    else if (k === 'Home') eat(), setActive(step(-1, 1));
    else if (k === 'End') eat(), setActive(step(opts.length, -1));
    else if (k === 'Enter' || k === ' ') eat(), choose(active);
    else if (k.length === 1) { // type a few letters to jump
      const t = typed.current, now = Date.now();
      t.text = (now - t.at > 700 ? '' : t.text) + k.toLowerCase(); t.at = now;
      const from = t.text.length === 1 ? active + 1 : active;
      const hit = [...opts.keys()].map((i) => (i + from) % opts.length).find((i) => !opts[i]!.disabled && opts[i]!.text.toLowerCase().startsWith(t.text));
      if (hit !== undefined) { eat(); setActive(hit); }
    }
  };

  return (
    <span className={`sel${className ? ` ${className}` : ''}${open ? ' open' : ''}`}>
      <button
        ref={btn} type="button" className="sel-btn" aria-label={ariaLabel} aria-haspopup="listbox" aria-expanded={open}
        aria-controls={open ? `${id}-list` : undefined} aria-activedescendant={open ? `${id}-${active}` : undefined}
        onClick={() => (open ? close() : show())} onKeyDown={onKey}
      >
        <span className="sel-size" aria-hidden="true">{opts.map((o, i) => <span key={i}>{o.label}</span>)}</span>
        <span className="sel-val">{cur >= 0 ? opts[cur]!.label : ''}</span>
        <svg className="sel-chev" viewBox="0 0 12 12" width="12" height="12" aria-hidden="true"><path d="M2.5 4.5 6 8l3.5-3.5" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" /></svg>
      </button>
      {open && pos && createPortal(
        <div
          ref={list} id={`${id}-list`} role="listbox" aria-label={ariaLabel} className="sel-list"
          style={{ left: pos.left, top: pos.top, bottom: pos.bottom, minWidth: pos.minWidth, maxHeight: pos.maxHeight }}
          onMouseDown={(e) => e.preventDefault()} onClick={(e) => e.stopPropagation()}
        >
          {opts.map((o, i) => (
            <div
              key={i} id={`${id}-${i}`} data-i={i} role="option" aria-selected={i === cur} aria-disabled={o.disabled || undefined}
              className={`sel-opt${i === cur ? ' on' : ''}${i === active ? ' hot' : ''}${o.disabled ? ' off' : ''}`}
              onMouseMove={() => !o.disabled && i !== active && setActive(i)} onClick={() => choose(i)}
            >
              <span>{o.label}</span>
              {i === cur && <svg viewBox="0 0 12 12" width="12" height="12" aria-hidden="true"><path d="m2.5 6.4 2.4 2.4 4.6-5" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" /></svg>}
            </div>
          ))}
        </div>,
        document.body,
      )}
    </span>
  );
}
