import { useSettledRocket } from '../store/drag';
import { useMemo } from 'react';
import { analyze, stabilityVerdict } from '../engine/analysis';
import { motorTooWide } from '../engine/doctor';
import { formatWithUnit } from '../engine/units';
import { useFlight } from '../store/flight';
import { useSettings } from '../store/settings';
import { useUI } from '../store/ui';
import { InfoTip } from './fields';
import { StatSkeleton } from './Skeleton';
import { ReadyBadge } from './ReadyBadge';
import { useTerm } from './terms';

function Stat({ label, tip, value, sub, tone, loading, minor }: { label: string; tip?: string; value: string; sub?: string; tone?: 'green' | 'yellow' | 'red'; loading?: boolean; minor?: boolean }) {
  return (
    <div className={`stat${tone ? ` tone-${tone}` : ''}${minor ? ' minor' : ''}`}>
      <div className="stat-label">{label}{tip ? <InfoTip>{tip}</InfoTip> : null}</div>
      {loading ? <div aria-busy="true"><span className="sr-only">Calculating</span><StatSkeleton sub={!!sub} /></div> : <><div className="stat-value" key={value}>{value}</div>{sub ? <div className="stat-sub">{sub}</div> : null}</>}
    </div>
  );
}

export function StatsBar() {
  const term = useTerm();
  const rocket = useSettledRocket();
  const units = useSettings((s) => s.units);
  const th = useSettings((s) => s.thresholds);
  const advanced = useSettings((s) => s.advanced);
  const flight = useFlight((s) => s.result);
  const openLibrary = useUI((s) => s.openLibrary);
  const a = useMemo(() => analyze(rocket), [rocket]);
  const v = stabilityVerdict(a.margin, th);
  const icon = v.color === 'green' ? '●' : v.color === 'yellow' ? '▲' : '■';
  const noFit = useMemo(() => motorTooWide(rocket), [rocket]);
  // a motor wider than its tube cannot be built, so the flight numbers would only be misleading
  const f = flight && flight.ok && !noFit ? flight : null;
  const misfit = noFit ? 'Not shown: the motor is wider than its tube' : undefined;
  const rail = f ? f.railExitSpeed : 0;
  const railTone = !f ? undefined : rail >= th.railMin ? 'green' : rail >= th.railMin * 0.67 ? 'yellow' : 'red';

  return (
    <section className="stats" aria-label="Live design statistics" data-tour="stats">
      <div className={`stat stability ${v.color}`} role="status" aria-live="polite">
        <div className="stat-label">Stability margin
          <InfoTip>How far behind the balance point the air pushes, measured in body widths (“calibers”). Aim for 1 to 2.5.</InfoTip>
        </div>
        <div className="stat-value"><span aria-hidden="true" className="dot">{icon}</span> {a.margin.toFixed(2)} cal</div>
        <div className="stat-sub"><strong>{v.title}.</strong>{v.level !== 'good' && <> <span className="detail">{v.detail}</span></>}</div>
      </div>
      <ReadyBadge />
      <Stat label="Est. apogee" tip="Predicted peak height in calm air from a 1 m launch rail. Computed from the motor's real thrust curve." value={f ? (units === 'metric' ? `${f.apogee.toFixed(0)} m` : `${(f.apogee * 3.28084).toFixed(0)} ft`) : '—'}
        sub={f ? `at ${f.apogeeTime.toFixed(1)} s · top speed ${units === 'metric' ? `${f.maxVelocity.toFixed(0)} m/s` : `${(f.maxVelocity * 3.28084).toFixed(0)} ft/s`}` : misfit ?? flight?.reason ?? 'Calculating…'} loading={!flight} />
      <Stat label={term('Speed off the rail')} tip="How fast the rocket is moving when it leaves the launch rail. Fins need airflow to steer: aim for 15 m/s (50 ft/s) or more." value={f ? (units === 'metric' ? `${rail.toFixed(0)} m/s` : `${(rail * 3.28084).toFixed(0)} ft/s`) : '—'} tone={railTone} sub={f ? (rail >= 15 ? 'Fast enough' : 'Too slow: may veer') : undefined} loading={!flight} />
      <Stat label={term('Lands')} tip="How fast the rocket is falling when it touches down (straight down, without the sideways drift of the wind), and how far downwind it lands from the pad. A safe speed is about 4 to 6 m/s (13 to 20 ft/s)." value={f && f.descentSpeed ? (units === 'metric' ? `${f.descentSpeed.toFixed(1)} m/s` : `${(f.descentSpeed * 3.28084).toFixed(0)} ft/s`) : '—'}
        tone={f && f.descentSpeed ? (f.descentSpeed <= th.landingWarn + 0.5 ? 'green' : f.descentSpeed <= th.landingDanger + 1 ? 'yellow' : 'red') : undefined}
        loading={!flight} sub={f && f.descentSpeed ? `${units === 'metric' ? `${f.drift.toFixed(0)} m` : `${(f.drift * 3.28084).toFixed(0)} ft`} from pad · ${f.flightTime.toFixed(0)} s flight` : undefined} />
      <Stat minor label={term('Weight')} tip="Total launch weight including the motor." value={formatWithUnit(a.mass, 'mass', units)} sub={f ? `Thrust-to-weight ${f.thrustToWeight.toFixed(1)}:1` : undefined} />
      {advanced && <>
        <Stat minor label="Length" value={formatWithUnit(a.length, 'length', units)} />
        <Stat minor label={term('Balance point (CG)')} tip="Center of Gravity (CG): where the whole rocket balances, measured from the nose tip. Also marked on the drawing." value={formatWithUnit(a.cg, 'length', units)} />
        <Stat minor label={term('Air pushes at (CP)')} tip="Center of Pressure (CP): where air pushes on the rocket in flight. For a stable rocket it must be behind the balance point. Calculated with Barrowman's equations. Also marked on the drawing." value={formatWithUnit(a.cp, 'length', units)} />
      </>}
      {(noFit || (!f && flight?.reason)) && <button className="btn small pick" onClick={() => openLibrary('motors')}>Choose a motor</button>}
    </section>
  );
}
