/**
 * Headings, cards and rows of the home page draw themselves in as they come on screen, once each. Nothing is hidden until
 * this has started watching it, so without it (or with reduced motion) the page is simply all there.
 */
const WHAT = ':is(.shots, .starters, .ld-film, .ld-vs, .ld-end) > h2, .starter, .shot, .ld-vs table, .ld-method li';
export function revealOnScroll(root: HTMLElement): () => void {
  if (!('IntersectionObserver' in window)) return () => {};
  const watch = new IntersectionObserver((entries) => {
    let i = 0; // things that arrive together come in one after another
    for (const e of entries) {
      if (!e.isIntersecting && e.boundingClientRect.top > 0) continue;
      const el = e.target as HTMLElement;
      el.style.setProperty('--turn', String(Math.min(i++, 6)));
      el.classList.add('seen');
      watch.unobserve(el);
    }
  }, { rootMargin: '0px 0px -9% 0px', threshold: 0.05 });
  const known = new WeakSet<Element>();
  const add = () => { for (const el of root.querySelectorAll(WHAT)) if (!known.has(el)) { known.add(el); el.classList.add('waits'); watch.observe(el); } };
  add();
  const later = new MutationObserver(add); // the starter cards are built a moment after the page
  later.observe(root, { childList: true, subtree: true });
  return () => { watch.disconnect(); later.disconnect(); for (const el of root.querySelectorAll('.waits')) el.classList.remove('waits'); };
}
