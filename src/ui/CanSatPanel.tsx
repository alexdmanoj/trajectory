import { useMemo } from 'react';
import { canChecks, canChuteFor, canRulesOf, makeRoomForCan, type CanCheck } from '../engine/cansat';
import { makeFmt } from '../engine/fmt';
import type { MassObject } from '../engine/model';
import { formatWithUnit } from '../engine/units';
import { useDesign } from '../store/design';
import { useFlight } from '../store/flight';
import { useSettings } from '../store/settings';

const WORD: Record<CanCheck['level'], string> = { ok: 'Good', warn: 'Check', fail: 'Fix' };
const TONE: Record<CanCheck['level'], string> = { ok: 'good', warn: 'marginal', fail: 'poor' };

/** Under a CanSat's fields: how it does against the competition's rules, and how it comes down. */
export function CanSatPanel({ can }: { can: MassObject }) {
  const rocket = useDesign((s) => s.rocket);
  const flight = useFlight((s) => s.result);
  const units = useSettings((s) => s.units);
  const fm = makeFmt(units), rules = canRulesOf(can);
  const checks = useMemo(() => { const f = makeFmt(units); return canChecks(rocket, can, flight, { len: f.small, mass: (v) => formatWithUnit(v, 'mass', units), speed: f.speed }); }, [rocket, can, flight, units]);
  const air = flight?.ok ? flight.padAir : undefined;
  const drop = flight?.ok ? flight.staging?.drops.find((d) => d.canId === can.id) : undefined;
  const bad = (id: string) => checks.some((c) => c.id === id && c.level !== 'ok');
  const edit = (fn: (c: MassObject) => void) => useDesign.getState().update((r) => { for (const s of r.stages) for (const p of s.components) for (const c of p.children) if (c.id === can.id && c.type === 'mass') fn(c); });
  return (
    <section className="can-panel" aria-label="CanSat checks">
      <h3 className="sub">{rules ? 'Against the rules' : 'Checks'}</h3>
      <ul className="can-checks">
        {checks.map((c) => <li key={c.id}><span className={`wx-verdict ${TONE[c.level]}`}>{WORD[c.level]}</span><span><b>{c.label}</b> {c.text}.</span></li>)}
      </ul>
      {bad('fit') && <button className="btn small" onClick={() => useDesign.getState().update((r) => makeRoomForCan(r, can.id))}>Make the body fit it</button>}
      {bad('descent') && <button className="btn small" onClick={() => edit((c) => { c.canChute = canChuteFor(c, air); })}>Use a {fm.small(canChuteFor(can, air))} parachute</button>}
      {drop && (
        <dl className="readout">
          <div><dt>Let out at</dt><dd>{fm.dist(drop.path[0]?.z ?? 0)}</dd></div>
          <div><dt>Time in the air</dt><dd>{(drop.landingT - drop.t).toFixed(0)} s</dd></div>
          <div><dt>Lands</dt><dd>{fm.dist(Math.hypot(drop.landingX, drop.path[drop.path.length - 1]!.y))} from the pad</dd></div>
        </dl>
      )}
      <p className="muted small">{rules ? `Limits from ${rules.source}. Rules change every year, so check your own competition’s.` : 'No rules are checked for your own size.'}{can.canRules === 'us' ? ' In the US contest the container is the front of the rocket itself; here it is carried inside a body tube, and the glide after it splits at 80% of the height is not simulated.' : ''}</p>
    </section>
  );
}
