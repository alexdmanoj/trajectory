import { create } from 'zustand';

/** The hour the 3D flight's sky is drawn for. Null: the hour it is (or that was picked in the forecast) at the launch site. */
export const useSkyTime = create<{ /** minutes since midnight on the clocks there */ own: number | null }>()(() => ({ own: null }));
