import { create } from 'zustand';
import type { ImagerySource } from '../../engine/geo';

/** Every tile on screen: still loading, drawn (with whose picture it is), or missing. A tile that leaves the scene leaves the list. */
type State = 'loading' | 'missing' | ImagerySource;
export const useImagery = create<{ tiles: Record<string, State>; put: (key: string, s: State) => void; drop: (key: string) => void; /** what else is drawn, whose makers must be named */ also: Array<'heights' | 'buildings'>; credit: (what: 'heights' | 'buildings') => void; clear: () => void }>()((set) => ({
  tiles: {},
  also: [],
  credit: (what) => set((st) => (st.also.includes(what) ? st : { also: [...st.also, what] })),
  clear: () => set({ also: [] }),
  put: (key, s) => set((st) => ({ tiles: { ...st.tiles, [key]: s } })),
  drop: (key) => set((st) => { const { [key]: _gone, ...tiles } = st.tiles; return { tiles }; }),
}));

export function imageryStatus(tiles: Record<string, State>): { loading: boolean; allMissing: boolean; used: ImagerySource[] } {
  const all = Object.values(tiles);
  return { loading: all.includes('loading'), allMissing: all.length > 0 && all.every((s) => s === 'missing'), used: [...new Set(all.filter((s): s is ImagerySource => typeof s === 'object'))] };
}
