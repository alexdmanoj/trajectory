import * as THREE from 'three';
import { bearingOf, groundToPlane, planeToGround } from '../../engine/geo';
import type { Way } from '../../engine/heavens';

/*
 * One direction for everything in a flight: the bearing its x axis runs along (`planeBearing`). The ground, the wind, the sun, the moon, the stars and the
 * compass all go through these two, so a sun in the west is in the west on the compass too.
 */
/** Which way a direction in the scene points, as a compass bearing (0 is north, 90 is east). */
export const bearingSeen = (v: { x: number; z: number }, planeBearing: number): number => { const g = planeToGround(v.x, v.z, planeBearing); return bearingOf(g.east, g.north); };
/** A direction over the real ground, in the scene's axes. */
export const inScene = (q: Way, planeBearing: number): THREE.Vector3 => { const p = groundToPlane(q.east, q.north, planeBearing); return new THREE.Vector3(p.along, q.up, p.right).normalize(); };

/** The compass bearing the camera looks along. The scene tells it to the compass on the screen each time the view turns. */
export const facing = { deg: 0, tell: null as ((deg: number) => void) | null };
