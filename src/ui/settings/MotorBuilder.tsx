import { useMemo, useState } from 'react';
import { analyze, willTumble } from '../../engine/analysis';
import { buildMotor, checkSpec, SHAPES, specFrom, type MotorSpec, type Shape } from '../../engine/customMotor';
import { simulateFlight } from '../../engine/flight';
import { motorMounts } from '../../engine/model';
import { addCustomMotors, applyMotor, getMotor, type Motor } from '../../engine/motors';
import { makeFmt } from '../../engine/fmt';
import { useDesign } from '../../store/design';
import { flightOptions, useLaunch } from '../../store/launch';
import { useSettings } from '../../store/settings';
import { useUI } from '../../store/ui';
import { CurvePreview } from '../CurvePreview';
import { PlainNumber } from '../fields';

/** Describe a motor by its casing, weights and thrust; see what it does to the current rocket; keep it or use it. */
export default function MotorBuilder() {
  const [spec, setSpec] = useState<MotorSpec>(() => specFrom(getMotor(motorMounts(useDesign.getState().rocket)[0]?.mount.motorId ?? '')));
  const [saved, setSaved] = useState<string | null>(null);
  const set = (p: Partial<MotorSpec>) => { setSpec((s) => ({ ...s, ...p })); setSaved(null); };
  const rocket = useDesign((s) => s.rocket);
  const units = useSettings((s) => s.units);
  const railMin = useSettings((s) => s.thresholds.railMin);
  const th = useSettings((s) => s.thresholds);
  const launch = useLaunch();
  const go = useUI((s) => s.go);

  const info = checkSpec(spec);
  const motor = useMemo(() => buildMotor(spec), [spec]);
  const mounts = useMemo(() => motorMounts(rocket), [rocket]);
  const target = mounts[0];
  const inner = target && target.host.type === 'tube' ? (target.host.outerDiameter - 2 * target.host.thickness) * 1000 : null;
  const tooWide = inner !== null && spec.diaMm > inner + 0.01;

  const flight = useMemo(() => {
    if (!motor) return null;
    const trial = structuredClone(rocket);
    const mount = motorMounts(trial)[0]?.mount;
    if (!mount) return null;
    applyMotor(mount, motor);
    mount.delay = spec.delayS;
    return simulateFlight(trial, flightOptions({ apogeeOnly: true, motor }));
  }, [motor, rocket, spec.delayS, launch]); // eslint-disable-line react-hooks/exhaustive-deps

  const keep = (m: Motor) => addCustomMotors([m]);
  const save = () => {
    if (!motor) return;
    setSaved(keep(motor) ? `Saved. It is in Parts & motors under “Your own”.` : 'You already have this motor.');
  };
  const useIt = () => {
    if (!motor || !target) return;
    keep(motor);
    useDesign.getState().update((r) => {
      const mount = motorMounts(r)[0]?.mount;
      if (!mount) return;
      applyMotor(mount, motor);
      mount.delay = spec.delayS;
    });
    go('editor');
  };

  const tumbles = useMemo(() => {
    if (!motor) return false;
    const trial = structuredClone(rocket);
    const mount = motorMounts(trial)[0]?.mount;
    if (!mount) return false;
    applyMotor(mount, motor);
    return willTumble(analyze(trial).margin, th);
  }, [motor, rocket, th]);

  const fmt = makeFmt(units);
  return (
    <div className="motor-builder">
      <label className="field">
        <span>Name</span>
        <span className="input-wrap"><input aria-label="Motor name" value={spec.name} maxLength={24} onChange={(e) => set({ name: e.target.value })} /></span>
      </label>
      <PlainNumber label="Casing diameter (mm)" tip="Outside width of the motor casing. It has to fit inside your motor tube." value={spec.diaMm} min={5} max={200} onChange={(v) => set({ diaMm: v })} />
      <PlainNumber label="Casing length (mm)" tip="End to end. It changes where the weight sits, so it moves the balance point." value={spec.lenMm} min={10} max={2000} step={5} onChange={(v) => set({ lenMm: v })} />
      <PlainNumber label="Loaded weight (g)" tip="The whole motor, ready to fly." value={spec.loadedG} min={1} max={100000} step={5} onChange={(v) => set({ loadedG: v })} />
      <PlainNumber label="Propellant weight (g)" tip="The part that burns away. The rocket gets this much lighter during the burn." value={spec.propG} min={0.5} max={100000} step={5} onChange={(v) => set({ propG: v })} />
      <PlainNumber label="Average thrust (N)" tip="The average push over the whole burn." value={spec.thrustN} min={0.5} max={20000} step={5} onChange={(v) => set({ thrustN: v })} />
      <PlainNumber label="Burn time (s)" tip="How long the motor pushes." value={spec.burnS} min={0.05} max={60} step={0.1} onChange={(v) => set({ burnS: v })} />
      <PlainNumber label="Ejection delay (s)" tip="Seconds from burnout until the parachute is pushed out." value={spec.delayS} min={1} max={30} onChange={(v) => set({ delayS: v })} />
      <div className="set-row">
        <div className="set-text"><div className="set-label">Thrust shape</div><div className="set-hint">How the push changes over the burn. The total stays the same.</div></div>
        <div className="set-control">
          <div className="seg" role="group" aria-label="Thrust shape">
            {(Object.keys(SHAPES) as Shape[]).map((k) => <button key={k} aria-pressed={spec.shape === k} onClick={() => set({ shape: k })}>{SHAPES[k].label}</button>)}
          </div>
        </div>
      </div>

      {info.problems.map((p) => <p key={p} className="issue-inline warn" role="alert">{p}</p>)}
      {motor && (
        <>
          <CurvePreview m={motor} />
          <dl className="readout">
            <div><dt>Power class</dt><dd>{motor.cls}</dd></div>
            <div><dt>Total impulse</dt><dd>{motor.impNs.toFixed(1)} N·s</dd></div>
            <div><dt>Specific impulse</dt><dd>{info.isp.toFixed(0)} s</dd></div>
            {flight && flight.ok && <div><dt>Height with your rocket</dt><dd>{tumbles ? '—' : fmt.dist(flight.apogee)}</dd></div>}
            {flight && flight.ok && <div><dt>Speed off the rail</dt><dd>{fmt.speed(flight.railExitSpeed)}</dd></div>}
          </dl>
          {flight && !flight.ok && <p className="issue-inline warn">{flight.reason}</p>}
          {flight?.ok && tumbles && <p className="issue-inline warn">Your rocket would be unstable with this motor and tumble, so there is no height to show.</p>}
          {flight?.ok && flight.railExitSpeed < railMin && <p className="issue-inline warn">It leaves the rail too slowly to fly straight.</p>}
          {tooWide && <p className="issue-inline warn">This casing is wider than the inside of your motor tube ({inner!.toFixed(1)} mm).</p>}
          {mounts.length > 1 && <p className="muted small">Your rocket has {mounts.length} motor mounts. This goes in the first one.</p>}
        </>
      )}
      <div className="mc-actions">
        <button className="btn primary" disabled={!motor || !target} onClick={useIt}>Use it in my rocket</button>
        <button className="btn" disabled={!motor} onClick={save}>Save to my motors</button>
      </div>
      {!target && <p className="muted small">Your current design has no motor mount to put it in.</p>}
      {saved && <p className="issue-inline" role="status">{saved}</p>}
    </div>
  );
}
