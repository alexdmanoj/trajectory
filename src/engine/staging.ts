import { motorMounts, type MotorMount, type Rocket, type StrapOn } from './model';
import { getMotor, type Motor } from './motors';

/**
 * Staging and strap-on boosters, worked out ahead of the flight. Every light-up and let-go time follows from the motors' own burn times
 * and the delays the person set, so the whole schedule is known before the first step of the simulation.
 *
 * Stages are listed from the top (stage 0, the part that keeps flying) to the bottom (which lights first). When stage k lets go, stage k
 * and every stage below it leave. A strap-on set lights at launch (unless it has a delay) and, if it is a set of boosters, lets go
 * `separationDelay` seconds after its motors have burned out; pods never let go.
 */
export interface MotorSlot {
  mount: MotorMount; motor: Motor;
  /** Copies of this motor: the number of strap-on boosters it is on, else 1. */
  count: number;
  stageIndex: number; strapOnId: string | null;
  tIgn: number; burn: number;
  /** Seconds after burnout that the ejection charge fires, for the parachute. */
  ejection: number;
}
export interface Cut { t: number; label: string; stageIds: string[]; strapOnIds: string[] }
export interface Plan {
  slots: MotorSlot[];
  cuts: Cut[];
  /** Times at which something lights after launch, with a label. */
  ignitions: Array<{ t: number; label: string }>;
  /** Mounts that have no motor chosen, which cannot light. */
  empty: MotorMount[];
}

const finite = (n: number) => Number.isFinite(n);

function catalogDelay(m: Motor): number {
  // the first delay the maker offers that is not zero (a 0 delay is for stages that fire the next one, not for a parachute)
  const v = m.delays.split(/[,\s]+/).map(Number.parseFloat).find((x) => Number.isFinite(x) && x > 0);
  return v ?? 5;
}

/** Seconds the delay grain of this motor burns after its thrust is over. */
export const delayOf = (mount: MotorMount, m: Motor): number => mount.delay ?? catalogDelay(m);

/** When the thin smoke of the delay grain ends: the delay of the motor that burns out last, whether or not there is a parachute to push out. */
export function delaySmokeEnds(motors: Array<{ end: number; delay: number }>): number {
  const lit = motors.filter((m) => finite(m.end)), last = Math.max(0, ...lit.map((m) => m.end));
  return Math.max(0, ...lit.filter((m) => m.end > last - 1e-3).map((m) => m.end + m.delay));
}

