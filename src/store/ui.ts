import { create } from 'zustand';
import { introSeen } from './intro';
import { DESKTOP } from '../desktop';

export type Route = 'intro' | 'home' | 'dashboard' | 'editor' | 'templates' | 'settings' | 'validation' | 'about' | 'faq' | 'feedback' | 'privacy';
export type LibraryTab = 'motors' | 'tubes' | 'noses' | 'fins' | 'recovery';

interface UIState {
  route: Route;
  /** The page the person was on before this one, so "Back" on Settings goes where they came from. */
  previous: Route;
  libraryOpen: boolean;
  libraryTab: LibraryTab;
  go: (r: Route) => void;
  openLibrary: (tab?: LibraryTab) => void;
  closeLibrary: () => void;
}

/** The welcome page has its own address, so the bare address can mean "my home": the dashboard once signed in. */
const HASH: Record<Route, string> = { intro: '#/welcome', home: '#/home', dashboard: '#/dashboard', editor: '#/editor', templates: '#/templates', settings: '#/settings', validation: '#/how-its-checked', about: '#/about', faq: '#/questions', feedback: '#/feedback', privacy: '#/privacy' };
/** This browser remembers that someone signed in (set by the account store), so the right page can open before sign-in has finished loading. */
const signedInHere = (): boolean => { try { return !!localStorage.getItem('trajectory.signedin'); } catch { return false; } };
/** Where "home" means for this person: their dashboard once they have an account, the welcome page before. */
export const landing = (): Route => (DESKTOP || signedInHere() ? 'dashboard' : 'home');
/** No page named in the address (the site's own link, or "#/"). A shared design ("#/?d=…") still opens on the welcome page as before. */
const bare = (): boolean => (location.hash.split('?')[0]!.replace(/\/+$/, '') || '#') === '#';
const shared = (): boolean => /[?&]d=/.test(location.hash);
const fromHash = (): Route => {
  if (bare()) return shared() ? 'home' : landing();
  const path = location.hash.split('?')[0]!.replace(/\/+$/, '');
  return (Object.keys(HASH) as Route[]).find((r) => HASH[r].replace(/\/+$/, '') === path) ?? 'home';
};
/** Where the page opens: someone signed in lands on their dashboard, someone who has never seen the introduction lands on it, unless the link points somewhere else (a page, or a shared design). */
const firstRoute = (): Route => {
  const r = fromHash();
  return r === 'home' && bare() && !shared() && !introSeen() ? 'intro' : r;
};
/**
 * Called when the account says who is signed in. Someone who has just signed in from the welcome page or the
 * introduction goes to their dashboard; someone whose sign-in was only restored goes there if no page was asked for.
 */
export function signedInNow(justSignedIn: boolean): void {
  const { route, go } = useUI.getState();
  if (route === 'dashboard') return;
  if ((justSignedIn && (route === 'home' || route === 'intro')) || (route === 'home' && bare() && !shared())) go('dashboard');
}

export const useUI = create<UIState>()((set) => ({
  route: firstRoute(),
  previous: 'editor',
  libraryOpen: false,
  libraryTab: 'motors',
  go: (route) => { location.hash = HASH[route]; set((s) => ({ route, previous: s.route === route ? s.previous : s.route })); },
  openLibrary: (tab) => set((s) => ({ libraryOpen: true, libraryTab: tab ?? s.libraryTab })),
  closeLibrary: () => set({ libraryOpen: false }),
}));

// a signed-in person sent to their dashboard sees its own address, without an extra step in the history
if (useUI.getState().route === 'dashboard' && bare()) history.replaceState(null, '', HASH.dashboard);

window.addEventListener('hashchange', () => useUI.setState((s) => { const route = fromHash(); return { route, previous: route === s.route ? s.previous : s.route }; }));
