/**
 * A small hidden touch: the blueprint drawings in the home page margins give a little when the pointer brushes past,
 * and the long ruler lines flex like a string. Damped springs, so they settle at once. Looks only, through the CSS
 * `translate` property, and off for anyone who asks for reduced motion.
 */
interface Kind { selector: string; max: number; push: number; stiffness: number; damping: number }

const KINDS: Kind[] = [
  { selector: '.hm-tick', max: 6, push: 0.3, stiffness: 220, damping: 16 },
  { selector: '.hm-txt', max: 5, push: 0.25, stiffness: 200, damping: 17 },
  { selector: '.hm-mark', max: 9, push: 0.3, stiffness: 180, damping: 15 },
  { selector: '.hm-dot', max: 8, push: 0.3, stiffness: 190, damping: 15 },
];

interface Body { kind: Kind; x: number; y: number; vx: number; vy: number }
interface Twang { at: number; d: number; v: number; side: number }

const REACH = 26; // how close (px) the pointer has to pass
const clamp = (v: number, m: number) => Math.max(-m, Math.min(m, v));

export function startSpringy(root: HTMLElement): () => void {
  const calm = () => {
    const m = document.documentElement.dataset.motion;
    return m === 'reduce' || (m !== 'full' && window.matchMedia('(prefers-reduced-motion: reduce)').matches);
  };
  const bodies = new Map<HTMLElement | SVGElement, Body>();
  const strings = new Map<SVGPathElement, Twang>();
  let px = 0, py = 0, vx = 0, vy = 0, moved = false, lastMove = 0;
  let raf = 0, last = 0;

  const all = () => KINDS.flatMap((kind) => [...root.querySelectorAll<HTMLElement>(kind.selector)].map((el) => ({ el, kind })));
  const bodyFor = (el: HTMLElement | SVGElement, kind: Kind) => {
    let b = bodies.get(el);
    if (!b) {
      b = { kind, x: 0, y: 0, vx: 0, vy: 0 };
      bodies.set(el, b);
    }
    return b;
  };
  /** Distance from the pointer to the element's box where it is now (0 when inside). */
  const away = (el: Element, x: number, y: number) => {
    const r = el.getBoundingClientRect();
    return Math.hypot(Math.max(r.left - x, 0, x - r.right), Math.max(r.top - y, 0, y - r.bottom));
  };

  /** The lines marked data-string="x1,y1,x2,y2" bend where the pointer crosses them, then ring. */
  const pluck = () => {
    root.querySelectorAll<SVGPathElement>('[data-string]').forEach((path) => {
      const m = (path.ownerSVGElement as SVGSVGElement).getScreenCTM();
      if (!m || !m.a) return;
      const [x1, y1, x2, y2] = path.dataset.string!.split(',').map(Number) as [number, number, number, number];
      const p = new DOMPoint(px, py).matrixTransform(m.inverse());
      const len = Math.hypot(x2 - x1, y2 - y1), ux = (x2 - x1) / len, uy = (y2 - y1) / len;
      const along = (p.x - x1) * ux + (p.y - y1) * uy, off = (p.x - x1) * -uy + (p.y - y1) * ux;
      let s = strings.get(path);
      if (!s) { s = { at: len / 2, d: 0, v: 0, side: Math.sign(off) }; strings.set(path, s); }
      const side = Math.sign(off);
      if (side && s.side && side !== s.side && along > 0 && along < len && Math.abs(off) < 90) {
        const speed = (vx * -uy + vy * ux) / m.a;
        s.at = clamp(along - len / 2, len * 0.42) + len / 2;
        s.v += clamp(speed * 0.3 || side * 60, 260);
      }
      if (side) s.side = side;
    });
  };

  const step = (now: number) => {
    const dt = Math.min((now - last) / 1000, 1 / 40);
    last = now;
    if (moved) {
      moved = false;
      pluck();
      const speed = Math.hypot(vx, vy);
      if (speed > 30) {
        for (const { el, kind } of all()) {
          const d = away(el, px, py);
          if (d > REACH) continue;
          const b = bodyFor(el, kind), near = 1 - d / REACH;
          // carried along by the pointer's motion, a few frames' worth at a time
          b.vx += clamp(vx, 1400) * kind.push * near * 0.22;
          b.vy += clamp(vy, 1400) * kind.push * near * 0.22;
        }
      }
    }
    let busy = now - lastMove < 120;
    for (const [el, b] of bodies) {
      if (!el.isConnected) { bodies.delete(el); continue; }
      const k = b.kind;
      {
        // two smaller steps keep the stiff springs steady
        for (let i = 0; i < 2; i++) {
          b.vx += (-k.stiffness * b.x - k.damping * b.vx) * (dt / 2);
          b.vy += (-k.stiffness * b.y - k.damping * b.vy) * (dt / 2);
          b.x += b.vx * (dt / 2);
          b.y += b.vy * (dt / 2);
        }
        if (Math.abs(b.x) > k.max) { b.x = clamp(b.x, k.max); b.vx *= -0.4; }
        if (Math.abs(b.y) > k.max) { b.y = clamp(b.y, k.max); b.vy *= -0.4; }
      }
      if (Math.abs(b.x) + Math.abs(b.y) < 0.06 && Math.abs(b.vx) + Math.abs(b.vy) < 1.5) {
        el.style.translate = '';
        bodies.delete(el);
        continue;
      }
      busy = true;
      el.style.translate = `${b.x.toFixed(2)}px ${b.y.toFixed(2)}px`;
    }
    for (const [path, s] of strings) {
      if (!s.d && !s.v) continue;
      s.v += (-420 * s.d - 11 * s.v) * dt;
      s.d = clamp(s.d + s.v * dt, 12);
      if (Math.abs(s.d) < 0.08 && Math.abs(s.v) < 2) { s.d = 0; s.v = 0; } else busy = true;
      const [x1, y1, x2, y2] = path.dataset.string!.split(',').map(Number) as [number, number, number, number];
      const len = Math.hypot(x2 - x1, y2 - y1), ux = (x2 - x1) / len, uy = (y2 - y1) / len;
      // a quadratic curve only reaches halfway to its handle, hence the doubling
      const cx = x1 + ux * s.at - uy * s.d * 2, cy = y1 + uy * s.at + ux * s.d * 2;
      path.setAttribute('d', `M${x1} ${y1} Q${cx.toFixed(1)} ${cy.toFixed(1)} ${x2} ${y2}`);
    }
    raf = busy ? requestAnimationFrame(step) : 0;
  };
  const wake = () => { if (!raf) { last = performance.now(); raf = requestAnimationFrame(step); } };

  const move = (e: PointerEvent) => {
    if (calm()) return;
    const now = performance.now(), gap = Math.max(8, now - lastMove);
    if (now - lastMove > 120) { vx = 0; vy = 0; } else { vx = ((e.clientX - px) / gap) * 1000; vy = ((e.clientY - py) / gap) * 1000; }
    px = e.clientX; py = e.clientY; lastMove = now; moved = true;
    wake();
  };

  window.addEventListener('pointermove', move, { passive: true });
  return () => {
    cancelAnimationFrame(raf);
    window.removeEventListener('pointermove', move);
  };
}