export function planStaging(r: Rocket, override?: Motor): Plan {
  const n = r.stages.length;
  const mounts = motorMounts(r);
  const slots: MotorSlot[] = [];
  const empty: MotorMount[] = [];
  let overridden = false;
  for (const { mount, stageIndex, strapOn } of mounts) {
    let motor = getMotor(mount.motorId);
    if (override && !overridden) { motor = override; overridden = true; } // a what-if motor takes the place of the first one
    if (!motor) { empty.push(mount); continue; }
    slots.push({
      mount, motor, count: (strapOn ? Math.max(1, Math.round(strapOn.count)) : 1) * Math.max(1, Math.round(mount.cluster ?? 1)), stageIndex, strapOnId: strapOn?.id ?? null,
      tIgn: 0, burn: motor.curve[motor.curve.length - 1]![0], ejection: delayOf(mount, motor),
    });
  }

  // lights and let-go times, from the bottom stage upward
  const sep: number[] = Array(n).fill(Infinity);
  for (let k = n - 1; k >= 0; k--) {
    const own = slots.filter((s) => s.stageIndex === k && !s.strapOnId);
    for (const s of own) {
      const after = s.mount.ignition?.after ?? (k === n - 1 ? 'launch' : 'separation');
      const delay = s.mount.ignition?.delay ?? 0;
      s.tIgn = after === 'never' ? Infinity : after === 'launch' || k === n - 1 ? delay : sep[k + 1]! + delay;
    }
    for (const s of slots.filter((q) => q.stageIndex === k && q.strapOnId)) s.tIgn = s.mount.ignition?.after === 'never' ? Infinity : s.mount.ignition?.delay ?? 0;
    const burnouts = own.map((s) => s.tIgn + s.burn).filter(finite);
    if (k === 0 || r.stages[k]!.neverSeparates) sep[k] = Infinity;
    else if (burnouts.length) sep[k] = Math.max(...burnouts) + (r.stages[k]!.separationDelay ?? 0);
    else sep[k] = k + 1 < n ? sep[k + 1]! : Infinity; // a stage with no motor lets go when the one below does
  }

  const cuts: Cut[] = [];
  for (let k = 1; k < n; k++) {
    if (!finite(sep[k]!)) continue;
    cuts.push({ t: sep[k]!, label: `${r.stages[k]!.name} separates`, stageIds: r.stages.slice(k).map((s) => s.id), strapOnIds: [] });
  }
  r.stages.forEach((st, k) => {
    for (const p of st.components) for (const c of p.children) {
      if (c.type !== 'strapon' || c.mode !== 'booster' || c.neverSeparates) continue;
      const own = slots.filter((s) => s.strapOnId === c.id);
      if (!own.length) continue;
      const t = Math.max(...own.map((s) => s.tIgn + s.burn + (c.atEjection ? s.ejection : 0))) + (c.atEjection ? 0 : c.separationDelay || 0);
      if (!finite(t) || t >= sep[k]!) continue; // already gone with its stage
      cuts.push({ t, label: c.atEjection ? `${c.name} lets go` : `${c.name} separate`, stageIds: [], strapOnIds: [c.id] });
    }
  });
  cuts.sort((a, b) => a.t - b.t);

  const ignitions: Plan['ignitions'] = [];
  for (const s of slots) {
    if (s.tIgn <= 1e-9 || !finite(s.tIgn)) continue;
    const who = s.strapOnId ? findStrapOn(r, s.strapOnId)?.name : r.stages[s.stageIndex]!.name;
    const label = `${who ?? 'Motor'} ignition`;
    if (!ignitions.some((i) => i.label === label && Math.abs(i.t - s.tIgn) < 1e-9)) ignitions.push({ t: s.tIgn, label });
  }
  ignitions.sort((a, b) => a.t - b.t);
  return { slots, cuts, ignitions, empty };
}

export function findStrapOn(r: Rocket, id: string): StrapOn | null {
  for (const st of r.stages) for (const p of st.components) for (const c of p.children) if (c.type === 'strapon' && c.id === id) return c;
  return null;
}

/** A copy of the rocket without the named stages and strap-on sets: what is left flying after a let-go. */
export function without(r: Rocket, stageIds: Iterable<string>, strapOnIds: Iterable<string>): Rocket {
  const gone = new Set(stageIds), goneSets = new Set(strapOnIds);
  const copy = structuredClone(r);
  copy.stages = copy.stages.filter((s) => !gone.has(s.id));
  for (const st of copy.stages) for (const p of st.components) p.children = p.children.filter((c) => !(c.type === 'strapon' && goneSets.has(c.id)));
  return copy;
}

export interface Configuration { t0: number; rocket: Rocket; removedStageIds: string[]; removedStrapOnIds: string[]; label: string }

/** The rocket as it is from each let-go onward: the first entry is the whole rocket at launch. */
export function configurations(r: Rocket, cuts: Cut[]): Configuration[] {
  const out: Configuration[] = [{ t0: 0, rocket: r, removedStageIds: [], removedStrapOnIds: [], label: 'Launch' }];
  const stages = new Set<string>(), sets = new Set<string>();
  for (const cut of cuts) {
    cut.stageIds.forEach((i) => stages.add(i)); cut.strapOnIds.forEach((i) => sets.add(i));
    out.push({ t0: cut.t, rocket: without(r, stages, sets), removedStageIds: [...stages], removedStrapOnIds: [...sets], label: cut.label });
  }
  return out;
}

/** The rocket that is left once everything that will let go has gone (what lands under the main parachute). */
export function finalConfiguration(r: Rocket, plan = planStaging(r)): Configuration {
  const all = configurations(r, plan.cuts);
  return all[all.length - 1]!;
}

/** Which part of the plan each motor mount belongs to, by mount id. */
export function slotOf(plan: Plan, mountId: string): MotorSlot | undefined { return plan.slots.find((s) => s.mount.id === mountId); }
