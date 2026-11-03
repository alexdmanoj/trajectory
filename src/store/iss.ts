import { create } from 'zustand';

/** True while the rocket is above the clouds and the space station is showing (an easter egg), so the caption can appear. */
export const useIss = create<{ visible: boolean }>()(() => ({ visible: false }));
