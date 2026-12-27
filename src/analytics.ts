import { inject, pageview } from '@vercel/analytics';
import { DESKTOP } from './desktop';

/**
 * Counts visits and page views on the website with Vercel Web Analytics: no cookies, nothing kept that names a person.
 * Only the page's path is sent (/editor, /templates). Everything after it in the address is left out, because a shared
 * rocket link carries the whole design there. Off in the desktop app, while developing, and on this computer.
 */
const local = (): boolean => /^(localhost|127\.0\.0\.1|\[::1\])$/.test(location.hostname);
const pagePath = (): string => location.hash.split('?')[0]!.replace(/^#/, '').replace(/\/+$/, '') || '/';

export function startAnalytics(): void {
  if (DESKTOP || import.meta.env.DEV || typeof location === 'undefined' || local()) return;
  inject({
    mode: 'production',
    disableAutoTrack: true, // the pages change by the part after #, which the script doesn't see: they are counted below
    beforeSend: (event) => ({ ...event, url: `${location.origin}${pagePath()}` }),
  });
  let last = '';
  const count = () => {
    const path = pagePath();
    if (path === last) return; // the same page with a different design in its address
    last = path;
    pageview({ route: path, path });
  };
  count();
  window.addEventListener('hashchange', count);
}
