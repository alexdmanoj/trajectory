import { create } from 'zustand';

export type Route = 'home' | 'editor' | 'templates' | 'settings';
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

const HASH: Record<Route, string> = { home: '#/', editor: '#/editor', templates: '#/templates', settings: '#/settings' };
const fromHash = (): Route => {
  const path = location.hash.split('?')[0]!.replace(/\/+$/, '') || '#';
  return (Object.keys(HASH) as Route[]).find((r) => HASH[r].replace(/\/+$/, '') === path) ?? 'home';
};

export const useUI = create<UIState>()((set) => ({
  route: fromHash(),
  previous: 'editor',
  libraryOpen: false,
  libraryTab: 'motors',
  go: (route) => { location.hash = HASH[route]; set((s) => ({ route, previous: s.route === route ? s.previous : s.route })); },
  openLibrary: (tab) => set((s) => ({ libraryOpen: true, libraryTab: tab ?? s.libraryTab })),
  closeLibrary: () => set({ libraryOpen: false }),
}));

window.addEventListener('hashchange', () => useUI.setState((s) => { const route = fromHash(); return { route, previous: route === s.route ? s.previous : s.route }; }));
