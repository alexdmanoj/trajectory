import { create } from 'zustand';

/** The hour and the day the 3D flight's sky is drawn for. Null: those it is (or that were picked in the forecast) at the launch site. */
export const useSkyTime = create<{ /** minutes since midnight on the clocks there */ own: number | null; /** "2026-10-17", by the calendar there */ day: string | null }>()(() => ({ own: null, day: null }));
/** Back to the sky of the launch. */
export const launchSky = () => useSkyTime.setState({ own: null, day: null });
