import { create } from 'zustand';

interface ToastState { text: string | null; tone: 'ok' | 'warn'; show: (text: string, tone?: 'ok' | 'warn', ms?: number) => void; hide: () => void }
let timer: ReturnType<typeof setTimeout> | null = null;

/** A short message at the bottom of the screen that goes away by itself. */
export const useToast = create<ToastState>()((set) => ({
  text: null, tone: 'ok',
  show: (text, tone = 'ok', ms = 4000) => { if (timer) clearTimeout(timer); set({ text, tone }); timer = setTimeout(() => set({ text: null }), ms); },
  hide: () => { if (timer) clearTimeout(timer); set({ text: null }); },
}));
