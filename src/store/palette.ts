import { create } from 'zustand';

interface PaletteState {
  palette: boolean; help: boolean;
  openPalette: () => void; closePalette: () => void; togglePalette: () => void;
  openHelp: () => void; closeHelp: () => void; toggleHelp: () => void;
}
export const usePalette = create<PaletteState>()((set) => ({
  palette: false, help: false,
  openPalette: () => set({ palette: true, help: false }), closePalette: () => set({ palette: false }), togglePalette: () => set((s) => ({ palette: !s.palette, help: false })),
  openHelp: () => set({ help: true, palette: false }), closeHelp: () => set({ help: false }), toggleHelp: () => set((s) => ({ help: !s.help, palette: false })),
}));
