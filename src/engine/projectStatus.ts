/** How far along a saved rocket is, worked out from its design the way the editor does it. For the admin panel. */
import { decodeRocket } from '../auth/codec';
import type { RemoteDoc } from '../auth/sync';
import { diagnose } from './doctor';
import { DEFAULT_FLIGHT, simulateFlight } from './flight';
import { numbersOf, readiness } from './health';
import { motorMounts } from './model';
import { mirrorCustomMotors } from './motors';
import { DEFAULT_THRESHOLDS } from './thresholds';

/** `go`, `check` and `stop` are the editor's "Ready to launch?"; `started` has no motor that can fly it yet; `unread` could not be opened. */
export type ProjectLevel = 'go' | 'check' | 'stop' | 'started' | 'unread';
export interface ProjectStatus { id: string; level: ProjectLevel; name: string; why: string; more: number; motor: string; mass: number | null; apogee: number | null; margin: number | null; createdAt: number }

/** The launch the editor starts with: a 1 m rail, straight up, in a light wind. A person's own launch settings are not kept with a rocket. */
const LAUNCH = { ...DEFAULT_FLIGHT, windSpeed: 3.28 };

export const unread = (d: RemoteDoc, why = 'This one couldn’t be opened.'): ProjectStatus =>
  ({ id: d.id, level: 'unread', name: 'Unknown', why, more: 0, motor: '', mass: null, apogee: null, margin: null, createdAt: d.updatedAt });

export function projectStatus(d: RemoteDoc): ProjectStatus {
  mirrorCustomMotors([]); // the last person's own motors must not end up in this person's rocket
  const saved = decodeRocket(d);
  if (!saved) return unread(d);
  const { rocket, name, createdAt } = saved;
  const motor = [...new Set(motorMounts(rocket).filter((m) => m.mount.motorId).map((m) => m.mount.designation))].join(' + ');
  const base = { id: d.id, name, motor, createdAt };
  try {
    const flight = simulateFlight(rocket, LAUNCH), n = numbersOf(rocket, flight);
    const r = readiness(diagnose(rocket, flight, DEFAULT_THRESHOLDS), flight, null);
    return { ...base, level: r.level === 'none' ? 'started' : r.level, why: r.level === 'go' ? 'No problems found.' : !motor ? 'No motor chosen yet.' : r.why, more: r.level === 'none' ? 0 : r.more, mass: n.mass, apogee: n.apogee, margin: n.margin };
  } catch {
    return { ...base, level: 'started', why: 'Not enough of it is there to work out a flight.', more: 0, mass: null, apogee: null, margin: null };
  }
}
