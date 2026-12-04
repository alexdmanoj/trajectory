import { create } from 'zustand';
import type { Rocket } from '../engine/model';
import { useDesign } from './design';

/** While a handle is being dragged in the drawing, everything but the drawing keeps showing the design as it was when the drag began. */
export const useDrag = create<{ frozen: Rocket | null }>()(() => ({ frozen: null }));
export const beginDrag = () => useDrag.setState({ frozen: useDesign.getState().rocket });
export const endDrag = () => useDrag.setState({ frozen: null });
/** The design to show in the stats, part list, properties and doctor: held still during a drag, live otherwise. */
export const settledRocket = () => useDrag.getState().frozen ?? useDesign.getState().rocket;
export function useSettledRocket(): Rocket {
  const frozen = useDrag((s) => s.frozen);
  const live = useDesign((s) => s.rocket);
  return frozen ?? live;
}
