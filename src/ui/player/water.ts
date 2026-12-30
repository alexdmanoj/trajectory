import { useSyncExternalStore } from 'react';

type Surface = (x: number, z: number) => number | null;
const none: Surface = () => null, heard = new Set<() => void>();

/** Where there is water in the scene that is drawn now: how high its surface is at a spot, or null on dry land. The ground sets it, also later on, when the map of a real place arrives. */
export const drawnWater = {
  at: none, turn: 0,
  set(at: Surface | null) { this.at = at ?? none; this.turn++; heard.forEach((f) => f()); },
  /** there may be water somewhere */ get some() { return this.at !== none; },
};
const listen = (f: () => void) => { heard.add(f); return () => { heard.delete(f); }; };
/** A number that changes whenever the water does, to look again then. */
export const useWaterTurn = (): number => useSyncExternalStore(listen, () => drawnWater.turn);
