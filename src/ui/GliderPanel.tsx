import { useMemo } from 'react';
import { makeFmt } from '../engine/fmt';
import { glideOf, trimGlider } from '../engine/glider';
import { gliderChecks } from '../engine/gliderdoctor';
import { formatWithUnit } from '../engine/units';
import { useSettledRocket } from '../store/drag';
import { useDesign } from '../store/design';
import { useFlight } from '../store/flight';
import { useSettings } from '../store/settings';
import { InfoTip } from './fields';
import { Meter } from './Meter';

const WORD = { ok: 'Good', warn: 'Check', fail: 'Fix' } as const, TONE = { ok: 'good', warn: 'marginal', fail: 'poor' } as const;

/** Under the settings of a wing, a tailplane, an upright fin or an engine pod: how the whole glider balances and glides. */
export function GliderPanel() {
  const rocket = useSettledRocket();
  const flight = useFlight((s) => s.result);
  const units = useSettings((s) => s.units);
  const g = useMemo(() => glideOf(rocket), [rocket]);
  const checks = useMemo(() => gliderChecks(rocket, flight, makeFmt(units)), [rocket, flight, units]);
  if (!g) return null;
  const metric = units === 'metric', speed = (v: number) => (metric ? `${v.toFixed(1)} m/s` : `${(v * 3.28084).toFixed(1)} ft/s`);
  const steady = g.state === 'good', glide = flight?.ok ? flight.glide : undefined;
  const good: [number, number] = [(g.neutral - 0.15) * 100, (g.neutral - 0.05) * 100];
  return (
    <section className="can-panel" aria-label="How it glides">
      <h3 className="sub">How it glides</h3>
      <dl className="readout">
        <div><dt>Glide <InfoTip>Metres forward through still air for each metre down. Small hand-made gliders usually manage 3 to 6; this is what theory gives for a clean, well-trimmed one.</InfoTip></dt><dd>{steady ? `${g.ratio.toFixed(1)} : 1` : '—'}</dd></div>
        <div><dt>Sinks at</dt><dd>{steady ? speed(g.sink) : '—'}</dd></div>
        <div><dt>Glide speed</dt><dd>{steady ? speed(g.speed) : '—'}</dd></div>
        {glide && <div><dt>In the glide for</dt><dd>{glide.time.toFixed(0)} s</dd></div>}
        <div><dt>Wingspan</dt><dd>{formatWithUnit(g.span, 'length', units)}</dd></div>
        <div><dt>Weight while gliding</dt><dd>{formatWithUnit(g.mass, 'mass', units)}</dd></div>
        <div><dt>Balance point <InfoTip>How far back along the wing it balances, without the pod. 0% is the front edge and 100% the back edge of the wing at its average width. The shaded band is where it should be.</InfoTip></dt><dd>{(g.balance * 100).toFixed(0)}%</dd></div>
      </dl>
      <Meter value={g.balance * 100} min={0} max={100} good={good} />
      <ul className="can-checks">
        {checks.map((c) => <li key={c.id}><span className={`wx-verdict ${TONE[c.level]}`}>{WORD[c.level]}</span><span><b>{c.label}</b> {c.text}</span></li>)}
      </ul>
      <button className="btn small primary" title="Finds the nose weight and the tailplane angle for a slow, steady glide" onClick={() => useDesign.getState().update((r) => { trimGlider(r); })}>Trim the glider</button>
      <p className="muted small">An estimate for still air, from wing theory fitted to two measured balsa gliders. A real one still has to be trimmed by hand throws. Rising air, rolling and spiral dives are not simulated.</p>
    </section>
  );
}
