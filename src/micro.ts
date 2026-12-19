/**
 * Small behaviours that CSS cannot do alone, attached once to the whole page:
 * a faint press ripple on buttons, a "scrolled" flag for the home bar, and the
 * pointer position that the card highlight follows. All of it stays quiet
 * when the Motion setting (or the system) asks for less movement.
 */
const calm = () => {
  const m = document.documentElement.dataset.motion;
  return m === 'reduce' || (m !== 'full' && window.matchMedia('(prefers-reduced-motion: reduce)').matches);
};

export function installMicro() {
  const doc = document;

  doc.addEventListener('pointerdown', (e) => {
    if (calm() || e.button !== 0) return;
    const b = (e.target as Element | null)?.closest<HTMLElement>('.btn');
    if (!b || (b as HTMLButtonElement).disabled || b.getAttribute('aria-disabled') === 'true') return;
    const r = b.getBoundingClientRect();
    const dot = doc.createElement('span');
    dot.className = 'rip';
    dot.style.left = `${e.clientX - r.left}px`;
    dot.style.top = `${e.clientY - r.top}px`;
    dot.addEventListener('animationend', () => dot.remove(), { once: true });
    b.appendChild(dot);
  }, { passive: true });

  // the home bar picks up a shadow once the page has moved
  const flag = (y: number) => doc.documentElement.toggleAttribute('data-scrolled', y > 8);
  doc.addEventListener('scroll', (e) => {
    const t = e.target;
    if (t === doc) { flag(window.scrollY); return; }
    if (t instanceof HTMLElement && t.querySelector('.home-nav')) flag(t.scrollTop);
  }, { capture: true, passive: true });
  window.addEventListener('hashchange', () => flag(0)); // a fresh page starts at the top

  // light that follows the pointer over cards (one frame at a time)
  let raf = 0, last: PointerEvent | null = null;
  doc.addEventListener('pointermove', (e) => {
    last = e;
    if (raf) return;
    raf = requestAnimationFrame(() => {
      raf = 0;
      const t = (last?.target as Element | null)?.closest<HTMLElement>('.tpl-card, .set-card, .gd-card, .dash-card');
      if (!t || !last) return;
      const r = t.getBoundingClientRect();
      t.style.setProperty('--mx', `${last.clientX - r.left}px`);
      t.style.setProperty('--my', `${last.clientY - r.top}px`);
    });
  }, { passive: true });
}
