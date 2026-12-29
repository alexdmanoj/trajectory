/**
 * What the 3D flight draws. By default it is the design in the editor, on the player's clock. The home page's demo
 * hands it a rocket, a clock and a day of its own, so watching it never touches the person's design or settings.
 */
import { createContext, useContext } from 'react';
import type { Rocket } from '../../engine/model';
import { clock } from '../../store/player';

export type Clock = typeof clock;
export interface SceneInput { rocket: Rocket; clock: Clock; wind: number; railLength: number; launchAngle: number; launchDirection?: number }

export const SceneInputContext = createContext<SceneInput | null>(null);
export const useSceneInput = (): SceneInput | null => useContext(SceneInputContext);
export const useSceneClock = (): Clock => useContext(SceneInputContext)?.clock ?? clock;
