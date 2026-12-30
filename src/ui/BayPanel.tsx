import { useMemo } from 'react';
import { bayChecks, bayOf, bayParts, makeRoomForBay, steeredFins, typicalBay, type BayCheck } from '../engine/electronics';
import { makeFmt } from '../engine/fmt';
import type { MassObject, Parachute } from '../engine/model';
import { useDesign } from '../store/design';
import { useFlight } from '../store/flight';
import { useSettings } from '../store/settings';

const WORD: Record<BayCheck['level'], string> = { ok: 'Good', warn: 'Check', fail: 'Fix' };
const TONE: Record<BayCheck['level'], string> = { ok: 'good', warn: 'marginal', fail: 'poor' };

/** Under an electronics bay's fields: whether its battery, radio, steering and parachute can do the job in the flight just worked out. */
export function BayPanel({ bay }: { bay: MassObject }) {
  const rocket = useDesign((s) => s.rocket);
  const flight = useFlight((s) => s.result);
  const units = useSettings((s) => s.units);
  const checks = useMemo(() => { const f = makeFmt(units); return bayChecks(rocket, flight, { far: f.dist, speed: f.speed, len: f.small }); }, [rocket, flight, units]);
  const p = bayParts(bay), update = useDesign.getState().update;
  const chute = rocket.stages.flatMap((s) => s.components.flatMap((q) => q.children)).find((c): c is Parachute => c.type === 'parachute');
  const byMotor = chute?.deploy.event === 'ejection' && (p.computer !== 'none' || p.receiver);
  return (
    <section className="can-panel" aria-label="Electronics checks">
      <h3 className="sub">Will it work?</h3>
      <ul className="can-checks">
        {checks.map((c) => <li key={c.id}><span className={`wx-verdict ${TONE[c.level]}`}>{WORD[c.level]}</span><span><b>{c.label}</b> {c.text}.</span></li>)}
      </ul>
      {byMotor && <button className="btn small" onClick={() => update((r) => { for (const s of r.stages) for (const q of s.components) for (const c of q.children) if (c.type === 'parachute' && c.id === chute.id) c.deploy = { event: 'apogee', value: 0 }; })}>Let the bay open the parachute</button>}
      {checks.some((c) => c.id === 'fit' && c.level !== 'ok') && <button className="btn small" onClick={() => update((r) => makeRoomForBay(r))}>Make room for it</button>}
      {(bay.bayWeighed || bay.bayCurrent !== undefined) && <button className="btn small" onClick={() => update((r) => { const b = bayOf(r)?.bay; if (b) typicalBay(b, steeredFins(r)?.count); })}>Go back to the typical figures</button>}
      <p className="muted small">Weight, current and radio range start as typical figures for parts like these. Replace them with the ones of your own.</p>
      <p className="muted small">This is a simulation, not checked against real flights.{p.servos || p.receiver ? ' You steer it by hand in the 3D flight: nothing steers by itself, and there is no software here for a real rocket.' : ''} When the parachute opens is set on the parachute.</p>
    </section>
  );
}
