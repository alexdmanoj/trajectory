import { useSettings } from '../../store/settings';

/**
 * The introduction is always dark. When the visitor's theme is light, the home page they land on
 * starts dark and slowly lightens, so the change feels like dawn rather than a cut. Call it just before navigating home.
 */
export function startBloom(): void {
  const el = document.documentElement;
  el.removeAttribute('data-intro');
  const s = useSettings.getState();
  if (s.dark || el.dataset.motion === 'reduce' || window.matchMedia('(prefers-reduced-motion: reduce)').matches && el.dataset.motion !== 'full') return;

  el.dataset.theme = 'dark';
  const veil = document.createElement('div');
  veil.setAttribute('aria-hidden', 'true');
  veil.style.cssText = 'position:fixed;inset:0;z-index:90;pointer-events:none;background:#070b14;opacity:0';
  document.body.appendChild(veil);

  // hold the dark home for a moment, then let the light theme come in underneath a dark veil that fades away
  window.setTimeout(() => {
    veil.style.opacity = '0.78';
    void veil.offsetWidth;
    el.dataset.theme = useSettings.getState().dark ? 'dark' : 'light';
    veil.style.transition = 'opacity 3s cubic-bezier(.4,0,.2,1)';
    void veil.offsetWidth;
    veil.style.opacity = '0';
    window.setTimeout(() => veil.remove(), 3200);
  }, 1100);
}
