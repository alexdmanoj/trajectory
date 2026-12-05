/** Turns a saved rocket into the document an account keeps, and back. Nothing that comes back is trusted. */
import { validateRocket } from '../engine/designfile';
import { motorMounts } from '../engine/model';
import { addCustomMotors, MOTORS, type Motor } from '../engine/motors';
import { measure } from '../engine/templates/optimizer';
import type { UserTemplate } from '../store/templates';
import { changedAt, type RemoteDoc } from './sync';

export function encodeRocket(t: UserTemplate): RemoteDoc {
  // motors the person imported themselves travel with the rocket, so it flies the same on another computer
  const used = new Set(motorMounts(t.rocket).map((m) => m.mount.motorId));
  const motors = MOTORS.filter((m) => m.maker === 'Custom' && used.has(m.id));
  return { id: t.id, updatedAt: changedAt(t), deleted: false, data: JSON.stringify({ v: 1, name: t.name, tags: t.tags, createdAt: t.createdAt, rocket: t.rocket, motors }) };
}

const isMotor = (m: unknown): m is Motor => {
  const x = m as Partial<Motor> | null;
  return !!x && x.maker === 'Custom' && typeof x.id === 'string' && Array.isArray(x.curve) && x.curve.length > 1;
};

export function decodeRocket(d: RemoteDoc): UserTemplate | null {
  try {
    const x = JSON.parse(d.data) as Record<string, unknown>;
    if (Array.isArray(x.motors)) addCustomMotors(x.motors.filter(isMotor));
    const parsed = validateRocket(x.rocket);
    if (!parsed.ok) return null;
    const rocket = parsed.rocket;
    const name = typeof x.name === 'string' && x.name.trim() ? x.name.slice(0, 80) : rocket.name;
    const tags = Array.isArray(x.tags) ? x.tags.filter((s): s is string => typeof s === 'string').slice(0, 12).map((s) => s.slice(0, 40)) : [];
    let metrics: UserTemplate['metrics'] = null;
    try { metrics = measure(rocket); } catch { /* shown without figures */ }
    return { id: d.id, name, tags, rocket, metrics, createdAt: typeof x.createdAt === 'number' ? x.createdAt : d.updatedAt, updatedAt: d.updatedAt };
  } catch {
    return null;
  }
}
