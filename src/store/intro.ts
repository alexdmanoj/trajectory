/** Whether this browser has already seen the scrolling introduction. First-time visitors get it; everyone else goes straight to the home page. */
const KEY = 'liftoff.intro.v1';

export const introSeen = (): boolean => { try { return localStorage.getItem(KEY) === '1'; } catch { return false; } };
export const markIntroSeen = (): void => { try { localStorage.setItem(KEY, '1'); } catch { /* private window: the intro will simply show again next time */ } };
