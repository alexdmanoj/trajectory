import { create } from 'zustand';

interface SaveTemplateState { open: boolean; setOpen: (open: boolean) => void }
/** Whether the "Save as template" window is showing. It is opened from the Tools menu and the command palette. */
export const useSaveTemplate = create<SaveTemplateState>()((set) => ({ open: false, setOpen: (open) => set({ open }) }));
