import { create } from 'zustand';

interface ScaleState { open: boolean; openDialog: () => void; closeDialog: () => void }
export const useScale = create<ScaleState>()((set) => ({ open: false, openDialog: () => set({ open: true }), closeDialog: () => set({ open: false }) }));
