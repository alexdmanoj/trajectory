/**
 * Seasonal events. Everything an event adds lives in its own folder under src/events/ and is switched on here.
 *
 * The event is OFF by default: the app opens as the plain rocket designer. A person can turn it on in Settings > Events (kept in this browser),
 * or open the app with ?event=nasa in the address. To make it the default for everyone again, set ENABLE_NASA_EVENT to true.
 * With the event off nothing of it is loaded, and nothing in the designer, the parts library or the physics refers to it.
 */
export const ENABLE_NASA_EVENT = false;

/** Where Settings keeps the person's choice. (Starts with "liftoff." so Backup and Restore carry it along.) */
export const EVENT_PREF_KEY = 'liftoff.events.v1';

export function eventPref(): boolean | null {
  try { const v = JSON.parse(localStorage.getItem(EVENT_PREF_KEY) ?? 'null'); return typeof v?.nasa === 'boolean' ? v.nasa : null; } catch { return null; }
}
export function setEventPref(nasa: boolean) {
  try { localStorage.setItem(EVENT_PREF_KEY, JSON.stringify({ nasa })); } catch { /* ignore */ }
}

/** The address can override the flag: ?event=nasa turns the event on, ?event=off turns it off. Read from the address bar and from the part after the # as well. */
export function eventOverride(search: string, hash = ''): 'nasa' | 'off' | null {
  for (const part of [search, hash.includes('?') ? hash.slice(hash.indexOf('?')) : '']) {
    const v = new URLSearchParams(part).get('event')?.toLowerCase();
    if (v === 'nasa' || v === 'on') return 'nasa';
    if (v === 'off' || v === 'none' || v === 'standard') return 'off';
  }
  return null;
}

export function nasaEventEnabled(search = typeof location !== 'undefined' ? location.search : '', hash = typeof location !== 'undefined' ? location.hash : ''): boolean {
  const o = eventOverride(search, hash);
  return o === 'nasa' ? true : o === 'off' ? false : eventPref() ?? ENABLE_NASA_EVENT;
}
