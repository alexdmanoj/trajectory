import type { ComponentType } from 'react';
import { create } from 'zustand';
import type { FlightOptions } from '../engine/flight';

/**
 * Plug-in points for add-ons (such as a seasonal event) that live outside the core app. They are empty by default, and while they are empty the
 * app behaves exactly as it always did. An add-on fills them in and clears them again when it is switched off.
 */
export interface SceneTheme {
  /** Ground colour and the two grid line colours. */
  ground: string; grid: [string, string];
  /** Colour of the haze in the distance. */
  fog: string;
  /** The sky behind the 3D flight, as a CSS background. */
  sky: string;
  /** Brightness of the light from all round and of the sun. */
  ambient: number; sun: number;
  /** No trees, lakes, clouds, birds or space station: a world without a green landscape. */
  bare?: boolean;
  /** Extra things drawn inside the 3D scene (stars, say). */
  Extra?: ComponentType;
}

interface ExtensionState {
  /** Added to the options of every flight the app simulates (another planet, for example). */
  flightPatch: Partial<FlightOptions> | null;
  /** Replaces the colours of the 3D flight scene. */
  scene: SceneTheme | null;
  set: (p: { flightPatch?: Partial<FlightOptions> | null; scene?: SceneTheme | null }) => void;
}

export const useExtensions = create<ExtensionState>()((set) => ({
  flightPatch: null,
  scene: null,
  set: (p) => set(p),
}));
