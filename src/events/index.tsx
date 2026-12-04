import { lazy, Suspense } from 'react';
import { nasaEventEnabled } from '../config/events';

/**
 * The only door between the app and the seasonal events. The app places <EventHeaderSlot /> in its top bar and <EventMount /> once at the top;
 * with the event switched off (src/config/events.ts, or ?event=off) both render nothing and the event's code is never even downloaded.
 */
const ON = nasaEventEnabled();
const Badge = lazy(() => import('./nasa-space-apps/EventBadge'));
const Mount = lazy(() => import('./nasa-space-apps/EventMount'));

export function EventHeaderSlot() {
  return ON ? <Suspense fallback={null}><Badge /></Suspense> : null;
}
export function EventMount() {
  return ON ? <Suspense fallback={null}><Mount /></Suspense> : null;
}
