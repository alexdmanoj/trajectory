import { create } from 'zustand';
import { introSeen } from './intro';

export type Route = 'intro' | 'home' | 'editor' | 'templates' | 'settings' | 'validation' | 'about' | 'faq' | 'feedback' | 'privacy';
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

const HASH: Record<Route, string> = { intro: '#/welcome', home: '#/', editor: '#/editor', templates: '#/templates', settings: '#/settings', validation: '#/how-its-checked', about: '#/about', faq: '#/questions', feedback: '#/feedback', privacy: '#/privacy' };
const fromHash = (): Route => {
  const path = location.hash.split('?')[0]!.replace(/\/+$/, '') || '#';
  return (Object.keys(HASH) as Route[]).find((r) => HASH[r].replace(/\/+$/, '') === path) ?? 'home';
};
/** Where the page opens: someone who has never seen the introduction lands on it, unless the link points somewhere else (a page, or a shared design). */
const firstRoute = (): Route => {
  const r = fromHash();
  return r === 'home' && !introSeen() && !/[?&]d=/.test(location.hash) ? 'intro' : r;
};

export const useUI = create<UIState>()((set) => ({
  route: firstRoute(),
  previous: 'editor',
  libraryOpen: false,
  libraryTab: 'motors',
  go: (route) => { location.hash = HASH[route]; set((s) => ({ route, previous: s.route === route ? s.previous : s.route })); },
  openLibrary: (tab) => set((s) => ({ libraryOpen: true, libraryTab: tab ?? s.libraryTab })),
  closeLibrary: () => set({ libraryOpen: false }),
}));

window.addEventListener('hashchange', () => useUI.setState((s) => { const route = fromHash(); return { route, previous: route === s.route ? s.previous : s.route }; }));
