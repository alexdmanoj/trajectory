import { useSettledRocket } from '../store/drag';
import { useMemo } from 'react';
import { OUTCOME_WORDS } from '../engine/lander';
import { analyze, stabilityVerdict, willTumble } from '../engine/analysis';
import { motorTooWide } from '../engine/doctor';
import { formatWithUnit } from '../engine/units';
import { useFlight } from '../store/flight';
import { useSettings } from '../store/settings';
import { useUI } from '../store/ui';
import { InfoTip } from './fields';
import { Meter } from './Meter';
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

/** `onChecks` is called when the person asks to see the checks (on a phone that also switches to that panel). */
export function StatsBar({ onChecks }: { onChecks?: () => void }) {
  const term = useTerm();
  const rocket = useSettledRocket();
  const units = useSettings((s) => s.units);
  const th = useSettings((s) => s.thresholds);
  const advanced = useSettings((s) => s.advanced);
  const flight = useFlight((s) => s.result);
  const openLibrary = useUI((s) => s.openLibrary);
  const a = useMemo(() => analyze(rocket), [rocket]);
  const v = stabilityVerdict(a.margin, th, !!a.glider);
  const icon = v.color === 'green' ? '●' : v.color === 'yellow' ? '▲' : '■';
  const noFit = useMemo(() => motorTooWide(rocket), [rocket]);
  // a motor wider than its tube cannot be built, so the flight numbers would only be misleading
  const f = flight && flight.ok && !noFit ? flight : null;
  const tumbles = willTumble(a.margin, th);
  const misfit = noFit ? 'Not shown: the motor is wider than its tube' : undefined;
  const rail = f ? f.railExitSpeed : 0;
  const railTone = !f ? undefined : rail >= th.railMin ? 'green' : rail >= th.railMin * 0.67 ? 'yellow' : 'red';
  const dist = (m: number) => (units === 'metric' ? `${m.toFixed(0)} m` : `${(m * 3.28084).toFixed(0)} ft`);
  const speed = (ms: number, d = 0) => (units === 'metric' ? `${ms.toFixed(d)} m/s` : `${(ms * 3.28084).toFixed(0)} ft/s`);

  return (
    <section className="stats" aria-label="Live design statistics" data-tour="stats">
      <div className={`stat stability ${v.color}`} role="status" aria-live="polite">
        <div className="stat-label">Stability margin
          <InfoTip>How far behind the balance point the air pushes, measured in body widths (“calibers”). The shaded band on the ruler is the range to aim for.</InfoTip>
        </div>
        <div className="stat-value"><span aria-hidden="true" className="dot">{icon}</span> {a.margin.toFixed(2)} cal</div>
        <Meter value={a.margin} min={0} max={Math.max(4, th.maxMargin * 1.6)} good={[th.minMargin, th.maxMargin]} ticks={false} />
        <div className="stat-sub"><strong>{v.title}</strong></div>
      </div>
      <ReadyBadge onOpen={onChecks} />
      <Stat label="Est. apogee" tip="Predicted peak height in calm air from a 1 m launch rail. Computed from the motor's real thrust curve." value={f && !tumbles ? dist(f.apogee) : '—'}
        sub={f && tumbles ? 'It would tumble, so there is no height to show' : f ? `at ${f.apogeeTime.toFixed(1)} s, top speed ${speed(f.maxVelocity)}` : misfit ?? flight?.reason ?? 'Calculating…'} loading={!flight} />
      <Stat label={term('Speed off the rail')} tip="How fast the rocket is moving when it leaves the launch rail. Fins need airflow to steer: aim for 15 m/s (50 ft/s) or more." value={f ? speed(rail) : '—'} tone={railTone} sub={f ? (rail >= th.railMin ? 'Fast enough' : 'Too slow: may veer') : undefined} loading={!flight} />
      <Stat label={term('Lands')} tip="How fast the rocket is falling when it touches down (straight down, without the sideways drift of the wind), and how far downwind it lands from the pad. On a parachute, a safe speed is about 4 to 6 m/s (13 to 20 ft/s)." value={f && f.descentSpeed ? speed(f.descentSpeed, 1) : '—'}
        tone={f?.glide ? (f.glide.outcome === 'landed' ? 'green' : f.glide.outcome === 'hard' ? 'yellow' : 'red') : f?.landing ? (f.landing.outcome === 'landed' ? 'green' : f.landing.outcome === 'hard' || f.landing.outcome === 'parachute' ? 'yellow' : 'red') : f && f.descentSpeed ? (f.descentSpeed <= th.landingWarn + 0.5 ? 'green' : f.descentSpeed <= th.landingDanger + 1 ? 'yellow' : 'red') : undefined}
        loading={!flight} sub={f?.glide && !tumbles ? `${f.glide.outcome === 'crashed' ? 'Dives' : `Glides ${f.glide.ratio.toFixed(1)}:1 for ${f.glide.time.toFixed(0)} s`}, ${dist(f.drift)} from pad` : f && f.descentSpeed && !tumbles ? `${f.landing ? `${OUTCOME_WORDS[f.landing.outcome]}, ` : ''}${dist(f.drift)} from pad, ${f.flightTime.toFixed(0)} s flight` : undefined} />
      <Stat minor label={term('Weight')} tip="Total launch weight including the motor." value={formatWithUnit(a.mass, 'mass', units)} sub={f ? `Thrust-to-weight ${f.thrustToWeight.toFixed(1)}:1` : undefined} />
      <Stat minor label="Length" tip={advanced ? 'Overall length. Underneath: where the rocket balances (center of gravity, CG) and where the air pushes (center of pressure, CP), both measured from the nose tip. For a stable rocket CP is behind CG.' : undefined}
        value={formatWithUnit(a.length, 'length', units)} sub={advanced ? `CG ${formatWithUnit(a.cg, 'length', units)}, CP ${formatWithUnit(a.cp, 'length', units)}` : undefined} />
      {(noFit || (!f && flight?.reason)) && <button className="btn small pick" onClick={() => openLibrary('motors')}>Choose a motor</button>}
    </section>
  );
}
