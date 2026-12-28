/**
 * Glides the page after a mouse wheel instead of jumping a notch at a time. Only the wheel: keys, the scroll bar, touch,
 * pinch-zoom and anything that scrolls or zooms by itself (lists, the 3D views) are left alone.
 */
export function smoothWheel(): () => void {
  let goal = 0, at = 0, raf = 0, last = 0;
  const ownScroll = (el: Element | null): boolean => {
    for (; el && el !== document.body; el = el.parentElement) {
      if (el.matches('canvas, select, textarea, input, [role=listbox], [role=dialog]') && !el.closest('.fs, .ms')) return true;
      const o = getComputedStyle(el).overflowY;
      if ((o === 'auto' || o === 'scroll') && el.scrollHeight > el.clientHeight + 1) return true;
    }
    return false;
  };
  const step = (now: number) => {
    const dt = last ? Math.min(0.05, (now - last) / 1000) : 1 / 60;
    last = now;
    at += (goal - at) * (1 - Math.exp(-10 * dt));
    if (Math.abs(goal - at) < 0.5) { at = goal; raf = 0; } else raf = requestAnimationFrame(step);
    window.scrollTo({ top: at, behavior: 'instant' });
  };
  const wheel = (e: WheelEvent) => {
    if (e.defaultPrevented || e.ctrlKey || e.shiftKey || !e.deltaY || Math.abs(e.deltaX) > Math.abs(e.deltaY) || ownScroll(e.target as Element)) return;
    e.preventDefault();
    if (!raf) { at = goal = window.scrollY; last = 0; }
    const by = e.deltaMode === 1 ? e.deltaY * 32 : e.deltaMode === 2 ? e.deltaY * innerHeight : e.deltaY;
    goal = Math.min(document.documentElement.scrollHeight - innerHeight, Math.max(0, goal + by));
    if (!raf) raf = requestAnimationFrame(step);
  };
  const halt = () => { cancelAnimationFrame(raf); raf = 0; }; // a click, key or touch takes over at once
  window.addEventListener('wheel', wheel, { passive: false });
  for (const t of ['pointerdown', 'keydown', 'touchstart'] as const) window.addEventListener(t, halt, { passive: true });
  return () => { halt(); window.removeEventListener('wheel', wheel); for (const t of ['pointerdown', 'keydown', 'touchstart'] as const) window.removeEventListener(t, halt); };
}
